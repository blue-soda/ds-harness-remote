import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import { randomUUID } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { describe, expect, it, vi } from 'vitest'
import { loopbackRequestSchema, REMOTE_WEB_PART_BYTES, MAX_SECURE_MESSAGE_BYTES, REMOTE_WEB_WS_BYTES, type LoopbackWsRead } from '@dsh-remote/protocol'
import { LoopbackHost } from '../../../packages/plugin/src/loopback-host.js'
import { forwardBrowserMessages } from '../src/remote-web-sender.js'
import { WebSessionSockets } from '../src/web-session-sockets.js'

describe('browser workspace tunnel', () => {
  it('batches adjacent frames and round trips large text and binary without splitting WS messages', async () => {
    const upstream = new WebSocketServer({ host: '127.0.0.1', port: 0 })
    await once(upstream, 'listening')
    const port = (upstream.address() as { port: number }).port
    upstream.on('connection', socket => socket.on('message', (data, binary) => socket.send(data, { binary })))
    const host = new LoopbackHost(() => [port], undefined, {
      remoteWeb: true, maxWsPayload: REMOTE_WEB_WS_BYTES, maxWsQueueBytes: 64 * 1024 * 1024,
    })
    const id = randomUUID()
    const browser = new WebSocket('ws://127.0.0.1:' + port)
    await once(browser, 'open')
    const sent: number[] = []
    let failure: unknown
    const stop = forwardBrowserMessages(browser, id, true, async payload => {
      if (payload.op !== 'ws.sendBatch') throw new Error('batch expected')
      sent.push(payload.messages.length)
      expect(JSON.stringify(payload).length).toBeLessThan(MAX_SECURE_MESSAGE_BYTES)
      return host.call(payload)
    }, error => { failure = error })
    try {
      await host.call({ op: 'ws.open', id, port, headers: [], path: '/', protocols: [], framed: true })
      const data = [Buffer.from('a'), Buffer.alloc(0), Buffer.from('x' + '中'.repeat(1100000)), Buffer.alloc(REMOTE_WEB_WS_BYTES, 255)]
      data.forEach((item, index) => browser.emit('message', item, index % 2 === 1))
      let index = 0
      let parts: Buffer[] = []
      while (index < data.length) {
        const read = await host.call({ op: 'ws.read', id }) as LoopbackWsRead
        expect(failure).toBeUndefined()
        expect(JSON.stringify(read).length).toBeLessThan(MAX_SECURE_MESSAGE_BYTES)
        for (const message of read.messages) {
          expect(message.binary).toBe(index % 2 === 1)
          parts.push(Buffer.from(message.data, 'base64'))
          if (!message.more) {
            expect(Buffer.concat(parts).equals(data[index++]!)).toBe(true)
            parts = []
          }
        }
      }
      expect(sent[0]).toBe(2)
      expect(parts).toHaveLength(0)
    } finally {
      stop()
      browser.terminate()
      host.closeAll()
      upstream.close()
    }
  }, 15000)

  it.each([false, true])('respects Base64 padding and negotiated framing (%s)', async framed => {
    const socket = new EventEmitter() as WebSocket
    const received: string[] = []
    const stop = forwardBrowserMessages(socket, randomUUID(), framed, async payload => {
      loopbackRequestSchema.parse(payload)
      received.push(payload.op)
    }, error => { throw error })
    socket.emit('message', Buffer.alloc(1), false)
    socket.emit('message', Buffer.alloc(REMOTE_WEB_PART_BYTES - 1), true)
    await new Promise(resolve => setImmediate(resolve))
    stop()
    expect(received).toEqual(framed ? ['ws.sendBatch', 'ws.sendBatch'] : ['ws.send', 'ws.send'])
  })

  it('resumes a paused browser socket when the sender stops', () => {
    const state = { paused: false, resumes: 0 }
    const socket = new EventEmitter() as unknown as WebSocket
    Object.defineProperty(socket, 'isPaused', { get: () => state.paused })
    socket.pause = () => { state.paused = true }
    socket.resume = () => { state.paused = false; state.resumes += 1 }
    const stop = forwardBrowserMessages(socket, randomUUID(), true, async () => {}, error => { throw error })
    socket.emit('message', Buffer.alloc(REMOTE_WEB_PART_BYTES), false)
    socket.emit('message', Buffer.alloc(REMOTE_WEB_PART_BYTES), false)
    expect(state.paused).toBe(true)
    stop()
    expect(state.paused).toBe(false)
    expect(state.resumes).toBe(1)
  })

  it('revokes sockets across Hosts by session and expires a 30-day cookie without timer overflow', () => {
    vi.useFakeTimers()
    try {
      const sessions = new WebSessionSockets()
      const day = 86400000
      const [a, b, c] = [new PassThrough(), new PassThrough(), new PassThrough()]
      sessions.track('same', Date.now() + day, a)
      sessions.track('same', Date.now() + day, b)
      sessions.track('different', Date.now() + day * 30, c)
      sessions.revoke('same')
      expect([a.destroyed, b.destroyed, c.destroyed]).toEqual([true, true, false])
      vi.advanceTimersByTime(day * 29)
      expect(c.destroyed).toBe(false)
      vi.advanceTimersByTime(day)
      expect(c.destroyed).toBe(true)
    } finally { vi.useRealTimers() }
  })
})
