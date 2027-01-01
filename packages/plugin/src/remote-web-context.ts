import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

// Only the in-process Web tunnel sets this marker. It grants no admission:
// DSH authenticates the cookie and owns the lifetime of the admitted peer.
export const tunnelHeader = 'x-dsh-remote-web'
export const tunnelMarker = randomUUID()
const requestScope = new AsyncLocalStorage<boolean>()
const tunnelPeers = new WeakSet<object>()

export function isTunnelRequest(peer?: unknown): boolean {
  return requestScope.getStore() === true ||
    (typeof peer === 'object' && peer !== null && tunnelPeers.has(peer))
}

export function installTunnelContext(ctx: {
  on(event: 'webserver/request', handler: (req: IncomingMessage, res: unknown, next: () => Promise<void>) => Promise<void>): unknown
  on(event: 'webserver/upgrade', handler: (req: IncomingMessage, socket: unknown, head: unknown, peer: object | undefined, next: () => Promise<void>) => Promise<void>): unknown
}): void {
  function marked(req: IncomingMessage): boolean {
    if (req.headers[tunnelHeader] !== tunnelMarker) return false
    delete req.headers[tunnelHeader]
    return true
  }
  ctx.on('webserver/request', (req, _res, next) => requestScope.run(marked(req), next))
  ctx.on('webserver/upgrade', (req, _socket, _head, peer, next) => {
    if (marked(req) && peer) tunnelPeers.add(peer)
    return next()
  })
}
