import { REMOTE_WEB_PART_BYTES, REMOTE_WEB_WS_BYTES, type LoopbackRequest, type RemoteWebPart } from '@dsh-remote/protocol'
import type { WebSocket } from 'ws'

let pendingBytes = 0
const PROCESS_LIMIT = 128 * 1024 * 1024

/** Bound the unsent raw bytes, encode just one RPC at a time, and preserve
 * ordering across fragments and adjacent text/binary messages. */
export function forwardBrowserMessages(
  socket: WebSocket,
  id: string,
  framed: boolean,
  call: (payload: LoopbackRequest) => Promise<unknown>,
  fail: (error: unknown) => void,
): () => void {
  const queue: Array<{ data: Buffer; binary: boolean; cost: number }> = []
  let bytes = 0
  let stopped = false
  let sending = false
  function stop(): void {
    if (stopped) return
    stopped = true
    pendingBytes -= bytes
    bytes = 0
    queue.length = 0
    socket.off('message', enqueue)
    // A socket paused for backpressure must be resumed even when the sender
    // is stopping; otherwise its close handshake cannot be read promptly.
    if (socket.isPaused) socket.resume()
  }
  async function drain(): Promise<void> {
    while (!stopped && queue.length) {
      const messages: RemoteWebPart[] = []
      let remaining = REMOTE_WEB_PART_BYTES
      let consumed = 0
      while (consumed < queue.length && messages.length < 256) {
        const item = queue[consumed]!
        if (framed && messages.length && item.data.length > remaining) break
        const size = framed ? Math.min(item.data.length, remaining) : item.data.length
        const more = size < item.data.length
        messages.push({ data: item.data.toString('base64', 0, size), binary: item.binary, ...(more ? { more: true } : {}) })
        // Every message has its own Base64 padding. Charge whole triples.
        remaining -= Math.ceil(size / 3) * 3
        if (more) { item.data = item.data.subarray(size); break }
        bytes -= item.cost
        pendingBytes -= item.cost
        consumed++
        if (!framed || !remaining) break
      }
      queue.splice(0, consumed)
      if (socket.isPaused && bytes < REMOTE_WEB_PART_BYTES && queue.length < 256) socket.resume()
      await call(framed ? { op: 'ws.sendBatch', id, messages } : { op: 'ws.send', id, ...messages[0]! })
    }
    sending = false
  }
  function enqueue(data: Buffer, binary: boolean): void {
    if (stopped) return
    if (bytes + data.length > 2 * REMOTE_WEB_WS_BYTES || pendingBytes + data.length > PROCESS_LIMIT || queue.length >= 8192) {
      stop()
      fail(new Error('Remote Web send queue full'))
      return
    }
    queue.push({ data, binary, cost: data.length })
    bytes += data.length
    pendingBytes += data.length
    if (bytes >= 2 * REMOTE_WEB_PART_BYTES || queue.length >= 1024) socket.pause()
    if (sending) return
    sending = true
    setImmediate(() => { void drain().catch(error => { stop(); fail(error) }) })
  }
  socket.on('message', enqueue)
  return stop
}
