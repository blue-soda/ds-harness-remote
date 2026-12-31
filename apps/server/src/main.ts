import { dirname, join, resolve } from 'node:path'
import { createRemoteServer } from './server.js'

/** Read an optional positive-integer environment variable, rejecting nonsense loudly. */
function optionalPositiveInteger(name: string): number | undefined {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return undefined
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`)
  return value
}
const port = Number(process.env.DSH_SERVER_PORT ?? '8080')
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid DSH_SERVER_PORT.')
const dataFile = resolve(process.env.DSH_SERVER_DATA_FILE ?? 'data/state.json')
const logFile = process.env.DSH_SERVER_LOG_FILE?.trim()
const logMaxBytes = optionalPositiveInteger('DSH_SERVER_LOG_MAX_BYTES')
const logMaxFiles = optionalPositiveInteger('DSH_SERVER_LOG_FILES')
// Heartbeat cadence and the silence it tolerates. The Gateway rejects a pair whose grace period does
// not span at least two intervals, so a mistake here fails the boot instead of dropping every peer.
const heartbeatIntervalMs = optionalPositiveInteger('DSH_SERVER_HEARTBEAT_INTERVAL_MS')
const peerTimeoutMs = optionalPositiveInteger('DSH_SERVER_PEER_TIMEOUT_MS')
const app = createRemoteServer({
  account: process.env.DSH_SERVER_ACCOUNT ?? '',
  password: process.env.DSH_SERVER_PASSWORD ?? '',
  publicUrl: process.env.DSH_SERVER_PUBLIC_URL ?? `http://localhost:${port}`,
  dataFile,
  // Lifecycle log beside the state file unless the operator points it elsewhere. Rotation caps
  // the size, so diagnostics cannot grow without bound.
  log: {
    file: logFile === undefined || logFile === '' ? join(dirname(dataFile), 'logs', 'server.log') : resolve(logFile),
    ...(logMaxBytes === undefined ? {} : { maxBytes: logMaxBytes }),
    ...(logMaxFiles === undefined ? {} : { maxFiles: logMaxFiles }),
  },
  heartbeat: {
    ...(heartbeatIntervalMs === undefined ? {} : { intervalMs: heartbeatIntervalMs }),
    ...(peerTimeoutMs === undefined ? {} : { peerTimeoutMs }),
  },
  // The Server has no human web login. Accounts are entered through a Host
  // that is authorized with the DeepSeek account DSH itself is using, and a
  // browser enters through that Host's long-lived workspace link.
  passwordLoginDisabled: true,
  // DeepSeek account login is opt-in: it mounts an endpoint and calls the
  // account platform, so it stays off until an operator asks for it.
  ...(process.env.DSH_SERVER_DEEPSEEK_LOGIN === 'on'
    ? {
      deepseek: {
        ...(process.env.DSH_SERVER_DEEPSEEK_PLATFORM?.trim() ? { platformOrigin: process.env.DSH_SERVER_DEEPSEEK_PLATFORM.trim() } : {}),
        // A first-time grant creates its account only when explicitly allowed.
        createsAccounts: process.env.DSH_SERVER_DEEPSEEK_CREATES_ACCOUNTS === 'true',
      },
    }
    : {}),
})
app.server.listen(port, process.env.DSH_SERVER_HOST ?? '127.0.0.1', () => console.info(`Remote Server listening on port ${port}`))
app.server.on('error', () => { console.error('Remote Server could not listen. Check address and port.'); process.exitCode = 1; app.gateway.close() })
let stopping = false
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  if (stopping) return
  stopping = true
  void app.close().then(() => { process.exitCode = 0 }, () => { process.exitCode = 1 })
})
