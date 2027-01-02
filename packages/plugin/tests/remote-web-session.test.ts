import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { expect, it } from 'vitest'
import { DshWebRemote } from '../src/remote-web-host.js'

it('shares session renewal across assets, bounds retries and never replays writes', async () => {
  let exchanges = 0
  let accepted = 1
  const methods: string[] = []
  const server = createServer((req, res) => {
    if (req.url === '/?token=test') {
      res.writeHead(303, { 'set-cookie': 'sid=' + ++exchanges }).end()
      return
    }
    methods.push(req.method!)
    res.writeHead(req.headers.cookie === 'sid=' + accepted ? 200 : 401, { 'set-cookie': 'private=1' }).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as { port: number }
  const host = new DshWebRemote({
    webServer: () => ({ host: '127.0.0.1', port }),
    webApp: () => undefined,
    entryUrls: (_, base) => [{ url: base + '?token=test' }],
  })
  async function request(method: string, stream = false) {
    const id = randomUUID()
    try {
      let head = await host.call({ op: 'http.open', id, port, method, headers: [], path: '/', ...(stream ? { stream: true } : {}) })
      if (stream) {
        await host.call({ op: 'http.end', id })
        head = await host.call({ op: 'http.head', id })
      }
      expect(JSON.stringify(head)).not.toContain('private')
      return (head as { status: number }).status
    } finally {
      await host.call({ op: 'close', id })
    }
  }
  try {
    expect(await Promise.all([request('GET'), request('HEAD')])).toEqual([200, 200])
    expect(exchanges).toBe(1)
    accepted = 2
    expect(await Promise.all([request('GET'), request('HEAD')])).toEqual([200, 200])
    expect(exchanges).toBe(2)
    accepted = 3
    expect(await request('POST')).toBe(401)
    expect(await request('GET')).toBe(200)
    accepted = 4
    expect(await request('PUT', true)).toBe(401)
    expect(await request('GET')).toBe(200)
    expect(methods.filter(m => m === 'POST' || m === 'PUT')).toEqual(['POST', 'PUT'])
    accepted = 5
    await expect(host.call({
      op: 'ws.open', id: randomUUID(), port, headers: [], path: '/', protocols: [],
    })).rejects.toMatchObject({ code: 'LOOPBACK_UNAVAILABLE' })
    const afterUpgrade = methods.length
    expect(await request('GET')).toBe(200)
    expect(methods.length - afterUpgrade).toBe(1)
    accepted = -1
    const before = methods.length
    expect(await request('GET')).toBe(401)
    expect(methods.length - before).toBe(2)
  } finally {
    host.closeAll()
    server.close()
  }
})
