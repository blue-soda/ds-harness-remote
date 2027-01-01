import type { Duplex } from 'node:stream'

/** One account cookie can open several Hosts. Track its sockets before the
 * asynchronous upgrade so rotation also cancels a pending handshake. */
export class WebSessionSockets {
  private readonly groups = new Map<string, Set<Duplex>>()

  track(digest: string, expires: number, socket: Duplex): void {
    const group = this.groups.get(digest) ?? new Set<Duplex>()
    group.add(socket)
    this.groups.set(digest, group)
    let timer: NodeJS.Timeout
    const expire = (): void => {
      const delay = expires - Date.now()
      if (delay <= 0) { socket.destroy(); return }
      // A 30-day session exceeds Node's maximum timer delay.
      timer = setTimeout(expire, Math.min(delay, 0x7fffffff)).unref()
    }
    socket.once('close', () => {
      clearTimeout(timer)
      group.delete(socket)
      if (!group.size && this.groups.get(digest) === group) this.groups.delete(digest)
    })
    expire()
  }

  revoke(digest: string): void {
    const group = this.groups.get(digest)
    this.groups.delete(digest)
    if (group) for (const socket of group) socket.destroy()
  }
}
