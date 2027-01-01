import { WebSessionSockets } from './web-session-sockets.js'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { deviceRegistrationRequestSchema, deviceRefreshRequestSchema } from '@dsh-remote/protocol'
import type { RtcIceServer } from '@dsh-remote/webrtc'
import { ApiError, Store, equal, hash, secret } from './store.js'
import { Gateway } from './gateway.js'
import { ServerLog, type ServerLogOptions } from './log.js'
import { resolveOAuthProvider, type OAuthProvider, type OAuthProviderConfig } from './oauth.js'
import { createDeepSeekVerifier, type DeepSeekIdentity, type DeepSeekLoginOptions } from './deepseek.js'
import { RemoteWebBff } from './remote-web-bff.js'
import { RemoteWebIdentityStore } from './remote-web-identity.js'
import {
  REMOTE_WEB_MANIFEST_PATH,
  REMOTE_WEB_LINK_STATUS_SEGMENT,
  REMOTE_WEB_REGISTRATION,
  REMOTE_WEB_REGISTRATION_PATH,
  REMOTE_WEB_SERVICE_WORKER,
  REMOTE_WEB_SERVICE_WORKER_PATH,
  injectRemoteWebHtml,
  isDocumentRequest,
  remoteWebManifest,
} from './remote-web-pages.js'

export interface Config {
  /** Bootstrap account seeded on every start; its password change rotates that account's tokens. */
  account: string
  password: string
  dataFile: string
  publicUrl: string
  /**
   * Self-service registration code. Absent (the default) closes account
   * registration entirely, so accounts can only be seeded from configuration.
   */
  registrationCode?: string
  /** QR OAuth provider selection; `auto` needs WeChat credentials to be active. */
  oauth?: OAuthProviderConfig
  /**
   * Whether a first-time QR login may create an account. Off by default: an
   * unknown subject is refused so scanning a code cannot mint an account.
   */
  oauthCreatesAccounts?: boolean
  /**
   * Refuse `POST /api/v1/auth/login` for every account. Set this when QR OAuth
   * is the only intended sign-in path, so no second credential can diverge from
   * the bound identity. The bootstrap account is still seeded (it can hold
   * devices and be reachable), it just cannot be entered by password.
   */
  passwordLoginDisabled?: boolean
  /** Overrides fetch for the WeChat token exchange; used by tests. */
  oauthFetch?: typeof fetch
  /**
   * DeepSeek account login. Absent (the default) leaves the endpoint unmounted;
   * the grant a client presents is verified against the platform and discarded.
   */
  deepseek?: DeepSeekLoginOptions
  /**
   * Lifecycle log. Absent (the default) writes nothing to disk. The file is capped by
   * rotation, so a long-running service cannot fill the disk with diagnostics.
   */
  log?: ServerLogOptions
  /** Control-heartbeat cadence and the peer silence it tolerates; see the Gateway defaults. */
  heartbeat?: { intervalMs?: number; peerTimeoutMs?: number }
  /**
   * Node WebRTC signaling. Presence enables LAN/P2P negotiation for DSH
   * Clients and the Server's Remote Web bridge. TURN is advertised only when
   * the configured servers include a turn:/turns: URL. Absent disables P2P and
   * preserves the relay-only behavior.
   */
  webRtc?: { iceServers: RtcIceServer[]; fallbackTimeoutMs?: number }
}
const loginSchema = z.object({ email: z.string().min(1).max(254), password: z.string().min(1).max(1024) }).strict()
/** A platform account grant, treated as an opaque bearer value. */
const deepseekSchema = z.object({ token: z.string().min(1).max(4096) }).strict()
const browserAccessSchema = z.object({ key: z.string().min(32).max(256) }).strict()
const browserAccessRegistrationSchema = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/u) }).strict()
const registerSchema = z.object({
  email: z.string().min(1).max(254),
  password: z.string().min(12).max(1024),
  code: z.string().max(256).optional(),
}).strict()
const ACCOUNT_LIMIT = 256
/** A browser workspace session must outlive a workday and a Server restart. */
const PERSISTENT_WEB_SESSION_TTL_MS = 30 * 86400_000
const publicDir = fileURLToPath(new URL('../dist/public/', import.meta.url))
function readAssets(): Map<string, Buffer> {
  if (!existsSync(publicDir)) return new Map()
  const assets = new Map<string, Buffer>()
  for (const entry of readdirSync(publicDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = join(entry.parentPath, entry.name)
    const path = file.slice(publicDir.length).replaceAll('\\', '/')
    assets.set(path, readFileSync(file))
  }
  return assets
}
async function body(req: IncomingMessage): Promise<unknown> {
  if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) throw new ApiError('INVALID_MESSAGE', 415)
  let length = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    length += chunk.length
    if (length > 16384) throw new ApiError('FRAME_TOO_LARGE', 413)
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new ApiError('INVALID_MESSAGE') }
}
export function createRemoteServer(config: Config) {
  if (!config.account.trim() || config.password.length < 12) throw new Error('DSH_SERVER_ACCOUNT and DSH_SERVER_PASSWORD (at least 12 characters) are required.')
  const url = new URL(config.publicUrl)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('DSH_SERVER_PUBLIC_URL must be an HTTP(S) origin.')
  const bootstrapAccount = config.account.trim()
  const store = new Store(config.dataFile)
  // Seed (or re-key) the configured account. Other accounts survive restarts,
  // and a changed password only rotates that one account's tokens.
  store.upsertAccount(bootstrapAccount, config.password)
  const assets = readAssets()
  const oauth = config.oauth === undefined
    ? undefined
    : resolveOAuthProvider(config.oauth, config.oauthFetch)
  const deepseek = config.deepseek === undefined ? undefined : createDeepSeekVerifier(config.deepseek)
  /** Pending QR authorizations: qrId -> expiry and the origin that started it. */
  const qrSessions = new Map<string, { expires: number; origin: string; claimed?: string }>()
  /** Web sessions: digest -> owning account and expiry. */
  const sessions = new Map<string, { account: string; expires: number }>()
  const sessionSockets = new WebSessionSockets()
  store.onSessionRevoked = key => sessionSockets.revoke(key)
  function dropSession(key: string): void {
    if (sessions.delete(key)) sessionSockets.revoke(key)
  }
  store.onPasswordChanged = accountName => {
    for (const [key, session] of sessions) if (session.account === accountName) dropSession(key)
  }
  const limits = new Map<string, { count: number; until: number }>()
  /** Per-minute limits are environment-tunable: a self-hosted Server behind one NAT IP needs more than a default. */
  function rateLimit(name: string, fallback: number): number {
    const raw = process.env[`DSH_SERVER_RATE_${name.toUpperCase()}`]
    const value = raw === undefined ? Number.NaN : Number(raw)
    return Number.isFinite(value) && value > 0 ? value : fallback
  }

  function rate(key: string, max: number) {
    for (const [k, v] of limits) if (v.until < Date.now()) limits.delete(k)
    let entry = limits.get(key)
    if (!entry) { if (limits.size >= 4096) throw new ApiError('RATE_LIMITED', 429); entry = { count: 0, until: Date.now() + 60_000 }; limits.set(key, entry) }
    if (++entry.count > max) throw new ApiError('RATE_LIMITED', 429)
  }
  function token(req: IncomingMessage): string {
    const authorization = req.headers.authorization
    if (authorization) return authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
    return /(?:^|;\s*)dsh_session=([A-Za-z0-9_-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
  }
  /** Resolve the account a web session cookie or account token speaks for. */
  function sessionAccount(req: IncomingMessage): string {
    const value = token(req)
    const key = hash(value)
    const session = sessions.get(key)
    if (session !== undefined && session.expires > Date.now()) return session.account
    dropSession(key)
    // Link-issued sessions outlive the process; the store only holds their digests.
    const persistent = store.resolveWebSession(value)
    if (persistent !== undefined) return persistent
    throw new ApiError('ACCOUNT_AUTH_REQUIRED', 401)
  }
  function deviceAuth(req: IncomingMessage) {
    if (!req.headers.authorization?.startsWith('Bearer ')) throw new ApiError('AUTH_REQUIRED', 401)
    return store.authenticate(req.headers.authorization.slice(7))
  }
  function cookie(value: string, age: number): string { return `dsh_session=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol === 'https:' ? '; Secure' : ''}` }
  const profile = (accountName: string) => ({ account: accountName, profile: { displayName: accountName }, isAdmin: false })
  /** Resolve the Server account for a platform-verified DeepSeek identity. */
  function resolveDeepSeekAccount(identity: DeepSeekIdentity): string {
    const link = `deepseek:${identity.subject}`
    let accountName = store.findAccountByOAuth(link)
    if (accountName === undefined) {
      if (config.deepseek?.createsAccounts !== true) throw new ApiError('AUTH_INVALID', 403)
      if (store.listAccounts().length >= ACCOUNT_LIMIT) throw new ApiError('RATE_LIMITED', 429)
      accountName = link
      store.upsertAccount(accountName, secret())
    }
    store.linkOAuth(accountName, link)
    return accountName
  }
  /** Open a web session for an account and set its cookie. */
  function issueSession(res: ServerResponse, accountName: string): { token: string; expiresAt: number } {
    for (const [key, session] of sessions) if (session.expires <= Date.now()) dropSession(key)
    if (sessions.size >= 4096) throw new ApiError('RATE_LIMITED', 429)
    const value = secret(), expiresAt = Date.now() + 8 * 3600_000
    sessions.set(hash(value), { account: accountName, expires: expiresAt })
    res.setHeader('Set-Cookie', cookie(value, 8 * 3600))
    return { token: value, expiresAt }
  }
  /** Issue the long-lived PWA cookie used by a Host's browser workspace link. */
  function issuePersistentSession(
    res: ServerResponse,
    accountName: string,
    sourceDeviceId: string,
  ): { token: string; expiresAt: number } {
    const value = store.createWebSession(accountName, PERSISTENT_WEB_SESSION_TTL_MS, sourceDeviceId)
    const expiresAt = Date.now() + PERSISTENT_WEB_SESSION_TTL_MS
    res.setHeader('Set-Cookie', cookie(value, Math.floor(PERSISTENT_WEB_SESSION_TTL_MS / 1000)))
    return { token: value, expiresAt }
  }
  // Streaming DSH uploads can take minutes. Node's request timeout covers the
  // whole incoming body, so keep it well above one 90-second upload chunk and
  // let Nginx bound slow clients; headers still have to arrive promptly.
  const server = createServer({ requestTimeout: 10 * 60_000, headersTimeout: 30_000 }, (req, res) => {
    const requestPath = new URL(req.url ?? '/', url).pathname
    if (!/^\/app\/remote\/[^/]+\//.test(requestPath)) {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
    }
    void route(req, res).catch(error => {
      if (res.headersSent || res.destroyed) return
      const e = error instanceof ApiError ? error : error instanceof z.ZodError ? new ApiError('INVALID_MESSAGE') : new ApiError('INTERNAL_ERROR', 500)
      if (e.status === 429) res.setHeader('Retry-After', '60')
      json(res, e.status, { error: { code: e.code, message: e.code, requestId: randomUUID(), retryable: e.status === 429 || e.status >= 500 } })
    })
  })
  const log = config.log === undefined ? undefined : new ServerLog(config.log)
  const gateway = new Gateway(server, store, url.origin, log, config.heartbeat, config.webRtc)
  const serverWebSocketUrl = (): string => {
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('Remote Web requires the Server to be listening on a TCP port.')
    const host = address.family === 'IPv6'
      ? `[${address.address === '::' || address.address === '::0' ? '::1' : address.address}]`
      : address.address === '0.0.0.0' ? '127.0.0.1' : address.address
    return `ws://${host}:${address.port}/ws/v1/connect`
  }
  const remoteWeb = new RemoteWebBff({
    store,
    gateway,
    identities: new RemoteWebIdentityStore(resolve(dirname(resolve(config.dataFile)), 'remote-web-identities.json')),
    serverWebSocketUrl,
    ...(config.webRtc === undefined ? {} : { webRtc: config.webRtc }),
    ...(log === undefined ? {} : { log: (event: string, fields?: Record<string, unknown>) => log.info(event, fields) }),
  })
  function descriptor(d: ReturnType<Store['get']>) {
    return {
      ...d.descriptor,
      // Membership is account-scoped, so ids from different accounts never collide.
      membershipId: `account:${hash(d.account).slice(0, 16)}`,
      // Reachability for control, not mere presence: a device whose control is switched off, or which only holds a
    // client connection, must not be offered as an available Host.
    online: gateway.isOnline(d.account, d.descriptor.deviceId, 'host'),
      // Lets a client show which devices would refuse control before it tries to connect.
      hostControl: d.hostControl !== false,
      lastSeenAt: d.lastSeenAt,
      account: d.account,
    }
  }
  /**
   * Finish a provider callback: bind the external identity to an account, mark
   * the pending session claimed, and send the browser to the waiting client.
   *
   * An unknown subject is refused unless account creation from QR login was
   * explicitly enabled, so scanning a code can never mint an account silently.
   */
  async function finishOAuthCallback(
    provider: OAuthProvider,
    request: URL,
    res: ServerResponse,
  ): Promise<void> {
    const state = request.searchParams.get('state')
    const session = state === null ? undefined : qrSessions.get(state)
    if (state === null || session === undefined || session.expires <= Date.now()) {
      throw new ApiError('METHOD_NOT_FOUND', 404)
    }
    let identity
    try {
      identity = await provider.complete(request.searchParams)
    } catch {
      // Expire the pending session so the waiting client reports an expired code
      // instead of polling forever after a provider that never answered.
      session.expires = 0
      throw new ApiError('CONNECTION_FAILED', 502)
    }
    if (identity === undefined) {
      session.expires = 0
      throw new ApiError('AUTH_INVALID', 403)
    }

    // Only the pending session's own origin is trustworthy for the redirect.
    const returnTo = sameOriginReturnTo(session.origin, request.searchParams.get('returnTo') ?? undefined)
    const redirect = new URL(returnTo)
    redirect.searchParams.set('signedIn', '1')

    const link = `${provider.name}:${identity.subject}`
    let accountName = store.findAccountByOAuth(link)
    if (accountName === undefined) {
      if (config.oauthCreatesAccounts !== true) {
        redirect.searchParams.set('error', 'oauth-unlinked')
        res.writeHead(303, { Location: redirect.toString() }); res.end(); return
      }
      const accounts = store.listAccounts()
      if (accounts.length >= ACCOUNT_LIMIT) throw new ApiError('RATE_LIMITED', 429)
      accountName = `${provider.name}:${identity.subject}`
      store.upsertAccount(accountName, secret())
    }
    store.linkOAuth(accountName, link)
    session.claimed = accountName
    res.writeHead(303, { Location: redirect.toString() }); res.end()
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const requestUrl = new URL(req.url ?? '/', url)
    const path = requestUrl.pathname
    const search = requestUrl.search
    const method = req.method
    // An installed PWA launches its start_url from the home screen with
    // Sec-Fetch-Site: cross-site. A top-level GET of the public landing or
    // account shell cannot change state, so it must not be rejected as a
    // cross-site API call. The session cookie is SameSite=Strict and the SPA's
    // own API calls are same-origin; every non-document request keeps the check.
    const publicDocument = (method === 'GET' || method === 'HEAD')
      && isDocumentRequest(req)
      && (path === '/' || path === '/app' || path === '/app/login'
        || path === '/app/remote' || path === '/app/remote/')
    if (!publicDocument) {
      if (req.headers.origin && req.headers.origin !== url.origin) throw new ApiError('AUTH_INVALID', 403)
      if (req.headers['sec-fetch-site'] === 'cross-site') throw new ApiError('AUTH_INVALID', 403)
    }
    if (method === 'GET' && (path === REMOTE_WEB_MANIFEST_PATH || path === REMOTE_WEB_SERVICE_WORKER_PATH || path === REMOTE_WEB_REGISTRATION_PATH)) {
      // The account-level PWA assets are public. Keeping them outside the
      // authenticated workspace means the browser can read the manifest and
      // install while the Server login is still outstanding. A worker script
      // must not inherit the Server API's restrictive CSP.
      res.removeHeader('Content-Security-Policy')
      const body = path === REMOTE_WEB_MANIFEST_PATH
        ? remoteWebManifest()
        : path === REMOTE_WEB_SERVICE_WORKER_PATH
          ? REMOTE_WEB_SERVICE_WORKER
          : REMOTE_WEB_REGISTRATION
      res.setHeader('Content-Type', path === REMOTE_WEB_MANIFEST_PATH
        ? 'application/manifest+json; charset=utf-8'
        : 'text/javascript; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache')
      res.end(body)
      return
    }
    const staticAsset = path.startsWith('/assets/') || [
      '/icon.png', '/icon-192.png', '/icon-512.png', '/icon-192-safe.png', '/icon-512-safe.png', '/icon-maskable-512.png',
      '/brand-whale.webp', '/landing-atmosphere.webp', '/product-remote.webp',
      '/fonts/overpass-OFL.txt',
    ].includes(path)
    const accountPage = path === '/app/remote' || path === '/app/remote/'
    // The login page is gone. Keep an old bookmark from landing on a raw 404:
    // the account page explains that a Host link is required.
    if (method === 'GET' && path === '/app/login') {
      res.writeHead(302, { Location: '/app/remote/', 'Cache-Control': 'no-store' })
      res.end()
      return
    }
    if (method === 'GET' && (['/', '/app'].includes(path) || accountPage || staticAsset)) {
      const name = staticAsset ? path.slice(1) : 'index.html'
      const asset = assets.get(name)
      if (!asset) throw new ApiError('METHOD_NOT_FOUND', 404)
      const contentType = name.endsWith('.js') ? 'text/javascript; charset=utf-8' : name.endsWith('.css') ? 'text/css; charset=utf-8' : name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'text/html; charset=utf-8'
      res.setHeader('Content-Type', contentType)
      res.end(accountPage ? injectRemoteWebHtml(asset.toString('utf8')) : asset); return
    }
    if (method === 'GET' && (path === '/health' || path === '/healthz' || path === '/ready')) { json(res, 200, { status: 'ok' }); return }
    const remoteHost = /^\/app\/remote\/([^/]+)(\/.*)?$/.exec(path)
    if (remoteHost !== null) {
      let hostDeviceId: string
      try {
        hostDeviceId = decodeURIComponent(remoteHost[1]!)
      } catch {
        throw new ApiError('METHOD_NOT_FOUND', 404)
      }
      if (remoteHost[2] === undefined || remoteHost[2] === '') {
        res.writeHead(308, {
          Location: `/app/remote/${encodeURIComponent(hostDeviceId)}/${search}`,
          'Cache-Control': 'no-store',
        })
        res.end()
        return
      }
      let accountName: string
      try {
        accountName = sessionAccount(req)
      } catch (error) {
        if (isDocumentRequest(req)) {
          res.writeHead(302, {
            Location: '/app/remote/',
            'Cache-Control': 'no-store',
          })
          res.end()
          return
        }
        throw error
      }
      rate(`web:${req.socket.remoteAddress ?? ''}`, rateLimit('web', 1200))
      if (remoteHost[2] === REMOTE_WEB_LINK_STATUS_SEGMENT) {
        if (method !== 'GET') throw new ApiError('METHOD_NOT_ALLOWED', 405)
        res.setHeader('Cache-Control', 'no-store')
        json(res, 200, await remoteWeb.linkStatus(accountName, hostDeviceId))
        return
      }
      await remoteWeb.handleHttp(req, res, accountName, hostDeviceId, remoteHost[2]!, search)
      return
    }
    rate(`api:${req.socket.remoteAddress ?? ''}`, rateLimit('api', 240))
    if (method === 'GET' && path === '/api/v1/turn/credentials') {
      // Both peers of an authorized link may fetch the ICE configuration. The
      // link itself is the authorization boundary; TURN credentials are only
      // returned when this attempt negotiated TURN.
      const source = deviceAuth(req)
      const connectionId = new URL(req.url ?? '/', url).searchParams.get('connection_id')
      if (connectionId === null || connectionId === '') throw new ApiError('INVALID_MESSAGE')
      const iceServers = gateway.iceServersFor(source.account, source.descriptor.deviceId, connectionId)
      if (iceServers === undefined) throw new ApiError('CONNECTION_NOT_FOUND', 404)
      res.setHeader('Cache-Control', 'no-store')
      json(res, 200, { iceServers })
      return
    }
    if (method === 'POST' && path === '/api/v1/auth/login') {
      rate(`login:${req.socket.remoteAddress ?? ''}`, rateLimit('login', 20))
      // A QR-only deployment refuses password entry outright, so the bound
      // external identity stays the single source of truth for the account.
      if (config.passwordLoginDisabled === true) throw new ApiError('METHOD_NOT_ALLOWED', 403)
      const credentials = loginSchema.parse(await body(req))
      const accountName = credentials.email.trim()
      if (!store.verifyAccount(accountName, credentials.password)) throw new ApiError('AUTH_INVALID', 401)
      const session = issueSession(res, accountName)
      json(res, 200, { ...profile(accountName), ...session }); return
    }
    if (method === 'POST' && path === '/api/v1/auth/deepseek') {
      if (deepseek === undefined) throw new ApiError('METHOD_NOT_FOUND', 404)
      rate(`deepseek:${req.socket.remoteAddress ?? ''}`, rateLimit('deepseek', 30))
      const { token } = deepseekSchema.parse(await body(req))
      // The grant is only ever used to ask the platform who it belongs to. It is
      // not stored, so a compromised Server yields accounts, not DeepSeek access.
      let identity
      try {
        identity = await deepseek.verify(token)
      } catch {
        throw new ApiError('CONNECTION_FAILED', 502)
      }
      if (identity === undefined) throw new ApiError('AUTH_INVALID', 401)
      const accountName = resolveDeepSeekAccount(identity)
      json(res, 200, { ...profile(accountName), ...issueSession(res, accountName) }); return
    }
    if (method === 'POST' && path === '/api/v1/auth/register') {
      rate(`register:${req.socket.remoteAddress ?? ''}`, rateLimit('register', 10))
      const registration = registerSchema.parse(await body(req))
      // Closed unless a registration code is configured; compare in constant time.
      if (config.registrationCode === undefined || config.registrationCode === ''
        || registration.code === undefined || !equal(registration.code, config.registrationCode)) {
        throw new ApiError('AUTH_INVALID', 403)
      }
      const accountName = registration.email.trim()
      if (!store.listAccounts().includes(accountName) && store.listAccounts().length >= ACCOUNT_LIMIT) throw new ApiError('RATE_LIMITED', 429)
      store.upsertAccount(accountName, registration.password)
      const session = issueSession(res, accountName)
      json(res, 200, { ...profile(accountName), ...session }); return
    }
    if (method === 'POST' && path === '/api/v1/devices/self/browser-access') {
      // A Host registers the digest of a key it generated and keeps locally.
      // The Server never sees the key, so a stolen state file cannot open links.
      const source = deviceAuth(req)
      rate(`browser-access:register:${req.socket.remoteAddress ?? ''}`, rateLimit('browserAccessRegister', 60))
      const { hash: digest } = browserAccessRegistrationSchema.parse(await body(req))
      store.setBrowserAccessHash(source.account, source.descriptor.deviceId, digest)
      json(res, 200, { registered: true }); return
    }
    if (method === 'DELETE' && path === '/api/v1/devices/self/browser-access') {
      const source = deviceAuth(req)
      store.clearBrowserAccessHash(source.account, source.descriptor.deviceId)
      json(res, 200, { revoked: true }); return
    }
    if (method === 'POST' && path === '/api/v1/auth/browser-access/redeem') {
      rate(`browser-access:redeem:${req.socket.remoteAddress ?? ''}`, rateLimit('browserAccessRedeem', 120))
      const { key } = browserAccessSchema.parse(await body(req))
      const device = store.findByBrowserAccessHash(hash(key))
      if (device === undefined) throw new ApiError('AUTH_INVALID', 401)
      // Reopening the saved link refreshes the browser session. Drop the
      // cookie this browser already presented so one browser cannot pile up
      // sessions every time its bookmark is opened.
      const current = token(req)
      if (current !== '') {
        // A short-lived account session is not in the persistent store, so
        // Store.revokeWebSession cannot drop it or its tracked WebSockets.
        dropSession(hash(current))
        store.revokeWebSession(current)
      }
      const session = issuePersistentSession(res, device.account, device.descriptor.deviceId)
      json(res, 200, { ...profile(device.account), expiresAt: session.expiresAt }); return
    }
    if (method === 'POST' && path === '/api/v1/auth/oauth/qr/start') {
      if (oauth === undefined) throw new ApiError('METHOD_NOT_FOUND', 404)
      const requested = new URL(req.url ?? '/', url).searchParams.get('provider')
      // The provider reports its own name; a mismatch is a client bug worth surfacing.
      if (requested !== null && requested !== oauth.name) throw new ApiError('METHOD_NOT_FOUND', 404)
      rate(`oauth:${req.socket.remoteAddress ?? ''}`, rateLimit('oauth', 60))
      for (const [key, session] of qrSessions) if (session.expires <= Date.now()) qrSessions.delete(key)
      if (qrSessions.size >= 256) throw new ApiError('RATE_LIMITED', 429)
      const qrId = `${oauth.name}-qr-${secret()}`
      const expiresIn = 600
      qrSessions.set(qrId, { expires: Date.now() + expiresIn * 1_000, origin: url.origin })
      json(res, 200, {
        qrId,
        scanUrl: oauth.scanUrl({ qrId, origin: url.origin }),
        expiresIn,
        provider: oauth.name,
      }); return
    }
    if (method === 'GET' && path.startsWith('/api/v1/auth/oauth/qr/')) {
      if (oauth === undefined) throw new ApiError('METHOD_NOT_FOUND', 404)
      const qrId = decodeURIComponent(path.slice('/api/v1/auth/oauth/qr/'.length))
      const session = qrSessions.get(qrId)
      // An unknown id is reported as expired rather than as a protocol error: the
      // pending map is in-memory, so a restart drops sessions, and a client that
      // polls a second time after an expiry would otherwise surface a raw
      // METHOD_NOT_FOUND. Answering "expired" leaks nothing an id probe could use.
      if (session === undefined) { json(res, 200, { status: 'expired' }); return }
      if (session.expires <= Date.now()) { qrSessions.delete(qrId); json(res, 200, { status: 'expired' }); return }
      if (session.claimed === undefined) { json(res, 200, { status: 'pending' }); return }
      // Claim once: the account token is minted on the first poll after completion.
      const accountName = session.claimed
      qrSessions.delete(qrId)
      json(res, 200, { status: 'complete', ...issueSession(res, accountName) }); return
    }
    if (oauth?.name === 'mock' && path === '/api/v1/auth/oauth/mock/confirm') {
      if (method === 'GET') {
        const state = new URL(req.url ?? '/', url).searchParams.get('state') ?? ''
        const session = qrSessions.get(state)
        if (session === undefined || session.expires <= Date.now()) throw new ApiError('METHOD_NOT_FOUND', 404)
        sendHtml(res, 200, mockConfirmPage('operator', state)); return
      }
      if (method === 'POST') {
        const form = await readForm(req)
        const state = form.get('state') ?? ''
        const subject = (form.get('subject') ?? '').trim()
        const session = qrSessions.get(state)
        if (session === undefined || session.expires <= Date.now()) throw new ApiError('METHOD_NOT_FOUND', 404)
        if (subject === '') throw new ApiError('INVALID_MESSAGE')
        const callback = new URL(oauth.callbackUrl({ qrId: state, origin: session.origin }))
        callback.searchParams.set('subject', subject)
        callback.searchParams.set('returnTo', `${session.origin}/app/remote/`)
        res.writeHead(303, { Location: callback.toString() }); res.end(); return
      }
    }
    const callbackPath = oauth === undefined ? undefined : new URL(oauth.callbackUrl({ qrId: 'x', origin: url.origin })).pathname
    const activeProvider = oauth
    if (method === 'GET' && callbackPath !== undefined && path === callbackPath && activeProvider !== undefined) {
      await finishOAuthCallback(activeProvider, new URL(req.url ?? '/', url), res); return
    }
    if (method === 'GET' && path === '/api/v1/auth/me') { const accountName = sessionAccount(req); json(res, 200, profile(accountName)); return }
    if (method === 'POST' && path === '/api/v1/auth/logout') {
      const value = token(req)
      dropSession(hash(value))
      store.revokeWebSession(value)
      res.setHeader('Set-Cookie', cookie('', 0)); json(res, 200, { status: 'ok' }); return
    }
    if (method === 'GET' && path === '/api/v1/account/devices') {
      const accountName = sessionAccount(req)
      json(res, 200, { items: store.devicesFor(accountName).map(descriptor), serverUrl: url.origin, transport: 'relay' }); return
    }
    const removeDevice = /^\/api\/v1\/account\/devices\/([^/]+)$/.exec(path)
    if (method === 'DELETE' && removeDevice !== null) {
      const accountName = sessionAccount(req)
      let deviceId: string
      try { deviceId = decodeURIComponent(removeDevice[1]!) } catch { throw new ApiError('METHOD_NOT_FOUND', 404) }
      const target = store.get(deviceId, accountName)
      // Server-owned browser bridge identities are not user devices and are not
      // addressable through this management API.
      if (target.managed !== undefined) throw new ApiError('DEVICE_NOT_FOUND', 404)
      store.revoke(deviceId)
      remoteWeb.closeHost(accountName, deviceId)
      json(res, 200, { status: 'deleted' }); return
    }
    if (method === 'POST' && path === '/api/v1/devices/register') {
      // Registering is a sign-in: an account session (or a registration code, on its own route) is what proves
      // the account. There used to be a second route for "registering an owned role", which existed only to let
      // a client credential mint a second device row - one identity per device makes it dead weight.
      const accountName = sessionAccount(req)
      const { device } = deviceRegistrationRequestSchema.parse(await body(req))
      json(res, 200, store.register(accountName, device)); return
    }
    if (method === 'POST' && path === '/api/v1/auth/refresh') {
      const data = deviceRefreshRequestSchema.parse(await body(req))
      json(res, 200, store.refresh(data.deviceId, data.refreshToken)); return
    }
    if (method === 'DELETE' && path === '/api/v1/devices/self') {
      const source = deviceAuth(req)
      store.revoke(source.descriptor.deviceId)
      remoteWeb.closeHost(source.account, source.descriptor.deviceId)
      json(res, 200, { status: 'revoked' }); return
    }
    if (method === 'POST' && path === '/api/v1/devices/self/control') {
      const source = deviceAuth(req)
      const requested = await body(req) as { enabled?: unknown }
      if (typeof requested.enabled !== 'boolean') throw new ApiError('INVALID_MESSAGE')
      store.setHostControl(source.descriptor.deviceId, requested.enabled)
      // Switching control off has to take effect now, not at the next hello: drop the host connection, and
      // the flag above keeps it from coming back until the device asks again.
      if (!requested.enabled) gateway.disconnectHost(source.account, source.descriptor.deviceId, 'CONTROL_DISABLED')
      json(res, 200, { hostControl: requested.enabled }); return
    }
    if (method === 'GET' && path === '/api/v1/me') { json(res, 200, descriptor(deviceAuth(req))); return }
    if (method === 'GET' && path === '/api/v1/devices') {
      const source = deviceAuth(req)
      // Discovery is account-scoped: any signed-in device sees its own account's devices. Each item carries
      // `online` (from the live connection) and `hostControl` (from the switch), so a device that has control
      // switched off stays listed and is shown as unavailable instead of disappearing.
      const items = store.devicesFor(source.account).map(d => {
        const { identityKey: _key, ...item } = descriptor(d)
        return item
      })
      json(res, 200, { items, nextCursor: null }); return
    }
    const match = /^\/api\/v1\/devices\/([^/]+)(\/presence)?$/.exec(path)
    if (method === 'GET' && match) {
      // Account scope is enforced by the lookup itself; requiring the two roles to differ locked a device out
      // of its own account now that one identity covers both halves.
      const source = deviceAuth(req), target = store.get(match[1]!, source.account)
      const d = descriptor(target)
      json(res, 200, match[2] ? { deviceId: d.deviceId, online: d.online, lastSeenAt: d.lastSeenAt } : d); return
    }
    throw new ApiError('METHOD_NOT_FOUND', 404)
  }
  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const requestUrl = new URL(req.url ?? '/', url)
    // The Relay Gateway owns this one control path; everything else is a
    // browser tunnel to a Host's DSH Web UI or an unknown upgrade.
    if (requestUrl.pathname === '/ws/v1/connect') return
    if (req.headers.origin && req.headers.origin !== url.origin) { rejectUpgrade(socket, 403, 'forbidden'); return }
    if (req.headers['sec-fetch-site'] === 'cross-site') { rejectUpgrade(socket, 403, 'forbidden'); return }
    const match = /^\/app\/remote\/([^/]+)(\/.*)$/.exec(requestUrl.pathname)
    if (match === null) { rejectUpgrade(socket, 404, 'not found'); return }
    let hostDeviceId: string
    try {
      hostDeviceId = decodeURIComponent(match[1]!)
    } catch {
      rejectUpgrade(socket, 404, 'not found')
      return
    }
    let accountName: string
    try {
      accountName = sessionAccount(req)
    } catch {
      rejectUpgrade(socket, 401, 'unauthorized')
      return
    }
    const digest = hash(token(req))
    const expires = sessions.get(digest)?.expires ?? store.webSessionExpiry(digest)
    if (expires === undefined) { rejectUpgrade(socket, 401, 'unauthorized'); return }
    sessionSockets.track(digest, expires, socket)
    void remoteWeb.handleUpgrade(req, socket, head, accountName, hostDeviceId, match[2]!, requestUrl.search).catch(() => {
      if (!socket.destroyed) socket.destroy()
    })
  })
  log?.info('server.started', { publicUrl: url.origin, logFiles: log.paths(), dataFile: config.dataFile })
  return {
    server,
    store,
    gateway,
    remoteWeb,
    close: async () => {
      log?.info('server.stopped', {})
      remoteWeb.close()
      gateway.close()
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    },
  }
}
function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  if (socket.destroyed) return
  const reason = status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : status === 404 ? 'Not Found' : 'Bad Gateway'
  const body = Buffer.from(message)
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.length}\r\n\r\n${body.toString('utf8')}`)
}
function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value))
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
function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(html)
}
/** Only the pending session's own origin may receive the confirmation redirect. */
function sameOriginReturnTo(origin: string, value: string | undefined): string {
  if (value === undefined) return `${origin}/`
  try {
    const url = new URL(value, origin)
    return url.origin === origin ? url.toString() : `${origin}/`
  } catch { return `${origin}/` }
}
async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
}
/** Minimal local confirmation page used by the mock provider only. */
function mockConfirmPage(subject: string, state: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Confirm QR login</title></head>`
    + `<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">`
    + `<h1 style="font-size:1.25rem">Confirm QR login</h1>`
    + `<p>This page stands in for WeChat while no credentials are configured. Confirming signs in as `
    + `<strong>${escapeHtml(subject)}</strong> and finishes the QR login in the waiting client.</p>`
    + `<form method="post"><input type="hidden" name="state" value="${escapeHtml(state)}">`
    + `<label>Subject <input name="subject" value="${escapeHtml(subject)}" required maxlength="128"></label> `
    + `<button type="submit">Confirm</button></form></body></html>`
}
