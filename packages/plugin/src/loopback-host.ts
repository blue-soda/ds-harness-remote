import { request as httpRequest, type ClientRequest, type IncomingMessage, type IncomingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { WebSocket } from 'ws'
import { loopbackRequestSchema, LOOPBACK_CHUNK_BYTES, LOOPBACK_MAX_BODY_BYTES, LOOPBACK_MAX_WS_BYTES, LOOPBACK_MAX_CONNECTIONS,
  type LoopbackRequest, type LoopbackWsRead } from '@dsh-remote/protocol'
import { RpcError } from './safe-error.js'

interface HttpHandle {
  kind: 'http'; port: number; request: ClientRequest; response?: IncomingMessage; reading: boolean; total: number; touched: number
  batch: boolean; streaming: boolean; ended: boolean
  waiters: Array<(error?: Error) => void>
  responseError?: Error
}
// Process-wide guard across accounts and handles, in addition to per-socket limits.
let queuedWebBytes = 0
const WEB_QUEUE_LIMIT = 128 * 1024 * 1024
interface WsHandle {
  framed: boolean; sending: boolean; sentBytes: number; cursor: number; paused: boolean
  kind: 'ws'; port: number; socket: WebSocket; messages: Array<{ data: Buffer; binary: boolean; cost: number } | undefined>; bytes: number; reading: boolean
  closed: boolean; wake?: () => void; touched: number
}
type Handle = HttpHandle | WsHandle
const HOP_HEADERS = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'host', 'content-length', 'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'])

/** Options for the one explicitly authorized upstream target; defaults keep the preview semantics. */
export interface LoopbackHostOptions {
  /** Literal address to dial. Defaults to IPv4 loopback. */
  host?: string
  /** Transport used for both HTTP and WebSocket targets. */
  protocol?: 'http:' | 'https:'
  /** Allow local TLS certificates on a loopback target. */
  rejectUnauthorized?: boolean
  /** Maximum concurrent upstream handles on this connection. */
  remoteWeb?: boolean
  maxConnections?: number
  /** Maximum raw upstream WebSocket frame accepted from the target. */
  maxWsPayload?: number
  /** Maximum base64 bytes queued for one ws.read response. */
  maxWsQueueBytes?: number
  /** Maximum base64 bytes returned by one ws.read response. */
  maxWsReadBytes?: number
  /** Maximum queued upstream WebSocket messages for one handle. */
  maxWsQueueMessages?: number
  /** Close handles with no operation for this long; defaults to one minute. */
  idleTimeoutMs?: number
}

function authorityOf(host: string, port: number): string {
  const literal = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
  return `${literal}:${port}`
}

/** Strip hop headers including names nominated by Connection. Never log header/body contents. */
export function cleanHeaders(headers: Array<[string, string]>): Array<[string, string]> {
  const removed = new Set(HOP_HEADERS)
  for (const [name, value] of headers) if (name.toLowerCase() === 'connection') {
    for (const token of value.split(',')) removed.add(token.trim().toLowerCase())
  }
  return headers.filter(([name]) => !removed.has(name.toLowerCase()) && !name.toLowerCase().startsWith('sec-websocket-'))
}
export function headerPairs(headers: IncomingHttpHeaders): Array<[string, string]> {
  return Object.entries(headers).flatMap(([name, value]) => value === undefined ? []
    : (Array.isArray(value) ? value : [value]).map(item => [name, item] as [string, string]))
}

/** Per-peer HTTP/WS proxy to explicit IPv4 loopback ports; never a general TCP tunnel. */
export class LoopbackHost {
  private readonly handles = new Map<string, Handle>()
  private ports: readonly number[]
  private closed = false
  private readonly timer: ReturnType<typeof setInterval>
  private readonly host: string
  private readonly protocol: 'http:' | 'https:'
  private readonly rejectUnauthorized: boolean
  private readonly remoteWeb: boolean
  private readonly maxConnections: number
  private readonly maxWsPayload: number
  private readonly maxWsQueueBytes: number
  private readonly maxWsReadBytes: number
  private readonly maxWsQueueMessages: number
  private readonly idleTimeoutMs: number
  constructor(
    getPorts: () => readonly number[],
    private readonly onClose?: () => void,
    options: LoopbackHostOptions = {},
  ) {
    this.remoteWeb = options.remoteWeb === true
    this.ports = [...getPorts()]
    this.host = options.host ?? '127.0.0.1'
    this.protocol = options.protocol ?? 'http:'
    this.rejectUnauthorized = options.rejectUnauthorized ?? true
    this.maxConnections = options.maxConnections ?? LOOPBACK_MAX_CONNECTIONS
    this.maxWsPayload = options.maxWsPayload ?? LOOPBACK_MAX_WS_BYTES
    this.maxWsQueueBytes = options.maxWsQueueBytes ?? 1024 * 1024
    this.maxWsReadBytes = Math.max(4, options.maxWsReadBytes ?? 1024 * 1024)
    this.maxWsQueueMessages = options.maxWsQueueMessages ?? 256
    this.idleTimeoutMs = options.idleTimeoutMs ?? 60_000
    this.timer = setInterval(() => {
      for (const [id, handle] of this.handles) if (Date.now() - handle.touched > this.idleTimeoutMs) this.close(id)
    }, 10_000)
    this.timer.unref()
  }

  setPorts(ports: readonly number[]): void {
    this.ports = [...ports]
    const allowed = new Set(ports)
    for (const [id, handle] of this.handles) if (!allowed.has(handle.port)) this.close(id)
  }

  async call(input: unknown, onUnauthorized?: () => void): Promise<unknown> {
    if (this.closed) throw new RpcError('TRANSPORT_CLOSED', 'Preview connection closed.')
    const value = loopbackRequestSchema.parse(input)
    if (value.op === 'describe') return { ports: [...this.ports] }
    if (value.op === 'close') { this.close(value.id); return { closed: true } }
    if (value.op === 'http.open' || value.op === 'ws.open') {
      if (!this.ports.includes(value.port)) throw new RpcError('LOOPBACK_PORT_DENIED',
        'This preview port is not allowed. Add it to loopback.ports in the Host Remote settings and save the access settings. / 请在 Host Remote 设置中允许此预览端口并保存访问设置。')
      if (this.handles.has(value.id)) throw new RpcError('REQUEST_CONFLICT', 'Preview handle is already in use.')
      if (this.handles.size >= this.maxConnections) throw new RpcError('RATE_LIMITED', 'Too many active preview requests.')
      let openedHandle: Handle | undefined
      try {
        const opening = value.op === 'http.open' ? this.openHttp(value, onUnauthorized) : this.openWs(value, onUnauthorized)
        openedHandle = this.handles.get(value.id)
        return await opening
      }
      catch { this.close(value.id, openedHandle); throw new RpcError('LOOPBACK_UNAVAILABLE', 'The allowed loopback service did not respond. Check that it is running on the Host.') }
    }
    const handle = this.handles.get(value.id)
    if (handle === undefined) throw new RpcError('LOOPBACK_CLOSED', 'Preview request closed; reload the preview.')
    handle.touched = Date.now()
    if (handle.kind === 'http') {
      if (value.op === 'http.write') {
        if (!handle.streaming) throw new RpcError('INVALID_MESSAGE', 'This HTTP request is not streaming.')
        if (handle.ended) throw new RpcError('LOOPBACK_CLOSED', 'The streaming request body is already closed.')
        const data = Buffer.from(value.data, 'base64')
        if (data.length > LOOPBACK_MAX_BODY_BYTES) throw new RpcError('FRAME_TOO_LARGE', 'The streaming chunk exceeds the loopback limit.')
        try {
          await new Promise<void>((resolve, reject) => {
            const request = handle.request
            const cleanup = (): void => {
              request.off('drain', onDrain)
              request.off('error', onError)
              request.off('close', onClose)
            }
            const onDrain = (): void => { cleanup(); resolve() }
            const onError = (): void => { cleanup(); reject(new Error('write')) }
            const onClose = (): void => { cleanup(); reject(new Error('write')) }
            if (request.write(data)) { cleanup(); resolve(); return }
            request.once('drain', onDrain)
            request.once('error', onError)
            request.once('close', onClose)
          })
        } catch {
          this.close(value.id, handle)
          throw new RpcError('LOOPBACK_READ_FAILED', 'The DSH Web upload could not be written.')
        }
        return { written: data.length }
      }
      if (value.op === 'http.end') {
        if (!handle.streaming) throw new RpcError('INVALID_MESSAGE', 'This HTTP request is not streaming.')
        if (!handle.ended) {
          handle.ended = true
          try { handle.request.end() } catch {
            this.close(value.id, handle)
            throw new RpcError('LOOPBACK_READ_FAILED', 'The DSH Web upload could not be ended.')
          }
        }
        return { ended: true }
      }
      if (value.op === 'http.head') {
        try {
          return await this.waitForResponse(handle, 60_000)
        } catch {
          this.close(value.id, handle)
          throw new RpcError('LOOPBACK_READ_FAILED', 'The DSH Web did not return a response.')
        }
      }
      if (value.op !== 'http.read') throw new RpcError('INVALID_MESSAGE', 'HTTP handle operation is not supported.')
      if (handle.reading) throw new RpcError('REQUEST_CONFLICT', 'Only one preview read may be pending.')
      const response = handle.response
      if (response === undefined) throw new RpcError('INVALID_MESSAGE', 'The HTTP response has not started.')
      handle.reading = true
      try {
        let chunk = response.read(Math.min(response.readableLength || LOOPBACK_CHUNK_BYTES, LOOPBACK_CHUNK_BYTES)) as Buffer | null
        if (chunk === null && !response.readableEnded && !response.destroyed) {
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => finish(new Error('timeout')), 20_000)
            const ready = (): void => finish()
            const fail = (): void => finish(new Error('closed'))
            const finish = (error?: Error): void => {
              clearTimeout(timer); response.off('readable', ready); response.off('end', ready); response.off('close', ready); response.off('error', fail)
              error === undefined ? resolve() : reject(error)
            }
            response.once('readable', ready); response.once('end', ready); response.once('close', ready); response.once('error', fail)
          })
          if (this.handles.get(value.id) !== handle) throw new Error('closed')
          chunk = response.read(Math.min(response.readableLength || LOOPBACK_CHUNK_BYTES, LOOPBACK_CHUNK_BYTES)) as Buffer | null
          // A short final chunk can be smaller than the requested read size.
          if (chunk === null && response.readableLength > 0) chunk = response.read(Math.min(response.readableLength, LOOPBACK_CHUNK_BYTES)) as Buffer
        }
        // Coalesce local asset reads without holding live streams for a full batch.
        if (handle.batch && chunk !== null) {
          const chunks = [chunk]
          const deadline = Date.now() + 8
          let bytes = chunk.length
          while (bytes < 512 * 1024 && !response.readableEnded && !response.destroyed) {
            const next = response.read(Math.min(response.readableLength || 1, 512 * 1024 - bytes)) as Buffer | null
            if (next) { chunks.push(next); bytes += next.length; continue }
            if (response.complete || Date.now() >= deadline) break
            await new Promise<void>(resolve => {
              const ready = (): void => {
                clearTimeout(timer)
                response.off('readable', ready)
                response.off('end', ready)
                response.off('close', ready)
                resolve()
              }
              const timer = setTimeout(ready, deadline - Date.now())
              response.once('readable', ready).once('end', ready).once('close', ready)
            })
          }
          if (chunks.length > 1) chunk = Buffer.concat(chunks, bytes)
        }
        const done = (chunk === null && (response.readableEnded || response.destroyed))
          || (this.remoteWeb && response.complete && response.readableLength === 0)
        if (done && !response.complete) throw new Error('truncated')
        handle.total += chunk?.length ?? 0
        if (handle.total > 64 * 1024 * 1024) throw new Error('size')
        if (done) this.close(value.id, handle)
        return { data: chunk?.toString('base64') ?? '', done }
      } catch { this.close(value.id, handle); throw new RpcError('LOOPBACK_READ_FAILED', 'Preview response ended or exceeded its limit; reload to retry.') }
      finally { handle.reading = false }
    }
    if (handle.kind === 'ws') {
      if (value.op === 'ws.send' || value.op === 'ws.sendBatch') {
        if (handle.sending || (value.op === 'ws.sendBatch' && !handle.framed)) {
          throw new RpcError('REQUEST_CONFLICT', 'Unexpected WebSocket batch.')
        }
        handle.sending = true
        try {
          const parts: LoopbackWsRead['messages'] = value.op === 'ws.send' ? [value] : value.messages
          for (const part of parts) {
            const data = Buffer.from(part.data, 'base64')
            handle.sentBytes += data.length
            if (handle.sentBytes > this.maxWsPayload || handle.socket.bufferedAmount > 4 * 1024 * 1024) {
              throw new RpcError('RATE_LIMITED', 'Preview WebSocket buffer exceeded its limit.')
            }
            // WebSocket continuation frames preserve one text/binary message even across RPCs.
            await new Promise<void>((resolve, reject) => handle.socket.send(data,
              { binary: part.binary, fin: !part.more }, error => error ? reject(new RpcError('LOOPBACK_CLOSED', 'Preview socket closed.')) : resolve()))
            if (!part.more) handle.sentBytes = 0
          }
          return { sent: true }
        } catch (error) {
          this.close(value.id, handle)
          throw error
        } finally { handle.sending = false }
      }
      if (value.op === 'ws.read') {
        if (handle.reading) throw new RpcError('REQUEST_CONFLICT', 'Only one preview read may be pending.')
        handle.reading = true
        try {
          if (handle.messages.length === handle.cursor && !handle.closed) await new Promise<void>(resolve => {
            const timer = setTimeout(() => { handle.wake = undefined; resolve() }, 20_000)
            handle.wake = () => { clearTimeout(timer); handle.wake = undefined; resolve() }
          })
          let bytes = 0
          let released = 0
          const messages: LoopbackWsRead['messages'] = []
          while (handle.cursor < handle.messages.length && messages.length < 256) {
            const message = handle.messages[handle.cursor]!
            const remaining = this.maxWsReadBytes - bytes
            const size = Math.ceil(message.data.length / 3) * 4
            if (size > remaining && messages.length) break
            const more = handle.framed && size > remaining
            const take = more ? Math.floor(remaining / 4) * 3 : message.data.length
            const data = message.data.toString('base64', 0, take)
            messages.push({ binary: message.binary, data, ...(more ? { more: true } : {}) })
            if (more) {
              // The slice retains the original backing store. Keep charging its
              // full size until the last fragment releases it.
              message.data = message.data.subarray(take)
              break
            }
            bytes += data.length
            released += message.cost
            handle.messages[handle.cursor++] = undefined
          }
          if (handle.cursor >= 1024 || handle.cursor === handle.messages.length) {
            handle.messages = handle.messages.slice(handle.cursor)
            handle.cursor = 0
          }
          handle.bytes -= released
          if (this.remoteWeb) queuedWebBytes -= released
          if (handle.paused && handle.bytes < this.maxWsQueueBytes / 8 && handle.messages.length - handle.cursor < this.maxWsQueueMessages / 4) {
            handle.paused = false
            handle.socket.resume()
          }
          const closed = handle.closed && handle.messages.length === handle.cursor
          if (closed) this.close(value.id, handle)
          return { messages, closed }
        } finally { handle.reading = false }
      }
    }
    throw new RpcError('INVALID_MESSAGE', 'Preview handle kind does not match the operation.')
  }

  closeAll(): void {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    for (const id of this.handles.keys()) this.close(id)
    this.onClose?.()
  }
  private close(id: string, expected?: Handle): void {
    const handle = this.handles.get(id)
    // A cancelled operation may settle after this id has been reused.
    if (expected !== undefined && handle !== expected) return
    this.handles.delete(id)
    if (handle?.kind === 'http') {
      this.failResponse(handle, new Error('closed'))
      handle.response?.destroy()
      handle.request.destroy()
    }
    if (handle?.kind === 'ws') {
      if (this.remoteWeb) queuedWebBytes -= handle.bytes
      handle.closed = true; handle.messages = []; handle.bytes = 0
      handle.wake?.(); handle.socket.terminate()
    }
  }

  private openHttp(value: Extract<LoopbackRequest, { op: 'http.open' }>, onUnauthorized?: () => void): Promise<unknown> {
    const stream = value.stream === true
    const body = value.body === undefined ? undefined : Buffer.from(value.body, 'base64')
    if (stream && body !== undefined) return Promise.reject(new Error('stream open with body'))
    if ((body?.length ?? 0) > LOOPBACK_MAX_BODY_BYTES) return Promise.reject(new Error('body limit'))
    return new Promise((resolve, reject) => {
      const headers = Object.fromEntries(cleanHeaders(value.headers))
      let handle: HttpHandle
      let settled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const requestFn: typeof httpRequest = this.protocol === 'https:' ? httpsRequest as unknown as typeof httpRequest : httpRequest
      const request = requestFn({ hostname: this.host, port: value.port, method: value.method, path: value.path, headers,
        agent: false, maxHeaderSize: 32 * 1024,
        ...(this.protocol === 'https:' ? { rejectUnauthorized: this.rejectUnauthorized } : {}) }, response => {
        if (this.handles.get(value.id) !== handle) { response.destroy(); return }
        if (response.statusCode === 401) onUnauthorized?.()
        handle.response = response
        response.on('error', () => undefined)
        if (timer !== undefined) clearTimeout(timer)
        this.settleResponseWaiters(handle)
        if (stream || settled) return
        settled = true
        resolve({ status: response.statusCode ?? 502, headers: cleanHeaders(headerPairs(response.headers)) })
      })
      const finish = (error: Error): void => {
        if (timer !== undefined) clearTimeout(timer)
        this.failResponse(handle, error)
        if (settled) return
        settled = true
        reject(error)
      }
      if (!stream) timer = setTimeout(() => { request.destroy(); finish(new Error('timeout')) }, 20_000)
      request.on('error', () => finish(new Error('upstream')))
      handle = {
        kind: 'http', port: value.port, request, reading: false, total: 0, touched: Date.now(),
        batch: this.remoteWeb && value.method === 'GET' && /^\/(assets|plugins)\//.test(value.path),
        streaming: stream, ended: !stream, waiters: [],
      }
      this.handles.set(value.id, handle)
      if (stream) {
        settled = true
        resolve({ streaming: true })
      } else {
        request.end(body)
      }
    })
  }

  private responseHead(response: IncomingMessage): { status: number; headers: Array<[string, string]> } {
    return { status: response.statusCode ?? 502, headers: cleanHeaders(headerPairs(response.headers)) }
  }

  private settleResponseWaiters(handle: HttpHandle): void {
    for (const waiter of handle.waiters.splice(0)) waiter()
  }

  private failResponse(handle: HttpHandle, error: Error): void {
    if (handle.responseError === undefined) handle.responseError = error
    for (const waiter of handle.waiters.splice(0)) waiter(handle.responseError)
  }

  private waitForResponse(handle: HttpHandle, timeoutMs: number): Promise<{ status: number; headers: Array<[string, string]> }> {
    if (handle.response !== undefined) return Promise.resolve(this.responseHead(handle.response))
    if (handle.responseError !== undefined) return Promise.reject(handle.responseError)
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>
      const waiter = (error?: Error): void => {
        clearTimeout(timer)
        if (error !== undefined) { reject(error); return }
        if (handle.response !== undefined) resolve(this.responseHead(handle.response))
        else reject(new Error('closed'))
      }
      handle.waiters.push(waiter)
      timer = setTimeout(() => {
        const index = handle.waiters.indexOf(waiter)
        if (index >= 0) handle.waiters.splice(index, 1)
        reject(new Error('timeout'))
      }, timeoutMs)
    })
  }

  private openWs(value: Extract<LoopbackRequest, { op: 'ws.open' }>, onUnauthorized?: () => void): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const scheme = this.protocol === 'https:' ? 'wss' : 'ws'
      const socket = new WebSocket(`${scheme}://${authorityOf(this.host, value.port)}${value.path}`, value.protocols, {
        headers: Object.fromEntries(cleanHeaders(value.headers)), followRedirects: false,
        handshakeTimeout: 15_000, maxPayload: this.maxWsPayload, perMessageDeflate: false,
        ...(this.protocol === 'https:' ? { rejectUnauthorized: this.rejectUnauthorized } : {}),
      })
      const handle: WsHandle = {
        framed: this.remoteWeb && value.framed === true, sending: false, sentBytes: 0, cursor: 0, paused: false,
        kind: 'ws', port: value.port, socket, messages: [], bytes: 0, reading: false, closed: false, touched: Date.now(),
      }
      this.handles.set(value.id, handle)
      if (onUnauthorized) socket.once('unexpected-response', (_request, response) => {
        if (response.statusCode === 401) onUnauthorized()
        response.destroy()
        socket.terminate()
        reject(new Error('upgrade rejected'))
      })
      socket.once('open', () => resolve({ protocol: socket.protocol }))
      socket.on('message', (data, binary) => {
        if (handle.closed) return
        const buffer = data as Buffer
        const message = { data: buffer, binary, cost: Math.ceil(buffer.length / 3) * 4 }
        const count = handle.messages.length - handle.cursor
        if (handle.bytes + message.cost > this.maxWsQueueBytes || count >= this.maxWsQueueMessages ||
          (this.remoteWeb && queuedWebBytes + message.cost > WEB_QUEUE_LIMIT)) {
          this.close(value.id, handle)
          return
        }
        if (this.remoteWeb) queuedWebBytes += message.cost
        handle.messages.push(message)
        handle.bytes += message.cost
        if (this.remoteWeb && (handle.bytes >= this.maxWsQueueBytes / 4 || count >= this.maxWsQueueMessages / 2)) {
          handle.paused = true
          socket.pause()
        }
        handle.wake?.()
      })
      socket.on('close', () => { handle.closed = true; handle.wake?.(); reject(new Error('closed')) })
      socket.on('error', () => { handle.closed = true; handle.wake?.(); reject(new Error('upstream')) })
    })
  }
}
