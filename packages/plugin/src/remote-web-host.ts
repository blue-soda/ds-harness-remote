import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { tunnelHeader, tunnelMarker } from './remote-web-context.js'
import { REMOTE_WEB_WS_BYTES, loopbackRequestSchema, type LoopbackRequest } from '@dsh-remote/protocol'
import { LoopbackHost, type LoopbackHostOptions } from './loopback-host.js'
import { RpcError } from './safe-error.js'

/** The DSH WebServer surface this bridge needs to locate the local UI. */
export interface DshWebServerSurface {
  readonly port?: number
  readonly host?: string
  readonly protocol?: string
}

interface DshWebAppSurface {
  getAdvertisedUrl(): string
}

/** Services the Host owns; the remote bridge neither invents a port nor starts the UI. */
export interface DshWebEnvironment {
  webServer(): DshWebServerSurface | undefined
  webApp(): DshWebAppSurface | undefined
  /**
   * Ask DSH's authentication providers for their launch entries. DSH exposes
   * the process launch token only through this event, so every exchange asks
   * the currently loaded provider rather than capturing a listener at load time.
   */
  entryUrls(webServer: unknown, baseUrl: string): Array<{ url: string }>
}

interface Target {
  port: number
  host: string
  protocol: 'http:' | 'https:'
  authority: string
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', '[::1]', 'localhost'])
const MAX_DSH_WEB_CONNECTIONS = 64

function debug(event: string, fields: Record<string, unknown> = {}): void {
  if (process.env.DSH_REMOTE_WEB_DEBUG !== '1') return
  console.error('[dsh-remote-web]', event, JSON.stringify(fields))
}

function authorityOf(host: string, port: number): string {
  const literal = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  return `${literal}:${port}`
}

/** Validate the target and fail closed when the UI is absent or its transport is unsupported. */
export function resolveDshWebTarget(server: DshWebServerSurface | undefined): Target | undefined {
  if (server === undefined || !Number.isInteger(server.port) || server.port! < 1 || server.port! > 65535) return undefined
  const protocol = server.protocol === 'https:' ? 'https:' : server.protocol === 'http:' || server.protocol === undefined ? 'http:' : undefined
  if (protocol === undefined) return undefined
  const rawHost = server.host?.trim()
  if (rawHost === undefined || rawHost === '' || /[\\/\s?#@]/u.test(rawHost)) return undefined
  return { port: server.port!, host: rawHost, protocol, authority: authorityOf(rawHost, server.port!) }
}

/**
 * Per-connection tunnel to the DSH Web UI that is already running on this Host.
 *
 * The Server browser bridge never receives the DSH launch token or browser
 * cookie: this class exchanges the process token for a cookie, injects that
 * cookie and its own Origin into every upstream request, and strips DSH's
 * Set-Cookie before a response returns to the bridge.
 */
export class DshWebRemote {
  private loopback?: LoopbackHost
  private loopbackKey?: string
  private cookie?: { target: Target; value: string }
  private exchange?: { key: string; result: Promise<{ target: Target; value: string }> }
  private target?: Target
  private disposed = false
  private readonly optionsForTarget: (target: Target) => LoopbackHostOptions = target => ({
    host: target.host,
    protocol: target.protocol,
    // A local DSH Web listener may use a self-signed loopback certificate; the
    // Server's Noise-authenticated channel, not this hop, is the trust boundary.
    rejectUnauthorized: !LOOPBACK_HOSTS.has(target.host),
    maxConnections: MAX_DSH_WEB_CONNECTIONS,
    // DSH's native stream mux frames can exceed the preview defaults.
    maxWsPayload: REMOTE_WEB_WS_BYTES,
    remoteWeb: true,
    maxWsQueueBytes: 64 * 1024 * 1024,
    // One ws.read must fit the secure RPC message limit (4 MiB). Queueing is
    // wider, but each Host response carries at most this batch.
    maxWsReadBytes: 1024 * 1024,
    // A DSH mux can burst thousands of small frames while a phone drains a
    // large session. Keep those frames until the browser catches up; the byte
    // limit above is the memory bound.
    maxWsQueueMessages: 65_536,
    // A slow browser can keep the Server busy sending for more than the
    // preview default of one minute between ws.read calls.
    idleTimeoutMs: 10 * 60_000,
  })

  constructor(private readonly environment: DshWebEnvironment) {}

  /** Report whether the current Host can serve its DSH Web UI. Never returns credentials. */
  async describe(): Promise<{ available: boolean; framed?: true; port?: number; reason?: string }> {
    const resolved = this.resolveTarget()
    if (resolved === undefined) return { available: false, reason: 'web-server-unavailable' }
    if (this.cookie?.target.authority === resolved.authority || this.launchToken(resolved) !== undefined) {
      return { available: true, framed: true, port: resolved.port }
    }
    return { available: false, reason: 'token-unavailable' }
  }

  async call(input: unknown): Promise<unknown> {
    if (this.disposed) throw new RpcError('TRANSPORT_CLOSED', 'Remote Web connection closed.')
    const value = loopbackRequestSchema.parse(input)
    if (value.op === 'close') return this.loopback?.call(value) ?? { closed: true }
    if (value.op === 'describe') {
      const resolved = this.resolveTarget()
      return { ports: resolved === undefined ? [] : [resolved.port] }
    }
    if (value.op === 'http.open' || value.op === 'ws.open') {
      const target = this.requireTarget(value.port)
      const open = async () => {
        const session = await this.ensureCookie(target)
        const headers = requestHeaders(
          value.headers, target, session.value,
          value.op === 'http.open' && isCompressibleAssetPath(value.path),
        )
        headers.push([tunnelHeader, tunnelMarker])
        return this.ensureLoopback(target).call({ ...value, headers }, () => {
          // A late 401 from a concurrent upload must not evict a newer session.
          if (this.cookie === session) this.cookie = undefined
        })
      }
      let result = await open()
      if (value.op === 'http.open') {
        if (!value.stream && (value.method === 'GET' || value.method === 'HEAD')
          && (result as { status?: number }).status === 401) {
          await this.loopback?.call({ op: 'close', id: value.id })
          result = await open()
        }
        return stripResponseCookies(result)
      }
      debug('ws.open', { port: target.port, path: value.path })
      return result
    }
    if (this.loopback === undefined) throw new RpcError('LOOPBACK_CLOSED', 'Remote Web request closed; reload the page.')
    const result = await this.loopback.call(value)
    if (value.op === 'http.head') return stripResponseCookies(result)
    if (value.op === 'ws.send') debug('ws.send', { binary: value.binary, bytes: value.data.length })
    if (value.op === 'ws.read') {
      const record = result as { messages?: unknown[]; closed?: boolean } | undefined
      debug('ws.read', { messages: record?.messages?.length ?? 0, closed: record?.closed === true })
    }
    return result
  }

  closeAll(): void {
    if (this.disposed) return
    this.disposed = true
    this.loopback?.closeAll()
    this.loopback = undefined
    this.loopbackKey = undefined
    this.cookie = undefined
    this.exchange = undefined
    this.target = undefined
  }

  private resolveTarget(): Target | undefined {
    this.target = resolveDshWebTarget(this.environment.webServer())
    return this.target
  }

  private requireTarget(port: number): Target {
    const target = this.resolveTarget()
    if (target === undefined || target.port !== port) {
      throw new RpcError('LOOPBACK_PORT_DENIED', 'The DSH Web UI is not available on this Host.')
    }
    return target
  }

  private ensureLoopback(target: Target): LoopbackHost {
    const key = `${target.protocol}//${target.authority}`
    if (this.loopback !== undefined && this.loopbackKey === key) return this.loopback
    this.loopback?.closeAll()
    const loopback = new LoopbackHost(() => [target.port], () => {
      if (this.loopback === loopback) this.loopback = undefined
    }, this.optionsForTarget(target))
    this.loopback = loopback
    this.loopbackKey = key
    return loopback
  }

  /** Find the token in the entry DSH publishes for this WebServer. */
  private launchToken(target: Target): string | undefined {
    const webServer = this.environment.webServer()
    if (webServer === undefined) return undefined
    const base = this.environment.webApp()?.getAdvertisedUrl()
      ?? `${target.protocol}//${target.authority}/`
    let entries: Array<{ url: string }>
    try {
      entries = this.environment.entryUrls(webServer, base)
    } catch {
      return undefined
    }
    for (const entry of entries) {
      try {
        const url = new URL(entry.url)
        if (url.searchParams.getAll('token').length !== 1) continue
        const token = url.searchParams.get('token')
        if (token !== null && token !== '') return token
      } catch {
        // Ignore a malformed entry from another authentication provider.
      }
    }
    return undefined
  }

  private async ensureCookie(target: Target) {
    if (this.cookie?.target.authority === target.authority && this.cookie.target.protocol === target.protocol) {
      return this.cookie
    }
    const key = `${target.protocol}//${target.authority}`
    if (this.exchange?.key === key) return this.exchange.result
    const token = this.launchToken(target)
    if (token === undefined) throw new RpcError('HARNESS_UNAVAILABLE', 'The DSH Web UI is not available on this Host.')
    const result = this.exchangeToken(target, token).then(value => {
      if (this.exchange?.result !== result || this.disposed) {
        throw new RpcError('TRANSPORT_CLOSED', 'Remote Web connection changed.')
      }
      return this.cookie = { target, value }
    })
    this.exchange = { key, result }
    try {
      return await result
    } finally {
      if (this.exchange?.result === result) this.exchange = undefined
    }
  }

  private exchangeToken(target: Target, token: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const path = `/?token=${encodeURIComponent(token)}`
      const requestFn = target.protocol === 'https:' ? httpsRequest : httpRequest
      const request = requestFn({
        hostname: target.host,
        port: target.port,
        method: 'GET',
        path,
        headers: {
          host: target.authority,
          accept: 'text/html',
          'accept-encoding': 'identity',
          connection: 'close',
        },
        ...(target.protocol === 'https:' ? { rejectUnauthorized: !LOOPBACK_HOSTS.has(target.host) } : {}),
      }, (response: IncomingMessage) => {
        const headers = response.headers as IncomingHttpHeaders
        const rawCookie = headers['set-cookie']
        response.resume()
        if (response.statusCode !== 303 && response.statusCode !== 200) {
          reject(new Error(`DSH Web token exchange answered HTTP ${String(response.statusCode ?? 'unknown')}.`))
          return
        }
        const cookies = (Array.isArray(rawCookie) ? rawCookie : rawCookie === undefined ? [] : [rawCookie])
          .filter(value => !/;\s*max-age=0(?:\s*;|$)/i.test(value))
          .map(value => value.split(';', 1)[0])
          .filter((value): value is string => value !== undefined && value.includes('='))
        if (cookies.length === 0) {
          reject(new Error('DSH Web token exchange did not issue a browser cookie.'))
          return
        }
        resolve(cookies.join('; '))
      })
      request.setTimeout(15_000, () => {
        request.destroy(new Error('DSH Web token exchange timed out.'))
      })
      request.on('error', reject)
      request.end()
    })
  }
}

/**
 * Replace browser credentials and cross-origin metadata with the Host's own
 * loopback authority. DSH's Host/Origin fence then sees exactly what its own
 * local browser would send.
 */
export function requestHeaders(
  headers: Array<[string, string]>,
  target: Pick<Target, 'protocol' | 'authority'>,
  cookie: string,
  compress = false,
): Array<[string, string]> {
  const omitted = new Set([tunnelHeader, 'cookie', 'authorization', 'origin', 'referer', 'accept-encoding', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user'])
  const origin = `${target.protocol}//${target.authority}`
  // The DSH Web frontend can gzip its large plugin and asset bundles. Keep the
  // browser's encodings only for those paths; documents and API responses stay
  // identity so the Server can inspect and rewrite the HTML it proxies.
  const encoding = compress
    ? headers.find(([name]) => name.toLowerCase() === 'accept-encoding')?.[1]
    : undefined
  return [
    ...headers.filter(([name]) => !omitted.has(name.toLowerCase())),
    ['cookie', cookie],
    ['origin', origin],
    ['referer', `${origin}/`],
    ['accept-encoding', encoding !== undefined && encoding.trim() !== '' ? encoding : 'identity'],
    ['sec-fetch-site', 'same-origin'],
  ]
}

/** Static asset paths whose response body may stay compressed for the browser. */
function isCompressibleAssetPath(path: string): boolean {
  return /^\/(?:assets|plugins)\//.test(path)
    || /\.(?:js|mjs|css|map|json|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf|txt|xml)$/i.test(path)
}

function stripResponseCookies(result: unknown): unknown {
  if (typeof result !== 'object' || result === null) return result
  const headers = (result as { headers?: unknown }).headers
  if (!Array.isArray(headers)) return result
  return {
    ...(result as object),
    headers: headers.filter((entry: unknown) => !(Array.isArray(entry) && typeof entry[0] === 'string' && entry[0].toLowerCase() === 'set-cookie')),
  }
}

/** Narrow the user-facing target helper so malformed service objects are not trusted. */
export function isDshWebServerSurface(value: unknown): value is DshWebServerSurface {
  return typeof value === 'object' && value !== null
    && (typeof (value as { port?: unknown }).port === 'number' || (value as { port?: unknown }).port === undefined)
}

/** Type-only helper kept close to the RPC DTO so consumers can pass their own facade. */
export type DshWebCall = LoopbackRequest
