import { forwardBrowserMessages } from './remote-web-sender.js'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import { ClientSecureTransport, RemoteClientCore } from '@dsh-remote/client-core'
import { REMOTE_WEB_WS_BYTES, LOOPBACK_MAX_BODY_BYTES, type LoopbackRequest, type RemoteBrowserLinkStatus, type SelectedTransport } from '@dsh-remote/protocol'
import { AdaptiveTransport, loadWeriftFactory, type RtcConnectionDetails } from '@dsh-remote/webrtc'
import type { Gateway, GatewayWebRtcOptions } from './gateway.js'
import type { RemoteWebIdentityStore } from './remote-web-identity.js'
import {
  injectRemoteWebHtml,
  isDocumentRequest,
  offlineHostPage,
  remoteWebErrorPage,
  unavailableHostPage,
} from './remote-web-pages.js'
import { ApiError, type Store } from './store.js'

const UPSTREAM_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
const HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'host', 'content-length', 'forwarded', 'x-forwarded-for',
  'x-forwarded-host', 'x-forwarded-proto', 'accept-encoding', 'cookie', 'authorization',
  'origin', 'referer', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user',
  'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'sec-websocket-protocol',
])
const RESPONSE_HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'content-length', 'set-cookie',
])
const WS_MAX_BROWSER_PAYLOAD = REMOTE_WEB_WS_BYTES
const HTTP_HTML_MAX_BYTES = 8 * 1024 * 1024

function debug(event: string, fields: Record<string, unknown> = {}): void {
  if (process.env.DSH_SERVER_REMOTE_WEB_DEBUG !== '1') return
  console.error('[remote-web]', event, JSON.stringify(fields))
}

/** A Host that is online but cannot (or does not yet) serve its DSH Web UI. */
export class RemoteWebUnavailableError extends Error {
  constructor(readonly reason: string) {
    super('Remote Web is unavailable on this Host.')
    this.name = 'RemoteWebUnavailableError'
  }
}

interface BridgeOptions {
  account: string
  hostDeviceId: string
  store: Store
  identities: RemoteWebIdentityStore
  serverWebSocketUrl: () => string
  webRtc?: GatewayWebRtcOptions
  log?: (event: string, fields?: Record<string, unknown>) => void
}

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | undefined)?.code
  return typeof code === 'string' ? code : undefined
}

function isTransportFailure(error: unknown): boolean {
  const code = errorCode(error)
  if (code === undefined) return true
  return code === 'TRANSPORT_CLOSED' || code === 'CLIENT_CLOSED'
}

function isUnsupportedError(error: unknown): boolean {
  const code = errorCode(error)
  return code === 'METHOD_NOT_FOUND' || code === 'FEATURE_NOT_SUPPORTED'
}

/** One per-account, per-Host adaptive client that carries only DSH Web traffic. */
class RemoteWebBridge {
  private core?: RemoteClientCore
  private connecting?: Promise<RemoteClientCore>
  private transport?: AdaptiveTransport
  private cachedPort?: number
  private cachedHostVersion?: string
  private preferRelay = false
  private recovering = false
  private users = 0
  private idleTimer?: NodeJS.Timeout
  private everConnected = false
  framed = false
  private closed = false

  constructor(private readonly options: BridgeOptions) {}

  /** Hold the bridge for a whole response or socket, including idle WebSockets. */
  retain(onIdle: () => void): () => void {
    clearTimeout(this.idleTimer)
    this.users++
    return () => {
      if (--this.users === 0 && !this.closed) {
        this.idleTimer = setTimeout(onIdle, 60_000).unref()
      }
    }
  }

  async call(payload: LoopbackRequest, signal?: AbortSignal, timeoutMs = 45_000): Promise<unknown> {
    const core = await this.ensureCore(signal)
    try {
      return await core.rpc('remoteWeb.call', payload, signal, { timeoutMs })
    } catch (error) {
      if (isTransportFailure(error)) await this.reset(core)
      throw error
    }
  }

  async port(signal?: AbortSignal): Promise<number> {
    const hostVersion = this.hostVersion()
    if (this.cachedPort !== undefined && hostVersion === this.cachedHostVersion) return this.cachedPort
    let description: unknown
    try {
      description = await this.describe(signal)
    } catch (error) {
      if (isUnsupportedError(error)) throw new RemoteWebUnavailableError('host-not-supported')
      throw error
    }
    if (typeof description !== 'object' || description === null) {
      throw new RemoteWebUnavailableError('web-server-unavailable')
    }
    const record = description as { available?: unknown; framed?: unknown; port?: unknown; reason?: unknown }
    if (record.available === true && typeof record.port === 'number'
      && Number.isInteger(record.port) && record.port >= 1024 && record.port <= 65535) {
      this.framed = record.framed === true
      this.cachedPort = record.port
      this.cachedHostVersion = hostVersion
      return record.port
    }
    throw new RemoteWebUnavailableError(typeof record.reason === 'string' ? record.reason : 'web-server-unavailable')
  }

  invalidatePort(): void {
    this.cachedPort = undefined
    this.cachedHostVersion = undefined
  }

  /** The Host plugin version that produced the current framing decision. */
  private hostVersion(): string | undefined {
    try {
      return this.options.store.get(this.options.hostDeviceId, this.options.account).descriptor.clientVersion
    } catch {
      return undefined
    }
  }

  /** Close one upstream handle without reconnecting a bridge that already failed. */
  closeHandle(id: string): void {
    const core = this.core
    if (core === undefined) return
    void core.rpc('remoteWeb.call', { op: 'close', id }, undefined, { timeoutMs: 10_000 }).catch(() => undefined)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.idleTimer)
    const core = this.core
    this.core = undefined
    this.transport = undefined
    this.cachedPort = undefined
    this.cachedHostVersion = undefined
    if (core !== undefined) void core.close().catch(() => undefined)
  }

  private async describe(signal?: AbortSignal): Promise<unknown> {
    const core = await this.ensureCore(signal)
    try {
      return await core.rpc('remoteWeb.describe', {}, signal, { timeoutMs: 20_000 })
    } catch (error) {
      if (isTransportFailure(error)) await this.reset(core)
      throw error
    }
  }

  private async ensureCore(signal?: AbortSignal): Promise<RemoteClientCore> {
    if (this.closed) throw new Error('The Remote Web bridge is closed.')
    if (this.core !== undefined) return this.core
    if (this.connecting !== undefined) return await this.connecting
    const connecting = this.connect(signal)
    this.connecting = connecting
    try {
      return await connecting
    } finally {
      if (this.connecting === connecting) this.connecting = undefined
    }
  }

  private async connect(signal?: AbortSignal): Promise<RemoteClientCore> {
    signal?.throwIfAborted()
    const host = this.options.store.get(this.options.hostDeviceId, this.options.account)
    const identity = this.options.identities.forHost(this.options.account, this.options.hostDeviceId)
    const credentials = this.options.store.registerManaged(this.options.account, {
      deviceId: identity.deviceId,
      name: 'Remote Web',
      platform: 'server',
      identityKey: identity.publicKey,
      clientVersion: 'remote-web',
    }, 'remote-web')
    // Consume the Relay override once, even if that recovery attempt fails.
    this.recovering = this.preferRelay
    this.preferRelay = false
    const rtcFactory = this.options.webRtc !== undefined && !this.recovering
      ? await loadWeriftFactory({}).catch(() => undefined)
      : undefined
    const useWebRtc = rtcFactory !== undefined
    const transport = new AdaptiveTransport(this.options.serverWebSocketUrl(), {
      role: 'client',
      deviceId: identity.deviceId,
      accessToken: credentials.accessToken,
      targetDeviceId: this.options.hostDeviceId,
      forceRelay: !useWebRtc,
      preferredTransports: useWebRtc ? configuredPreferredTransports(this.options.webRtc) : ['relay'],
      ...(useWebRtc
        ? { rtcFactory, fetchIceServers: async () => this.options.webRtc?.iceServers ?? [] }
        : {}),
    })
    this.transport = transport
    const secure = new ClientSecureTransport(
      transport,
      { deviceId: identity.deviceId, publicKey: identity.publicKey, privateKey: identity.privateKey },
      { deviceId: this.options.hostDeviceId, publicKey: host.descriptor.identityKey },
    )
    const core = new RemoteClientCore(secure, 60_000)
    core.onClose(() => this.disconnected(core))
    try {
      await core.connect()
    } catch (error) {
      this.transport = undefined
      await core.close().catch(() => undefined)
      throw error
    }
    if (this.closed) {
      this.transport = undefined
      await core.close().catch(() => undefined)
      throw new Error('The Remote Web bridge was closed while connecting.')
    }
    this.core = core
    this.everConnected = true
    this.options.log?.('remote-web.connected', { hostDeviceId: this.options.hostDeviceId })
    return core
  }

  private disconnected(core: RemoteClientCore): void {
    if (this.core === core) {
      this.core = undefined
      this.transport = undefined
      this.cachedPort = undefined
      this.cachedHostVersion = undefined
      if (!this.closed) this.preferRelay = !this.recovering
    }
  }

  private async reset(core: RemoteClientCore): Promise<void> {
    this.disconnected(core)
    await core.close().catch(() => undefined)
  }

  /** Read-only link status for the browser workspace header; never starts a connection. */
  async status(): Promise<Omit<RemoteBrowserLinkStatus, 'host'>> {
    const relayOnly = this.core || this.connecting ? this.recovering : this.preferRelay
    const preferred = configuredPreferredTransports(this.options.webRtc, relayOnly)
    if (this.closed) return { state: 'offline', mode: 'Disconnected', preferredTransports: preferred }
    const core = this.core
    const transport = this.transport
    if (core !== undefined && transport !== undefined) {
      const details = await boundedDetails(transport)
      if (this.core !== core) return { state: 'offline', mode: 'Disconnected', preferredTransports: preferred }
      const stats = core.getStats()
      const available = details === undefined
        ? undefined
        : details.negotiatedCapabilities
          .filter(capability => capability.startsWith('transport.'))
          .map(capability => capability.slice('transport.'.length))
          .filter(isTransportName)
      return {
        state: stats.connected ? 'connected' : (this.everConnected ? 'reconnecting' : 'connecting'),
        mode: stats.mode,
        preferredTransports: available === undefined ? preferred : preferred.filter(transport => available.includes(transport)),
        ...(details?.connectionId === undefined ? {} : { connectionId: details.connectionId }),
        ...(details?.connectedAt === undefined ? {} : { connectedAt: details.connectedAt }),
        ...(details?.controlChannelState === undefined ? {} : { controlChannelState: details.controlChannelState }),
        ...(details?.webRtc === undefined ? {} : { webRtc: remoteWebRtcStatus(details.webRtc) }),
        bytesSent: stats.bytesSent,
        bytesReceived: stats.bytesReceived,
      }
    }
    return {
      state: this.connecting !== undefined
        ? (this.everConnected ? 'reconnecting' : 'connecting')
        : 'offline',
      mode: 'Disconnected',
      preferredTransports: preferred,
    }
  }
}

function isTransportName(value: string): value is SelectedTransport {
  return value === 'lan' || value === 'p2p' || value === 'turn' || value === 'relay'
}

type LinkDetails = Awaited<ReturnType<AdaptiveTransport['connectionDetails']>>
const diagnosticReads = new WeakMap<AdaptiveTransport, Promise<LinkDetails | undefined>>()

/** Share one read across tabs. After timeout, serve basic stats until that read settles. */
function boundedDetails(transport: AdaptiveTransport) {
  const pending = diagnosticReads.get(transport)
  if (pending) return pending
  const snapshot = new Promise<LinkDetails | undefined>(resolve => {
    const timer = setTimeout(() => resolve(undefined), 2_000)
    void transport.connectionDetails().then(resolve, () => resolve(undefined)).finally(() => {
      clearTimeout(timer)
      diagnosticReads.delete(transport)
    })
  })
  diagnosticReads.set(transport, snapshot)
  return snapshot
}

function configuredPreferredTransports(
  webRtc: GatewayWebRtcOptions | undefined,
  preferRelay = false,
): SelectedTransport[] {
  if (webRtc === undefined || preferRelay) return ['relay']
  const hasTurn = webRtc.iceServers.some(server =>
    (Array.isArray(server.urls) ? server.urls : [server.urls])
      .some(url => /^turns?:/i.test(url.trim())))
  return ['lan', 'p2p', ...(hasTurn ? ['turn' as const] : []), 'relay']
}

function remoteWebRtcStatus(details: RtcConnectionDetails): NonNullable<RemoteBrowserLinkStatus['webRtc']> {
  return {
    ...(details.mode === undefined ? {} : { mode: details.mode }),
    connectionState: details.connectionState,
    iceConnectionState: details.iceConnectionState,
    ...(details.dataChannelState === undefined ? {} : { dataChannelState: details.dataChannelState }),
    ...(details.localCandidateType === undefined ? {} : { localCandidateType: details.localCandidateType }),
    ...(details.remoteCandidateType === undefined ? {} : { remoteCandidateType: details.remoteCandidateType }),
    ...(details.localAddress === undefined ? {} : { localAddress: details.localAddress }),
    ...(details.remoteAddress === undefined ? {} : { remoteAddress: details.remoteAddress }),
    ...(details.protocol === undefined ? {} : { protocol: details.protocol }),
    ...(details.relayProtocol === undefined ? {} : { relayProtocol: details.relayProtocol }),
    ...(details.currentRoundTripTimeMs === undefined ? {} : { currentRoundTripTimeMs: details.currentRoundTripTimeMs }),
    ...(details.availableOutgoingBitrate === undefined ? {} : { availableOutgoingBitrate: details.availableOutgoingBitrate }),
    ...(details.bytesSent === undefined ? {} : { bytesSent: details.bytesSent }),
    ...(details.bytesReceived === undefined ? {} : { bytesReceived: details.bytesReceived }),
  }
}

export interface RemoteWebBffOptions {
  store: Store
  gateway: Gateway
  identities: RemoteWebIdentityStore
  serverWebSocketUrl: () => string
  webRtc?: GatewayWebRtcOptions
  log?: (event: string, fields?: Record<string, unknown>) => void
}

/** Account-scoped browser bridge to the per-Host DSH Web frontends. */
export class RemoteWebBff {
  private readonly bridges = new Map<string, RemoteWebBridge>()
  private readonly browserSockets = new Set<WebSocket>()
  private readonly wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: WS_MAX_BROWSER_PAYLOAD,
  })

  constructor(private readonly options: RemoteWebBffOptions) {}

  closeHost(account: string, hostDeviceId: string): void {
    const key = `${account}\0${hostDeviceId}`
    const bridge = this.bridges.get(key)
    if (bridge === undefined) return
    this.bridges.delete(key)
    bridge.close()
  }

  /** Snapshot for the browser workspace's top-bar connection status. */
  async linkStatus(account: string, hostDeviceId: string): Promise<RemoteBrowserLinkStatus> {
    let host: RemoteBrowserLinkStatus['host'] = { deviceId: hostDeviceId, name: hostDeviceId }
    try {
      const descriptor = this.options.store.get(hostDeviceId, account).descriptor
      host = {
        deviceId: descriptor.deviceId,
        name: descriptor.name,
        ...(descriptor.platform === undefined ? {} : { platform: descriptor.platform }),
      }
    } catch {
      // The Host may just have been removed; the browser session is already
      // being closed by the account/session path.
    }
    const bridge = this.bridges.get(`${account}\0${hostDeviceId}`)
    if (bridge === undefined) {
      return {
        state: 'offline',
        mode: 'Disconnected',
        preferredTransports: configuredPreferredTransports(this.options.webRtc),
        host,
      }
    }
    return { ...await bridge.status(), host }
  }

  close(): void {
    for (const bridge of this.bridges.values()) bridge.close()
    this.bridges.clear()
    for (const socket of this.browserSockets) socket.terminate()
    this.browserSockets.clear()
    this.wss.close()
  }

  private bridge(account: string, hostDeviceId: string): RemoteWebBridge {
    const key = `${account}\0${hostDeviceId}`
    const existing = this.bridges.get(key)
    if (existing !== undefined) return existing
    const bridge = new RemoteWebBridge({
      account,
      hostDeviceId,
      store: this.options.store,
      identities: this.options.identities,
      serverWebSocketUrl: this.options.serverWebSocketUrl,
      webRtc: this.options.webRtc,
      log: this.options.log,
    })
    this.bridges.set(key, bridge)
    return bridge
  }

  private host(account: string, hostDeviceId: string): { name: string; online: boolean } {
    let device
    try {
      device = this.options.store.get(hostDeviceId, account)
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('DEVICE_NOT_FOUND', 404)
    }
    return { name: device.descriptor.name, online: this.options.gateway.isOnline(account, hostDeviceId, 'host') }
  }

  /** Proxy one HTTP request under `/app/remote/<hostId>/`. */
  async handleHttp(
    request: IncomingMessage,
    response: ServerResponse,
    account: string,
    hostDeviceId: string,
    suffix: string,
    search: string,
  ): Promise<void> {
    const method = request.method ?? 'GET'
    let host: { name: string; online: boolean }
    try {
      host = this.host(account, hostDeviceId)
    } catch {
      this.fail(request, response, 404, 'Host not found.', 'DEVICE_NOT_FOUND')
      return
    }
    if (!host.online) {
      this.closeHost(account, hostDeviceId)
      if (isDocumentRequest(request)) this.page(response, 503, offlineHostPage(host.name))
      else this.fail(request, response, 503, 'The Host is offline.', 'HOST_OFFLINE')
      return
    }
    if (!UPSTREAM_METHODS.has(method)) {
      this.fail(request, response, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED')
      return
    }

    const bridge = this.bridge(account, hostDeviceId)
    const release = bridge.retain(() => this.closeHost(account, hostDeviceId))
    const abort = new AbortController()
    response.once('close', () => { if (!response.writableEnded) abort.abort() })
    let handleId: string | undefined
    let handleOpen = false
    try {
      let port: number
      try {
        port = await bridge.port(abort.signal)
      } catch (error) {
        if (error instanceof RemoteWebUnavailableError) {
          if (isDocumentRequest(request)) this.page(response, 503, unavailableHostPage(host.name, error.reason))
          else this.fail(request, response, 503, 'The Host does not provide a DSH Web workspace.', error.reason)
          return
        }
        throw error
      }
      const headers = requestHeaders(
        request.rawHeaders,
        !isDocumentRequest(request) && isCompressibleAssetPath(suffix),
      )
      const path = `${suffix}${search}`
      const hasBody = method !== 'GET' && method !== 'HEAD'
      const contentLength = Number(request.headers['content-length'])
      // DSH uploads stream raw bytes and can be far larger than one loopback
      // frame. Keep small, length-known requests on the single-call path; use
      // chunked request frames when the body is large or its length is unknown.
      const streaming = hasBody && (!Number.isFinite(contentLength) || contentLength > LOOPBACK_MAX_BODY_BYTES)
      const open = async (params: LoopbackRequest): Promise<unknown> => {
        try {
          return await bridge.call(params, abort.signal)
        } catch (error) {
          if (errorCode(error) !== 'LOOPBACK_PORT_DENIED') throw error
          bridge.invalidatePort()
          const nextPort = await bridge.port(abort.signal)
          return await bridge.call({ ...params, port: nextPort } as LoopbackRequest, abort.signal)
        }
      }
      let opened: unknown
      if (streaming) {
        handleId = randomUUID()
        handleOpen = true
        await open({
          op: 'http.open',
          id: handleId,
          port,
          path,
          method: method as Extract<LoopbackRequest, { op: 'http.open' }>['method'],
          headers,
          stream: true,
        })
        for await (const buffer of uploadChunks(request)) {
          await bridge.call({ op: 'http.write', id: handleId, data: buffer.toString('base64') }, abort.signal, 90_000)
        }
        await bridge.call({ op: 'http.end', id: handleId }, abort.signal)
        // The Host waits up to 60 seconds for the DSH Web response head.
        opened = await bridge.call({ op: 'http.head', id: handleId }, abort.signal, 90_000)
      } else {
        const body = hasBody ? await this.readBody(request) : undefined
        handleOpen = true
        opened = await open({
          op: 'http.open',
          id: (handleId = randomUUID()),
          port,
          path,
          method: method as Extract<LoopbackRequest, { op: 'http.open' }>['method'],
          headers,
          ...(body === undefined || body.byteLength === 0 ? {} : { body: body.toString('base64') }),
        })
      }
      const head = responseHead(opened)
      if (head === undefined) {
        this.fail(request, response, 502, 'The Host returned an invalid HTTP response.', 'INVALID_RESPONSE')
        return
      }
      if (method === 'HEAD') {
        this.writeHead(response, head.status, responseHeaders(head.headers, hostDeviceId))
        response.end()
        return
      }
      if (head.status === 401 && isDocumentRequest(request)) {
        this.page(response, 401, unavailableHostPage(host.name, 'authentication'))
        return
      }
      const contentType = headerValue(head.headers, 'content-type') ?? ''
      const html = contentType.toLowerCase().startsWith('text/html')
      if (html) {
        const collected = await this.readHtml(bridge, handleId!, abort.signal)
        if (collected === undefined) {
          if (head.status === 401) {
            this.page(response, 401, unavailableHostPage(host.name, 'authentication'))
          } else {
            this.fail(request, response, 502, 'The DSH Web page was too large to proxy.', 'RESPONSE_TOO_LARGE')
          }
          return
        }
        handleOpen = false
        const rendered = injectRemoteWebHtml(collected.toString('utf8'), {
          hostId: hostDeviceId,
          hostName: host.name,
        })
        const outHeaders = responseHeaders(head.headers, hostDeviceId)
        removeHeader(outHeaders, 'content-encoding')
        removeHeader(outHeaders, 'content-length')
        this.writeHead(response, head.status, outHeaders)
        response.end(rendered)
        return
      }
      this.writeHead(response, head.status, responseHeaders(head.headers, hostDeviceId))
      await this.pipeBody(bridge, handleId!, response, abort.signal)
      handleOpen = false
    } catch (error) {
      if (response.headersSent) {
        response.destroy()
      } else if (error instanceof ApiError && error.status === 413) {
        this.fail(request, response, 413, 'The request body is too large for this Remote Web bridge.', 'FRAME_TOO_LARGE')
      } else if (error instanceof RemoteWebUnavailableError) {
        if (isDocumentRequest(request)) this.page(response, 503, unavailableHostPage(host.name, error.reason))
        else this.fail(request, response, 503, 'The Host does not provide a DSH Web workspace.', error.reason)
      } else {
        const code = errorCode(error) ?? 'REMOTE_WEB_FAILED'
        this.options.log?.('remote-web.failed', { hostDeviceId, code })
        if (isDocumentRequest(request)) this.page(response, 502, remoteWebErrorPage(host.name, code))
        else this.fail(request, response, 502, 'The Host DSH Web request failed.', code)
      }
    } finally {
      release()
      if (handleOpen && handleId !== undefined) {
        bridge.closeHandle(handleId)
      }
    }
  }

  /** Upgrade one browser WebSocket to the Host's DSH Web WebSocket. */
  async handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    account: string,
    hostDeviceId: string,
    suffix: string,
    search: string,
  ): Promise<void> {
    let host: { name: string; online: boolean }
    try {
      host = this.host(account, hostDeviceId)
    } catch {
      rejectUpgrade(socket, 404, 'Host not found.')
      return
    }
    if (!host.online) {
      this.closeHost(account, hostDeviceId)
      rejectUpgrade(socket, 503, 'Host is offline.')
      return
    }
    const bridge = this.bridge(account, hostDeviceId)
    socket.once('close', bridge.retain(() => this.closeHost(account, hostDeviceId)))
    const protocols = parseProtocols(request.headers['sec-websocket-protocol'])
    let handleId: string | undefined
    let framed = false
    try {
      const port = await bridge.port()
      framed = bridge.framed
      handleId = randomUUID()
      debug('ws.open.request', { hostDeviceId, port, path: `${suffix}${search}`, protocols })
      await bridge.call({
        op: 'ws.open',
        ...(framed ? { framed: true } : {}),
        id: handleId,
        port,
        path: `${suffix}${search}`,
        headers: requestHeaders(request.rawHeaders),
        protocols,
      })
      debug('ws.open', { hostDeviceId, handleId })
    } catch (error) {
      debug('ws.open.failed', { hostDeviceId, code: errorCode(error) ?? 'unknown' })
      if (handleId !== undefined) bridge.closeHandle(handleId)
      const status = error instanceof RemoteWebUnavailableError ? 503 : 502
      rejectUpgrade(socket, status, 'Host DSH Web is unavailable.')
      return
    }
    if (socket.destroyed) {
      if (handleId !== undefined) bridge.closeHandle(handleId)
      return
    }
    this.wss.handleUpgrade(request, socket, head, browser => {
      this.browserSockets.add(browser)
      void this.pumpWebSocket(bridge, handleId!, browser, hostDeviceId, suffix, framed)
    })
  }

  private async pumpWebSocket(
    bridge: RemoteWebBridge,
    handleId: string,
    browser: WebSocket,
    hostDeviceId: string,
    path: string,
    framed: boolean,
  ): Promise<void> {
    let closed = false
    let hostClosed = false
    const readAbort = new AbortController()
    const finish = (cause: string, code?: number, failure?: string): void => {
      if (closed) return
      closed = true
      debug('ws.finish', { readyState: browser.readyState })
      this.options.log?.('remote-web.ws.closed', {
        hostDeviceId,
        path,
        cause,
        ...(code === undefined ? {} : { code }),
        ...(failure === undefined ? {} : { failure }),
      })
      stopSending()
      readAbort.abort()
      this.browserSockets.delete(browser)
      if (browser.readyState === WebSocket.OPEN || browser.readyState === WebSocket.CONNECTING) browser.close(1011, 'Host disconnected')
      bridge.closeHandle(handleId)
    }
    browser.on('close', code => finish('browser-close', code))
    browser.on('error', () => finish('browser-error'))
    const stopSending = forwardBrowserMessages(browser, handleId, framed,
      payload => bridge.call(payload, readAbort.signal),
      error => finish('send-failed', undefined, errorCode(error) ?? 'unknown'))
    try {
      while (!closed) {
        const read = await bridge.call({ op: 'ws.read', id: handleId }, readAbort.signal)
        if (typeof read !== 'object' || read === null) throw new Error('The Host returned an invalid WebSocket read.')
        const record = read as { messages?: unknown; closed?: unknown }
        const messages = Array.isArray(record.messages) ? record.messages : []
        debug('ws.read', { messages: messages.length, closed: record.closed === true })
        for (const message of messages) {
          if (closed) break
          if (typeof message !== 'object' || message === null) continue
          const item = message as { data?: unknown; binary?: unknown; more?: unknown }
          if (typeof item.data !== 'string') continue
          const bytes = Buffer.from(item.data, 'base64')
          debug('ws.deliver', { bytes: bytes.length, binary: item.binary === true })
          await sendBrowser(browser, bytes, item.binary === true, item.more !== true)
          debug('ws.delivered', { bytes: bytes.length })
        }
        if (record.closed === true) {
          hostClosed = true
          break
        }
      }
    } catch (error) {
      const failure = errorCode(error) ?? 'unknown'
      debug('ws.pump.failed', {
        code: failure,
        message: error instanceof Error ? error.message : String(error),
      })
      if (!hostClosed) finish('pump-failed', undefined, failure)
      // A closed browser or link ends the pump; finish() is idempotent.
    } finally {
      if (closed) {
        this.browserSockets.delete(browser)
      } else {
        finish(hostClosed ? 'host-closed' : 'pump-failed')
      }
    }
  }

  private async readBody(request: IncomingMessage): Promise<Buffer> {
    const length = Number(request.headers['content-length'])
    if (Number.isFinite(length) && length > LOOPBACK_MAX_BODY_BYTES) {
      throw new ApiError('FRAME_TOO_LARGE', 413)
    }
    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buffer.length
      if (total > LOOPBACK_MAX_BODY_BYTES) throw new ApiError('FRAME_TOO_LARGE', 413)
      chunks.push(buffer)
    }
    return Buffer.concat(chunks)
  }

  private async readHtml(bridge: RemoteWebBridge, id: string, signal: AbortSignal): Promise<Buffer | undefined> {
    const chunks: Buffer[] = []
    let total = 0
    while (true) {
      const read = await bridge.call({ op: 'http.read', id }, signal)
      const record = read as { data?: unknown; done?: unknown }
      const data = typeof record?.data === 'string' ? Buffer.from(record.data, 'base64') : Buffer.alloc(0)
      total += data.length
      if (total > HTTP_HTML_MAX_BYTES) return undefined
      chunks.push(data)
      if (record?.done === true) return Buffer.concat(chunks)
    }
  }

  private async pipeBody(bridge: RemoteWebBridge, id: string, response: ServerResponse, signal: AbortSignal): Promise<void> {
    while (true) {
      const read = await bridge.call({ op: 'http.read', id }, signal)
      const record = read as { data?: unknown; done?: unknown }
      const data = typeof record?.data === 'string' ? Buffer.from(record.data, 'base64') : Buffer.alloc(0)
      if (data.length > 0 && !response.destroyed) {
        if (!response.write(data)) await waitForDrain(response)
      }
      if (record?.done === true) {
        response.end()
        return
      }
      if (data.length === 0) {
        // A Host read may wake without a chunk when the browser closes.
        if (response.destroyed) throw new Error('The browser closed the response.')
      }
    }
  }

  private writeHead(response: ServerResponse, status: number, headers: Array<[string, string]>): void {
    response.statusCode = status
    const grouped = new Map<string, string[]>()
    for (const [name, value] of headers) {
      const key = name.toLowerCase()
      const existing = grouped.get(key)
      if (existing === undefined) grouped.set(key, [value])
      else existing.push(value)
    }
    for (const [name, values] of grouped) response.setHeader(name, values.length === 1 ? values[0]! : values)
  }

  private page(response: ServerResponse, status: number, html: string): void {
    if (response.headersSent) return
    response.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
    response.end(html)
  }

  private fail(request: IncomingMessage, response: ServerResponse, status: number, message: string, code: string): void {
    if (response.headersSent) return
    if (isDocumentRequest(request)) {
      this.page(response, status, `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(code)}</title></head><body><p>${escapeHtml(message)}</p></body></html>`)
      return
    }
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    response.end(JSON.stringify({ error: { code, message } }))
  }
}

/** Coalesce small browser writes while keeping unknown-length uploads bounded. */
async function* uploadChunks(request: IncomingMessage): AsyncGenerator<Buffer> {
  // With an unknown length, forward live producer writes without waiting
  // for another write or EOF (the producer may be waiting for a response).
  if (!request.headers['content-length']) {
    for await (const chunk of request) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      for (let i = 0; i < bytes.length; i += LOOPBACK_MAX_BODY_BYTES) yield bytes.subarray(i, i + LOOPBACK_MAX_BODY_BYTES)
    }
    return
  }
  const batch = 512 * 1024
  let buffer = Buffer.allocUnsafe(batch)
  let length = 0
  for await (const chunk of request) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    for (let offset = 0; offset < data.length;) {
      const n = data.copy(buffer, length, offset)
      length += n
      offset += n
      if (length === batch) {
        yield buffer
        buffer = Buffer.allocUnsafe(batch)
        length = 0
      }
    }
  }
  if (length) yield buffer.subarray(0, length)
}

function requestHeaders(rawHeaders: string[], acceptEncoding = false): Array<[string, string]> {
  const pairs: Array<[string, string]> = []
  for (let index = 0; index + 1 < rawHeaders.length; index += 2) {
    const name = rawHeaders[index]!
    const value = rawHeaders[index + 1]!
    const lower = name.toLowerCase()
    // DSH Web compresses its large plugin and asset bundles. Forwarding the
    // browser's Accept-Encoding for static paths lets it stay compressed end to
    // end; document HTML stays identity so the page can be rewritten below.
    if (lower === 'accept-encoding' && acceptEncoding) {
      pairs.push([name, value])
      continue
    }
    if (HOP_HEADERS.has(lower)) continue
    if (lower.startsWith('x-forwarded-')) continue
    pairs.push([name, value])
    if (pairs.length >= 64) break
  }
  return pairs
}

/** Static asset paths whose response body may reach the browser compressed. */
function isCompressibleAssetPath(path: string): boolean {
  return /^\/(?:assets|plugins)\//.test(path)
    || /\.(?:js|mjs|css|map|json|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf|txt|xml)$/i.test(path)
}

function responseHeaders(headers: Array<[string, string]>, hostDeviceId: string): Array<[string, string]> {
  const prefix = `/app/remote/${encodeURIComponent(hostDeviceId)}`
  return headers.flatMap(([name, value]) => {
    const lower = name.toLowerCase()
    if (RESPONSE_HOP_HEADERS.has(lower)) return []
    if (lower === 'location' && value.startsWith('/') && !value.startsWith('//')
      && value !== prefix && !value.startsWith(`${prefix}/`)) {
      return [['location', `${prefix}${value}`] as [string, string]]
    }
    return [[name, value] as [string, string]]
  })
}

function responseHead(value: unknown): { status: number; headers: Array<[string, string]> } | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as { status?: unknown; headers?: unknown }
  if (typeof record.status !== 'number' || !Array.isArray(record.headers)) return undefined
  const headers: Array<[string, string]> = []
  for (const entry of record.headers) {
    if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string') {
      headers.push([entry[0], entry[1]])
    }
  }
  return { status: record.status, headers }
}

function headerValue(headers: Array<[string, string]>, name: string): string | undefined {
  const found = headers.find(([candidate]) => candidate.toLowerCase() === name)
  return found?.[1]
}

function removeHeader(headers: Array<[string, string]>, name: string): void {
  for (let index = headers.length - 1; index >= 0; index -= 1) {
    if (headers[index]![0].toLowerCase() === name) headers.splice(index, 1)
  }
}

function parseProtocols(value: string | string[] | undefined): string[] {
  if (value === undefined) return []
  const raw = Array.isArray(value) ? value.join(',') : value
  return raw.split(',').map(item => item.trim()).filter(item => item.length > 0).slice(0, 16)
}

function sendBrowser(socket: WebSocket, data: Buffer, binary: boolean, fin: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) { resolve(); return }
    // `ws` calls the drain callback with null on success; only a real error may reject.
    socket.send(data, { binary, fin }, error => error == null ? resolve() : reject(error))
  })
}

function waitForDrain(response: ServerResponse): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      response.off('drain', onDrain)
      response.off('close', onClose)
    }
    const onDrain = (): void => { cleanup(); resolve() }
    const onClose = (): void => { cleanup(); reject(new Error('The browser closed the response.')) }
    response.once('drain', onDrain)
    response.once('close', onClose)
  })
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  if (socket.destroyed) return
  const reason = status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : status === 404 ? 'Not Found' : status === 503 ? 'Service Unavailable' : 'Bad Gateway'
  const body = Buffer.from(message)
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.length}\r\n\r\n${body.toString('utf8')}`)
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => (
    character === '&' ? '&amp;'
      : character === '<' ? '&lt;'
        : character === '>' ? '&gt;'
          : character === '"' ? '&quot;'
            : '&#39;'
  ))
}
