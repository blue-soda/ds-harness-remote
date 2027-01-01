import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { createControlFrame, decodeControlFrame, MAX_CONTROL_FRAME_BYTES, MAX_RELAY_FRAME_BYTES, type ControlFrame, type HelloPayload, type ConnectAcceptedPayload, type ConnectRequestPayload, type SecureHandshakePayload, type RelayPayload, type SelectedTransport, type TransportSelectedPayload } from '@dsh-remote/protocol'
import { stunOnlyIceServers, type RtcIceServer } from '@dsh-remote/webrtc'
import { ApiError, Store } from './store.js'
import type { ServerLog } from './log.js'

type Peer = { ws: WebSocket; id: string; account: string; role: 'host' | 'client'; capabilities: string[]; version: string; lastPong: number; nonce?: string }
type Link = {
  id: string; account: string; host: string; client: string
  stage: 'pending' | 'accepted' | 'handshake' | 'ready'
  created: number; counters: Map<string, number>
  /** Data planes this connection attempt requested and both peers negotiated. */
  transports: SelectedTransport[]
  /** Every data plane both peers and this Server can use. */
  availableTransports: SelectedTransport[]
}

/** Server-side WebRTC signaling configuration. Presence of this object enables P2P negotiation. */
export interface GatewayWebRtcOptions {
  iceServers: RtcIceServer[]
  fallbackTimeoutMs?: number
}

/**
 * Peer key inside one account. Device ids are only unique per account, so every
 * registry is keyed by account and device id together; a client can then never
 * pair with a host of another account.
 */
/** The roles a device may hold a connection for. One device identity can hold both at once. */
const DEVICE_ROLES = ['host', 'client'] as const
/** The role of a control connection; a device may hold one of each at the same time. */
type DeviceRole = (typeof DEVICE_ROLES)[number]

/**
 * Key of one device's Control connection.
 *
 * The role is part of the key on purpose: a device has a single identity, and a single identity may hold
 * a host connection and a client connection at the same time. Keying by device alone made those two
 * connections replace each other, which is what forced installations to keep a separate identity per
 * role in the first place.
 */
function peerKey(account: string, deviceId: string, role: (typeof DEVICE_ROLES)[number]): string {
  return `${account}\0${deviceId}\0${role}`
}
function modernHost(version: string): boolean {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:\+.*)?$/.exec(version)
  if (!match) return false
  const [major, minor, patch] = match.slice(1).map(Number)
  return major! > 0 || (minor! > 2 || (minor === 2 && patch! >= 15))
}

function hasTurnServer(servers: readonly RtcIceServer[]): boolean {
  return servers.some(server =>
    (Array.isArray(server.urls) ? server.urls : [server.urls])
      .some(url => /^turns?:/i.test(url.trim())))
}

/**
 * Identity fields of a refused hello, safe to log.
 *
 * `hello.rejected` used to record only its code. When a device spent hours retrying a credential
 * the Server had invalidated, the log could not name which device it was - the device id is in the
 * hello payload the Server already read. Only identifiers are copied; the access token, protocols
 * and capabilities never reach the log.
 * @param frame - the decoded control frame that was refused, if decoding got that far.
 * @returns the fields the hello actually carried, with values bounded for a log line.
 */
export function rejectedHelloIdentity(frame: ControlFrame | undefined): Record<string, string> {
  if (frame?.type !== 'hello' || typeof frame.payload !== 'object' || frame.payload === null) return {}
  const payload = frame.payload as Record<string, unknown>
  return {
    ...(typeof payload.deviceId === 'string' && payload.deviceId.length <= 64 ? { deviceId: payload.deviceId } : {}),
    ...(payload.role === 'host' || payload.role === 'client' ? { role: payload.role } : {}),
    ...(typeof payload.clientVersion === 'string' && payload.clientVersion.length <= 64
      ? { clientVersion: payload.clientVersion }
      : {}),
  }
}

/**
 * How often the Server pings every peer, and how long a peer may stay silent before it is dropped.
 *
 * The grace period must span more than one tick or every peer would be dropped on the next check: a
 * peer that answers each ping ages at most one interval, so a threshold below two intervals leaves no
 * room for a single late answer. The constructor enforces that relation.
 */
const DEFAULT_HEARTBEAT_INTERVAL_MS = 20_000
const DEFAULT_PEER_TIMEOUT_MS = 45_000
const DEFAULT_WEBRTC_FALLBACK_TIMEOUT_MS = 8_000

export class Gateway {
  readonly peers = new Map<string, Peer>()
  private links = new Map<string, Link>()
  private wss = new WebSocketServer({ noServer: true, maxPayload: MAX_RELAY_FRAME_BYTES, perMessageDeflate: false })
  private heartbeat: ReturnType<typeof setInterval>
  private readonly intervalMs: number
  private readonly peerTimeoutMs: number
  private readonly serverTransports: SelectedTransport[]
  constructor(
    server: Server,
    private store: Store,
    origin: string,
    private readonly log?: ServerLog,
    heartbeat: { intervalMs?: number; peerTimeoutMs?: number } = {},
    private readonly webRtc?: GatewayWebRtcOptions,
  ) {
    this.intervalMs = heartbeat.intervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS
    this.peerTimeoutMs = heartbeat.peerTimeoutMs ?? DEFAULT_PEER_TIMEOUT_MS
    this.serverTransports = webRtc === undefined
      ? ['relay']
      : ['lan', 'p2p', ...(hasTurnServer(webRtc.iceServers) ? ['turn' as const] : []), 'relay']
    if (this.peerTimeoutMs < this.intervalMs * 2) {
      throw new Error(
        `DSH_SERVER_PEER_TIMEOUT_MS (${this.peerTimeoutMs}) must be at least twice `
        + `DSH_SERVER_HEARTBEAT_INTERVAL_MS (${this.intervalMs}): the check runs once per interval, so a `
        + 'shorter grace period drops every peer on the very next check.',
      )
    }
    // Invalidated tokens belong to the device, not to one of its roles, so every connection it holds goes.
    store.onInvalidate = (id, account) => {
      for (const role of DEVICE_ROLES) this.disconnect(peerKey(account, id, role), 'AUTH_INVALID')
    }
    server.on('upgrade', (req, socket, head) => {
      // Another listener owns browser tunnel upgrades under /app/remote/.
      if (req.url !== '/ws/v1/connect') return
      if ((req.headers.origin && req.headers.origin !== origin) || this.wss.clients.size >= 256) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return
      }
      this.wss.handleUpgrade(req, socket, head, ws => this.accept(ws))
    })
    this.heartbeat = setInterval(() => {
      for (const peer of this.peers.values()) {
        if (Date.now() - peer.lastPong > this.peerTimeoutMs) {
          // The Server is the only party that can see a client stop answering, so the reason is
          // recorded here rather than left implicit in the close code.
          this.disconnect(peerKey(peer.account, peer.id, peer.role), 'CONNECTION_FAILED', 'heartbeat-timeout')
          continue
        }
        peer.nonce = randomUUID()
        this.send(peer, createControlFrame('ping', { nonce: peer.nonce }))
      }
      for (const link of this.links.values()) if (link.stage !== 'ready' && Date.now() - link.created > 30_000) this.drop(link, 'CONNECTION_FAILED')
    }, this.intervalMs)
    this.heartbeat.unref()
  }
  private send(peer: Peer, frame: ControlFrame): void {
    if (peer.ws.readyState !== WebSocket.OPEN) return
    if (peer.ws.bufferedAmount > 4 * MAX_RELAY_FRAME_BYTES) {
      this.disconnect(peerKey(peer.account, peer.id, peer.role), 'SLOW_CONSUMER', 'slow-consumer')
      return
    }
    peer.ws.send(JSON.stringify(frame))
  }
  private drop(link: Link, code: string): void {
    this.links.delete(link.id)
    this.log?.info('link.dropped', {
      connectionId: link.id, hostDeviceId: link.host, clientDeviceId: link.client, code, stage: link.stage,
    })
    // A link names its host and its client, so each side's connection is found under its own role.
    for (const [id, role] of [[link.host, 'host'], [link.client, 'client']] as const) {
      const p = this.peers.get(peerKey(link.account, id, role))
      if (p && (p.role === 'client' || modernHost(p.version))) this.send(p, createControlFrame('error', { code, message: code, connectionId: link.id, retryable: true }))
    }
  }
  /** Drop a device's host connection, leaving its client connection untouched. */
  disconnectHost(account: string, deviceId: string, code: string, reason = 'control-disabled'): void {
    this.disconnect(peerKey(account, deviceId, 'host'), code, reason)
  }

  /** Whether a device currently holds a Control connection for its account. */
  isOnline(account: string, deviceId: string, role?: DeviceRole): boolean {
    // Without a role a device counts as reachable when either connection is up: it can accept control while also
    // controlling another machine. With a role, only that connection counts - which is what the account's device
    // list needs, because a device with control switched off keeps its client connection and would otherwise be
    // offered as an available Host.
    const roles = role === undefined ? DEVICE_ROLES : [role]
    return roles.some(candidate => this.peers.has(peerKey(account, deviceId, candidate)))
  }

  private transportCapabilities(): string[] {
    return this.serverTransports.map(transport => `transport.${transport}`)
  }

  private supportsTransport(peer: Peer, transport: SelectedTransport): boolean {
    return this.serverTransports.includes(transport) && peer.capabilities.includes(`transport.${transport}`)
  }

  /**
   * ICE/TURN configuration for one participant of an authorized link.
   *
   * Only the two devices on the link may fetch it. TURN credentials are only
   * returned to a link that actually negotiated the TURN path; direct links
   * receive STUN servers only.
   */
  iceServersFor(account: string, deviceId: string, connectionId: string): RtcIceServer[] | undefined {
    if (this.webRtc === undefined) return undefined
    const link = this.links.get(connectionId)
    if (link === undefined || link.account !== account) return undefined
    if (link.host !== deviceId && link.client !== deviceId) return undefined
    return link.transports.includes('turn')
      ? [...this.webRtc.iceServers]
      : stunOnlyIceServers(this.webRtc.iceServers)
  }

  /** `id` is a {@link peerKey}: account-scoped, so one account's teardown never touches another's peer. */
  disconnect(id: string, code: string, reason = 'socket-closed'): void {
    const peer = this.peers.get(id)
    this.peers.delete(id)
    let dropped = 0
    if (peer) for (const link of this.links.values()) {
      if (link.account === peer.account && link[peer.role] === peer.id) {
        dropped += 1
        this.drop(link, code)
      }
    }
    if (peer) {
      this.log?.info('peer.offline', { deviceId: peer.id, role: peer.role, code, reason, linksDropped: dropped })
      peer.ws.close(code === 'CONNECTION_REPLACED' ? 4003 : 4001, code)
      setTimeout(() => peer.ws.terminate(), 1000).unref()
    }
  }
  private accept(ws: WebSocket): void {
    let peer: Peer | undefined
    const deadline = setTimeout(() => ws.terminate(), 5000)
    let windowStart = Date.now(), frames = 0, bytes = 0
    ws.on('error', () => {})
    ws.on('close', () => {
      clearTimeout(deadline)
      if (peer && this.peers.get(peerKey(peer.account, peer.id, peer.role)) === peer) this.disconnect(peerKey(peer.account, peer.id, peer.role), 'CONNECTION_FAILED')
    })
    ws.on('message', (raw, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return
      let frame: ControlFrame | undefined
      try {
        if (binary) throw new ApiError('INVALID_MESSAGE')
        const text = raw.toString()
        if (Date.now() - windowStart >= 1000) { windowStart = Date.now(); frames = 0; bytes = 0 }
        if (++frames > 512 || (bytes += Buffer.byteLength(text)) > 16 * MAX_RELAY_FRAME_BYTES) throw new ApiError('RATE_LIMITED')
        const envelope = JSON.parse(text) as { v?: unknown }
        if (envelope && envelope.v !== 1) throw new ApiError('UNSUPPORTED_VERSION')
        frame = decodeControlFrame(text)
        if (!peer) {
          if (frame.type !== 'hello') throw new ApiError('AUTH_REQUIRED')
          const p = frame.payload as HelloPayload
          const authenticated = this.store.authenticate(p.accessToken)
          const device = authenticated.descriptor
          // The device id must match the credential that authenticated; the role belongs to this
          // connection, not to the identity, so one identity can present itself as host and as client.
          if (device.deviceId !== p.deviceId) throw new ApiError('AUTH_INVALID')
          // Control switched off: the device stays reachable as a client, but not as a host. Enforced here
          // so it holds across restarts and applies to any client that tries to reach it.
          if (p.role === 'host' && authenticated.hostControl === false) throw new ApiError('CONTROL_DISABLED')
          if (!p.protocols.includes(1)) throw new ApiError('UNSUPPORTED_VERSION')
          this.disconnect(peerKey(authenticated.account, device.deviceId, p.role), 'CONNECTION_REPLACED')
          peer = { ws, id: device.deviceId, account: authenticated.account, role: p.role, capabilities: p.capabilities, version: p.clientVersion ?? device.clientVersion, lastPong: Date.now() }
          this.peers.set(peerKey(peer.account, peer.id, peer.role), peer)
          this.log?.info('peer.online', {
            deviceId: peer.id, role: peer.role, version: peer.version, capabilities: peer.capabilities.length,
          })
          clearTimeout(deadline)
          this.store.touch(peer.id, p.clientVersion, p.harnessVersion)
          const acceptedCapabilities = this.transportCapabilities().filter(capability => p.capabilities.includes(capability))
          const webRtcEnabled = acceptedCapabilities.some(capability => capability !== 'transport.relay')
          this.send(peer, createControlFrame('hello.ack', {
            protocol: 1,
            serverVersion: 'self-hosted/0.1.0',
            connectionSessionId: randomUUID(),
            heartbeatIntervalMs: this.intervalMs,
            maxControlFrameBytes: MAX_CONTROL_FRAME_BYTES,
            maxRelayFrameBytes: MAX_RELAY_FRAME_BYTES,
            capabilities: acceptedCapabilities,
            webrtcEnabled: webRtcEnabled,
            webrtcFallbackTimeoutMs: webRtcEnabled
              ? (this.webRtc?.fallbackTimeoutMs ?? DEFAULT_WEBRTC_FALLBACK_TIMEOUT_MS)
              : 1,
          }))
          return
        }
        if (this.peers.get(peerKey(peer.account, peer.id, peer.role)) !== peer) throw new ApiError('AUTH_INVALID')
        this.handle(peer, frame)
      } catch (error) {
        const code = error instanceof ApiError ? error.code : 'INVALID_MESSAGE'
        // Valid connection-scoped failures must not close the Host's other clients.
        const connectionId = (frame?.payload as { connectionId?: unknown } | undefined)?.connectionId
        this.log?.info(peer === undefined ? 'hello.rejected' : 'frame.rejected', {
          code,
          ...(peer === undefined ? rejectedHelloIdentity(frame) : { deviceId: peer.id, role: peer.role }),
          ...(typeof connectionId === 'string' ? { connectionId } : {}),
        })
        if (peer && typeof connectionId === 'string' && code !== 'RATE_LIMITED') {
          const link = this.links.get(connectionId)
          if (link && link.account === peer.account && link[peer.role] === peer.id) this.drop(link, code)
          else this.send(peer, createControlFrame('error', { code, message: code, connectionId, retryable: false }))
          return
        }
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(createControlFrame('error', { code, message: code, retryable: false })))
        if (peer) this.disconnect(peerKey(peer.account, peer.id, peer.role), code)
        else { ws.close(4001, code); setTimeout(() => ws.terminate(), 1000).unref() }
      }
    })
  }
  private handle(peer: Peer, frame: ControlFrame): void {
    const p = frame.payload as Record<string, unknown>
    if (frame.type === 'ping') { this.send(peer, createControlFrame('pong', { nonce: p.nonce })); return }
    if (frame.type === 'pong') {
      if (peer.nonce && p.nonce === peer.nonce) { peer.lastPong = Date.now(); peer.nonce = undefined }
      return
    }
    if (frame.type === 'connect.request') {
      const request = frame.payload as ConnectRequestPayload
      if (peer.role !== 'client') throw new ApiError('MEMBERSHIP_REQUIRED')
      // Same account only: the host key is scoped to the requesting client's account.
      const host = this.peers.get(peerKey(peer.account, request.hostDeviceId, 'host'))
      if (!host || host.role !== 'host') { this.send(peer, createControlFrame('error', { code: 'HOST_OFFLINE', message: 'Host is offline.', retryable: true })); return }
      const availableTransports = this.serverTransports.filter(transport =>
        peer.capabilities.includes(`transport.${transport}`) && host.capabilities.includes(`transport.${transport}`))
      const requested = [...new Set(request.preferredTransports)]
      const transports = requested.filter(transport => availableTransports.includes(transport))
      if (transports.length === 0) throw new ApiError('CAPABILITY_NOT_SUPPORTED')
      const self = this.store.get(peer.id, peer.account).descriptor
      for (const old of this.links.values()) if (old.account === peer.account && (old.client === peer.id || (old.host === host.id && !modernHost(host.version)))) this.drop(old, 'CONNECTION_REPLACED')
      if (this.links.size >= 256) throw new ApiError('RATE_LIMITED')
      const link: Link = {
        id: randomUUID(), account: peer.account, host: host.id, client: peer.id, stage: 'pending', created: Date.now(), counters: new Map(),
        transports, availableTransports,
      }
      this.links.set(link.id, link)
      this.log?.info('link.created', { connectionId: link.id, hostDeviceId: host.id, clientDeviceId: peer.id })
      this.send(host, createControlFrame('connect.incoming', { connectionId: link.id, clientDeviceId: peer.id, clientIdentityKey: self.identityKey, authorization: 'account', preferredTransports: transports }))
      return
    }
    const id = p.connectionId
    const link = typeof id === 'string' ? this.links.get(id) : undefined
    if (!link || link.account !== peer.account || link[peer.role] !== peer.id) throw new ApiError('CONNECTION_NOT_FOUND')
    const otherId = peer.id === link.host ? link.client : link.host
    const other = this.peers.get(peerKey(peer.account, otherId, otherId === link.host ? 'host' : 'client'))
    if (!other) throw new ApiError('CONNECTION_FAILED')
    if (frame.type === 'connect.accepted' || frame.type === 'connect.rejected') {
      if (peer.id !== link.host || link.stage !== 'pending') throw new ApiError('INVALID_MESSAGE')
      if (frame.type === 'connect.rejected') this.links.delete(link.id)
      else link.stage = 'accepted'
      this.log?.info(frame.type === 'connect.rejected' ? 'link.rejected' : 'link.accepted', {
        connectionId: link.id, hostDeviceId: link.host, clientDeviceId: link.client,
      })
      if (frame.type === 'connect.accepted') {
        const accepted = frame.payload as ConnectAcceptedPayload
        this.send(other, createControlFrame('connect.accepted', {
          ...accepted,
          transports: link.transports,
          availableTransports: link.availableTransports,
        }))
      } else {
        this.send(other, frame)
      }
      return
    }
    if (p.targetDeviceId !== otherId || link.stage === 'pending') throw new ApiError('CONNECTION_NOT_FOUND')
    if (frame.type === 'transport.selected') {
      const selected = frame.payload as TransportSelectedPayload
      const allowed = peer.id === link.client ? link.transports : link.availableTransports
      if (!allowed.includes(selected.transport)
        || !this.supportsTransport(peer, selected.transport)
        || !this.supportsTransport(other, selected.transport)) {
        throw new ApiError('CAPABILITY_NOT_SUPPORTED')
      }
      if (peer.id === link.client && !modernHost(other.version)) return
      this.send(other, frame)
      return
    }
    if (frame.type.startsWith('signal.')) {
      // Relay-only links have no WebRTC signaling to forward. Real signaling is
      // only valid after the Host accepted and while this attempt negotiated a
      // direct path; malformed directions cannot select a transport.
      if (!link.transports.some(transport => transport !== 'relay')) return
      if (frame.type === 'signal.offer' && peer.id !== link.client) throw new ApiError('INVALID_MESSAGE')
      if (frame.type === 'signal.answer' && peer.id !== link.host) throw new ApiError('INVALID_MESSAGE')
      this.send(other, frame)
      return
    }
    if (frame.type === 'secure.handshake') {
      const step = (frame.payload as SecureHandshakePayload).step
      if (step === 1 && peer.id === link.client && link.stage === 'accepted') link.stage = 'handshake'
      else if (step === 2 && peer.id === link.host && link.stage === 'handshake') {
        link.stage = 'ready'
        this.log?.info('link.ready', { connectionId: link.id, hostDeviceId: link.host, clientDeviceId: link.client })
      }
      else throw new ApiError('INVALID_MESSAGE')
    } else if (frame.type === 'relay') {
      const counter = (frame.payload as RelayPayload).counter
      if (link.stage !== 'ready' || counter <= (link.counters.get(peer.id) ?? -1)) throw new ApiError('INVALID_MESSAGE')
      link.counters.set(peer.id, counter)
    } else throw new ApiError('INVALID_MESSAGE')
    this.send(other, frame)
  }
  close(): void { clearInterval(this.heartbeat); for (const ws of this.wss.clients) ws.terminate(); this.wss.close() }
}
