import { expect, it } from 'vitest'
import { connectionLabelKeys } from '../src/connection-labels.js'

it('uses the same route and accessible labels for both workspace headers', () => {
  for (const state of ['connecting', 'reconnecting'] as const) {
    expect(connectionLabelKeys('Disconnected', state)).toEqual([state, state, 'notProvided'])
    expect(connectionLabelKeys('LAN', state)).toEqual([state, state, 'notProvided'])
  }
  expect(connectionLabelKeys('Disconnected', 'offline')[1]).toBe('remoteNetworkOffline')
  expect(connectionLabelKeys('unknown', 'connected')[1]).toBe('remoteNetworkOffline')
  for (const [mode, key] of Object.entries({ LAN: 'Lan', P2P: 'P2p', TURN: 'Turn', Relay: 'Relay' })) {
    expect(connectionLabelKeys(mode, 'connected')).toEqual([
      'remoteNetwork' + key, 'connectionRoute' + key, 'connectionRoute' + key + 'Detail',
    ])
  }
})
