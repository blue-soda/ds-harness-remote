import { EventEmitter } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, expect, it, vi } from 'vitest'
import { RemoteClientCore } from '@dsh-remote/client-core'
import { AdaptiveTransport } from '@dsh-remote/webrtc'
import { RemoteWebBff, type RemoteWebBffOptions } from '../src/remote-web-bff.js'

vi.mock('@dsh-remote/webrtc', async importOriginal => ({
  ...await importOriginal<typeof import('@dsh-remote/webrtc')>(),
  loadWeriftFactory: async () => ({}),
}))

function fixture() {
  vi.spyOn(RemoteClientCore.prototype, 'connect').mockResolvedValue()
  return new RemoteWebBff({
    gateway: { isOnline: () => true },
    store: {
      get: () => ({ descriptor: { deviceId: 'host', name: 'Host' } }),
      registerManaged: () => ({ accessToken: 'test' }),
    },
    identities: { forHost: () => ({ deviceId: 'browser' }) },
    serverWebSocketUrl: () => 'ws://127.0.0.1:0',
    webRtc: { iceServers: [] },
  } as unknown as RemoteWebBffOptions)
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('forces Relay only for immediate recovery and retries adaptive negotiation on a fresh link', async () => {
  const bff = fixture()
  try {
    for (const forced of [false, true, false]) {
      const bridge = bff['bridge']('account', 'host')
      const core = await bridge['ensureCore']()
      expect(bridge['transport']!['options'].forceRelay).toBe(forced)
      await bridge['reset'](core)
    }
  } finally {
    bff.close()
  }
})

it('bounds stalled stats and reclaims only completely idle bridges', async () => {
  vi.useFakeTimers()
  const bff = fixture()
  const details = vi.spyOn(AdaptiveTransport.prototype, 'connectionDetails').mockImplementation(() => new Promise(() => {}))
  try {
    const bridge = bff['bridge']('account', 'host')
    const expire = () => bff.closeHost('account', 'host')
    const release = bridge.retain(expire)
    await bridge['ensureCore']()
    const snapshot = bff.linkStatus('account', 'host')
    await vi.advanceTimersByTimeAsync(2000)
    expect((await snapshot).host.name).toBe('Host')
    await bff.linkStatus('account', 'host')
    expect(details).toHaveBeenCalledTimes(1)
    bridge.retain(expire)()
    await vi.advanceTimersByTimeAsync(60000)
    expect(bff['bridge']('account', 'host')).toBe(bridge)
    release()
    await vi.advanceTimersByTimeAsync(30000)
    bridge.retain(expire)()
    await vi.advanceTimersByTimeAsync(30000)
    expect(bff['bridge']('account', 'host')).toBe(bridge)
    await vi.advanceTimersByTimeAsync(30000)
    expect(bff['bridge']('account', 'host')).not.toBe(bridge)
  } finally {
    bff.close()
  }
})

it('handles document 401 before HTML injection and closes the upstream handle', async () => {
  const bff = fixture()
  try {
    const bridge = bff['bridge']('account', 'host')
    vi.spyOn(bridge, 'port').mockResolvedValue(3000)
    const call = vi.spyOn(bridge, 'call').mockResolvedValue({ status: 401, headers: [['content-type', 'text/html']] })
    const close = vi.spyOn(bridge, 'closeHandle')
    const request = { method: 'GET', headers: { accept: 'text/html' }, rawHeaders: [] } as unknown as IncomingMessage
    const response = Object.assign(new EventEmitter(), { writeHead: vi.fn(), end: vi.fn() })
    await bff.handleHttp(request, response as unknown as ServerResponse, 'account', 'host', '/', '')
    expect(response.writeHead).toHaveBeenCalledWith(401, expect.anything())
    expect(response.end.mock.calls[0]![0]).not.toContain('dsh-remote-link-status')
    expect(call).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
  } finally {
    bff.close()
  }
})
