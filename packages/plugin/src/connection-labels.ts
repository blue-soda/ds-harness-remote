import type { RemoteBrowserLinkStatus } from '@dsh-remote/protocol'

const routes = {
  LAN: ['remoteNetworkLan', 'connectionRouteLan', 'connectionRouteLanDetail'],
  P2P: ['remoteNetworkP2p', 'connectionRouteP2p', 'connectionRouteP2pDetail'],
  TURN: ['remoteNetworkTurn', 'connectionRouteTurn', 'connectionRouteTurnDetail'],
  Relay: ['remoteNetworkRelay', 'connectionRouteRelay', 'connectionRouteRelayDetail'],
} as const

/** Both headers must suppress stale routes while a link is recovering. */
export function connectionLabelKeys(mode: string, state: RemoteBrowserLinkStatus['state']) {
  if (state === 'connected' && Object.hasOwn(routes, mode)) return routes[mode as keyof typeof routes]
  const label = state === 'connecting' || state === 'reconnecting' ? state : 'remoteNetworkOffline'
  return [label, label, 'notProvided'] as const
}
