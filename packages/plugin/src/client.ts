import {
  REMOTE_FILE_SAVE_AS_MAX_BYTES,
  createRemoteFileContentProvider,
  remoteFileSaveAsMaxBytes,
  shouldAllowRemoteFileSaveAs,
  shouldUseRemoteFileViewer,
  type RemoteFileContentProvider,
} from './remote-file-content-provider.js'
import { CONTROL_RPC_PREFIX, STATUS_STREAM_PATH } from './control-route.js'
import { createStatusFeed, type StatusFeed } from './status-stream.js'
import { DEFAULT_REMOTE_SERVER_URL } from './defaults.js'
import { authorizationStillNeeded } from './panel-authorization.js'
import type { RemoteBrowserLinkStatus } from '@dsh-remote/protocol'

declare global {
  interface Window {
    __ModuleLoader__: {
      load(input: { id: string; factory: (require: (id: string) => unknown) => unknown }): void
    }
    __DS_HARNESS_REMOTE_CLIENT_ACTIVE__?: boolean
  }
}

declare const DSH_REMOTE_CLIENT_MODULE_ID: string | undefined

const clientModuleId = typeof DSH_REMOTE_CLIENT_MODULE_ID === 'string'
  ? DSH_REMOTE_CLIENT_MODULE_ID
  : '@blue-soda/dsh-remote'
const pendingWorkspaceSelectionKey = 'dsh-remote:pending-workspace-selection'
const deepSeekWorkspaceIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAACVBMVEUAAADy8vXx8fUsA3vyAAAAAXRSTlMAQObYZgAAAOxJREFUWMPtlsEOwyAMQxP+/6OnTZMGxHGcot3wDYgfhkJbs6urprzveGtu9d1NgEdto8w93GuA7zPS2RFg7ynsCOAokbtAmLr2YaeKgJ6fxpT8jCAC0qSqPyNoO5DXdvyouj4ClFAdYaDxK09uiBDCIYBf6CxLesnR0uF2pG+JmhCqrUb0AOvjjoQaYDTCEAAgMg5grhAeAQIB+/M15IcKlnUIp4CkTCd0AKb4zVsRSJVGYEVzT0agK107IMGMEurvromEpaX4wzk/IKw378kq4LafED6Oowxfk7AP2q8W16EdM3p29Eyvrv6vF0WIBfBziKyCAAAAAElFTkSuQmCC'
const gptWorkspaceIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAAAclBMVEX////v7+++wMf////s7O3k5OTExcrX2Ny6vMTv8PPW19yXmqRqboJmaHd3eoaqrLPs7fGMjpfb3eKlpq1eYXOxs7pWWWd+gY5HSVdRVGVub3k+QU74+Pg4OkcvMT1ISlUoKjUiIy4fICueoKkaGyUSFB21Bp+qAAAAAXRSTlMAQObYZgAABChJREFUWMPtl916qjoQhlsdEwIECEgMYCBxx/u/xT1DrFUL1LO1DtY8LSLJvPnmB4gfH//sr7TPDfvdebf/xXZbkE/4zZ0MVhGHd9zJDsv+7F3//Z69tT5wljAu3tXw+TIlzXKJlhflYmJ+5uF5WpWhb54X+C/zZCmT2wJA4dJZwus0UYjIGqWyMhVbEp4yKNRRqlv0opW5PJLJ4rFJXvP4JKDRMqturBZjkMVJFYjR6iHQDQDI4+k2k51wZbWrqwp4mR/1CVYATyko9TFGxBUqL5IvMbXSWt0T8bkGgFLqgqZBI/Uxbx5UAxLaNcCNLBpttM7wbCc1pmJOpWAsDtey68UaQMyrFgb9uxLPjqg3+nGluyKN0XUdWw0BJ0NvTFFqgzpr9J+Dh4w0Ga1qkqBNswagxdRgFPAbgHRQG5jumGWyMxrTIaRRa4AzFs0YrNMXgI4MJWnsKYFhGNMnIh/mBOPsV8CZBFjN9w8ArowxnZzDr5IcvxTaKpxJCVsoI3SWysz1UM4AqQdzlCgho1IKrK+x1mKFzisANtgEU8E7GwHDgOqxe4w9tnM166wbaA2xBMBLrTWcAGYGdCiYVUJUrMCF+7l6gklrW1RwPi8ByjuActANqhKzVWoYrFGcCFzbDgNaBrTWpncFQMcI2DfWoAiDqRCiHcYM/ZdCEKkZqfR8spj4F0CiJjv2gHL6URNoCQDaYacL6O1oFDO2eQDUFP7AKdCRdC4CRDZaNifbjA41l/uYb/SZMAFNTBGzY7sG4J2jTsJgToOzIzXF3HZqBpSOAGduXbkGEKV1OqVGqRJpRxtvwbSw5IqAiUJItwBCOT9R32FCGo3nCkAN3t0UTBRC6zDONcBeOee9pr4T+ASbnDOdc5OmtREwEEB5w8Wqgt4bOV5c7Lt9iiK8zdP/IsBbutUGX4gNwEVCqd3FUt/xYnRWt7BvPBYQjwjAGXa3ASguHVAZ/WXKlA3eZDX1wRegFsr7E2wAlB9xFbx/7MV70kFT8aqNgLL3F8nFBmA3hrn/IJHjKJOK2oj1WI4Z4FzwN/81AOhgYD6v2xbIvaZIurLC9AfvB1WLTYAoXejF1xeBL5cpBIyEbmxkZymIXwDQh1BAfOrhI1lfwtgz8tozF5T4ttf3+32AyxC6klwAgw/YVTHpoK82xYt3wLP/Bw4AAI4D7/01TLKXBj9NEz2wEuGiKpoy68S/FwCLMQAZ3gXhihaCa25vQo6RyToOz9PE6wYjJgGi1YnqZX8qMIK+TDlnargGzSv4NvFjlwXf/nfLLMrAB4O/Xl3BH0d+RIASFgDA8IYMIXgr2+cBsbDdPSwAAHjSZFmb3txETCKIxc0uWwI8rxsLJcTiVndNwyMgKljbbNN2/zcEAja2+4RgIDYN2Bu/WtAOaEodnu2dnzz/7I/Y/w/LaEcX/MdfAAAAAElFTkSuQmCC'

interface ControlResult<T = unknown> {
  ok: boolean
  value?: T
  error?: {
    message?: string
    /**
     * The plugin's own code for the refusal.
     *
     * The envelope's `message` is prose written for a log, not for a user, and it is not localised. The code
     * is what lets the panel choose the sentence - and the next action - the user can actually act on.
     */
    details?: { remoteCode?: string; retryable?: boolean }
  }
}

interface FileViewerClientServiceLike {
  registerContentProvider(provider: RemoteFileContentProvider): () => void
}

type RemoteTransportPreference = 'lan' | 'p2p' | 'turn' | 'relay'

interface RemoteStatus {
  mode: 'local' | 'remote'
  backend?: 'harness' | 'codex'
  target?: { deviceId: string; name: string }
  workspaceSelection?: RemoteWorkspaceSelection
  available: boolean
  controlUnavailable?: boolean
  deviceName?: string
  serverUrl?: string
  connected?: boolean
  /**
   * Set when a remote session dropped and the runtime fell back to local.
   *
   * The mode reads 'local' afterwards, so a control gated on `mode === 'remote'`
   * disappears exactly when the user is stuck in the remote view and needs it.
   */
  fellBackToLocal?: boolean
  connectedTargetDeviceId?: string
  /** Recovery in progress: `restore` from the last run, `fast` keeps the session, `fallback` returns to local. */
  reconnecting?: {
    targetDeviceId: string
    targetName?: string
    phase: 'restore' | 'fast' | 'fallback'
    /**
     * Which session is being put back.
     *
     * The header has to name the recovering session, not the live carrier: a Codex recovery falls back to the
     * local shell, and reading the kind off `backend` then said "remote DSH, reconnecting" for a Codex session.
     */
    kind?: 'harness' | 'codex'
  }
  transport?: 'LAN' | 'P2P' | 'TURN' | 'Relay' | 'Disconnected'
  preferredTransports?: RemoteTransportPreference[]
  connectionProgress?: {
    targetDeviceId: string
    phase: 'checking-host' | 'authorizing-peer' | 'probing' | 'connected'
    activeTransports?: RemoteTransportPreference[]
  }
  remoteFeatures?: { commandList: boolean; fileViewer: boolean; terminal?: boolean; codex?: boolean }
  network?: RemoteNetworkDetails
  /** This device, so the panel can tell when its own host connection shows up online. */
  deviceId?: string
  hostAuthorizationAvailable: boolean
  /** True while the plugin is exchanging DSH's credential for this device's Server credentials. */
  authorizing?: boolean
  /** Whether DSH holds a DeepSeek session, independent of Remote authorization. */
  hasDeepSeekSession?: boolean
  host?: {
    deviceId?: string
    configured: boolean
    online: boolean
    reconnecting: boolean
    lastActiveAt?: number
    error?: string
    account?: string
    authorized: boolean
    accountRequired: boolean
    /** Set when the user paused remote availability while staying signed in. */
    paused?: boolean
    connectedClients?: Array<{
      deviceId: string
      name: string
      platform?: string
      mode?: 'LAN' | 'P2P' | 'TURN' | 'Relay'
    }>
  }
}

interface RemoteNetworkDetails {
  connectionId?: string
  connectedAt?: number
  controlChannelUrl: string
  controlChannelState: 'connecting' | 'open' | 'closing' | 'closed'
  preferredTransports: RemoteTransportPreference[]
  local: { deviceId: string; name: string; platform: string }
  remote: { deviceId: string; name: string; platform: string }
  webRtc?: {
    mode?: 'LAN' | 'P2P' | 'TURN'
    connectionState: string
    iceConnectionState: string
    dataChannelState?: string
    localCandidateType?: string
    remoteCandidateType?: string
    localAddress?: string
    remoteAddress?: string
    protocol?: string
    relayProtocol?: string
    currentRoundTripTimeMs?: number
    availableOutgoingBitrate?: number
    bytesSent?: number
    bytesReceived?: number
  }
}

interface RemoteDevice {
  deviceId: string
  name: string
  platform: string
  online: boolean
  /** False when the Server says this device refuses control, so the row can say so before anyone clicks it. */
  hostControl?: boolean
  clientVersion?: string
  harnessVersion?: string
}

/**
 * The Host whose own DSH Web UI this browser is currently displaying.
 *
 * The Server stamps the proxied document with these meta tags. Without them
 * this is an ordinary DSH page and the Remote panel keeps its Host picker.
 */
interface RemoteBrowserContext {
  hostId: string
  hostName: string
  /** Server-owned JSON endpoint for the Server-to-Host link status. */
  linkStatusUrl?: string
}

function remoteBrowserContext(): RemoteBrowserContext | undefined {
  if (typeof document === 'undefined') return undefined
  const read = (name: string): string => document
    .querySelector(`meta[name="${name}"]`)
    ?.getAttribute('content')
    ?.trim() ?? ''
  const hostId = read('dsh-remote-host-id')
  const hostName = read('dsh-remote-host-name')
  const linkStatusUrl = read('dsh-remote-link-status')
  return hostId === '' || hostName === ''
    ? undefined
    : { hostId, hostName, ...(linkStatusUrl === '' ? {} : { linkStatusUrl }) }
}

function offlineBrowserLinkStatus(context: RemoteBrowserContext): RemoteBrowserLinkStatus {
  return {
    state: 'offline',
    mode: 'Disconnected',
    preferredTransports: [],
    host: { deviceId: context.hostId, name: context.hostName },
  }
}

function isRemoteBrowserLinkStatus(value: unknown): value is RemoteBrowserLinkStatus {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  if (record.state !== 'connecting' && record.state !== 'connected'
    && record.state !== 'reconnecting' && record.state !== 'offline') return false
  if (record.mode !== 'LAN' && record.mode !== 'P2P' && record.mode !== 'TURN'
    && record.mode !== 'Relay' && record.mode !== 'Disconnected') return false
  if (!Array.isArray(record.preferredTransports)) return false
  const host = record.host
  return typeof host === 'object' && host !== null
    && typeof (host as { deviceId?: unknown }).deviceId === 'string'
    && typeof (host as { name?: unknown }).name === 'string'
}

function createBrowserLinkFeed(
  url: string,
  context: RemoteBrowserContext,
): StatusFeed<RemoteBrowserLinkStatus> {
  return createStatusFeed<RemoteBrowserLinkStatus>({
    url: '',
    stream: false,
    visibility: document,
    pollIntervalMs: 4_000,
    readStatus: async () => {
      try {
        const response = await fetch(url, {
          headers: { accept: 'application/json' },
          credentials: 'same-origin',
          cache: 'no-store',
        })
        if (!response.ok) return offlineBrowserLinkStatus(context)
        const payload: unknown = await response.json()
        return isRemoteBrowserLinkStatus(payload) ? payload : offlineBrowserLinkStatus(context)
      } catch {
        return offlineBrowserLinkStatus(context)
      }
    },
  })
}

interface RemoteDirectoryEntry {
  name: string
  path: string
  hidden: boolean
}

interface RemoteDirectoryListing {
  path: string
  home: string
  crumbs: RemoteDirectoryEntry[]
  entries: RemoteDirectoryEntry[]
  truncated: boolean
}

interface RemoteWorkspaceView {
  workspaceId: string
  path: string
  title: string
}

/** Long-lived browser workspace entry for the account the Host is authorized for. */
interface RemoteWebLinkView {
  url: string
  qrDataUrl: string
}

/** What `remote.features.probe` answers: the connected Host's own capability set. */
interface RemoteFeatureProbe {
  connected: boolean
  targetDeviceId?: string
  features?: { commandList: boolean; fileViewer: boolean; terminal?: boolean; codex?: boolean }
  /** Set when the probe itself failed, which means the link - not the feature - is the problem. */
  error?: string
}

interface CodexWorkspaceView extends RemoteWorkspaceView {
  sessionCount: number
}

interface RemoteWorkspaceSelection {
  targetDeviceId: string
  workspaceId: string
  backend?: 'harness' | 'codex'
  sessionId?: string
}

function storedWorkspaceSelection(): RemoteWorkspaceSelection | undefined {
  const raw = window.sessionStorage.getItem(pendingWorkspaceSelectionKey)
  if (raw === null) return undefined
  try {
    const value = JSON.parse(raw) as Partial<RemoteWorkspaceSelection>
    if (typeof value.targetDeviceId !== 'string' || typeof value.workspaceId !== 'string') throw new Error('invalid')
    if (value.backend !== undefined && value.backend !== 'harness' && value.backend !== 'codex') throw new Error('invalid')
    if (value.sessionId !== undefined && typeof value.sessionId !== 'string') throw new Error('invalid')
    return value as RemoteWorkspaceSelection
  } catch {
    window.sessionStorage.removeItem(pendingWorkspaceSelectionKey)
    return undefined
  }
}

interface WorkspacesClientServiceLike {
  list: {
    getSnapshot(): {
      items: ReadonlyArray<{ workspaceId: string }>
      baselinesReady?: boolean
      phase?: string
    }
    subscribe(listener: () => void): () => void
  }
}

/**
 * Workspace navigation lives on the core UI service, not on the workspaces
 * store: connecting a workspace resolves or creates its Session and is owned by
 * `uiWorkspace`, while `workspaces` only exposes the durable list.
 */
interface UiWorkspaceClientServiceLike {
  connectWorkspace(workspaceId: string): Promise<string>
  /** Select a Session in the Workspace UI; the navigation API that exists in every DSH build. */
  openSession?(sessionId: string): void
}

interface SessionsClientServiceLike {
  list: {
    getSnapshot(): { ids: ReadonlyArray<string>; phase: string }
    subscribe(listener: () => void): () => void
  }
  /** Some DSH builds do not expose Session open through this service; uiWorkspace owns it. */
  open?(sessionId: string): void
  /** Refresh the Host-authoritative Session list. */
  refresh(): Promise<void>
}

function workspacesReady(snapshot: ReturnType<WorkspacesClientServiceLike['list']['getSnapshot']>): boolean {
  return snapshot.baselinesReady === true || snapshot.phase === 'ready'
}

interface PluginSettings {
  enabled?: boolean
  role?: 'host' | 'client' | 'both'
  serverUrl?: string
  terminal?: { enabled?: boolean }
  hostControl?: { enabled?: boolean }
  loopback?: { ports?: number[] }
  forceRelay?: boolean
  logLevel?: 'debug' | 'info' | 'warn' | 'error'
  reconnect?: boolean | {
    enabled?: boolean
    initialDelayMs?: number
    maxDelayMs?: number
    jitter?: number
  }
  codex?: {
    enabled?: boolean
    binary?: string
  }
  acp?: { enabled?: boolean; backends?: Array<{ id: string; enabled?: boolean; command?: string; args?: string[]; cwd?: string }> }
}

interface PluginSettingsView {
  config: PluginSettings
  deviceName: string
  writable: boolean
  applies: 'live' | 'restart'
  association?: PluginAssociation
  associations?: Partial<Record<'host' | 'client', PluginAssociation>>
  acpAvailability?: Record<string, boolean>
  /** The Codex binary the Host found for itself, when the command stays default. */
  discoveredCodexBinary?: string
  /** The Codex domain's own status, so the panel can grey the switch out and explain why it cannot run. */
  codexStatus?: { enabled?: boolean; available: boolean; state?: string; error?: string }
}

interface PluginAssociation {
  method: 'account' | 'deepseek' | 'host_registration_code' | 'owned_device'
  account?: string
}

const localeNamespace = 'ds-harness-remote'

const en = {
  terminalRemote: 'Remote terminal',
  terminalRemoteHint: 'Allow trusted Remote devices to run an interactive shell as this Host user. On by default; independent of Agent approvals. Toggling saves and applies immediately.',
  terminalRemoteUnavailable: 'Remote terminal is unavailable. Enable Remote terminal in the Host Remote settings; the switch applies immediately.',
  previewPorts: 'Remote preview ports',
  previewPortsHint: 'Allow specific Host ports (1024–65535), separated by commas. Empty disables preview. HTTP, WebSocket and hot reload are supported.',
  developmentSave: 'Save access settings',
  developmentSaved: 'Remote preview ports saved. Changes apply immediately.',
  terminalSaved: 'Remote terminal setting saved. Applies immediately.',
  previewOpen: 'Preview service',
  previewPort: 'Host port',
  previewLocalOnly: 'Preview requires Desktop or a browser connected to Harness on this computer.',

  pluginTitle: 'DeepSeek Remote',
  pluginDescription: 'Connect once. Available anytime.',
  expandSettings: 'Show settings: {name}',
  collapseSettings: 'Hide settings: {name}',
  unsaved: 'Unsaved',
  associated: 'Authorized',
  authorizationComplete: 'Authorization complete',
  loadingSettings: 'Loading DeepSeek Remote settings…',
  mode: 'Mode',
  pluginMode: 'Plugin mode',
  host: 'Host',
  client: 'Client',
  authorization: 'Authorization',
  account: 'Account',
  hostRegistrationCode: 'One-time device authorization code',
  ownedDeviceAuthorization: 'Owned device',
  authorizedOn: '{role} is authorized on {serverUrl}.',
  readOnly: 'This DSH profile does not provide writable user settings.',
  discard: 'Discard',
  save: 'Save',
  saving: 'Saving…',
  signOut: 'Sign out',
  signingOut: 'Signing out…',
  hostName: 'Host name',
  deviceId: 'Device ID',
  serverUrl: 'Server URL',
  serverUrlHint: 'HTTPS origin used for account authorization and encrypted relay.',
  serverSaved: 'Server address saved. Restart DSH to apply it.',
  codexRemote: 'Codex Remote',
  codexSettings: 'Codex Settings',
  codexStatusLine: 'Current state: {state}',
  codexControlAllow: 'Allow other users to control Codex on this device',
  codexSaved: 'Codex Remote setting saved. Restart DSH to apply it.',
  codexBinaryLabel: 'Codex command or path',
  codexBinaryMissing: 'No Codex found automatically. Install the Codex desktop app, or enter the path to a Codex CLI that supports "codex app-server".',
  codexBinaryConfirm: 'Confirm',
  codexBinaryAuto: 'Use auto-discovery',
  codexBinaryPlaceholder: 'Path to a Codex CLI that supports "codex app-server"',
  codexBinaryPinned: 'Set by hand. Clear the field and confirm to discover it automatically again.',
  codexUnavailableAccount: 'Codex cannot reach your account from this network (region not supported, or the sign-in expired). It returns as soon as the account can be refreshed.',
  codexUnavailableSignIn: 'Codex is not signed in on this host. Sign in with the Codex app, then restart DSH.',
  codexUnavailableBinary: 'The Codex CLI could not be started here. Install the Codex desktop app, or set the command or full path in the field below.',
  codexUnavailableGeneric: 'Codex is unavailable on this host ({code}).',
  codexDisabled: 'Codex is switched off on this device, so nobody can use it remotely.',
  codexStarting: 'Starting the Codex connection...',
  codexUnavailableNoCode: 'Codex is unavailable on this host.',
  codexRecheck: 'Re-check',
  codexRemoteOff: 'Codex is switched off on that device.',
  codexRemoteNotProvided: 'That device does not provide Codex.',
  codexRemoteUnavailable: 'Codex is currently unavailable on that device.',
  authorizeFromRemote: 'Sign in from the Remote entry in the sidebar, then return here to manage this device.',
  authorizationMethod: 'Authorization method',
  accountPassword: 'Account password',
  registrationCode: 'Device authorization code',
  registrationCodeHint: 'Generate it after signing in on the Server website. Use it once to connect this device.',
  accountHint: 'The account must belong to the selected Server.',
  password: 'Password',
  passwordHint: 'Used only for this HTTPS authorization request and never saved.',
  modeSavedNeedsAuthorization: 'Mode saved. Authorize {role} before connecting. Existing registrations were kept.',
  modeSavedReused: 'Mode saved. Existing registration reused. Restart Harness to apply.',
  modeSavedOwnedRole: 'Mode saved. This owned device was authorized automatically. Restart Harness to apply.',
  enterRegistrationCode: 'Enter the device authorization code.',
  enterAccountPassword: 'Enter the Server account and password.',
  associationSaved: 'Associated. Restart Harness to apply.',
  signedOut: 'Signed out. Restart Harness to disconnect this mode.',
  signedOutDeepseek: 'Signed out, and your DSH DeepSeek account was signed out too.',
  remoteRequestFailed: 'Remote mode request failed.',
  remoteControlUnavailable: 'Remote plugin control is still starting. Restart DSH if it stays unavailable.',
  switchTarget: 'Switch Local / Remote Harness target',
  harnessTarget: 'Harness target',
  close: 'Close',
  refreshRemote: 'Refresh remote hosts',
  refreshRemoteShort: 'Refresh',
  local: 'Local',
  remoteTarget: 'Remote · {name}',
  thisMachineLocal: 'This machine (Local)',
  currentDevice: 'Current device',
  noRemoteHosts: 'No authorized remote Host for this account.',
  online: 'Online',
  offline: 'Offline',
  connectionControlDisabled: 'That device is not accepting control. Turn on "Allow control" on it.',
  connectionHostOffline: 'The selected Host is offline.',
  hostRefusesControl: 'Not accepting control',
  thisMachineHost: 'This machine as Remote Host',
  connected: 'Connected',
  connectedAs: 'Connected as {account}',
  connection: 'Connection',
  checkingConnection: 'Checking connection…',
  connecting: 'Connecting',
  reconnecting: 'Reconnecting',
  lastActive: 'Last active: {time}',
  neverConnected: 'No successful connection yet.',
  reconnect: 'Reconnect',
  reconnectingAction: 'Reconnecting…',
  reconnectStarted: 'Reconnect requested.',
  connectionAuthorizationExpired: 'Authorization expired. Sign in again to authorize this device.',
  connectionReplaced: 'Another instance is using this Host identity. Standing by: retrying every five minutes, and taking over as soon as it leaves.',
  connectionCredentialsBusy: 'Credential refresh is locked. Stop other instances. After a crash, stop all instances before removing server-credentials.json.refresh-lock and authorizing again.',
  connectionDeviceRevoked: 'This device was removed on the Server. Sign in again to add it back.',
  connectionOwnershipRequired: 'The Server no longer recognizes this Host as an owned device.',
  connectionRateLimited: 'The Server is receiving too many requests. Automatic retry will continue.',
  connectionVersionMismatch: 'The Plugin and Server protocol versions are incompatible.',
  connectionInvalidResponse: 'The Server returned an invalid control message.',
  connectionReachability: 'Cannot reach the Server. Check the network and Server address.',
  connectionUnexpected: 'The connection stopped unexpectedly. Automatic retry will continue.',
  hostSignInHint: 'Sign in to authorize this Host on the selected Server.',
  checkingHost: 'Checking Host registration…',
  hostUnavailable: 'Host unavailable: {error}',
  serverAccountEmail: 'Server account email',
  serverAccountPassword: 'Server account password',
  signInRegisterHost: 'Sign in and register Host',
  signingIn: 'Signing in…',
  useRegistrationCode: 'Use connection code',
  registering: 'Registering…',
  remoteEntry: 'Remote',
  remoteTitle: 'Open a remote workspace',
  remoteDescription: 'Choose one of your Hosts, then select a working directory. The Harness interface stays on this device.',
  remoteWebTitle: 'Browser workspace',
  remoteWebRefresh: 'Retry',
  remoteWebLoading: 'Creating link…',
  remoteWebQrAlt: 'QR code for the browser workspace',
  remoteWebCopy: 'Copy link',
  remoteWebCopied: 'Copied',
  remoteWebOpen: 'Open in browser',
  remoteWebInstallHint: 'Open it on your phone, then install it as an app.',
  remoteWebRotate: 'Regenerate',
  remoteWebRotateConfirm: 'Old links stop working.',
  remoteWebCopyFailed: 'Could not copy the link.',
  browserLinkServer: 'Remote Server link',
  browserLinkServerDetail: 'The browser reaches the Remote Server over HTTPS.',
  browserLinkShortEncrypted: 'Server ↔ Host encrypted',
  browserLinkEncrypted: 'The browser reaches the Remote Server over HTTPS; the Server-to-Host leg keeps application data end-to-end encrypted.',
  browserBridgeControl: 'Server ↔ Host control',
  browserWorkspaceConnected: 'Connected to {name} Host',
  chooseHost: 'Host',
  chooseDirectory: 'Working directory',
  selectHostHint: 'Select an online Host to browse its directories.',
  emptyDirectory: 'This directory has no visible subdirectories.',
  openWorkspace: 'Open workspace',
  openingWorkspace: 'Opening…',
  loadingDirectory: 'Loading directories…',
  remoteProgressCheckingHost: 'Checking Host',
  remoteProgressCheckingHostDetail: 'Finding the selected device and checking whether it is online.',
  remoteProgressAuthorizingPeer: 'Verifying authorization',
  remoteProgressAuthorizingPeerDetail: 'Confirming account membership and pinned Host identity.',
  remoteProgressOpeningChannel: 'Opening encrypted channel',
  remoteProgressOpeningChannelDetail: 'Trying LAN, P2P, TURN, then Relay if needed.',
  remoteProgressProbeLan: 'Probing LAN',
  remoteProgressProbeLanDetail: 'Checking whether the Host is reachable on the local network.',
  remoteProgressProbeP2p: 'Probing P2P',
  remoteProgressProbeP2pDetail: 'Checking direct internet candidates between this device and the Host.',
  remoteProgressProbeTurn: 'Probing TURN',
  remoteProgressProbeTurnDetail: 'Checking the TURN relay path for restricted networks.',
  remoteProgressProbeRelay: 'Preparing Relay',
  remoteProgressProbeRelayDetail: 'Preparing the encrypted Server Relay fallback if direct paths do not open.',
  remoteProgressTryingPrefix: 'Trying ',
  remoteProgressUsingPrefix: 'Using ',
  remoteProgressLoadingWorkspaces: 'Loading workspaces',
  remoteProgressLoadingWorkspacesDetail: 'Reading the remote Harness workspace list through the tunnel.',
  remoteProgressSwitchingWorkspace: 'Switching interface',
  remoteProgressSwitchingWorkspaceDetail: 'Handing the remote workspace to the local Harness UI.',
  remoteProgressReady: 'Ready',
  remoteProgressReadyDetail: 'The remote Host is connected and encrypted.',
  backToHosts: 'Choose another Host',
  currentDirectory: 'Selected directory',
  directoryTruncated: 'Only part of this directory could be shown.',
  pluginVersion: 'Plugin {version}',
  harnessVersion: 'Harness {version}',
  existingWorkspaces: 'Existing workspaces',
  remotePathPlaceholder: '/home/user/project',
  remotePathHint: 'Enter an absolute directory path on the selected Host.',
  noRemoteWorkspaces: 'No remote workspaces yet. Use + to add one.',
  activeRemote: '{name}',
  exitRemote: 'Exit',
  stopReconnecting: 'Stop reconnecting',
  addRemoteWorkspace: 'Add remote workspace',
  addCodexWorkspace: 'Add Codex workspace',
  noCodexWorkspaces: 'No Codex workspaces yet.',
  cancelAddWorkspace: 'Cancel',
  confirmAddWorkspace: 'Add and open',
  showAllWorkspaces: 'Show all DSH workspaces',
  showAllCodexWorkspaces: 'Show all Codex workspaces',
  remoteModeDsh: 'Remote DSH · ',
  remoteModeCodex: 'Remote Codex · ',
  remoteNetworkP2p: 'P2P',
  remoteNetworkTurn: 'TURN',
  remoteNetworkRelay: 'Relay',
  remoteNetworkLan: 'LAN',
  remoteNetworkOffline: 'Disconnected',
  remoteLinkEncrypted: 'End-to-end encrypted',
  connectionRouteTitle: 'Connection route',
  connectionRouteFrom: 'From',
  connectionRouteVia: 'Via',
  connectionRouteTo: 'To',
  connectionRouteCurrentDevice: 'This device',
  connectionRouteLan: 'Local network',
  connectionRouteP2p: 'Direct internet path',
  connectionRouteTurn: 'TURN relay service',
  connectionRouteRelay: 'Remote Server',
  connectionRouteHost: 'Work computer running Harness',
  connectionRouteLanDetail: 'Direct transfer over the local network',
  connectionRouteP2pDetail: 'Direct transfer over the internet',
  connectionRouteTurnDetail: 'Encrypted transfer through the TURN service',
  connectionRouteRelayDetail: 'Encrypted transfer through the Remote Server',
  connectionRouteEncrypted: 'Application data remains end-to-end encrypted along this route.',
  connectionDetailsConnection: 'Connection',
  connectionDetailsWebRtc: 'Network details · WebRTC / ICE',
  connectionId: 'Connection ID',
  connectedAt: 'Established',
  preferredTransports: 'Attempt order',
  controlChannel: 'Control channel',
  controlAddress: 'Control address',
  controlStateConnecting: 'Connecting',
  controlStateOpen: 'Connected',
  controlStateClosing: 'Closing',
  controlStateClosed: 'Closed',
  peerState: 'Peer connection',
  dataChannel: 'DataChannel',
  localCandidate: 'Local candidate',
  remoteCandidate: 'Remote candidate',
  localAddress: 'Local address',
  remoteAddress: 'Remote address',
  networkProtocol: 'Network protocol',
  relayProtocol: 'TURN protocol',
  roundTripTime: 'Round-trip time',
  availableBitrate: 'Available outgoing bitrate',
  bytesSent: 'WebRTC bytes sent',
  bytesReceived: 'WebRTC bytes received',
  notProvided: 'Not provided',
  candidateHost: 'Local address · host',
  candidateSrflx: 'Public address · srflx',
  candidatePrflx: 'Peer address · prflx',
  candidateRelay: 'TURN address · relay',
  openLocalWorkspaces: 'Open local workspaces',
  clientSignInHint: 'Sign in to this Server to list your remote Hosts.',
  deepseekSignIn: 'Sign in with DeepSeek account',
  deepseekSignInRequesting: 'Requesting the DeepSeek sign-in page…',
  deepseekSignInWaiting: 'Finish signing in to DeepSeek in the browser.',
  deepseekSignInOpen: 'Open the sign-in page',
  deepseekSignInTimeout: 'DeepSeek sign-in was not completed. Try again.',
  deepseekAuthorizeUnavailable: 'DeepSeek did not return a sign-in page. Try again.',
  changeServerUrl: 'Change address',
  startSignIn: 'Start sign-in',
  allowControlCurrentDevice: 'Allow control of this device',
  allowControlDevice: 'Allow control of device',
  connectedClientCount: '{count} connected',
  checkAcp: 'Check ACP',
  checkingAcp: 'Checking ACP…',
  acpAvailable: 'ACP available',
  acpUnavailable: 'ACP unavailable',
  acpHint: 'Connect compatible coding agents through the Agent Client Protocol.',
  acpCheckPassed: 'Check passed',
  acpCheckFailed: 'Check failed',
  addAcp: 'Add ACP',
  acpName: 'Service name',
  acpCommand: 'Command',
  acpArguments: 'Arguments',
  removeAcp: 'Remove',
  currentConnectedDevices: 'Currently connected devices',
  noConnectedClients: 'No devices are currently connected to this Host.',
  unknownDevice: 'Unknown device',
  exitRemoteAccount: 'Sign out',
  revokeThisDevice: 'Remove this device',
  revokeDeviceImpact: 'Removes this device from the account. Signing in again brings it back with the same device id.',
  cancel: 'Cancel',
  signOutImpact: 'Signing out disconnects this plugin and also signs DSH out of your DeepSeek account.',
  wechatLogin: 'WeChat QR',
  githubLogin: 'GitHub QR',
  zhihuLogin: 'Zhihu QR',
  scanWithWeChat: 'Scan to continue with WeChat',
  scanWithGitHub: 'Scan to continue with GitHub',
  scanWithZhihu: 'Scan to continue with Zhihu',
  openInBrowser: 'Continue in browser',
  scanLoginHint: 'Authorize on your phone. This window will continue automatically.',
  currentServiceAddress: 'Current service address:',
  accountPasswordLogin: 'Password',
  qrLoginExpired: 'This QR code expired. Refresh it to continue.',
  refreshQrCode: 'Refresh QR code',
  codexVirtualWorkspace: 'Codex virtual workspace',
  codexVirtualSessions: 'Sessions',
} as const

const zh: Record<keyof typeof en, string> = {
  terminalRemote: '远程终端',
  terminalRemoteHint: '允许受信任的 Remote 设备以此 Host 用户身份运行交互式 Shell。默认开启，独立于 Agent 审批；切换后立即保存并生效。',
  terminalRemoteUnavailable: '远程终端不可用。请在 Host 的 Remote 设置中开启「远程终端」，开关会立即生效。',
  previewPorts: '远程预览端口',
  previewPortsHint: '填写允许访问的 Host 端口（1024–65535），以逗号分隔。留空禁用预览；支持 HTTP、WebSocket 和热更新。',
  developmentSave: '保存访问设置',
  developmentSaved: '远程预览端口已保存，立即生效。',
  terminalSaved: '远程终端设置已保存，立即生效。',
  previewOpen: '预览服务',
  previewPort: 'Host 端口',
  previewLocalOnly: '预览需要 Desktop，或连接到本机 Harness 的浏览器。',

  pluginTitle: 'DeepSeek 远程连接',
  pluginDescription: '一次连接，随时可用。',
  expandSettings: '展开设置：{name}',
  collapseSettings: '收起设置：{name}',
  unsaved: '未保存',
  associated: '已授权',
  authorizationComplete: '已完成授权',
  loadingSettings: '正在加载 DeepSeek 远程连接设置…',
  mode: '模式',
  pluginMode: '插件模式',
  host: '主机',
  client: 'Client',
  authorization: '授权',
  account: '账号',
  hostRegistrationCode: '一次性设备授权码',
  ownedDeviceAuthorization: '自有设备',
  authorizedOn: '{role}已经在 {serverUrl} 完成授权。',
  readOnly: '此 DSH profile 不提供可写的用户设置。',
  discard: '放弃修改',
  save: '保存',
  saving: '保存中…',
  signOut: '退出授权',
  signingOut: '正在退出…',
  hostName: '主机名称',
  deviceId: '设备 ID',
  serverUrl: 'Server 地址',
  serverUrlHint: '用于账号授权和加密中继的 HTTPS 地址。',
  serverSaved: 'Server 地址已保存，重启 DSH 后生效。',
  codexRemote: 'Codex Remote',
  codexSettings: 'Codex设置',
  codexStatusLine: '当前状态：{state}',
  codexControlAllow: '允许其他用户控制本设备Codex',
  codexSaved: 'Codex Remote 设置已保存，重启 DSH 后生效。',
  codexBinaryLabel: 'Codex 命令或路径',
  codexBinaryMissing: '未自动发现 Codex。请安装 Codex 桌面应用，或填写支持 "codex app-server" 的 Codex CLI 路径。',
  codexBinaryConfirm: '确认',
  codexBinaryAuto: '恢复自动发现',
  codexBinaryPlaceholder: '支持 "codex app-server" 的 Codex CLI 路径',
  codexBinaryPinned: '当前为手动指定；清空后确认即可恢复自动发现。',
  codexUnavailableAccount: 'Codex 无法从当前网络访问你的账号（区域不受支持，或登录已过期）。账号恢复可达后 Codex 即回来。',
  codexUnavailableSignIn: '这台 Host 上的 Codex 尚未登录。请先用 Codex 应用登录，然后重启 DSH。',
  codexUnavailableBinary: '这里的 Codex CLI 无法启动。请安装 Codex 桌面应用，或在下方填写可用的命令或完整路径。',
  codexUnavailableGeneric: '这台 Host 上的 Codex 当前不可用（{code}）。',
  codexDisabled: '本设备的 Codex 已关闭，其他用户无法远程使用。',
  codexStarting: '正在启动 Codex 连接…',
  codexUnavailableNoCode: '这台 Host 上的 Codex 当前不可用。',
  codexRecheck: '重新检查',
  codexRemoteOff: '该设备的 Codex 已关闭。',
  codexRemoteNotProvided: '该设备不提供 Codex。',
  codexRemoteUnavailable: '该设备的 Codex 当前不可用。',
  authorizeFromRemote: '请从侧栏 Remote 入口登录，登录后可在这里管理当前设备。',
  authorizationMethod: '授权方式',
  accountPassword: '账号密码',
  registrationCode: '设备授权码',
  registrationCodeHint: '登录 Server 网页后生成，用一次即可连接这台设备。',
  accountHint: '账号必须属于所选 Server。',
  password: '密码',
  passwordHint: '仅用于本次 HTTPS 授权请求，不会保存。',
  modeSavedNeedsAuthorization: '模式已保存。连接前请先授权 {role}；已有注册信息已保留。',
  modeSavedReused: '模式已保存并复用已有注册信息。重启 Harness 后生效。',
  modeSavedOwnedRole: '模式已保存，并已自动授权此自有设备。重启 Harness 后生效。',
  enterRegistrationCode: '请输入设备授权码。',
  enterAccountPassword: '请输入 Server 账号和密码。',
  associationSaved: '关联成功。重启 Harness 后生效。',
  signedOut: '已退出授权。重启 Harness 后将断开此模式。',
  signedOutDeepseek: '已退出授权，DSH 的 DeepSeek 账号也已一并退出登录。',
  remoteRequestFailed: '远程模式请求失败。',
  remoteControlUnavailable: 'Remote 插件控制通道仍在启动；如果一直不可用，请重启 DSH。',
  switchTarget: '切换本地或远程 Harness',
  harnessTarget: 'Harness 目标',
  close: '关闭',
  refreshRemote: '刷新远程主机',
  refreshRemoteShort: '刷新',
  local: '本地',
  remoteTarget: '远程 · {name}',
  thisMachineLocal: '此设备（本地）',
  currentDevice: '当前设备',
  noRemoteHosts: '此账号没有已授权的远程 Host。',
  online: '在线',
  offline: '离线',
  connectionControlDisabled: '该设备当前不接受控制，请在它上面打开「允许控制」。',
  connectionHostOffline: '所选 Host 当前离线。',
  hostRefusesControl: '不接受控制',
  thisMachineHost: '将此设备作为远程 Host',
  connected: '已连接',
  connectedAs: '已使用 {account} 连接',
  connection: '连接状态',
  checkingConnection: '正在检查连接…',
  connecting: '正在连接',
  reconnecting: '正在重连',
  lastActive: '最后活跃：{time}',
  neverConnected: '尚未成功连接过。',
  reconnect: '手动重连',
  reconnectingAction: '正在重连…',
  reconnectStarted: '已发起重连。',
  connectionAuthorizationExpired: '授权已失效，请重新登录以重新授权此设备。',
  connectionReplaced: '另一实例正在使用此 Host 身份。本机已进入待命：每 5 分钟重试一次，对方退出后会自动接管。',
  connectionCredentialsBusy: '凭据刷新被锁定，请停止其他实例。若此前异常退出，请停止所有实例后移除 server-credentials.json.refresh-lock 并重新授权。',
  connectionDeviceRevoked: '此设备已在 Server 上被移除，请重新登录以重新添加。',
  connectionOwnershipRequired: 'Server 已不再将此 Host 识别为当前账号的设备。',
  connectionRateLimited: 'Server 请求过多，插件将继续自动重试。',
  connectionVersionMismatch: 'Plugin 与 Server 的协议版本不兼容。',
  connectionInvalidResponse: 'Server 返回了无效的控制消息。',
  connectionReachability: '无法连接 Server，请检查网络和 Server 地址。',
  connectionUnexpected: '连接意外中断，插件将继续自动重试。',
  hostSignInHint: '登录后在所选 Server 上授权此 Host。',
  checkingHost: '正在检查 Host 注册状态…',
  hostUnavailable: 'Host 不可用：{error}',
  serverAccountEmail: 'Server 账号邮箱',
  serverAccountPassword: 'Server 账号密码',
  signInRegisterHost: '登录并注册 Host',
  signingIn: '正在登录…',
  useRegistrationCode: '使用连接码',
  registering: '正在注册…',
  remoteEntry: 'Remote',
  remoteTitle: '打开远端工作区',
  remoteDescription: '选择想要连接主机和工作目录。',
  remoteWebTitle: '浏览器工作区',
  remoteWebRefresh: '重试',
  remoteWebLoading: '正在生成链接…',
  remoteWebQrAlt: '浏览器工作区二维码',
  remoteWebCopy: '复制链接',
  remoteWebCopied: '已复制',
  remoteWebOpen: '在浏览器中打开',
  remoteWebInstallHint: '在手机上打开后可安装为应用。',
  remoteWebRotate: '重新生成',
  remoteWebRotateConfirm: '旧链接将失效。',
  remoteWebCopyFailed: '复制链接失败。',
  browserLinkServer: 'Remote Server 连接',
  browserLinkServerDetail: '浏览器通过 HTTPS 连接 Remote Server。',
  browserLinkShortEncrypted: 'Server ↔ Host 加密',
  browserLinkEncrypted: '浏览器通过 HTTPS 连接 Remote Server；Server 到 Host 的线路保持业务数据端到端加密。',
  browserBridgeControl: 'Server ↔ Host 控制通道',
  browserWorkspaceConnected: '已连接 {name} Host',
  chooseHost: '主机',
  chooseDirectory: '工作目录',
  selectHostHint: '选择一台在线主机以浏览其目录。',
  emptyDirectory: '这个目录下没有可见的子目录。',
  openWorkspace: '打开工作区',
  openingWorkspace: '正在打开…',
  loadingDirectory: '正在加载目录…',
  remoteProgressCheckingHost: '正在检查 Host',
  remoteProgressCheckingHostDetail: '正在查找所选设备并确认是否在线。',
  remoteProgressAuthorizingPeer: '正在验证授权',
  remoteProgressAuthorizingPeerDetail: '正在确认账号成员关系和已固定的 Host 身份。',
  remoteProgressOpeningChannel: '正在建立加密通道',
  remoteProgressOpeningChannelDetail: '依次尝试局域网、P2P、TURN，必要时回落到 Relay。',
  remoteProgressProbeLan: '正在探测局域网',
  remoteProgressProbeLanDetail: '检查当前设备是否能通过本地网络直连 Host。',
  remoteProgressProbeP2p: '正在探测 P2P',
  remoteProgressProbeP2pDetail: '检查当前设备和 Host 之间的互联网直连候选路径。',
  remoteProgressProbeTurn: '正在探测 TURN',
  remoteProgressProbeTurnDetail: '检查受限网络下可用的 TURN 中继路径。',
  remoteProgressProbeRelay: '正在准备 Relay',
  remoteProgressProbeRelayDetail: '如果直连路径未打开，将回落到加密的 Server Relay。',
  remoteProgressTryingPrefix: '正在尝试 ',
  remoteProgressUsingPrefix: '已连接 ',
  remoteProgressLoadingWorkspaces: '正在加载工作区',
  remoteProgressLoadingWorkspacesDetail: '通过隧道读取远端 Harness 工作区列表。',
  remoteProgressSwitchingWorkspace: '正在切换界面',
  remoteProgressSwitchingWorkspaceDetail: '正在把远端工作区交给本地 Harness UI。',
  remoteProgressReady: '已就绪',
  remoteProgressReadyDetail: '远端 Host 已连接，端到端加密已建立。',
  backToHosts: '选择其他主机',
  currentDirectory: '已选目录',
  directoryTruncated: '目录内容较多，目前只显示了一部分。',
  pluginVersion: '插件 {version}',
  harnessVersion: 'Harness {version}',
  existingWorkspaces: '已有工作区',
  remotePathPlaceholder: '/home/user/project',
  remotePathHint: '输入所选主机上的绝对目录路径。',
  noRemoteWorkspaces: '这台主机还没有工作区，点击 + 添加。',
  activeRemote: '{name}',
  exitRemote: '退出',
  stopReconnecting: '停止重连',
  addRemoteWorkspace: '添加远程工作区',
  addCodexWorkspace: '添加 Codex 工作区',
  noCodexWorkspaces: '还没有 Codex 工作区。',
  cancelAddWorkspace: '取消',
  confirmAddWorkspace: '确认并打开',
  showAllWorkspaces: '显示全部 DSH 工作区',
  showAllCodexWorkspaces: '显示全部 Codex 工作区',
  remoteModeDsh: '远程DSH · ',
  remoteModeCodex: '远程Codex · ',
  remoteNetworkP2p: 'P2P',
  remoteNetworkTurn: 'TURN',
  remoteNetworkRelay: '中继',
  remoteNetworkLan: '局域网',
  remoteNetworkOffline: '已断开',
  remoteLinkEncrypted: '端到端加密',
  connectionRouteTitle: '连接线路',
  connectionRouteFrom: '起点',
  connectionRouteVia: '经过',
  connectionRouteTo: '终点',
  connectionRouteCurrentDevice: '当前设备',
  connectionRouteLan: '同一局域网',
  connectionRouteP2p: '互联网直连',
  connectionRouteTurn: 'TURN 中继服务',
  connectionRouteRelay: 'Remote Server',
  connectionRouteHost: '运行 Harness 的工作电脑',
  connectionRouteLanDetail: '在本地网络中直接传输',
  connectionRouteP2pDetail: '通过互联网直接传输',
  connectionRouteTurnDetail: '通过 TURN 服务转发加密数据',
  connectionRouteRelayDetail: '通过 Remote Server 转发加密数据',
  connectionRouteEncrypted: '线路上的业务数据保持端到端加密。',
  connectionDetailsConnection: '连接',
  connectionDetailsWebRtc: '网络详情 · WebRTC / ICE',
  connectionId: '连接编号',
  connectedAt: '建立时间',
  preferredTransports: '尝试顺序',
  controlChannel: '控制通道',
  controlAddress: '控制地址',
  controlStateConnecting: '连接中',
  controlStateOpen: '已连接',
  controlStateClosing: '正在关闭',
  controlStateClosed: '已关闭',
  peerState: '连接状态',
  dataChannel: 'DataChannel',
  localCandidate: '本地候选',
  remoteCandidate: '远端候选',
  localAddress: '本地地址',
  remoteAddress: '远端地址',
  networkProtocol: '传输协议',
  relayProtocol: 'TURN 协议',
  roundTripTime: '往返时延',
  availableBitrate: '可用上行带宽',
  bytesSent: 'WebRTC 已发送',
  bytesReceived: 'WebRTC 已接收',
  notProvided: '未提供',
  candidateHost: '本地地址 · host',
  candidateSrflx: '公网地址 · srflx',
  candidatePrflx: '对端地址 · prflx',
  candidateRelay: 'TURN 地址 · relay',
  openLocalWorkspaces: '打开本地工作区',
  clientSignInHint: '登录 Server 后即可查看自己的远端主机。',
  deepseekSignIn: '使用 DeepSeek 账号登录',
  deepseekSignInRequesting: '正在获取 DeepSeek 登录页…',
  deepseekSignInWaiting: '请在浏览器中完成 DeepSeek 登录。',
  deepseekSignInOpen: '手动打开登录页',
  deepseekSignInTimeout: 'DeepSeek 登录未完成，请重试。',
  deepseekAuthorizeUnavailable: '未能获取 DeepSeek 登录页，请重试。',
  changeServerUrl: '修改地址',
  startSignIn: '开始登录',
  allowControlCurrentDevice: '允许控制当前设备',
  allowControlDevice: '允许控制设备',
  connectedClientCount: '{count} 台已连接',
  checkAcp: '检测 ACP',
  checkingAcp: '正在检测 ACP…',
  acpAvailable: 'ACP 可用',
  acpUnavailable: 'ACP 不可用',
  acpHint: '通过 Agent Client Protocol 连接兼容的编码 Agent。',
  acpCheckPassed: '检测通过',
  acpCheckFailed: '检测失败',
  addAcp: '添加 ACP',
  acpName: '服务名称',
  acpCommand: '启动命令',
  acpArguments: '命令参数',
  removeAcp: '移除',
  currentConnectedDevices: '当前连接的设备',
  noConnectedClients: '目前没有设备连接到这台主机。',
  unknownDevice: '未知设备',
  exitRemoteAccount: '退出账号',
  revokeThisDevice: '注销本设备',
  revokeDeviceImpact: '将从账号中移除本设备；重新登录会以同一个设备 ID 回来。',
  cancel: '取消',
  signOutImpact: '退出后会断开本插件的连接，并且会一并退出 DSH 的 DeepSeek 账号登录。',
  wechatLogin: '微信扫码',
  githubLogin: 'GitHub 扫码',
  zhihuLogin: '知乎扫码',
  scanWithWeChat: '使用微信扫码登录',
  scanWithGitHub: '使用 GitHub 扫码登录',
  scanWithZhihu: '使用知乎扫码登录',
  openInBrowser: '在浏览器中继续',
  scanLoginHint: '请在手机上完成授权，此窗口会自动继续。',
  currentServiceAddress: '当前服务地址：',
  accountPasswordLogin: '账号密码',
  qrLoginExpired: '二维码已过期，请刷新后重试。',
  refreshQrCode: '刷新二维码',
  codexVirtualWorkspace: 'Codex 工作区',
  codexVirtualSessions: 'Sessions',
}

/** Which explanation the panel shows for a Codex status error code. */
function codexUnavailableKey(code: string | undefined): LocaleKey {
  if (code === 'CODEX_ACCOUNT_UNREACHABLE') return 'codexUnavailableAccount'
  if (code === 'CODEX_AUTH_REQUIRED') return 'codexUnavailableSignIn'
  if (code === 'CODEX_BINARY_UNAVAILABLE' || code === 'CODEX_START_TIMEOUT') return 'codexUnavailableBinary'
  return 'codexUnavailableGeneric'
}

type LocaleKey = keyof typeof en
type Translate = (key: LocaleKey, params?: Record<string, string | number>) => string
interface LocalizedMessage {
  key: LocaleKey
  params?: Record<string, string | number>
}

interface RemoteConnectionProgress {
  label: LocaleKey
  detail: LocaleKey
  percent: number
  transports?: RemoteTransportPreference[]
  activeTransports?: RemoteTransportPreference[]
  routeVerb?: 'trying' | 'using'
}

const defaultPreferredTransports: readonly RemoteTransportPreference[] = ['lan', 'p2p', 'turn', 'relay']
const controlRouteBackoffStepsMs = [1_000, 2_000, 5_000, 10_000, 30_000] as const

class ControlRouteUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ControlRouteUnavailableError'
  }
}

function controlRouteUnavailableStatus(): RemoteStatus {
  return {
    mode: 'local',
    available: false,
    controlUnavailable: true,
    connected: false,
    transport: 'Disconnected',
    remoteFeatures: { commandList: false, fileViewer: false, terminal: false, codex: false },
    hostAuthorizationAvailable: false,
  }
}

function normalizedPreferredTransports(value: readonly RemoteTransportPreference[] | undefined): RemoteTransportPreference[] {
  return value === undefined || value.length === 0 ? [...defaultPreferredTransports] : [...value]
}

function formatLocalTime(value: number): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString()
}

function formatByteSize(value: number): string {
  if (value < 1024) return `${value.toLocaleString()} B`
  const units = ['KiB', 'MiB', 'GiB']
  let amount = value
  let unit = 'B'
  for (const nextUnit of units) {
    amount /= 1024
    unit = nextUnit
    if (amount < 1024) break
  }
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${unit}`
}

function formatBitrate(value: number): string {
  const units = ['bit/s', 'Kbit/s', 'Mbit/s', 'Gbit/s']
  let amount = value
  let unitIndex = 0
  while (amount >= 1000 && unitIndex < units.length - 1) {
    amount /= 1000
    unitIndex += 1
  }
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[unitIndex]}`
}

function shortDeviceId(value: string): string {
  return value.length <= 14 ? value : `${value.slice(0, 8)}…${value.slice(-4)}`
}

function transportLabel(value: RemoteTransportPreference, t: Translate): string {
  if (value === 'lan') return t('remoteNetworkLan')
  if (value === 'p2p') return t('remoteNetworkP2p')
  if (value === 'turn') return t('remoteNetworkTurn')
  return t('remoteNetworkRelay')
}

function transportDiagnosticLabel(value: RemoteTransportPreference): string {
  if (value === 'lan') return 'LAN'
  if (value === 'p2p') return 'P2P'
  if (value === 'turn') return 'TURN'
  return 'Relay'
}

function transportProgressCopy(value: RemoteTransportPreference): { label: LocaleKey; detail: LocaleKey } {
  if (value === 'lan') return { label: 'remoteProgressProbeLan', detail: 'remoteProgressProbeLanDetail' }
  if (value === 'p2p') return { label: 'remoteProgressProbeP2p', detail: 'remoteProgressProbeP2pDetail' }
  if (value === 'turn') return { label: 'remoteProgressProbeTurn', detail: 'remoteProgressProbeTurnDetail' }
  return { label: 'remoteProgressProbeRelay', detail: 'remoteProgressProbeRelayDetail' }
}

function statusTransportPreference(status: RemoteStatus | undefined): RemoteTransportPreference | undefined {
  if (status?.transport === 'LAN') return 'lan'
  if (status?.transport === 'P2P') return 'p2p'
  if (status?.transport === 'TURN') return 'turn'
  if (status?.transport === 'Relay') return 'relay'
  return undefined
}

function connectedProgress(status: RemoteStatus | undefined): RemoteConnectionProgress | undefined {
  const activeTransport = statusTransportPreference(status)
  if (activeTransport === undefined) return undefined
  return {
    label: 'remoteProgressReady',
    detail: 'remoteProgressReadyDetail',
    percent: 100,
    transports: normalizedPreferredTransports(status?.preferredTransports),
    activeTransports: [activeTransport],
    routeVerb: 'using',
  }
}

function loadingProgressPercent(elapsedMs: number): number {
  if (elapsedMs >= 6_800) return 96
  if (elapsedMs >= 3_800) return 93
  if (elapsedMs >= 1_600) return 89
  return 84
}

function observedConnectionProgress(
  status: RemoteStatus,
  targetDeviceId: string,
  preferredTransports: readonly RemoteTransportPreference[] | undefined,
  connectedStep: Pick<RemoteConnectionProgress, 'label' | 'detail'>,
  connectedAt: number | undefined,
): RemoteConnectionProgress | undefined {
  const transports = normalizedPreferredTransports(status.preferredTransports ?? preferredTransports)
  const connection = status.connectionProgress
  if (connection?.targetDeviceId === targetDeviceId) {
    if (connection.phase === 'checking-host') {
      return { label: 'remoteProgressCheckingHost', detail: 'remoteProgressCheckingHostDetail', percent: 12 }
    }
    if (connection.phase === 'authorizing-peer') {
      return { label: 'remoteProgressAuthorizingPeer', detail: 'remoteProgressAuthorizingPeerDetail', percent: 30 }
    }
    const activeTransports = connection.activeTransports?.filter(transport => transports.includes(transport)) ?? []
    if (connection.phase === 'probing') {
      const activeIndex = Math.max(0, ...activeTransports.map(transport => transports.indexOf(transport)))
      const copy = activeTransports.length === 1
        ? transportProgressCopy(activeTransports[0]!)
        : { label: 'remoteProgressOpeningChannel' as const, detail: 'remoteProgressOpeningChannelDetail' as const }
      return {
        ...copy,
        percent: Math.min(76, 42 + activeIndex * 10),
        transports,
        activeTransports,
        routeVerb: 'trying',
      }
    }
    return {
      ...connectedStep,
      percent: loadingProgressPercent(connectedAt === undefined ? 0 : Date.now() - connectedAt),
      transports,
      activeTransports,
      routeVerb: 'using',
    }
  }
  if (status.connectedTargetDeviceId !== targetDeviceId) return undefined
  const activeTransport = statusTransportPreference(status)
  return {
    ...connectedStep,
    percent: loadingProgressPercent(connectedAt === undefined ? 0 : Date.now() - connectedAt),
    transports,
    ...(activeTransport === undefined ? {} : { activeTransports: [activeTransport], routeVerb: 'using' as const }),
  }
}

function connectionErrorMessage(code: string, t: Translate): string {
  if (code === 'ACCOUNT_AUTH_REQUIRED' || code === 'AUTH_INVALID' || code === 'TOKEN_EXPIRED') {
    return t('connectionAuthorizationExpired')
  }
  if (code === 'CONNECTION_REPLACED') return t('connectionReplaced')
  if (code === 'CONTROL_DISABLED') return t('connectionControlDisabled')
  if (code === 'HOST_OFFLINE') return t('connectionHostOffline')
  if (code === 'SERVER_CREDENTIALS_BUSY') return t('connectionCredentialsBusy')
  if (code === 'DEVICE_REVOKED') return t('connectionDeviceRevoked')
  if (code === 'DEVICE_OWNERSHIP_REQUIRED') return t('connectionOwnershipRequired')
  if (code === 'RATE_LIMITED') return t('connectionRateLimited')
  if (code === 'UNSUPPORTED_VERSION') return t('connectionVersionMismatch')
  if (code === 'INVALID_MESSAGE') return t('connectionInvalidResponse')
  if (code === 'CONNECTION_FAILED' || code === 'SERVER_NOT_CONFIGURED') return t('connectionReachability')
  return t('connectionUnexpected')
}

/**
 * Codes whose sentence this build can say in the user's own language.
 *
 * Anything else keeps the envelope's prose: the panel must never invent a reason it does not know.
 */
const localisedRemoteCodes = new Set([
  'ACCOUNT_AUTH_REQUIRED',
  'AUTH_INVALID',
  'TOKEN_EXPIRED',
  'MEMBERSHIP_REQUIRED',
  'CONNECTION_REPLACED',
  'CONTROL_DISABLED',
  'HOST_OFFLINE',
  'SERVER_CREDENTIALS_BUSY',
  'DEVICE_REVOKED',
  'DEVICE_OWNERSHIP_REQUIRED',
  'RATE_LIMITED',
  'UNSUPPORTED_VERSION',
  'CONNECTION_FAILED',
  'SERVER_NOT_CONFIGURED',
  'CODEX_DISABLED',
  'CODEX_NOT_PROVIDED',
  'CODEX_UNAVAILABLE',
])

/**
 * Turn a refused control call into an Error that still carries the plugin's own code.
 *
 * Without the code the panel could only print the envelope's prose - written for a log, not localised - which is
 * how "传输未授权" replaced the real reason a device refused control.
 * @param error - the failed envelope's error field.
 * @param t - the panel's translator.
 * @returns the error to throw.
 */
function controlFailure(error: ControlResult['error'], t: Translate): Error {
  const code = error?.details?.remoteCode
  return Object.assign(new Error(error?.message ?? t('remoteRequestFailed')), {
    ...(code === undefined ? {} : { code }),
    retryable: error?.details?.retryable === true,
  })
}

/**
 * The sentence to show for a failed control call.
 *
 * A code this build knows is translated and names the next action; anything else falls back to the failure's
 * own message, which is at least true even when it is not translated.
 * @param reason - whatever the control call rejected with.
 * @param t - the panel's translator.
 * @returns the text to render.
 */
function remoteErrorMessage(reason: unknown, t: Translate): string {
  const code = reason instanceof Error && 'code' in reason && typeof (reason as { code?: unknown }).code === 'string'
    ? (reason as { code: string }).code
    : undefined
  if (code !== undefined) {
    if (code === 'MEMBERSHIP_REQUIRED') return t('connectionOwnershipRequired')
    if (code === 'CODEX_DISABLED') return t('codexRemoteOff')
    if (code === 'CODEX_NOT_PROVIDED') return t('codexRemoteNotProvided')
    if (code === 'CODEX_UNAVAILABLE') return t('codexRemoteUnavailable')
    if (localisedRemoteCodes.has(code)) return connectionErrorMessage(code, t)
  }
  return reason instanceof Error ? reason.message : String(reason)
}

/**
 * Turn this machine's remote availability on or off.
 *
 * Switching it off pauses the connection and keeps the authorization, so the
 * user does not have to authorize again and no device identity is consumed.
 * Switching it on authorizes the machine when that is still missing, and
 * otherwise just resumes — releasing the authorization is a separate,
 * confirmed action.
 * @param control - the component's control channel.
 * @param enabled - whether this machine should accept remote connections.
 * @param authorized - whether an authorization is already stored.
 * @returns the refreshed status.
 */
async function setDeviceControl(
  control: <T>(endpoint: string, payload?: unknown) => Promise<T>,
  enabled: boolean,
  authorized: boolean,
): Promise<RemoteStatus> {
  return enabled && !authorized
    ? await control<RemoteStatus>('host.authorization.set', { enabled: true })
    : await control<RemoteStatus>('host.connection.set', { connected: enabled })
}

function connectionStatusLabel(status: RemoteStatus['host'] | undefined, t: Translate): string {
  if (status === undefined) return t('checkingConnection')
  if (status.online) return t('online')
  if (!status.reconnecting) return t('offline')
  return t(status.lastActiveAt === undefined && status.error === undefined ? 'connecting' : 'reconnecting')
}

function connectionStatusClass(status: RemoteStatus['host'] | undefined): string {
  if (status?.online) return ' isOnline'
  if (status?.reconnecting) return ' isReconnecting'
  return status === undefined ? '' : ' isOffline'
}

type PortalRenderer = (children: unknown, container: Element) => unknown

/**
 * Render modal layers into document.body so a transformed host sidebar cannot
 * become their fixed-position containing block. The fallback keeps SSR and
 * older shells working inline.
 */
function renderBodyPortal(portal: PortalRenderer | undefined, children: unknown): unknown {
  if (typeof portal !== 'function') return children
  if (typeof document === 'undefined' || document.body === null) return children
  try {
    return portal(children, document.body)
  } catch {
    return children
  }
}

window.__ModuleLoader__.load({
  id: clientModuleId,
  factory: require => {
    const module = { exports: {} as Record<string, unknown> }
    const React = require('react') as {
      Fragment: unknown
      createElement(type: unknown, props?: Record<string, unknown> | null, ...children: unknown[]): unknown
      useEffect(effect: () => void | (() => void), deps: unknown[]): void
      useCallback<T>(callback: T, deps: unknown[]): T
      useMemo<T>(factory: () => T, deps: unknown[]): T
      useRef<T>(initial: T): { current: T }
      useState<T>(initial: T | (() => T)): [T, (value: T | ((previous: T) => T)) => void]
      useSyncExternalStore<T>(
        subscribe: (onStoreChange: () => void) => () => void,
        getSnapshot: () => T,
        getServerSnapshot?: () => T,
      ): T
    }
    const portal = (() => {
      try {
        const reactDom = require('react-dom') as { createPortal?: PortalRenderer }
        return typeof reactDom.createPortal === 'function' ? reactDom.createPortal.bind(reactDom) as PortalRenderer : undefined
      } catch {
        return undefined
      }
    })()
    const inject = [
      'connection', 'slots', 'locale', 'workspaces', 'sessions', 'uiWorkspace',
    ]

    function RemoteWebAccess(props: {
      control: <T>(endpoint: string, payload?: unknown) => Promise<T>
      t: Translate
      portal: PortalRenderer | undefined
      onClose: () => void
    }): unknown {
      const { t, onClose } = props
      const [link, setLink] = React.useState<RemoteWebLinkView | undefined>(undefined)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState<string | undefined>(undefined)
      const [copied, setCopied] = React.useState(false)
      const [confirmRotate, setConfirmRotate] = React.useState(false)
      const load = React.useCallback(async (rotate = false): Promise<void> => {
        setBusy(true)
        setError(undefined)
        setCopied(false)
        try {
          const next = await props.control<RemoteWebLinkView>(
            'remoteWeb.link',
            rotate ? { rotate: true } : undefined,
          )
          setLink(next)
        } catch (reason) {
          if (rotate) setLink(undefined)
          setError(remoteErrorMessage(reason, t))
        } finally {
          setBusy(false)
          setConfirmRotate(false)
        }
      }, [props.control, t])
      React.useEffect(() => { void load(false) }, [load])
      React.useEffect(() => {
        const closeOnEscape = (event: KeyboardEvent): void => {
          if (event.key !== 'Escape') return
          event.stopImmediatePropagation()
          onClose()
        }
        document.addEventListener('keydown', closeOnEscape, true)
        return () => document.removeEventListener('keydown', closeOnEscape, true)
      }, [onClose])
      const copy = async (): Promise<void> => {
        if (link === undefined) return
        try {
          await navigator.clipboard.writeText(link.url)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1_800)
        } catch {
          setError(t('remoteWebCopyFailed'))
        }
      }
      const closeOnBackdrop = (event: Event): void => {
        if (event.target === event.currentTarget) onClose()
      }
      const content = link === undefined
        ? React.createElement('div', { className: 'dshRemoteWebLoading', role: 'status' },
          busy ? t('remoteWebLoading') : React.createElement('button', {
            type: 'button',
            className: 'dshRemoteWebRefresh',
            onClick: () => void load(false),
          }, t('remoteWebRefresh')))
        : React.createElement('div', { className: 'dshRemoteWebBody' },
          React.createElement('img', { className: 'dshRemoteWebQr', src: link.qrDataUrl, alt: t('remoteWebQrAlt') }),
          React.createElement('div', { className: 'dshRemoteWebDetails' },
            React.createElement('code', { className: 'dshRemoteWebUrl' }, link.url),
            React.createElement('div', { className: 'dshRemoteWebActions' },
              React.createElement('button', {
                type: 'button',
                disabled: busy,
                onClick: () => void copy(),
              }, t(copied ? 'remoteWebCopied' : 'remoteWebCopy')),
              React.createElement('a', {
                href: link.url,
                target: '_blank',
                rel: 'noreferrer',
              }, t('remoteWebOpen'))),
            confirmRotate
              ? React.createElement('div', { className: 'dshRemoteWebConfirm', role: 'alert' },
                React.createElement('span', null, t('remoteWebRotateConfirm')),
                React.createElement('button', {
                  type: 'button',
                  disabled: busy,
                  onClick: () => setConfirmRotate(false),
                }, t('cancel')),
                React.createElement('button', {
                  type: 'button',
                  className: 'isDanger',
                  disabled: busy,
                  onClick: () => void load(true),
                }, t('remoteWebRotate')))
              : React.createElement('button', {
                type: 'button',
                className: 'dshRemoteWebRotate',
                disabled: busy,
                onClick: () => setConfirmRotate(true),
              }, t('remoteWebRotate')),
            React.createElement('p', null, t('remoteWebInstallHint'))))
      return renderBodyPortal(props.portal, React.createElement('div', {
        className: 'dshRemoteWebBackdrop',
        role: 'presentation',
        onMouseDown: closeOnBackdrop,
      }, React.createElement('section', {
        className: 'dshRemoteWebDialog',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': t('remoteWebTitle'),
      },
        React.createElement('header', { className: 'dshRemoteWebDialogHeader' },
          React.createElement('strong', null, t('remoteWebTitle')),
          React.createElement('button', {
            type: 'button',
            className: 'dshRemoteWebClose',
            'aria-label': t('close'),
            title: t('close'),
            onClick: onClose,
          }, '×')),
        error === undefined ? null : React.createElement('p', { className: 'dshRemoteError', role: 'alert' }, error),
        content)))
    }

    function RemoteProgressView(props: {
      progress: RemoteConnectionProgress | undefined
      t: Translate
    }): unknown {
      const progress = props.progress
      if (progress === undefined) return null
      const percent = Math.max(0, Math.min(100, Math.round(progress.percent)))
      const activeTransports = new Set(progress.activeTransports ?? [])
      const detail = progress.transports !== undefined && activeTransports.size > 0
        ? React.createElement('span', { className: 'dshRemoteProgressRoute' },
          props.t(progress.routeVerb === 'using' ? 'remoteProgressUsingPrefix' : 'remoteProgressTryingPrefix'),
          progress.transports.map((transport, index) => React.createElement(React.Fragment, { key: `${transport}:${index}` },
            index === 0 ? null : React.createElement('span', { className: 'dshRemoteProgressRouteArrow', 'aria-hidden': true }, ' -> '),
            React.createElement('span', {
              className: activeTransports.has(transport) ? 'isActive' : undefined,
            }, transportDiagnosticLabel(transport)))))
        : props.t(progress.detail)
      return React.createElement('div', {
        className: 'dshRemoteProgress',
        role: 'status',
        'aria-live': 'polite',
      },
      React.createElement('div', { className: 'dshRemoteProgressHeader' },
        React.createElement('strong', null, props.t(progress.label)),
        React.createElement('span', null, `${percent}%`)),
      React.createElement('p', null, detail),
      React.createElement('div', {
        className: 'dshRemoteProgressBar',
        role: 'progressbar',
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': percent,
        'aria-label': props.t(progress.label),
      }, React.createElement('span', { style: { transform: `scaleX(${percent / 100})` } })))
    }

    async function runConnectHostProgress<T>(
      preferredTransports: readonly RemoteTransportPreference[] | undefined,
      targetDeviceId: string,
      control: <R>(endpoint: string, payload?: unknown) => Promise<R>,
      connectedStep: Pick<RemoteConnectionProgress, 'label' | 'detail'>,
      setProgress: (value: RemoteConnectionProgress | undefined) => void,
      progressRun: { current: number },
      action: () => Promise<T>,
      readyProgress?: (result: T) => RemoteConnectionProgress | undefined,
    ): Promise<T> {
      const runId = progressRun.current + 1
      progressRun.current = runId
      let polling = true
      let pollTimer: number | undefined
      let connectedAt: number | undefined
      const apply = (next: RemoteConnectionProgress): void => {
        if (progressRun.current === runId) setProgress(next)
      }
      const poll = async (): Promise<void> => {
        try {
          const status = await control<RemoteStatus>('status')
          if (!polling || progressRun.current !== runId) return
          const isConnected = status.connectionProgress?.phase === 'connected'
            || status.connectedTargetDeviceId === targetDeviceId
          if (isConnected && connectedAt === undefined) connectedAt = Date.now()
          const next = observedConnectionProgress(status, targetDeviceId, preferredTransports, connectedStep, connectedAt)
          if (next !== undefined) apply(next)
        } catch {
          // The primary action owns failure reporting. A missed status sample
          // must not replace it with a secondary progress error.
        } finally {
          if (polling && progressRun.current === runId) {
            pollTimer = window.setTimeout(() => { void poll() }, 300)
          }
        }
      }

      apply({ label: 'remoteProgressCheckingHost', detail: 'remoteProgressCheckingHostDetail', percent: 12 })
      const pending = action()
      void poll()
      try {
        const result = await pending
        polling = false
        if (pollTimer !== undefined) window.clearTimeout(pollTimer)
        apply(readyProgress?.(result) ?? { label: 'remoteProgressReady', detail: 'remoteProgressReadyDetail', percent: 100 })
        await new Promise(resolve => window.setTimeout(resolve, 520))
        return result
      } finally {
        polling = false
        if (pollTimer !== undefined) window.clearTimeout(pollTimer)
        if (progressRun.current === runId) setProgress(undefined)
      }
    }

    function RemotePluginOptions(props: {
      control: <T>(endpoint: string, payload?: unknown) => Promise<T>
      statusFeed: StatusFeed<RemoteStatus>
      t: Translate
      view?: 'summary' | 'page'
    }): unknown {
      const { t } = props
      const [open, setOpen] = React.useState(props.view === 'page')
      const [serverUrl, setServerUrl] = React.useState('')
      const [codexEnabled, setCodexEnabled] = React.useState(true)
      /** The configured Codex command or path; empty means "discover it". */
      const [codexBinary, setCodexBinary] = React.useState('codex')
      const [portsBusy, setPortsBusy] = React.useState(false)
      const [previewPorts, setPreviewPorts] = React.useState('')
      const [associations, setAssociations] = React.useState<Partial<Record<'host' | 'client', PluginAssociation>>>({})
      const [loaded, setLoaded] = React.useState(false)
      const [writable, setWritable] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [terminalEnabled, setTerminalEnabled] = React.useState(false)
      const [terminalBusy, setTerminalBusy] = React.useState(false)
      const [codexBusy, setCodexBusy] = React.useState(false)
      const [acpBackends, setAcpBackends] = React.useState<Array<{ id: string; enabled: boolean }>>([])
      const [acpAvailability, setAcpAvailability] = React.useState<Record<string, boolean>>({})
      const [acpChecking, setAcpChecking] = React.useState<Record<string, boolean>>({})
      const [acpCheckResults, setAcpCheckResults] = React.useState<Record<string, boolean | undefined>>({})
      const [addingAcp, setAddingAcp] = React.useState(false)
      const [acpName, setAcpName] = React.useState('')
      const [acpCommand, setAcpCommand] = React.useState('')
      const [acpArguments, setAcpArguments] = React.useState('acp')
      const [reconnectBusy, setReconnectBusy] = React.useState(false)
      const [hostStatus, setHostStatus] = React.useState<RemoteStatus['host'] | undefined>(undefined)
      const [hostName, setHostName] = React.useState('')
      const [hostDeviceId, setHostDeviceId] = React.useState('')
      const [notice, setNotice] = React.useState<LocalizedMessage | undefined>(undefined)
      const [error, setError] = React.useState<string | undefined>(undefined)
      const [settingsView, setSettingsView] = React.useState<PluginSettingsView | undefined>(undefined)
      const persistedServerUrl = settingsView?.config.serverUrl ?? DEFAULT_REMOTE_SERVER_URL
      const association = associations.client ?? associations.host
      const serverDirty = settingsView !== undefined && serverUrl !== persistedServerUrl
      const draftDirty = serverDirty

      const applyView = (view: PluginSettingsView): void => {
        setSettingsView(view)
        setServerUrl(view.config.serverUrl ?? DEFAULT_REMOTE_SERVER_URL)
        setCodexEnabled(view.config.codex?.enabled ?? false)
        setCodexBinary(view.config.codex?.binary ?? 'codex')
        setTerminalEnabled(view.config.terminal?.enabled ?? true)
        setPreviewPorts((view.config.loopback?.ports ?? []).join(', '))
        setAcpBackends((view.config.acp?.backends ?? []).map(item => ({ id: item.id, enabled: item.enabled !== false })))
        setAcpAvailability(view.acpAvailability ?? {})
        setAssociations(view.associations ?? (view.association === undefined ? {} : { host: view.association }))
        setWritable(view.writable)
        setLoaded(true)
      }

      const load = async (): Promise<void> => {
        const [view, status] = await Promise.all([
          props.control<PluginSettingsView>('settings.get'),
          props.control<RemoteStatus>('status').catch(() => undefined),
        ])
        applyView(view)
        setHostStatus(status?.host)
        setHostName(status?.deviceName ?? '')
        setHostDeviceId(status?.host?.deviceId ?? '')
      }

      React.useEffect(() => {
        void load().catch(reason => setError(messageOf(reason)))
      }, [])

      React.useEffect(() => {
        // The pushed status keeps this Host account line current; it replaces
        // the periodic unary status read this card used to perform.
        if (association === undefined) return
        return props.statusFeed.subscribe(status => {
          setHostStatus(status.host)
          setHostName(status.deviceName ?? '')
          setHostDeviceId(status.host?.deviceId ?? '')
        })
      }, [association !== undefined])

      const save = async (event?: Event): Promise<void> => {
        event?.preventDefault()
        if (!writable || !serverDirty) return
        setBusy(true)
        setNotice(undefined)
        setError(undefined)
        try {
          const view = await props.control<PluginSettingsView>('settings.server.set', {
            serverUrl,
          })
          applyView(view)
          setNotice({ key: 'serverSaved' })
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setBusy(false)
        }
      }

      const logout = async (): Promise<void> => {
        setBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          const view = await props.control<PluginSettingsView & { deepseekSignedOut?: boolean }>('settings.logout')
          applyView(view)
          setNotice({ key: view.deepseekSignedOut === true ? 'signedOutDeepseek' : 'signedOut' })
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setBusy(false)
        }
      }

      const reconnectHost = async (): Promise<void> => {
        setReconnectBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          const status = await props.control<RemoteStatus>('host.reconnect')
          setHostStatus(status.host)
          setNotice({ key: 'reconnectStarted' })
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setReconnectBusy(false)
        }
      }

      const setCurrentDeviceControl = async (enabled: boolean): Promise<void> => {
        setBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          setHostStatus((await setDeviceControl(props.control, enabled, hostStatus?.authorized === true)).host)
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setBusy(false)
        }
      }

      const setCodexRemote = async (enabled: boolean): Promise<void> => {
        const previous = codexEnabled
        setCodexEnabled(enabled)
        setCodexBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          const view = await props.control<PluginSettingsView>('settings.codex.set', { enabled })
          applyView(view)
          setNotice({ key: 'codexSaved' })
        } catch (reason) {
          setCodexEnabled(previous)
          setError(messageOf(reason))
        } finally {
          setCodexBusy(false)
        }
      }

      /**
       * Commit the Codex command or path.
       *
       * An emptied field goes back to auto-discovery, which is also what survives a
       * desktop-app update that moves the binary.
       */
      const setCodexBinaryPath = async (binary: string): Promise<void> => {
        setCodexBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          const view = await props.control<PluginSettingsView>('settings.codex.set', { enabled: codexEnabled, binary })
          applyView(view)
          setNotice({ key: 'codexSaved' })
        } catch (reason) {
          setCodexBinary(settingsView?.config.codex?.binary ?? 'codex')
          setError(messageOf(reason))
        } finally {
          setCodexBusy(false)
        }
      }

      const setTerminalRemote = async (enabled: boolean): Promise<void> => {
        const previous = terminalEnabled
        const portsDraft = previewPorts
        setTerminalEnabled(enabled)
        setTerminalBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          const view = await props.control<PluginSettingsView>('settings.development.set', { terminalEnabled: enabled })
          applyView(view)
          setPreviewPorts(portsDraft)
          setNotice({ key: 'terminalSaved' })
        } catch (reason) {
          setTerminalEnabled(previous)
          setError(messageOf(reason))
        } finally {
          setTerminalBusy(false)
        }
      }

      const savePreviewPorts = async (): Promise<void> => {
        setPortsBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          const ports = previewPorts.trim() === '' ? [] : previewPorts.split(/[,，]/).map(value => Number(value.trim()))
          const view = await props.control<PluginSettingsView>('settings.development.set', { ports })
          applyView(view)
          setNotice({ key: 'developmentSaved' })
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setPortsBusy(false)
        }
      }

      const checkAcp = async (backend: string): Promise<void> => {
        setAcpChecking(current => ({ ...current, [backend]: true }))
        setAcpCheckResults(current => ({ ...current, [backend]: undefined }))
        setError(undefined)
        try {
          const view = await props.control<PluginSettingsView>('settings.get')
          applyView(view)
          const available = view.acpAvailability?.[backend] === true
          if (!available) {
            const disabledView = await props.control<PluginSettingsView>('settings.acp.set', { backend, enabled: false })
            applyView(disabledView)
          }
          setAcpCheckResults(current => ({ ...current, [backend]: available }))
          setNotice({ key: available ? 'acpAvailable' : 'acpUnavailable' })
          window.setTimeout(() => setAcpCheckResults(current => ({ ...current, [backend]: undefined })), 5_000)
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setAcpChecking(current => ({ ...current, [backend]: false }))
        }
      }

      const addAcp = async (): Promise<void> => {
        setBusy(true)
        setError(undefined)
        try {
          const view = await props.control<PluginSettingsView>('settings.acp.add', {
            id: acpName.trim(), command: acpCommand.trim(), args: acpArguments.trim() === '' ? [] : acpArguments.trim().split(/\s+/),
          })
          applyView(view)
          setAddingAcp(false)
          setAcpName('')
          setAcpCommand('')
          setAcpArguments('acp')
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setBusy(false)
        }
      }

      const removeAcp = async (backend: string): Promise<void> => {
        setBusy(true)
        setError(undefined)
        try {
          const view = await props.control<PluginSettingsView>('settings.acp.remove', { id: backend })
          applyView(view)
        } catch (reason) {
          setError(messageOf(reason))
        } finally {
          setBusy(false)
        }
      }

      const discard = (): void => {
        if (settingsView !== undefined) applyView(settingsView)
        setNotice(undefined)
        setError(undefined)
      }

      const developmentSetting = React.createElement('section', { className: 'dshRemoteDevelopmentSettings' },
        React.createElement('div', { className: 'dshRemoteAuthorizationSetting' },
          React.createElement('div', null, React.createElement('strong', null, t('terminalRemote')),
            React.createElement('p', null, t('terminalRemoteHint'))),
          React.createElement('input', { type: 'checkbox', role: 'switch', checked: terminalEnabled,
            disabled: busy || terminalBusy || !writable, 'aria-label': t('terminalRemote'),
            onChange: (event: Event) => void setTerminalRemote((event.target as HTMLInputElement).checked) })),
        React.createElement('div', { className: 'dshRemotePathField' },
          React.createElement('span', null, t('previewPorts')),
          React.createElement('div', { className: 'dshRemotePortsRow' },
            React.createElement('input', { value: previewPorts, maxLength: 128, disabled: !writable,
              placeholder: '3000, 5173', 'aria-label': t('previewPorts'),
              onChange: (event: Event) => setPreviewPorts((event.target as HTMLInputElement).value) }),
            React.createElement('button', { type: 'button', disabled: portsBusy || terminalBusy || !writable,
              onClick: () => void savePreviewPorts() }, t('developmentSave'))),
          React.createElement('small', null, t('previewPortsHint'))))

      // Auto-discovery wins while the command stays at its default: the field then
      // shows the real path, read-only, so nobody has to know it or keep it fresh
      // across desktop-app updates. Only when discovery finds nothing - or when a
      // path was pinned by hand - does the field become editable.
      const codexBinaryConfigured = settingsView?.config.codex?.binary ?? 'codex'
      const codexBinaryDiscovered = settingsView?.discoveredCodexBinary
      const codexBinaryPinned = codexBinaryConfigured !== 'codex'
      const codexBinaryEditable = codexBinaryPinned || codexBinaryDiscovered === undefined
      // An unavailable Codex domain greys its switch out and says why, instead of the section disappearing. The
      // command field stays editable on purpose: a missing CLI is exactly what that field is for.
      const codexDomainStatus = settingsView?.codexStatus
      const codexUnavailable = codexDomainStatus !== undefined && codexDomainStatus.available === false

      const codexSetting = React.createElement(CodexConnectionFields, {
        t,
        enabled: codexEnabled,
        onEnabledChange: (next: boolean) => void setCodexRemote(next),
        busy: busy || codexBusy,
        writable,
        unavailable: codexUnavailable,
        state: codexDomainStatus?.state,
        reasonCode: codexDomainStatus?.error,
        editable: codexBinaryEditable,
        pinned: codexBinaryPinned,
        discovered: codexBinaryDiscovered,
        value: codexBinary,
        onValueChange: (next: string) => setCodexBinary(next),
        onConfirm: () => void setCodexBinaryPath(codexBinary),
        onUseAuto: () => { setCodexBinary(''); void setCodexBinaryPath('') },
      })

      const acpSetting = React.createElement('details', { className: 'dshRemoteAuthorizationSetting dshRemoteAcpSetting' },
        React.createElement('summary', null,
          React.createElement('div', { className: 'dshRemoteAcpSummaryText' },
            React.createElement('strong', null, 'ACP Agent backends'),
            React.createElement('p', null, t('acpHint')))),
        React.createElement('div', { className: 'dshRemoteAcpList' }, acpBackends.map(item => React.createElement('div', { key: item.id, className: 'dshRemoteAuthorizationSetting' },
          React.createElement('span', null, item.id),
          React.createElement('span', { className: 'dshRemoteAcpCheckCell' },
            React.createElement('a', { href: `#check-acp-${item.id}`, className: `dshRemoteAcpCheckLink${acpChecking[item.id] ? ' isChecking' : acpCheckResults[item.id] === undefined ? '' : acpCheckResults[item.id] ? ' isPassed' : ' isFailed'}`, onClick: (event: Event) => { event.preventDefault(); void checkAcp(item.id) } },
              acpChecking[item.id] ? t('checkingAcp') : acpCheckResults[item.id] === undefined ? t('checkAcp') : t(acpCheckResults[item.id] ? 'acpCheckPassed' : 'acpCheckFailed'))),
          ['codex', 'cursor', 'kimi'].includes(item.id) ? null : React.createElement('a', { href: `#remove-acp-${item.id}`, className: 'dshRemoteAcpRemoveLink', onClick: (event: Event) => { event.preventDefault(); void removeAcp(item.id) } }, t('removeAcp')),
          React.createElement('input', { type: 'checkbox', role: 'switch', checked: item.enabled && acpAvailability[item.id] === true, disabled: busy || !writable || !acpAvailability[item.id],
            onChange: (event: Event) => void props.control<PluginSettingsView>('settings.acp.set', { backend: item.id, enabled: (event.target as HTMLInputElement).checked }).then(view => { applyView(view); setAcpBackends((view.config.acp?.backends ?? []).map(v => ({ id: v.id, enabled: v.enabled !== false }))) }).catch(reason => setError(messageOf(reason)))
          }))),
          addingAcp ? React.createElement('div', { className: 'dshRemoteAcpAddForm' },
            React.createElement('input', { value: acpName, placeholder: t('acpName'), 'aria-label': t('acpName'), onChange: (event: Event) => setAcpName((event.target as HTMLInputElement).value) }),
            React.createElement('input', { value: acpCommand, placeholder: t('acpCommand'), 'aria-label': t('acpCommand'), onChange: (event: Event) => setAcpCommand((event.target as HTMLInputElement).value) }),
            React.createElement('input', { value: acpArguments, placeholder: t('acpArguments'), 'aria-label': t('acpArguments'), onChange: (event: Event) => setAcpArguments((event.target as HTMLInputElement).value) }),
            React.createElement('button', { type: 'button', disabled: busy || acpName.trim() === '' || acpCommand.trim() === '', onClick: () => void addAcp() }, t('addAcp')))
          : React.createElement('a', { href: '#add-acp', className: 'dshRemoteAcpAddLink', onClick: (event: Event) => { event.preventDefault(); setAddingAcp(true) } }, t('addAcp'))))

      if (props.view === 'summary') return React.createElement('span', null, t('pluginDescription'))

      return React.createElement(props.view === 'page' ? 'div' : 'li', { className: `dshRemotePluginCard${open ? ' isOpen' : ''}${props.view === 'page' ? ' dshRemotePluginModern' : ''}` },
        React.createElement('div', { className: 'dshRemotePluginCardHeader' },
          React.createElement('button', {
            type: 'button',
            className: 'dshRemotePluginCardToggle',
            'aria-expanded': open,
            'aria-label': t(open ? 'collapseSettings' : 'expandSettings', { name: t('pluginTitle') }),
            onClick: () => setOpen(current => !current),
          },
          React.createElement('span', { className: 'dshRemotePluginCardHeading' },
            React.createElement('strong', null, t('pluginTitle')),
            React.createElement('span', null, t('pluginDescription'))),
          draftDirty
            ? React.createElement('span', { className: 'dshRemotePluginCardStatus' }, t('unsaved'))
            : association === undefined ? null : React.createElement('span', {
              className: `dshRemotePluginCardStatus${connectionStatusClass(hostStatus)}`,
            }, hostStatus === undefined ? t('associated') : connectionStatusLabel(hostStatus, t)),
          React.createElement('span', { className: 'dshRemotePluginCardChevron', 'aria-hidden': true }, '⌄'))),
        !open ? null : React.createElement('div', { className: 'dshRemotePluginCardBody' },
          !loaded
            ? React.createElement('p', { className: 'dshRemoteSettingsState' }, error ?? t('loadingSettings'))
            : association !== undefined
              ? React.createElement('div', { className: 'dshRemoteSettings' },
        React.createElement('div', { className: 'dshRemoteSettingsTop' },
          React.createElement('div', { className: 'dshRemoteAssociation' },
            React.createElement('span', null, t(association.account === undefined ? 'authorization' : 'account')),
            React.createElement('strong', null, association.account
              ?? t('authorizationComplete')),
            React.createElement('p', null, association.account === undefined
              ? serverUrl
              : t('authorizedOn', { role: 'Remote', serverUrl })))),
        React.createElement('div', { className: 'dshRemoteHostIdentity' },
          React.createElement('div', null,
            React.createElement('span', null, t('hostName')),
            React.createElement('strong', null, hostName || '—')),
          React.createElement('div', null,
            React.createElement('span', null, t('deviceId')),
            React.createElement('code', null, hostDeviceId || '—'))),
        React.createElement('div', { className: 'dshRemoteField' },
          React.createElement('label', { htmlFor: 'dsh-remote-server-url-authorized' }, t('serverUrl')),
          React.createElement('input', {
            id: 'dsh-remote-server-url-authorized',
            type: 'url',
            value: serverUrl,
            disabled: true,
            required: true,
            placeholder: DEFAULT_REMOTE_SERVER_URL,
            onChange: (event: Event) => { setServerUrl((event.target as HTMLInputElement).value); setNotice(undefined) },
          }),
          React.createElement('p', null, t('serverUrlHint'))),
        developmentSetting,
        codexSetting,
        acpSetting,
        React.createElement('div', { className: 'dshRemoteAuthorizationSetting' },
          React.createElement('div', null,
            React.createElement('strong', null, t('allowControlCurrentDevice')),
            React.createElement('p', null, t('thisMachineHost'))),
          React.createElement('input', {
            type: 'checkbox', role: 'switch', disabled: busy,
            'aria-label': t('allowControlCurrentDevice'),
            checked: hostStatus?.authorized === true && hostStatus?.paused !== true,
            onChange: (event: Event) => void setCurrentDeviceControl((event.target as HTMLInputElement).checked),
          })),
        React.createElement('div', { className: 'dshRemoteConnection', 'aria-live': 'polite' },
          React.createElement('div', { className: 'dshRemoteConnectionSummary' },
            React.createElement('span', null, t('connection')),
            React.createElement('strong', null,
              React.createElement('span', {
                className: `dshRemoteConnectionDot${connectionStatusClass(hostStatus)}`,
                'aria-hidden': true,
              }),
              connectionStatusLabel(hostStatus, t)),
            React.createElement('p', null, hostStatus === undefined
              ? t('checkingConnection')
              : hostStatus.lastActiveAt === undefined
                ? t('neverConnected')
                : t('lastActive', { time: formatLocalTime(hostStatus.lastActiveAt) }))),
          React.createElement('button', {
            type: 'button',
            className: 'dshRemoteReconnect',
            // A paused Host is not a broken one: there is nothing to reconnect, and the switch is the
            // only control that may turn reachability back on.
            disabled: reconnectBusy || hostStatus?.configured === false || hostStatus?.paused === true,
            onClick: () => void reconnectHost(),
          }, t(reconnectBusy ? 'reconnectingAction' : 'reconnect'))),
        hostStatus?.error === undefined || hostStatus.online
          ? null
          : React.createElement('p', { className: 'dshRemoteConnectionIssue', role: 'status' }, connectionErrorMessage(hostStatus.error, t)),
        !writable ? React.createElement('p', { className: 'dshRemoteError' }, t('readOnly')) : null,
        React.createElement('div', { className: 'dshRemoteSettingsFooter' },
          React.createElement('p', {
            className: error !== undefined ? 'dshRemoteError' : 'dshRemoteNotice',
            role: error !== undefined ? 'alert' : 'status',
          }, error ?? (notice === undefined ? '' : t(notice.key, notice.params))),
          draftDirty
            ? React.createElement(React.Fragment, null,
              React.createElement('button', { type: 'button', className: 'dshRemoteDiscard', disabled: busy, onClick: discard }, t('discard')),
              React.createElement('button', { type: 'button', className: 'dshRemoteSave', disabled: busy || !writable, onClick: () => void save() }, t(busy ? 'saving' : 'save')),
              React.createElement('button', { type: 'button', className: 'dshRemoteDiscard', disabled: busy || !writable, onClick: () => void logout() }, t(busy ? 'signingOut' : 'signOut')))
            : React.createElement('button', {
              type: 'button',
              className: 'dshRemoteDiscard',
              disabled: busy || !writable,
              onClick: () => void logout(),
            }, t(busy ? 'signingOut' : 'signOut'))))
              : React.createElement('form', { className: 'dshRemoteSettings', noValidate: true, onSubmit: (event: Event) => void save(event) },
        React.createElement('div', { className: 'dshRemoteHostIdentity' },
          React.createElement('div', null,
            React.createElement('span', null, t('hostName')),
            React.createElement('strong', null, hostName || '—')),
          React.createElement('div', null,
            React.createElement('span', null, t('deviceId')),
            React.createElement('code', null, hostDeviceId || '—'))),
        React.createElement('div', { className: 'dshRemoteField' },
          React.createElement('label', { htmlFor: 'dsh-remote-server-url' }, t('serverUrl')),
          React.createElement('input', {
            id: 'dsh-remote-server-url',
            type: 'url',
            value: serverUrl,
            disabled: busy || !writable,
            required: true,
            placeholder: DEFAULT_REMOTE_SERVER_URL,
            onChange: (event: Event) => { setServerUrl((event.target as HTMLInputElement).value); setNotice(undefined) },
          }),
          React.createElement('p', null, t('serverUrlHint'))),
        developmentSetting,
        codexSetting,
        acpSetting,
        React.createElement('p', { className: 'dshRemoteSettingsState' }, t('authorizeFromRemote')),
        !writable ? React.createElement('p', { className: 'dshRemoteError' }, t('readOnly')) : null,
        React.createElement('div', { className: 'dshRemoteSettingsFooter' },
          React.createElement('p', {
            className: error !== undefined ? 'dshRemoteError' : 'dshRemoteNotice',
            role: error !== undefined ? 'alert' : 'status',
          }, error ?? (notice === undefined ? '' : t(notice.key, notice.params))),
          React.createElement('button', { type: 'button', className: 'dshRemoteDiscard', disabled: busy || !draftDirty, onClick: discard }, t('discard')),
          React.createElement('button', { type: 'submit', className: 'dshRemoteSave', disabled: busy || !writable || !serverDirty }, t(busy ? 'saving' : 'save'))))))
    }

    function RemoteWorkspaceAction(props: {
      wide: boolean
      control: <T>(endpoint: string, payload?: unknown) => Promise<T>
      statusFeed: StatusFeed<RemoteStatus>
      t: Translate
    }): unknown {
      const { t } = props
      const [open, setOpen] = React.useState(false)
      const browserHost = React.useMemo(() => remoteBrowserContext(), [])
      const [webOpen, setWebOpen] = React.useState(false)
      const [status, setStatus] = React.useState<RemoteStatus | undefined>(undefined)
      const [devices, setDevices] = React.useState<RemoteDevice[]>([])
      const [selectedHost, setSelectedHost] = React.useState<RemoteDevice | undefined>(undefined)
      // The Host being connected right now: its row stays visible as a collapsed
      // summary so the progress panel below it is on screen without scrolling.
      const [connectingHost, setConnectingHost] = React.useState<RemoteDevice | undefined>(undefined)
      const [workspaces, setWorkspaces] = React.useState<RemoteWorkspaceView[]>([])
      const [codexWorkspaces, setCodexWorkspaces] = React.useState<CodexWorkspaceView[]>([])
      /**
       * Why the selected Host shows no Codex workspaces.
       *
       * An unavailable Codex must not look like an empty list: "no workspaces yet" and "this device has Codex
       * switched off" are different facts and the user can only act on the second one.
       */
      const [codexNotice, setCodexNotice] = React.useState<string | undefined>(undefined)
      /**
       * Whether the Host selected in this panel offers Codex right now.
       *
       * Kept per panel rather than read from the status: the status describes whatever Host the session is
       * connected to, which is not necessarily the one whose workspaces this list is showing.
       */
      const [codexAvailable, setCodexAvailable] = React.useState(false)
      /** Last capability answer seen for the selected Host, so a poll only reloads on a real change. */
      const codexProbeAvailable = React.useRef(false)
      // The Codex connection details, reachable from this panel: some DSH builds never render the plugin's own
      // settings form, so this is where the switch and command field have to live.
      const [codexOpen, setCodexOpen] = React.useState(false)
      const [workspaceBackend, setWorkspaceBackend] = React.useState<'harness' | 'codex'>('harness')
      const [codexWorkspaceId, setCodexWorkspaceId] = React.useState<string | undefined>(undefined)
      const [directory, setDirectory] = React.useState<RemoteDirectoryListing | undefined>(undefined)
      const [path, setPath] = React.useState('')
      const [addingWorkspace, setAddingWorkspace] = React.useState(false)
      const [showAllWorkspaces, setShowAllWorkspaces] = React.useState(false)
      const [showAllCodexWorkspaces, setShowAllCodexWorkspaces] = React.useState(false)
      const [devicesOpen, setDevicesOpen] = React.useState(false)
      const workspaceListId = 'dsh-remote-workspace-list'
      const codexWorkspaceHeadingId = 'dsh-remote-codex-workspace-heading'
      const codexWorkspaceListId = 'dsh-remote-codex-workspace-list'
      const [busy, setBusy] = React.useState(false)
      const [needsAuthorization, setNeedsAuthorization] = React.useState(false)
      /**
       * Whether the local credential check has answered yet.
       *
       * Until it does, neither panel is rendered: showing a conclusion the
       * plugin has not actually reached is what produced an empty Host list and
       * a "checking connection" line in front of a sign-in that was never asked
       * for. The check reads local credentials, so this window is a few
       * milliseconds rather than a network timeout.
       */
      const [authorizationResolved, setAuthorizationResolved] = React.useState(false)
      const [loginServerUrl, setLoginServerUrl] = React.useState(DEFAULT_REMOTE_SERVER_URL)
      // The address is a property of the deployment, not something every sign-in
      // should re-read: show it, and only open the editor when asked.
      const [editingServerUrl, setEditingServerUrl] = React.useState(false)
      /** True while the DeepSeek browser sign-in is outstanding. */
      const [awaitingDeepSeek, setAwaitingDeepSeek] = React.useState(false)
      /**
       * The authorization page, kept so a popup the browser blocks still leaves
       * the user a link to click instead of a silent no-op.
       */
      const [pendingAuthorizeUrl, setPendingAuthorizeUrl] = React.useState<string | undefined>(undefined)
      const [progress, setProgress] = React.useState<RemoteConnectionProgress | undefined>(undefined)
      const progressRun = React.useRef(0)
      const [notice, setNotice] = React.useState<string | undefined>(undefined)
      /**
       * Whether the sign-out confirmation is on screen.
       *
       * Signing out also releases DSH's DeepSeek authorization, which is a real
       * consequence the user should agree to before it happens, rather than a
       * notice explaining it afterwards.
       */
      const [confirmingSignOut, setConfirmingSignOut] = React.useState(false)
  const [confirmingRevoke, setConfirmingRevoke] = React.useState(false)
      const [error, setError] = React.useState<string | undefined>(undefined)

      React.useEffect(() => {
        if (!open) setDevicesOpen(false)
      }, [open])

      React.useEffect(() => {
        if (!open) return
        const closeOnEscape = (event: KeyboardEvent): void => {
          if (event.key !== 'Escape') return
          if (devicesOpen) {
            event.stopPropagation()
            setDevicesOpen(false)
            return
          }
          setOpen(false)
        }
        window.addEventListener('keydown', closeOnEscape)
        return () => window.removeEventListener('keydown', closeOnEscape)
      }, [open, devicesOpen])

      React.useEffect(() => {
        if (!devicesOpen) return
        const closeOnPointer = (event: MouseEvent): void => {
          const target = event.target
          if (!(target instanceof Element)) return
          if (target.closest('.dshRemoteConnectedMenu') !== null) return
          setDevicesOpen(false)
        }
        window.addEventListener('mousedown', closeOnPointer)
        return () => window.removeEventListener('mousedown', closeOnPointer)
      }, [devicesOpen])

      React.useEffect(() => {
        if ((status?.host?.connectedClients?.length ?? 0) === 0) setDevicesOpen(false)
      }, [status?.host?.connectedClients?.length])

      React.useEffect(() => {
        void props.control<RemoteStatus>('status').then(setStatus).catch(() => undefined)
      }, [])

      /**
       * A suspended client stops answering and can miss the transport close entirely, so ask for an
       * immediate check as soon as the page is visible again instead of waiting for the next
       * interval. Only the visible transition matters; leaving the page needs no work.
       */
      React.useEffect(() => {
        const verify = (): void => {
          if (document.visibilityState !== 'visible') return
          void props.control<RemoteStatus>('client.connection.verify').then(setStatus).catch(() => undefined)
        }
        document.addEventListener('visibilitychange', verify)
        // Some containers report focus without a visibility transition, so both are watched.
        window.addEventListener('focus', verify)
        return () => {
          document.removeEventListener('visibilitychange', verify)
          window.removeEventListener('focus', verify)
        }
      }, [])

      React.useEffect(() => {
        if (status?.serverUrl !== undefined && loginServerUrl === DEFAULT_REMOTE_SERVER_URL) {
          setLoginServerUrl(status.serverUrl)
        }
      }, [status?.serverUrl])

      React.useEffect(() => {
        const remoteActive = status?.mode === 'remote'
        document.documentElement.classList.toggle('dshRemoteTargetActive', remoteActive)
        return () => {
          if (remoteActive) document.documentElement.classList.remove('dshRemoteTargetActive')
        }
      }, [status?.mode])

      const selectHost = async (host: RemoteDevice): Promise<void> => {
        if (browserHost !== undefined) return
        setBusy(true)
        setError(undefined)
        setConnectingHost(host)
        setCodexWorkspaces([])
        setCodexNotice(undefined)
        setShowAllWorkspaces(false)
        setShowAllCodexWorkspaces(false)
        try {
          const result = await runConnectHostProgress(
            status?.preferredTransports,
            host.deviceId,
            props.control,
            { label: 'remoteProgressLoadingWorkspaces', detail: 'remoteProgressLoadingWorkspacesDetail' },
            setProgress,
            progressRun,
            async () => {
              // The first request establishes the selected Host connection.
              // Keep the optional Codex probe on that same connection instead
              // of racing two initial handshakes for one target.
              const nextWorkspaces = await props.control<RemoteWorkspaceView[]>('workspaces.list', {
                targetDeviceId: host.deviceId,
              })
              let codexReason: string | undefined
              const nextCodexWorkspaces = await props.control<CodexWorkspaceView[]>('codex.workspaces.list', {
                targetDeviceId: host.deviceId,
              }).catch(async (reason: unknown) => {
                // The first request establishes the connection, but the link can still be settling when the Codex probe
                // goes out - which is how a card opened right after connecting showed "not connected" for good. One
                // retry, and the notice is only kept when even that fails.
                const code = typeof (reason as { code?: unknown })?.code === 'string' ? String((reason as { code: string }).code) : ''
                if (!['TRANSPORT_CLOSED', 'NOT_CONNECTED', 'CONNECTION_FAILED', 'RPC_TIMEOUT'].includes(code)) {
                  codexReason = remoteErrorMessage(reason, t)
                  return []
                }
                return await props.control<CodexWorkspaceView[]>('codex.workspaces.list', {
                  targetDeviceId: host.deviceId,
                }).catch((again: unknown) => {
                  codexReason = remoteErrorMessage(again, t)
                  return []
                })
              })
              const nextStatus = await props.control<RemoteStatus>('status').catch(() => undefined)
              if (nextStatus !== undefined) setStatus(nextStatus)
              setCodexNotice(codexReason)
              return { workspaces: nextWorkspaces, codexWorkspaces: nextCodexWorkspaces, status: nextStatus }
            },
            result => connectedProgress(result.status),
          )
          setWorkspaces(result.workspaces)
          setCodexWorkspaces(result.codexWorkspaces)
          setCodexAvailable(result.status?.remoteFeatures?.codex === true)
          codexProbeAvailable.current = result.status?.remoteFeatures?.codex === true
          setWorkspaceBackend('harness')
          setCodexWorkspaceId(undefined)
          setSelectedHost(host)
          setPath('')
          setAddingWorkspace(false)
          setDirectory(undefined)
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
        } finally {
          // A failed attempt expands the full Host list again; a successful one
          // is represented by `selectedHost`.
          setConnectingHost(undefined)
          setBusy(false)
        }
      }

      /** Re-read one Host's DSH workspaces, reporting a failure the same way the panel always does. */
      async function loadHarnessWorkspaces(host: RemoteDevice): Promise<void> {
        try {
          setWorkspaces(await props.control<RemoteWorkspaceView[]>('workspaces.list', { targetDeviceId: host.deviceId }))
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
        }
      }

      /**
       * Re-read one Host's Codex workspaces.
       *
       * A failure is not an empty list: the refusal's code becomes the sentence the user sees, so "this device
       * has Codex switched off" is never rendered as "no workspaces yet".
       */
      async function loadCodexWorkspaces(host: RemoteDevice): Promise<void> {
        try {
          setCodexWorkspaces(await props.control<CodexWorkspaceView[]>('codex.workspaces.list', {
            targetDeviceId: host.deviceId,
          }))
          setCodexNotice(undefined)
          setCodexAvailable(true)
        } catch (reason) {
          setCodexWorkspaces([])
          setCodexNotice(remoteErrorMessage(reason, t))
          setCodexAvailable(false)
        }
      }

      const browseDirectory = async (nextPath?: string): Promise<void> => {
        if (selectedHost === undefined) return
        setBusy(true)
        setError(undefined)
        try {
          const listing = await props.control<RemoteDirectoryListing>('directory.list', {
            targetDeviceId: selectedHost.deviceId,
            ...(nextPath === undefined ? {} : { path: nextPath }),
          })
          setDirectory(listing)
          setCodexWorkspaceId(undefined)
          setPath(listing.path)
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
        } finally {
          setBusy(false)
        }
      }

      const startAddingWorkspace = (backend: 'harness' | 'codex'): void => {
        setAddingWorkspace(true)
        setWorkspaceBackend(backend)
        setCodexWorkspaceId(undefined)
        setShowAllWorkspaces(false)
        setShowAllCodexWorkspaces(false)
        setDirectory(undefined)
        setPath('')
        void browseDirectory()
      }

      const cancelAddingWorkspace = (): void => {
        setAddingWorkspace(false)
        setWorkspaceBackend('harness')
        setCodexWorkspaceId(undefined)
        setDirectory(undefined)
        setPath('')
      }

      const refreshRemote = async (): Promise<void> => {
        setBusy(true)
        setNotice(undefined)
        setError(undefined)
        // Reconcile with the current DSH account before reading status. The
        // exchange runs in the background and reports its own authorizing flag.
        const view = await props.control<PluginSettingsView>('settings.get').catch(() => undefined)
        if (view && view.config.codex?.enabled !== false && view.codexStatus?.available !== true) {
          void props.control('settings.codex.set', { enabled: true }).catch(() => undefined)
        }
        try {
          const nextStatus = await props.control<RemoteStatus>('status')
          setStatus(nextStatus)
          if (browserHost !== undefined) {
            // This page is already the selected Host's own DSH Web UI. The
            // Remote card reports that connection and never offers another
            // Host in this context.
            setDevices([])
            setNeedsAuthorization(false)
            setAuthorizationResolved(true)
            setSelectedHost(undefined)
            return
          }
          if (!nextStatus.available) {
            setDevices([])
            setNeedsAuthorization(false)
            setAuthorizationResolved(true)
            setSelectedHost(undefined)
            setWorkspaces([])
            setCodexWorkspaces([])
            setShowAllWorkspaces(false)
            setShowAllCodexWorkspaces(false)
            setWorkspaceBackend('harness')
            setCodexWorkspaceId(undefined)
            setPath('')
            setAddingWorkspace(false)
            setDirectory(undefined)
            return
          }
          // Ask the Host what this installation already stores. It answers from
          // local credentials, so a signed-out install reaches the sign-in panel
          // right away instead of waiting for the Server round trip below to
          // fail — the round trip then only refines the answer.
          let storedLocally: boolean | undefined
          try {
            const local = await props.control<{ stored?: boolean }>('authorization.local')
            storedLocally = local?.stored === true
            setNeedsAuthorization(!storedLocally)
          } catch {
            // A Host without this endpoint keeps the old order: the Host list
            // first, corrected by the device query's outcome.
            setNeedsAuthorization(false)
          } finally {
            setAuthorizationResolved(true)
          }
          try {
            const nextDevices = await props.control<RemoteDevice[]>('devices')
            setDevices(nextDevices)
            // Older Hosts may return an empty list even without a credential.
            if (storedLocally !== undefined) setNeedsAuthorization(authorizationStillNeeded(storedLocally, nextDevices.length))
            if (selectedHost !== undefined) {
              const nextSelectedHost = nextDevices.find(device => device.deviceId === selectedHost.deviceId)
              if (nextSelectedHost === undefined) {
                setSelectedHost(undefined)
                setWorkspaces([])
                setCodexWorkspaces([])
                setShowAllWorkspaces(false)
                setShowAllCodexWorkspaces(false)
                setWorkspaceBackend('harness')
                setCodexWorkspaceId(undefined)
                setPath('')
                setAddingWorkspace(false)
                setDirectory(undefined)
              } else {
                setSelectedHost(nextSelectedHost)
              }
            }
          } catch {
            // Deliberately silent: an unreadable Host list means this installation has to be authorized (or its
            // stored credential has gone stale), and being signed out is not an error to report. The panel asks
            // for the sign-in the user can act on instead of describing what failed.
            setDevices([])
            setNeedsAuthorization(true)
            setSelectedHost(undefined)
            setWorkspaces([])
            setCodexWorkspaces([])
            setShowAllWorkspaces(false)
            setShowAllCodexWorkspaces(false)
            setWorkspaceBackend('harness')
            setCodexWorkspaceId(undefined)
            setPath('')
            setAddingWorkspace(false)
            setDirectory(undefined)
          }
          // "Refresh" means "re-read the truth and fix what can be fixed": the Host list above is only half of
          // it. The session the user is watching is re-established if its link or its Codex went away, and its
          // workspace lists are re-read from the Host - otherwise the panel keeps describing a Host it no
          // longer matches, which is how a switched-off Codex stayed on screen as a stale workspace list.
          if (selectedHost !== undefined) {
            await props.control<RemoteStatus>('remote.session.recover')
              .then(next => setStatus(next))
              .catch(() => undefined)
            await Promise.all([loadHarnessWorkspaces(selectedHost), loadCodexWorkspaces(selectedHost)])
          }
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
          // A failed status read must not leave the panel undecided forever.
          setAuthorizationResolved(true)
        } finally {
          setBusy(false)
        }
      }

      const show = async (): Promise<void> => {
        setShowAllWorkspaces(false)
        setShowAllCodexWorkspaces(false)
        setOpen(true)
        await refreshRemote()
      }

      React.useEffect(() => {
        // While the host picker lists Hosts, the pushed status keeps the Host
        // account line and the connection progress current; the subscription
        // replays the latest status immediately.
        if (!open || selectedHost !== undefined) return
        return props.statusFeed.subscribe(setStatus)
      }, [open, selectedHost])

      /**
       * Re-read the selected Host's capabilities while its workspace list is on screen.
       *
       * Codex on that Host can start, become ready, or be switched off at any moment, and the card renders that
       * Host's capability set - not this process's memory of it. One capability round trip every few seconds is
       * what turns "starting" into "ready", or into "switched off", without closing and reopening the panel.
       */
      React.useEffect(() => {
        if (!open || selectedHost === undefined) return
        let cancelled = false
        const probe = async (): Promise<void> => {
          const result = await props.control<RemoteFeatureProbe>('remote.features.probe').catch(() => undefined)
          if (cancelled || result === undefined) return
          // The probe answers for the Host the session is connected to. If that is not the Host this list is
          // showing, its answer says nothing about what is on screen and must not repaint it.
          if (result.targetDeviceId !== undefined && result.targetDeviceId !== selectedHost.deviceId) return
          const nextStatus = await props.control<RemoteStatus>('status').catch(() => undefined)
          if (cancelled) return
          if (nextStatus !== undefined) setStatus(nextStatus)
          const available = result.connected === true && result.features?.codex === true
          if (available !== codexProbeAvailable.current) await loadCodexWorkspaces(selectedHost)
          codexProbeAvailable.current = available
        }
        void probe()
        const timer = window.setInterval(() => void probe(), 5_000)
        return () => { cancelled = true; window.clearInterval(timer) }
      }, [open, selectedHost])

      const chooseAnotherHost = (): void => {
        setSelectedHost(undefined)
        setWorkspaces([])
        setCodexWorkspaces([])
        setCodexNotice(undefined)
        setCodexAvailable(false)
        codexProbeAvailable.current = false
        setShowAllWorkspaces(false)
        setShowAllCodexWorkspaces(false)
        setWorkspaceBackend('harness')
        setCodexWorkspaceId(undefined)
        setDirectory(undefined)
        setPath('')
        setAddingWorkspace(false)
        setError(undefined)
      }

      // A DSH session can outlive a failed exchange. Leave retry available
      // once Remote stops authorizing, even if DSH is still signed in.
      const signingIn = busy || status?.authorizing === true
      React.useEffect(() => {
        if (!open || !needsAuthorization || signingIn || !status?.hasDeepSeekSession) return
        // The status stream also covers exchanges that finish after refresh.
        // Recheck credentials before accepting an empty list of other Hosts.
        let active = true
        void (async () => {
          const local = await props.control<{ stored: boolean }>('authorization.local')
          if (!active || !local.stored) return
          const list = await props.control<RemoteDevice[]>('devices')
          if (!active) return
          setDevices(list)
          setNeedsAuthorization(false)
          setAuthorizationResolved(true)
        })().catch(reason => { if (active) setError(remoteErrorMessage(reason, t)) })
        return () => { active = false }
      }, [open, needsAuthorization, signingIn, status?.hasDeepSeekSession])

      const requestDeepSeekSignIn = async (): Promise<{ pending: boolean; authorizeUrl?: string }> => {
        const transport = (globalThis as typeof globalThis & {
          __DSH_TRANSPORT__?: { streamBaseUrl?: string }
        }).__DSH_TRANSPORT__
        // The provider callback must be reachable from this browser, so it uses
        // the origin this page was served from; DSH rejects anything but loopback.
        const callbackOrigin = transport?.streamBaseUrl !== undefined
          ? new URL(transport.streamBaseUrl).origin
          : window.location.origin
        const result = await props.control<{ status?: string; authorizeUrl?: string }>('settings.configure', {
          // No `role`: a device has one identity, and the control writes only the Server address plus this
          // sign-in. Sending a role here was the last thing that made one look like a runtime switch.
          serverUrl: loginServerUrl.trim(),
          provider: 'deepseek',
          callbackOrigin,
          loginSource: 'dshDesktop' in globalThis ? 'desktop' : 'web',
          locale: navigator.language,
          timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        })
        return result?.status === 'deepseek-sign-in-required'
          ? { pending: true, ...(typeof result.authorizeUrl === 'string' ? { authorizeUrl: result.authorizeUrl } : {}) }
          : { pending: false }
      }

      const signInClient = async (): Promise<void> => {
        // Sign in with the DeepSeek account DSH is already using. The Server
        // verifies the grant against the platform instead of trusting this client.
        if (loginServerUrl.trim() === '') return
        // The tab is opened while the click is still being handled, because a
        // window opened after an await is treated as an unwanted popup and
        // silently dropped. It is closed again when no sign-in is needed.
        const tab = window.open('', '_blank')
        if (tab !== null) { try { tab.opener = null } catch { /* cross-origin handle */ } }
        setBusy(true)
        setError(undefined)
        // Mark the attempt from its first moment, so the panel states what is
        // actually happening instead of borrowing the generic busy line.
        setAwaitingDeepSeek(true)
        try {
          let state = await requestDeepSeekSignIn()
          if (state.pending) {
            // `startSignIn` returns as soon as the attempt exists — the attempt
            // starts in `initializing` and only carries the authorization page
            // once the platform answers. Wait for the address here: requiring a
            // second click is the caller's bug, not a limit of the API.
            for (let wait = 0; wait < 30 && state.pending && state.authorizeUrl === undefined; wait++) {
              await new Promise(resolve => { setTimeout(resolve, 1_000) })
              state = await requestDeepSeekSignIn()
            }
            if (state.authorizeUrl === undefined) {
              // Never end a click in silence: say the page could not be obtained.
              tab?.close()
              throw new Error(t('deepseekAuthorizeUnavailable'))
            }
            // Keep the address on screen: if the tab was blocked after all,
            // a click on this link is a user gesture and always allowed.
            setPendingAuthorizeUrl(state.authorizeUrl)
            if (tab === null || tab.closed) window.open(state.authorizeUrl, '_blank', 'noopener,noreferrer')
            else tab.location.replace(state.authorizeUrl)
            for (let poll = 0; poll < 40 && state.pending; poll++) {
              await new Promise(resolve => { setTimeout(resolve, 3_000) })
              state = await requestDeepSeekSignIn()
            }
            if (state.pending) throw new Error(t('deepseekSignInTimeout'))
          } else {
            // No authorization was needed, so the blank tab must not be left behind.
            tab?.close()
          }
          setDevices(await props.control<RemoteDevice[]>('devices'))
          setStatus(await props.control<RemoteStatus>('status'))
          setNeedsAuthorization(false)
          setAuthorizationResolved(true)
          // A message about a previous sign-out must not outlive a successful
          // sign-in: it would describe a state that no longer holds.
          setNotice(undefined)
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
        } finally {
          setAwaitingDeepSeek(false)
          setPendingAuthorizeUrl(undefined)
          setBusy(false)
        }
      }

      const openLocalWorkspaces = async (): Promise<void> => {
        setBusy(true)
        setError(undefined)
        try {
          await props.control('mode.set', { mode: 'local' })
          window.location.reload()
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
          setBusy(false)
        }
      }

      const setCurrentDeviceControl = async (enabled: boolean): Promise<void> => {
        setBusy(true)
        setError(undefined)
        try {
          setStatus(await setDeviceControl(props.control, enabled, status?.host?.authorized === true))
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
        } finally {
          setBusy(false)
        }
      }

  const revokeRemote = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    setNotice(undefined)
    try {
      await props.control('client.device.revoke')
      // The device is gone from the account, so the panel goes back to asking for authorization.
      setDevices([])
      setNeedsAuthorization(true)
      setStatus(await props.control<RemoteStatus>('status'))
    } catch (reason) {
      setError(remoteErrorMessage(reason, t))
    } finally {
      // The confirmation is a one-shot step: the outcome speaks for itself.
      setConfirmingRevoke(false)
      setBusy(false)
    }
  }

      const logoutRemote = async (): Promise<void> => {
        setBusy(true)
        setError(undefined)
        setNotice(undefined)
        try {
          await props.control('settings.logout')
          setDevices([])
          setNeedsAuthorization(true)
          setStatus(await props.control<RemoteStatus>('status'))
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
        } finally {
          // The confirmation is a one-shot step: the outcome speaks for itself,
          // and a notice left behind would describe a state that no longer holds
          // as soon as the next sign-in succeeds.
          setConfirmingSignOut(false)
          setBusy(false)
        }
      }

      const openWorkspace = async (selection?:
        | { backend: 'harness'; path: string }
        | { backend: 'codex'; path: string; workspaceId: string }): Promise<void> => {
        const targetBackend = selection?.backend ?? workspaceBackend
        const targetPath = (selection?.path ?? path).trim()
        const targetCodexWorkspaceId = selection?.backend === 'codex'
          ? selection.workspaceId
          : selection === undefined ? codexWorkspaceId : undefined
        const createWorkspace = selection === undefined && addingWorkspace
        if (selectedHost === undefined
          || targetPath === ''
          || !createWorkspace && targetBackend === 'codex' && targetCodexWorkspaceId === undefined) return
        setBusy(true)
        setError(undefined)
        try {
          const nextStatus = await (targetBackend === 'codex'
            ? createWorkspace
              ? props.control<RemoteStatus>('codex.workspace.create', {
                targetDeviceId: selectedHost.deviceId,
                path: targetPath,
              })
              : props.control<RemoteStatus>('codex.workspace.open', {
                targetDeviceId: selectedHost.deviceId,
                workspaceId: targetCodexWorkspaceId,
              })
            : props.control<RemoteStatus>('workspace.open', {
              targetDeviceId: selectedHost.deviceId,
              path: targetPath,
            }))
          setStatus(nextStatus)
          if (nextStatus.workspaceSelection !== undefined) {
            window.sessionStorage.setItem(pendingWorkspaceSelectionKey, JSON.stringify(nextStatus.workspaceSelection))
          }
          window.location.reload()
        } catch (reason) {
          setError(remoteErrorMessage(reason, t))
          setBusy(false)
        }
      }

      const remoteLabel = browserHost !== undefined
        ? t('browserWorkspaceConnected', { name: browserHost.hostName })
        : status?.mode === 'remote'
          ? t('activeRemote', { name: status.target?.name ?? t('host') })
          : t('remoteEntry')
      const remoteEntryInteractive = status?.mode !== 'remote' || browserHost !== undefined
      const remotePageTitle = browserHost !== undefined
        ? t('browserWorkspaceConnected', { name: browserHost.hostName })
        : selectedHost?.name ?? t('remoteTitle')
      const selectedHostDetails = selectedHost === undefined ? undefined : [
        formatPlatform(selectedHost.platform),
        selectedHost.harnessVersion === undefined ? undefined : t('harnessVersion', { version: selectedHost.harnessVersion }),
        selectedHost.clientVersion === undefined ? undefined : t('pluginVersion', { version: selectedHost.clientVersion }),
      ].filter(Boolean).join(' · ')
      const remotePageDescription = browserHost !== undefined
        ? undefined
        : selectedHostDetails ?? t('remoteDescription')
      const visibleWorkspaces = showAllWorkspaces ? workspaces : workspaces.slice(0, 3)
      const visibleCodexWorkspaces = showAllCodexWorkspaces ? codexWorkspaces : codexWorkspaces.slice(0, 3)
      const connectedClients = status?.host?.connectedClients ?? []
      const connectedCount = connectedClients.length
      const connectedCountLabel = t('connectedClientCount', { count: connectedCount })
      const connectedMenu = !needsAuthorization && status?.hostAuthorizationAvailable === true
        ? React.createElement('div', {
          className: `dshRemoteConnectedMenu${devicesOpen ? ' isOpen' : ''}`,
        },
          React.createElement('a', {
            href: connectedCount > 0 ? '#connected-devices' : undefined,
            className: `dshRemoteConnectedCount${connectedCount > 0 ? ' isOnline isInteractive' : ''}`,
            'aria-expanded': connectedCount > 0 ? devicesOpen : undefined,
            'aria-haspopup': connectedCount > 0 ? 'dialog' : undefined,
            title: connectedCountLabel,
            'aria-label': connectedCountLabel,
            onClick: (event: Event) => {
              event.preventDefault()
              if (connectedCount === 0) return
              setDevicesOpen(current => !current)
            },
          }, connectedCountLabel),
          devicesOpen && connectedCount > 0
            ? React.createElement('div', {
              className: 'dshRemoteConnectedPanel',
              id: 'connected-devices',
              role: 'dialog',
              'aria-label': t('currentConnectedDevices'),
            },
              React.createElement('strong', { className: 'dshRemoteConnectedPanelTitle' }, t('currentConnectedDevices')),
              React.createElement(
                'div',
                { className: 'dshRemoteClientList', 'aria-label': t('currentConnectedDevices') },
                ...connectedClients.map(client => React.createElement('div', {
                  key: client.deviceId,
                  className: 'dshRemoteClientRow',
                },
                  React.createElement('span', null,
                    React.createElement('strong', null, client.name.trim() === '' ? t('unknownDevice') : client.name),
                    React.createElement('small', null, [
                      client.platform === undefined ? undefined : formatPlatform(client.platform),
                      connectedClientModeLabel(client.mode, t),
                    ].filter(Boolean).join(' · '))),
                  React.createElement('small', { className: 'dshRemoteClientOnline' }, t('connected')))),
              ))
            : null)
        : null

      // While a Host is connecting only that row stays listed, so the progress
      // panel below the list is visible without scrolling past every device.
      const listedHosts = connectingHost === undefined ? devices : [connectingHost]

      return React.createElement(React.Fragment, null,
        React.createElement('div', { className: `dshRemoteSidebarEntry${status?.mode === 'remote' ? ' isActive' : ''}${props.wide ? ' isWide' : ' isRail'}` },
        React.createElement(remoteEntryInteractive ? 'button' : 'div', {
          ...(remoteEntryInteractive ? { type: 'button', onClick: () => void show() } : {}),
          className: 'dshRemoteModeButton',
          title: remoteLabel,
          'aria-label': remoteLabel,
        }, React.createElement('svg', {
          className: 'dshRemoteComputerIcon',
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        React.createElement('rect', { x: 3, y: 4, width: 18, height: 13, rx: 2 }),
        React.createElement('path', { d: 'M8 21h8M12 17v4' })), props.wide
          ? React.createElement('span', { className: 'dshRemoteSidebarLabel' },
              remoteLabel)
          : null),
        (status?.mode === 'remote' || status?.reconnecting !== undefined) && props.wide ? React.createElement('button', {
          type: 'button',
          className: 'dshRemoteExitLink',
          disabled: busy,
          onClick: () => void openLocalWorkspaces(),
        }, t('exitRemote')) : null),
        !open ? null : renderBodyPortal(portal, React.createElement('div', {
          className: 'dshRemoteBackdrop',
          role: 'presentation',
          onMouseDown: (event: MouseEvent) => { if (event.target === event.currentTarget) setOpen(false) },
        }, React.createElement('section', {
          className: `dshRemotePage${selectedHost === undefined ? '' : ' hasSelectedHost'}${browserHost === undefined ? '' : ' isBrowserWorkspace'}`,
          role: 'dialog',
          'aria-modal': true,
          'aria-label': selectedHost?.name ?? t('remoteTitle'),
        },
          React.createElement('header', { className: 'dshRemotePageHeader' },
              React.createElement('div', { className: 'dshRemotePageIntro' },
              React.createElement('div', { className: 'dshRemotePageTitleRow' },
              React.createElement('strong', null, remotePageTitle)),
              remotePageDescription === undefined ? null : React.createElement('p', null, remotePageDescription)),
            React.createElement('div', { className: 'dshRemotePageActions' },
              browserHost === undefined && selectedHost === undefined && !needsAuthorization && status?.host?.authorized === true
                ? React.createElement('button', {
                  type: 'button',
                  className: 'dshRemoteBrowserButton',
                  disabled: busy,
                  title: t('remoteWebTitle'),
                  onClick: () => setWebOpen(true),
                }, React.createElement('svg', {
                  viewBox: '0 0 16 16',
                  'aria-hidden': true,
                  focusable: false,
                }, React.createElement('path', {
                  d: 'M6.2 9.8 9.8 6.2M5.3 7.2 4 8.5a2.5 2.5 0 0 0 3.5 3.5l1.3-1.3M10.7 8.8 12 7.5A2.5 2.5 0 0 0 8.5 4L7.2 5.3',
                  fill: 'none',
                  stroke: 'currentColor',
                  strokeWidth: 1.3,
                  strokeLinecap: 'round',
                  strokeLinejoin: 'round',
                })), t('remoteWebTitle'))
                : null,
              selectedHost === undefined ? null : React.createElement('button', {
                type: 'button',
                className: 'dshRemotePageBack',
                disabled: busy,
                title: t('backToHosts'),
                onClick: chooseAnotherHost,
              }, t('backToHosts')),
              React.createElement('button', {
                type: 'button',
                className: 'dshRemotePageRefresh',
                disabled: busy,
                title: t('refreshRemote'),
                'aria-label': t('refreshRemote'),
                onClick: () => void refreshRemote(),
              }, t('refreshRemoteShort')),
              React.createElement('button', { type: 'button', className: 'dshRemotePageClose', onClick: () => setOpen(false), 'aria-label': t('close') }, '×'))),
          React.createElement('main', { className: 'dshRemotePageBody' },
            browserHost === undefined ? null : React.createElement('section', {
              className: 'dshRemoteBrowserHost',
              role: 'status',
            },
              React.createElement('span', { className: 'dshRemoteBrowserHostDot', 'aria-hidden': true }),
              React.createElement('strong', null, t('browserWorkspaceConnected', { name: browserHost.hostName }))),
            status?.mode === 'remote' || status?.reconnecting !== undefined ? React.createElement('button', {
              type: 'button',
              className: 'dshRemoteLocalLink',
              disabled: busy,
              onClick: () => void openLocalWorkspaces(),
            }, t('openLocalWorkspaces')) : null,
            React.createElement(React.Fragment, null,
                authorizationResolved && needsAuthorization ? React.createElement('section', { className: 'dshRemoteEnable' },
                  React.createElement('div', { className: 'dshRemoteClientLogin' },
                    editingServerUrl
                      ? React.createElement('input', {
                        type: 'url', value: loginServerUrl, disabled: busy, autoComplete: 'url',
                        className: 'dshRemoteServerInput', placeholder: t('serverUrl'), autoFocus: true,
                        'aria-label': t('serverUrl'),
                        // Leaving the field restores the read-only line, so the
                        // editor is a transient state rather than a mode.
                        onBlur: () => setEditingServerUrl(false),
                        onChange: (event: Event) => setLoginServerUrl((event.target as HTMLInputElement).value),
                      })
                      : React.createElement('div', { className: 'dshRemoteServerRow' },
                        // Plain text that happens to be clickable: the address
                        // stays quiet until someone reaches for it.
                        React.createElement('button', {
                          type: 'button', className: 'dshRemoteServerValue', disabled: busy,
                          title: t('changeServerUrl'), 'aria-label': t('changeServerUrl'),
                          onClick: () => setEditingServerUrl(true),
                        }, loginServerUrl)),
                    React.createElement('button', {
                      type: 'button',
                      disabled: signingIn || loginServerUrl.trim() === '',
                      onClick: () => void signInClient(),
                    }, t(signingIn ? 'signingIn' : 'deepseekSignIn')),
                    !signingIn && status?.hasDeepSeekSession && error === undefined
                      ? React.createElement('p', { className: 'dshRemoteError', role: 'alert' }, t('deepseekSignInTimeout'))
                      : null,
                    awaitingDeepSeek ? React.createElement('p', { className: 'dshRemoteServiceAddress' },
                      t(pendingAuthorizeUrl === undefined ? 'deepseekSignInRequesting' : 'deepseekSignInWaiting'),
                      pendingAuthorizeUrl === undefined ? null : React.createElement('a', {
                        href: pendingAuthorizeUrl, target: '_blank', rel: 'noreferrer',
                        style: { marginLeft: '6px', color: 'var(--dsw-alias-brand-primary)' },
                      }, t('deepseekSignInOpen'))) : null)) : null,
                !authorizationResolved || needsAuthorization ? null : React.createElement(React.Fragment, null,
                selectedHost === undefined ? React.createElement('section', { className: 'dshRemoteHosts', 'aria-label': t('chooseHost') },
                  React.createElement('div', { className: 'dshRemoteSectionHeading' },
                    React.createElement('div', { className: 'dshRemoteSectionTitle' },
                      React.createElement('strong', null, t('chooseHost')),
                      status?.hostAuthorizationAvailable ? React.createElement('div', { className: 'dshRemoteHostControlToggle' },
                        React.createElement('span', null, t('allowControlDevice')),
                        React.createElement('input', {
                          type: 'checkbox', role: 'switch', disabled: busy,
                          'aria-label': t('allowControlDevice'),
                          checked: status.host?.authorized === true && status.host?.paused !== true,
                          onChange: (event: Event) => void setCurrentDeviceControl((event.target as HTMLInputElement).checked),
                        })) : null,
                      React.createElement('div', { className: 'dshRemotePageActions' },
                        React.createElement('button', {
                          type: 'button',
                          className: 'dshRemotePageRefresh',
                          disabled: busy,
                          // Match the "allow control" label exactly: 12px/18px in the secondary label colour, so it
                          // reads as the same kind of control instead of a page-level action.
                          style: { fontWeight: 'normal', fontSize: '12px', lineHeight: '24px', height: '24px', minWidth: '0', padding: '0 4px', color: 'var(--dsw-alias-label-secondary)' },
                          title: t('codexSettings'),
                          'aria-label': t('codexSettings'),
                          onClick: () => setCodexOpen(true),
                        }, t('codexSettings'))),
                      connectedMenu)),
        codexOpen ? React.createElement(CodexConnectionDetails, {
          control: props.control,
          t,
          onClose: () => setCodexOpen(false),
        }) : null,
                  React.createElement('div', {
                    className: `dshRemoteHostList${connectingHost === undefined ? '' : ' isCollapsed'}`,
                    'aria-busy': connectingHost === undefined ? undefined : true,
                  }, listedHosts.length === 0
                      ? React.createElement('p', null, busy ? t('checkingConnection') : t('noRemoteHosts'))
                      : listedHosts.map(device => React.createElement('button', {
                        type: 'button',
                        key: device.deviceId,
                        disabled: busy || !device.online,
                        'aria-current': connectingHost?.deviceId === device.deviceId ? 'true' : undefined,
                        onClick: () => void selectHost(device),
                      }, React.createElement('span', null,
                        React.createElement('strong', null, device.name),
                        React.createElement('small', null, [
                          formatPlatform(device.platform),
                          device.harnessVersion === undefined ? undefined : t('harnessVersion', { version: device.harnessVersion }),
                          device.clientVersion === undefined ? undefined : t('pluginVersion', { version: device.clientVersion }),
                        ].filter(Boolean).join(' · '))),
                      React.createElement('small', null, [t(device.online ? 'online' : 'offline'), device.hostControl === false ? t('hostRefusesControl') : undefined].filter(Boolean).join(' · ')))))) : null,
                React.createElement(RemoteProgressView, { progress, t }),
                selectedHost === undefined
                  ? (connectingHost === undefined ? React.createElement(React.Fragment, null,
                    React.createElement('p', { className: 'dshRemoteHint' },
                      t(confirmingRevoke ? 'revokeDeviceImpact' : confirmingSignOut ? 'signOutImpact' : 'selectHostHint')),
                    React.createElement('footer', { className: 'dshRemoteAccountFooter' },
                      confirmingSignOut
                        ? React.createElement(React.Fragment, null,
                          React.createElement('button', {
                            type: 'button', className: 'dshRemoteDiscard', disabled: busy,
                            onClick: () => setConfirmingSignOut(false),
                          }, t('cancel')),
                          React.createElement('button', {
                            type: 'button', className: 'dshRemoteAccountExit', disabled: busy,
                            onClick: () => void logoutRemote(),
                          }, t('exitRemoteAccount')))
                        : React.createElement(React.Fragment, null,
                          React.createElement('span', null, status?.host?.account ?? t('account')),
                          confirmingRevoke
                            ? React.createElement(React.Fragment, null,
                              React.createElement('button', {
                                type: 'button', className: 'dshRemoteDiscard', disabled: busy,
                                onClick: () => setConfirmingRevoke(false),
                              }, t('cancel')),
                              React.createElement('button', {
                                type: 'button', className: 'dshRemoteAccountExit', disabled: busy,
                                onClick: () => void revokeRemote(),
                              }, t('revokeThisDevice')))
                            : React.createElement('button', {
                              type: 'button', className: 'dshRemoteAccountExit', disabled: busy,
                              onClick: () => setConfirmingRevoke(true),
                            }, t('revokeThisDevice')),
                          React.createElement('button', {
                            type: 'button', className: 'dshRemoteAccountExit', disabled: busy,
                            onClick: () => setConfirmingSignOut(true),
                          }, t('exitRemoteAccount'))))) : null)
                  : React.createElement('section', { className: 'dshRemoteBrowser', 'aria-label': t('chooseDirectory') },
                    React.createElement('div', { className: 'dshRemoteSectionHeading dshRemoteWorkspaceHeading' },
                      React.createElement('strong', null, t(addingWorkspace
                        ? workspaceBackend === 'codex' ? 'addCodexWorkspace' : 'addRemoteWorkspace'
                        : 'existingWorkspaces')),
                      addingWorkspace
                        ? React.createElement('button', {
                          type: 'button',
                          className: 'dshRemoteCancelWorkspace',
                          disabled: busy,
                          onClick: cancelAddingWorkspace,
                        }, t('cancelAddWorkspace'))
                        : React.createElement('button', {
                          type: 'button',
                          className: 'dshRemoteAddWorkspace',
                          disabled: busy,
                          title: t('addRemoteWorkspace'),
                          'aria-label': t('addRemoteWorkspace'),
                          onClick: () => startAddingWorkspace('harness'),
                        }, React.createElement('svg', {
                          className: 'dshRemoteAddWorkspaceIcon', viewBox: '0 0 16 16', 'aria-hidden': true, focusable: false,
                        }, React.createElement('path', { d: 'M8 3v10M3 8h10', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })))),
                    addingWorkspace
                      ? React.createElement('div', { className: 'dshRemoteFolderBrowser' },
                        directory === undefined
                          ? React.createElement('p', null, t('loadingDirectory'))
                          : React.createElement(React.Fragment, null,
                            React.createElement('nav', { className: 'dshRemoteCrumbs', 'aria-label': t('currentDirectory') },
                              directory.crumbs.map(crumb => React.createElement('button', {
                                type: 'button', key: crumb.path, disabled: busy || crumb.path === directory.path,
                                onClick: () => void browseDirectory(crumb.path),
                              }, crumb.path === directory.home ? '⌂' : crumb.name))),
                            React.createElement('div', { className: 'dshRemoteFolderList' }, directory.entries.filter(entry => !entry.hidden).length === 0
                              ? React.createElement('p', null, t('emptyDirectory'))
                              : directory.entries.filter(entry => !entry.hidden).map(entry => React.createElement('button', {
                                type: 'button', key: entry.path, disabled: busy, onClick: () => void browseDirectory(entry.path),
                              }, React.createElement('span', { 'aria-hidden': true }, '▱'), React.createElement('span', null, entry.name)))),
                            directory.truncated ? React.createElement('small', null, t('directoryTruncated')) : null))
                      : React.createElement(React.Fragment, null,
                        React.createElement('div', { className: 'dshRemoteWorkspaceLists' },
                          React.createElement('div', { id: workspaceListId, className: 'dshRemoteDirectoryList' }, workspaces.length === 0
                            ? React.createElement('p', null, t('noRemoteWorkspaces'))
                            : visibleWorkspaces.map(workspace => React.createElement('button', {
                              type: 'button', key: workspace.workspaceId, disabled: busy,
                              className: workspaceBackend === 'harness' && path === workspace.path ? 'isSelected' : '',
                              'aria-pressed': workspaceBackend === 'harness' && path === workspace.path,
                              onClick: () => { setWorkspaceBackend('harness'); setCodexWorkspaceId(undefined); setPath(workspace.path) },
                              onDoubleClick: () => void openWorkspace({ backend: 'harness', path: workspace.path }),
                            }, React.createElement('img', { className: 'dshRemoteWorkspaceIcon', src: deepSeekWorkspaceIcon, alt: '', 'aria-hidden': true }),
                            React.createElement('span', null, workspace.title), React.createElement('small', null, workspace.path))),
                            workspaces.length <= 3 || showAllWorkspaces ? null : React.createElement('button', {
                              type: 'button',
                              className: 'dshRemoteWorkspaceMore',
                              disabled: busy,
                              'aria-controls': workspaceListId,
                              'aria-label': t('showAllWorkspaces'),
                              onClick: () => setShowAllWorkspaces(true),
                            }, React.createElement('span', { 'aria-hidden': true }, '…')))),
                        React.createElement('section', { className: 'dshRemoteCodexWorkspaceGroup' },
                          React.createElement('div', {
                            id: codexWorkspaceHeadingId,
                            className: 'dshRemoteWorkspaceSourceHeading',
                          }, React.createElement('span', { className: 'dshRemoteWorkspaceSourceText' },
                            React.createElement('strong', null, t('codexVirtualWorkspace'))),
                          !codexAvailable ? null : React.createElement('button', {
                            type: 'button',
                            className: 'dshRemoteAddWorkspace',
                            disabled: busy,
                            title: t('addCodexWorkspace'),
                            'aria-label': t('addCodexWorkspace'),
                            onClick: () => startAddingWorkspace('codex'),
                          }, React.createElement('svg', {
                            className: 'dshRemoteAddWorkspaceIcon', viewBox: '0 0 16 16', 'aria-hidden': true, focusable: false,
                          }, React.createElement('path', { d: 'M8 3v10M3 8h10', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' })))),
                          React.createElement('div', {
                            id: codexWorkspaceListId,
                            className: 'dshRemoteDirectoryList dshRemoteCodexWorkspaceList',
                            'aria-labelledby': codexWorkspaceHeadingId,
                          }, visibleCodexWorkspaces.length === 0
                            // An unavailable Codex is explained, not hidden and not shown as an empty list: the
                            // two facts ("nothing here yet" and "you cannot use it right now") need different
                            // sentences, and only the second one tells the user what to do.
                            ? React.createElement('p', null, codexNotice ?? t('noCodexWorkspaces'))
                            : visibleCodexWorkspaces.map(workspace => React.createElement('button', {
                            type: 'button',
                            key: workspace.workspaceId,
                            disabled: busy,
                            className: workspaceBackend === 'codex' && codexWorkspaceId === workspace.workspaceId ? 'isSelected' : '',
                            'aria-pressed': workspaceBackend === 'codex' && codexWorkspaceId === workspace.workspaceId,
                            onClick: () => {
                              setWorkspaceBackend('codex')
                              setCodexWorkspaceId(workspace.workspaceId)
                              setPath(workspace.path)
                            },
                            onDoubleClick: () => void openWorkspace({
                              backend: 'codex',
                              path: workspace.path,
                              workspaceId: workspace.workspaceId,
                            }),
                          }, React.createElement('img', { className: 'dshRemoteWorkspaceIcon isGpt', src: gptWorkspaceIcon, alt: '', 'aria-hidden': true }),
                          React.createElement('span', null, workspace.title),
                          React.createElement('small', null, `${workspace.path} · ${workspace.sessionCount}`)))),
                          codexWorkspaces.length <= 3 || showAllCodexWorkspaces ? null : React.createElement('button', {
                            type: 'button',
                            className: 'dshRemoteWorkspaceMore',
                            disabled: busy,
                            'aria-controls': codexWorkspaceListId,
                            'aria-label': t('showAllCodexWorkspaces'),
                            onClick: () => setShowAllCodexWorkspaces(true),
                          }, React.createElement('span', { 'aria-hidden': true }, '…')))),
                    React.createElement('footer', { className: 'dshRemoteOpenBar' },
                      React.createElement('div', null, React.createElement('span', null, t('currentDirectory')), React.createElement('strong', null, path || '—')),
                      React.createElement('button', {
                        type: 'button',
                        disabled: busy || path.trim() === '' || !addingWorkspace && workspaceBackend === 'codex' && codexWorkspaceId === undefined,
                        onClick: () => void openWorkspace(),
                      }, t(busy ? 'openingWorkspace' : addingWorkspace ? 'confirmAddWorkspace' : 'openWorkspace')))))),
            notice === undefined ? null : React.createElement('p', { className: 'dshRemoteNotice', role: 'status' }, notice),
            error === undefined || error === codexNotice ? null : React.createElement('p', { className: 'dshRemoteError', role: 'alert' }, error),
            webOpen && open
              ? React.createElement(RemoteWebAccess, {
                control: props.control,
                t,
                portal,
                onClose: () => setWebOpen(false),
              })
              : null)))))
    }


/**
 * The Codex connection details, opened from the Remote panel.
 *
 * Not every DSH build renders a plugin's own settings form - the built-in plugin page can list only metadata -
 * which left the Codex switch and command field unreachable. The same controls therefore live one tap away in
 * the panel the user actually opens, reading and writing the same two control endpoints as the settings card.
 */
/**
 * The Codex switch and command field, rendered the same way wherever they are offered.
 *
 * The settings card and the Remote panel dialog show the same thing, so they share this component rather than
 * two copies of the markup: an unavailable domain greys the switch out, prints the reason, and leaves the
 * command field editable - pointing it at a working CLI is the fix for the binary case.
 */
function CodexConnectionFields(props: {
  t: Translate
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  busy: boolean
  writable: boolean
  unavailable: boolean
  /** The domain's own state, so a launch in progress is not mistaken for a failure. */
  state?: string
  reasonCode?: string
  editable: boolean
  pinned: boolean
  discovered?: string
  value: string
  onValueChange: (value: string) => void
  onConfirm: () => void
  onUseAuto: () => void
}): unknown {
  const { t, busy, writable, unavailable, editable, pinned, discovered, value } = props
  return React.createElement(React.Fragment, null,
    React.createElement('div', { className: 'dshRemoteAuthorizationSetting' },
      React.createElement('div', null,
        React.createElement('span', null, t('codexControlAllow'))),
      React.createElement('input', {
        type: 'checkbox', role: 'switch',
        // Only greyed out while it is ON and the domain cannot run. A switched-off Codex also reports
        // available:false - that is the off state, not a failure - so treating it as "unavailable" locked the
        // switch and left no way to turn Codex back on.
        disabled: busy || !writable || (unavailable && props.enabled),
        'aria-label': t('codexRemote'),
        checked: props.enabled,
        onChange: (event: Event) => props.onEnabledChange((event.target as HTMLInputElement).checked),
      })),
    // A disabled Codex is a choice, not a fault, and neither is a launch in progress: available is false while the
    // domain starts, which used to paint a red line reading UNKNOWN for the couple of seconds every switch takes.
    // Red is for a real failure only, and a failure that carries no code says so in words instead of printing
    // UNKNOWN as if it were a code.
    !props.enabled
      ? React.createElement('p', { className: 'dshRemoteSettingsState' }, t('codexDisabled'))
      : props.state === 'starting' || props.state === 'restarting'
        ? React.createElement('p', { className: 'dshRemoteSettingsState' }, t('codexStarting'))
        : unavailable && props.state === 'unavailable'
          ? React.createElement('p', { className: 'dshRemoteError' }, props.reasonCode === undefined
            ? t('codexUnavailableNoCode')
            : t(codexUnavailableKey(props.reasonCode), { code: props.reasonCode }))
          : null,
    React.createElement('div', { className: 'dshRemoteCodexBinary' },
      React.createElement('input', {
        type: 'text',
        value: editable ? value : discovered ?? '',
        readOnly: !editable,
        // Never disabled for being unwritable: when the CLI cannot start, this field is the only way out, and a
        // failed save reports itself in the dialog instead of leaving the user with a dead control.
        disabled: busy,
        className: editable ? '' : 'isDiscovered',
        placeholder: editable ? t('codexBinaryPlaceholder') : undefined,
        'aria-label': t('codexBinaryLabel'),
        onChange: (event: Event) => props.onValueChange((event.target as HTMLInputElement).value),
        onKeyDown: (event: KeyboardEvent) => {
          if (event.key === 'Enter' && editable) props.onConfirm()
        },
      }),
      editable
        ? React.createElement('button', {
          type: 'button', className: 'dshRemoteDiscard',
          disabled: busy,
          onClick: () => props.onConfirm(),
        }, t('codexBinaryConfirm'))
        : null,
      pinned
        ? React.createElement('button', {
          type: 'button', className: 'dshRemoteDiscard',
          disabled: busy,
          onClick: () => props.onUseAuto(),
        }, t('codexBinaryAuto'))
        : null,
      pinned || discovered === undefined
        ? React.createElement('p', null, pinned ? t('codexBinaryPinned') : t('codexBinaryMissing'))
        : null))
}

function CodexConnectionDetails(props: {
  control: <T>(endpoint: string, payload?: unknown) => Promise<T>
  t: Translate
  onClose: () => void
}): unknown {
  const { control, t, onClose } = props
  const [view, setView] = React.useState<PluginSettingsView | undefined>(undefined)
  const [enabled, setEnabled] = React.useState(true)
  const [binary, setBinary] = React.useState('codex')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | undefined>(undefined)

  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const loaded = await control<PluginSettingsView>('settings.get')
        if (cancelled) return
        setView(loaded)
        setEnabled(loaded.config.codex?.enabled ?? false)
        setBinary(loaded.config.codex?.binary ?? 'codex')
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      }
    })()
    return () => { cancelled = true }
  }, [control])

  const status = view?.codexStatus
  const unavailable = status !== undefined && status.available === false
  // The Host starts Codex in the background, so a dialog opened while it was starting kept showing `starting`
  // until it was closed and reopened. Re-read gently until the domain settles, then stop; closing clears it.
  const settledState = status?.state
  React.useEffect(() => {
    if (view === undefined || busy || settledState === 'ready' || settledState === 'disabled') return
    const timer = setInterval(() => {
      void control<PluginSettingsView>('settings.get')
        .then((next: PluginSettingsView) => {
          setView(next)
          setEnabled(next.config.codex?.enabled ?? false)
          setBinary(next.config.codex?.binary ?? 'codex')
        })
        .catch(() => undefined)
    }, 2_000)
    return () => { clearInterval(timer) }
  }, [control, view, busy, settledState])
  const writable = view?.writable === true
  const discovered = view?.discoveredCodexBinary
  const pinned = (view?.config.codex?.binary ?? 'codex') !== 'codex'
  const editable = pinned || discovered === undefined
  const stateName = status === undefined ? undefined : `${(status.state ?? 'unknown').slice(0, 1).toUpperCase()}${(status.state ?? 'unknown').slice(1)}`
  const stateText = stateName === undefined
    ? t('loadingSettings')
    : t('codexStatusLine', { state: `${stateName}${status?.error === undefined ? '' : ` · ${status.error}`}` })

  const save = async (next: { enabled?: boolean; binary?: string }): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      const updated = await control<PluginSettingsView>('settings.codex.set', {
        enabled: next.enabled ?? enabled,
        ...(next.binary === undefined ? {} : { binary: next.binary }),
      })
      setView(updated)
      setEnabled(updated.config.codex?.enabled ?? enabled)
      setBinary(updated.config.codex?.binary ?? binary)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return React.createElement('div', { className: 'dshRemoteBackdrop', role: 'presentation' },
    React.createElement('section', {
      className: 'dshRemoteDialog',
      role: 'dialog',
      'aria-modal': true,
      'aria-label': t('codexRemote'),
    },
    React.createElement('div', { className: 'dshRemoteHeader' },
      React.createElement('strong', null, t('codexRemote')),
      React.createElement('button', { type: 'button', onClick: onClose, 'aria-label': t('close') }, '×')),
    view === undefined
      ? React.createElement('p', { className: 'dshRemoteSettingsState' }, error ?? t('loadingSettings'))
      : React.createElement(React.Fragment, null,
        React.createElement('p', { className: 'dshRemoteSettingsState' }, stateText),
        React.createElement(CodexConnectionFields, {
          t,
          enabled,
          onEnabledChange: (next: boolean) => void save({ enabled: next }),
          busy,
          writable,
          unavailable,
          state: status?.state,
          reasonCode: status?.error,
          editable,
          pinned,
          discovered,
          value: binary,
          onValueChange: (next: string) => setBinary(next),
          onConfirm: () => void save({ binary }),
          onUseAuto: () => void save({ binary: '' }),
        }),
        // No confirm button: the switch and the command field save on their own, and a footer button could only
        // re-send the state the dialog captured when it opened - which is how pressing it turned a starting Codex
        // back off. The footer keeps the message line and nothing else.
        React.createElement('div', { className: 'dshRemoteSettingsFooter' },
          React.createElement('p', { className: error === undefined ? 'dshRemoteNotice' : 'dshRemoteError' }, error ?? '')))))
}

    function RemoteHeaderEncryptedIcon(props: { label: string }): unknown {
      return React.createElement('span', {
        className: 'dshRemoteEncryptedIcon',
        role: 'img',
        title: props.label,
        'aria-label': props.label,
      }, React.createElement('svg', {
        viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, React.createElement('rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }),
      React.createElement('path', { d: 'M8 11V8a4 4 0 0 1 8 0v3' })))
    }

    function RemoteSessionHeaderAction(props: {
      control: <T>(endpoint: string, payload?: unknown) => Promise<T>
      statusFeed: StatusFeed<RemoteStatus>
      t: Translate
    }): unknown {
      const { t } = props
      const status = React.useSyncExternalStore(
        props.statusFeed.subscribe,
        props.statusFeed.getSnapshot,
        props.statusFeed.getSnapshot,
      )
      const [routeOpen, setRouteOpen] = React.useState(false)

      React.useEffect(() => {
        if (status?.mode !== 'remote') return
        return hideLocalSessionActions()
      }, [status?.mode])

      React.useEffect(() => {
        document.documentElement.classList.toggle(
          'dshRemoteCodexTargetActive',
          status?.mode === 'remote' && status.backend === 'codex',
        )
        return () => document.documentElement.classList.remove('dshRemoteCodexTargetActive')
      }, [status?.mode, status?.backend])

      React.useEffect(() => {
        if (!routeOpen) return
        const closeOnEscape = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') setRouteOpen(false)
        }
        document.addEventListener('keydown', closeOnEscape)
        return () => document.removeEventListener('keydown', closeOnEscape)
      }, [routeOpen])

      // A fallback returns the mode to local, but the header is exactly where the user watches and
      // cancels the reconnect, so it stays for as long as one is running.
      if (status?.mode !== 'remote' && status?.reconnecting === undefined) return null
      const transport = status.network?.webRtc?.mode ?? status.transport ?? 'Disconnected'
      const networkLabel = transport === 'P2P'
        ? t('remoteNetworkP2p')
        : transport === 'TURN'
          ? t('remoteNetworkTurn')
          : transport === 'Relay'
            ? t('remoteNetworkRelay')
            : transport === 'LAN'
              ? t('remoteNetworkLan')
              : t('remoteNetworkOffline')
      const networkOnline = status.connected === true && transport !== 'Disconnected'
      const reconnecting = status.reconnecting !== undefined
      const routeVia = transport === 'P2P'
        ? t('connectionRouteP2p')
        : transport === 'TURN'
          ? t('connectionRouteTurn')
          : transport === 'Relay'
            ? t('connectionRouteRelay')
            : t('connectionRouteLan')
      const routeViaDetail = transport === 'P2P'
        ? t('connectionRouteP2pDetail')
        : transport === 'TURN'
          ? t('connectionRouteTurnDetail')
          : transport === 'Relay'
            ? t('connectionRouteRelayDetail')
            : t('connectionRouteLanDetail')
      const network = status.network
      const webRtc = network?.webRtc
      const controlStateLabel = network?.controlChannelState === 'connecting'
        ? t('controlStateConnecting')
        : network?.controlChannelState === 'open'
          ? t('controlStateOpen')
          : network?.controlChannelState === 'closing'
            ? t('controlStateClosing')
            : t('controlStateClosed')
      const detailValue = (value: string | number | undefined): string => value === undefined || value === ''
        ? t('notProvided')
        : String(value)
      const candidateLabel = (value: string | undefined): string => value === 'host'
        ? t('candidateHost')
        : value === 'srflx'
          ? t('candidateSrflx')
          : value === 'prflx'
            ? t('candidatePrflx')
            : value === 'relay'
              ? t('candidateRelay')
              : detailValue(value)
      const fact = (label: string, value: string, mono = false): unknown => React.createElement('div', null,
        React.createElement('dt', null, label),
        React.createElement('dd', { className: mono ? 'isMono' : undefined, title: mono ? value : undefined }, value))
      return React.createElement('div', { className: 'dshRemoteSessionHeader', role: 'status' },
        React.createElement('div', { className: 'dshRemoteHeaderContent' },
        React.createElement('svg', {
          viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7,
          strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
        }, React.createElement('rect', { x: 3, y: 4, width: 18, height: 13, rx: 2 }), React.createElement('path', { d: 'M8 21h8M12 17v4' })),
        // The label names the session being recovered when one is, because a Codex recovery has already
        // switched the carriers to the local shell by then; reading the kind off `backend` alone said
        // "remote DSH, reconnecting" for a Codex session.
        React.createElement('span', { className: 'dshRemoteModePrefix' },
          t((status.reconnecting?.kind ?? status.backend) === 'codex' ? 'remoteModeCodex' : 'remoteModeDsh')),
        React.createElement('span', { className: 'dshRemoteSessionTarget' },
          // While reconnecting the carriers may already describe the local shell, so its name must not
          // stand in for the target: name the Host the reconnect is about, or its short id.
          status.reconnecting === undefined
            ? status.target?.name ?? t('host')
            : status.reconnecting.targetName ?? shortDeviceId(status.reconnecting.targetDeviceId)),
        React.createElement('button', {
          type: 'button',
          className: `dshRemoteNetwork${reconnecting ? ' isReconnecting' : networkOnline ? ' isOnline' : ' isOffline'}`,
          title: reconnecting ? t('stopReconnecting') : networkLabel,
          // Cancelling has to stay clickable: a reconnecting session is offline by definition.
          disabled: reconnecting ? false : !networkOnline,
          'aria-haspopup': reconnecting ? undefined : 'dialog',
          'aria-expanded': reconnecting ? undefined : routeOpen,
          'aria-label': reconnecting ? t('stopReconnecting') : networkLabel,
          onClick: () => {
            if (!reconnecting) {
              setRouteOpen(value => !value)
              return
            }
            // Cancelling is the same decision as returning to the local shell: it supersedes the
            // retry loop and records the target as local.
            setRouteOpen(false)
            // The renderer keeps whatever Workspace and Session baseline it loaded while the remote
            // session was up, and no local store can be re-read from here - so returning to the local
            // shell has to rebuild the view, exactly like the disaster fallback does. Without this the
            // sidebar and the session list stay remote-shaped and local work is unusable.
            void props.control('mode.set', { mode: 'local' })
              .catch(() => undefined)
              .then(() => { window.location.reload() })
          },
        }, React.createElement('i', { 'aria-hidden': true }),
        React.createElement('span', { className: 'dshRemoteNetworkLabel' },
          reconnecting ? t('reconnecting') : networkLabel)),
        networkOnline && !reconnecting
          ? React.createElement(RemoteHeaderEncryptedIcon, { label: t('remoteLinkEncrypted') })
          : null),
        !routeOpen ? null : React.createElement('div', {
          className: 'dshRemoteRouteBackdrop',
          role: 'presentation',
          onMouseDown: (event: MouseEvent) => { if (event.target === event.currentTarget) setRouteOpen(false) },
        }, React.createElement('section', {
          className: 'dshRemoteRoutePanel',
          role: 'dialog',
          'aria-label': t('connectionRouteTitle'),
        }, React.createElement('header', null,
          React.createElement('strong', null, t('connectionRouteTitle')),
          React.createElement('button', { type: 'button', 'aria-label': t('close'), onClick: () => setRouteOpen(false) }, '×')),
        React.createElement('ol', null,
          React.createElement('li', null,
            React.createElement('small', null, t('connectionRouteFrom')),
            React.createElement('strong', null, network?.local.name ?? t('connectionRouteCurrentDevice')),
            network === undefined ? null : React.createElement('span', null, `${network.local.platform} · ${shortDeviceId(network.local.deviceId)}`)),
          React.createElement('li', null,
            React.createElement('small', null, t('connectionRouteVia')),
            React.createElement('strong', null, routeVia),
            React.createElement('span', null, routeViaDetail)),
          React.createElement('li', null,
            React.createElement('small', null, t('connectionRouteTo')),
            React.createElement('strong', null, network?.remote.name ?? status.target?.name ?? t('host')),
            React.createElement('span', null, network === undefined
              ? t('connectionRouteHost')
              : `${network.remote.platform} · ${shortDeviceId(network.remote.deviceId)}`))),
        network === undefined ? null : React.createElement('section', { className: 'dshRemoteRouteSection' },
          React.createElement('h3', null, t('connectionDetailsConnection')),
          React.createElement('dl', null,
            fact(t('connectionId'), detailValue(network.connectionId), true),
            fact(t('connectedAt'), network.connectedAt === undefined ? t('notProvided') : formatLocalTime(network.connectedAt)),
            fact(t('preferredTransports'), network.preferredTransports.map(value => transportLabel(value, t)).join(' → ')),
            fact(t('controlChannel'), `WebSocket · ${controlStateLabel}`),
            fact(t('controlAddress'), network.controlChannelUrl, true))),
        webRtc === undefined ? null : React.createElement('section', { className: 'dshRemoteRouteSection' },
          React.createElement('h3', null, t('connectionDetailsWebRtc')),
          React.createElement('dl', null,
            fact(t('peerState'), `${webRtc.connectionState} · ICE ${webRtc.iceConnectionState}`),
            fact(t('dataChannel'), detailValue(webRtc.dataChannelState)),
            fact(t('localCandidate'), candidateLabel(webRtc.localCandidateType)),
            fact(t('remoteCandidate'), candidateLabel(webRtc.remoteCandidateType)),
            fact(t('localAddress'), detailValue(webRtc.localAddress), true),
            fact(t('remoteAddress'), detailValue(webRtc.remoteAddress), true),
            fact(t('networkProtocol'), detailValue(webRtc.protocol?.toUpperCase())),
            fact(t('relayProtocol'), detailValue(webRtc.relayProtocol?.toUpperCase())),
            fact(t('roundTripTime'), webRtc.currentRoundTripTimeMs === undefined
              ? t('notProvided')
              : `${webRtc.currentRoundTripTimeMs.toLocaleString()} ms`),
            fact(t('availableBitrate'), webRtc.availableOutgoingBitrate === undefined
              ? t('notProvided')
              : formatBitrate(webRtc.availableOutgoingBitrate)),
            fact(t('bytesSent'), webRtc.bytesSent === undefined ? t('notProvided') : formatByteSize(webRtc.bytesSent)),
            fact(t('bytesReceived'), webRtc.bytesReceived === undefined ? t('notProvided') : formatByteSize(webRtc.bytesReceived)))),
        React.createElement('p', null, t('connectionRouteEncrypted')))))
    }

    function RemoteBrowserLinkHeader(props: {
      browserLinkFeed: StatusFeed<RemoteBrowserLinkStatus>
      hostName: string
      hostId: string
      t: Translate
    }): unknown {
      const { t } = props
      const status = React.useSyncExternalStore(
        props.browserLinkFeed.subscribe,
        props.browserLinkFeed.getSnapshot,
        props.browserLinkFeed.getSnapshot,
      )
      const [routeOpen, setRouteOpen] = React.useState(false)
      React.useEffect(() => {
        if (!routeOpen) return
        const closeOnEscape = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') setRouteOpen(false)
        }
        document.addEventListener('keydown', closeOnEscape)
        return () => document.removeEventListener('keydown', closeOnEscape)
      }, [routeOpen])
      if (status === undefined) return null
      const transport = status.mode
      const networkOnline = status.state === 'connected' && transport !== 'Disconnected'
      const reconnecting = status.state === 'connecting' || status.state === 'reconnecting'
      const networkLabel = transport === 'P2P'
        ? t('remoteNetworkP2p')
        : transport === 'TURN'
          ? t('remoteNetworkTurn')
          : transport === 'Relay'
            ? t('remoteNetworkRelay')
            : transport === 'LAN'
              ? t('remoteNetworkLan')
              : t('remoteNetworkOffline')
      const routeVia = transport === 'P2P'
        ? t('connectionRouteP2p')
        : transport === 'TURN'
          ? t('connectionRouteTurn')
          : transport === 'Relay'
            ? t('connectionRouteRelay')
            : t('connectionRouteLan')
      const routeViaDetail = transport === 'P2P'
        ? t('connectionRouteP2pDetail')
        : transport === 'TURN'
          ? t('connectionRouteTurnDetail')
          : transport === 'Relay'
            ? t('connectionRouteRelayDetail')
            : t('connectionRouteLanDetail')
      const detailValue = (value: string | number | undefined): string => value === undefined || value === ''
        ? t('notProvided')
        : String(value)
      const candidateLabel = (value: string | undefined): string => value === 'host'
        ? t('candidateHost')
        : value === 'srflx'
          ? t('candidateSrflx')
          : value === 'prflx'
            ? t('candidatePrflx')
            : value === 'relay'
              ? t('candidateRelay')
              : detailValue(value)
      const fact = (label: string, value: string, mono = false): unknown => React.createElement('div', null,
        React.createElement('dt', null, label),
        React.createElement('dd', { className: mono ? 'isMono' : undefined, title: mono ? value : undefined }, value))
      const controlStateLabel = status.controlChannelState === 'connecting'
        ? t('controlStateConnecting')
        : status.controlChannelState === 'open'
          ? t('controlStateOpen')
          : status.controlChannelState === 'closing'
            ? t('controlStateClosing')
            : status.controlChannelState === 'closed'
              ? t('controlStateClosed')
              : t('notProvided')
      const host = status.host
      const preferred = status.preferredTransports.length === 0
        ? t('notProvided')
        : status.preferredTransports.map(value => transportLabel(value, t)).join(' → ')
      const webRtc = status.webRtc
      return React.createElement('div', {
        className: 'dshRemoteSessionHeader dshRemoteBrowserSessionHeader',
        role: 'status',
        'data-connection-mode': transport,
      },
      React.createElement('div', { className: 'dshRemoteHeaderContent dshRemoteBrowserHeaderContent' },
      React.createElement('svg', {
        viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, React.createElement('rect', { x: 3, y: 4, width: 18, height: 13, rx: 2 }), React.createElement('path', { d: 'M8 21h8M12 17v4' })),
      React.createElement('span', { className: 'dshRemoteModePrefix' }, t('remoteWebTitle')),
      React.createElement('span', { className: 'dshRemoteSessionTarget' }, host.name || props.hostName),
      React.createElement('button', {
        type: 'button',
        className: `dshRemoteNetwork${reconnecting ? ' isReconnecting' : networkOnline ? ' isOnline' : ' isOffline'}`,
        title: t('connectionRouteTitle'),
        'aria-label': networkLabel,
        disabled: reconnecting ? false : !networkOnline,
        'aria-haspopup': 'dialog',
        'aria-expanded': routeOpen,
      onClick: () => setRouteOpen(value => !value),
      }, React.createElement('i', { 'aria-hidden': true }),
      React.createElement('span', { className: 'dshRemoteNetworkLabel' },
        reconnecting
          ? t(status.state === 'connecting' ? 'connecting' : 'reconnecting')
          : networkLabel)),
      networkOnline
        ? React.createElement(RemoteHeaderEncryptedIcon, { label: t('browserLinkShortEncrypted') })
        : null),
      !routeOpen ? null : React.createElement('div', {
        className: 'dshRemoteRouteBackdrop',
        role: 'presentation',
        onMouseDown: (event: MouseEvent) => { if (event.target === event.currentTarget) setRouteOpen(false) },
      }, React.createElement('section', {
        className: 'dshRemoteRoutePanel',
        role: 'dialog',
        'aria-label': t('connectionRouteTitle'),
      }, React.createElement('header', null,
        React.createElement('strong', null, t('connectionRouteTitle')),
        React.createElement('button', { type: 'button', 'aria-label': t('close'), onClick: () => setRouteOpen(false) }, '×')),
      React.createElement('ol', null,
        React.createElement('li', null,
          React.createElement('small', null, t('connectionRouteFrom')),
          React.createElement('strong', null, t('connectionRouteCurrentDevice')),
          React.createElement('span', null, t('browserLinkServerDetail'))),
        React.createElement('li', null,
          React.createElement('small', null, t('connectionRouteVia')),
          React.createElement('strong', null, routeVia),
          React.createElement('span', null, routeViaDetail)),
        React.createElement('li', null,
          React.createElement('small', null, t('connectionRouteTo')),
          React.createElement('strong', null, host.name || props.hostName),
          React.createElement('span', null, `${host.platform === undefined || host.platform === '' ? '' : `${host.platform} · `}${shortDeviceId(host.deviceId)}`))),
      React.createElement('section', { className: 'dshRemoteRouteSection' },
        React.createElement('h3', null, t('connectionDetailsConnection')),
        React.createElement('dl', null,
          fact(t('connectionId'), detailValue(status.connectionId), true),
          fact(t('connectedAt'), status.connectedAt === undefined ? t('notProvided') : formatLocalTime(status.connectedAt)),
          fact(t('preferredTransports'), preferred),
          fact(t('browserLinkServer'), window.location.origin, true),
          fact(t('browserBridgeControl'), controlStateLabel))),
      webRtc === undefined ? null : React.createElement('section', { className: 'dshRemoteRouteSection' },
        React.createElement('h3', null, t('connectionDetailsWebRtc')),
        React.createElement('dl', null,
          fact(t('peerState'), `${webRtc.connectionState} · ICE ${webRtc.iceConnectionState}`),
          fact(t('dataChannel'), detailValue(webRtc.dataChannelState)),
          fact(t('localCandidate'), candidateLabel(webRtc.localCandidateType)),
          fact(t('remoteCandidate'), candidateLabel(webRtc.remoteCandidateType)),
          fact(t('localAddress'), detailValue(webRtc.localAddress), true),
          fact(t('remoteAddress'), detailValue(webRtc.remoteAddress), true),
          fact(t('networkProtocol'), detailValue(webRtc.protocol?.toUpperCase())),
          fact(t('relayProtocol'), detailValue(webRtc.relayProtocol?.toUpperCase())),
          fact(t('roundTripTime'), webRtc.currentRoundTripTimeMs === undefined
            ? t('notProvided')
            : `${webRtc.currentRoundTripTimeMs.toLocaleString()} ms`),
          fact(t('availableBitrate'), webRtc.availableOutgoingBitrate === undefined
            ? t('notProvided')
            : formatBitrate(webRtc.availableOutgoingBitrate)),
          fact(t('bytesSent'), webRtc.bytesSent === undefined ? t('notProvided') : formatByteSize(webRtc.bytesSent)),
          fact(t('bytesReceived'), webRtc.bytesReceived === undefined ? t('notProvided') : formatByteSize(webRtc.bytesReceived)))),
      React.createElement('p', null, t('browserLinkEncrypted')))))
    }

    function hideLocalSessionActions(): () => void {
      const selector = 'button,a,[role="button"]'
      const hiddenAttribute = 'data-dsh-remote-hidden-action'
      const localAction = /(?:open|打开).{0,12}vs\s*code|vs\s*code.{0,12}(?:open|打开)|session\s*logs?|download.{0,12}session\s*logs?|会话日志|下载.{0,8}日志/i
      const inspect = (root: ParentNode): void => {
        const candidates = root instanceof Element && root.matches(selector)
          ? [root, ...Array.from(root.querySelectorAll(selector))]
          : Array.from(root.querySelectorAll(selector))
        for (const candidate of candidates) {
          if (candidate.closest('.dshRemoteSessionHeader') !== null) continue
          const label = [
            candidate.getAttribute('aria-label'),
            candidate.getAttribute('title'),
            candidate.getAttribute('data-tooltip'),
            candidate.textContent,
          ].filter(Boolean).join(' ')
          if (localAction.test(label)) candidate.setAttribute(hiddenAttribute, '')
        }
      }
      inspect(document.body)
      const observer = new MutationObserver(records => {
        for (const record of records) {
          if (record.type === 'attributes') inspect(record.target as Element)
          for (const node of Array.from(record.addedNodes)) {
            if (node instanceof Element) inspect(node)
          }
        }
      })
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['aria-label', 'title', 'data-tooltip'],
      })
      return () => {
        observer.disconnect()
        document.querySelectorAll(`[${hiddenAttribute}]`).forEach(element => element.removeAttribute(hiddenAttribute))
      }
    }


    function installStyle(): () => void {
      const style = document.createElement('style')
      style.dataset.plugin = clientModuleId
      style.dataset.pluginCss = 'dsh-remote'
      style.textContent = [
        'html.dshRemoteTargetActive button[aria-label="添加工作区"],html.dshRemoteTargetActive button[aria-label="Add workspace"]{display:none!important}',
        'html.dshRemoteCodexTargetActive [data-composer-card] button[aria-haspopup="listbox"][aria-label="指令"],html.dshRemoteCodexTargetActive [data-composer-card] button[aria-haspopup="listbox"][aria-label="Commands"]{display:none!important}',
        '[data-dsh-remote-hidden-action]{display:none!important}',
        // The 0.1.6 right sidebar occupies the same shell header area as the
        // remote status strip. Hide the strip while that sidebar is expanded;
        // the sidebar itself remains the active context for terminal/files.
        ':has([data-sidebar-right-open]) .dshRemoteSessionHeader{display:none!important}',
        // TerminalRecovery renders a retry action in the conversation header.
        // A failed remote terminal is reported when its tab is opened/closed;
        // keeping this background recovery action out of the top-left header
        // avoids overlapping the session controls.
        '[title^="恢复终端失败"],[title^="Terminal recovery failed"]{display:none!important}',
        '.dshRemoteTerminalUnavailable{box-sizing:border-box;margin:12px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);font-size:13px;line-height:1.5}',
        '.dshRemoteModeButton{min-height:36px;border:0;background:transparent;color:var(--dsw-alias-label-primary);display:flex;align-items:center;gap:8px;padding:0 10px;border-radius:8px}.dshRemoteModeButton:is(button){cursor:pointer}',
        '.dshRemoteModeButton:is(button):hover{background:var(--dsw-alias-interactive-bg-hover)}',
        '.dshRemoteSidebarEntry{box-sizing:border-box;position:relative;min-width:0;display:block;overflow:hidden}.dshRemoteSidebarEntry .dshRemoteModeButton{box-sizing:border-box;width:100%;min-width:0}.dshRemoteSidebarEntry.isWide{width:calc(100% + 8px);height:34px;margin:4px -4px}.dshRemoteSidebarEntry.isWide .dshRemoteModeButton{height:34px;min-height:34px;padding:6px 48px 6px 10px;border-radius:12px}.dshRemoteSidebarEntry.isRail{width:36px;height:54px}.dshRemoteSidebarEntry.isRail .dshRemoteModeButton{width:36px;height:36px;min-height:36px;justify-content:center;gap:0;margin:8px 0 10px;padding:0;border-radius:50%}.dshRemoteSidebarEntry.isActive .dshRemoteModeButton{color:var(--dsw-alias-label-secondary);background:transparent}.dshRemoteSidebarLabel{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dshRemoteExitLink{position:absolute;top:50%;right:10px;transform:translateY(-50%);white-space:nowrap;border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:0;font:inherit;font-size:12px;line-height:20px;cursor:pointer}.dshRemoteExitLink:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}.dshRemoteExitLink:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:2px}.dshRemoteExitLink:disabled{opacity:.45;cursor:default;text-decoration:none}',
        '.dshRemoteComputerIcon{box-sizing:border-box;width:18px;height:18px;flex:0 0 18px;color:var(--dsw-alias-label-secondary)}',
        '.dshRemoteNetwork.isReconnecting{color:#f0a020;border-color:rgba(240,160,32,.55);cursor:pointer}.dshRemoteSessionHeader{box-sizing:border-box;position:fixed;z-index:25;top:12px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 360px);height:28px;display:inline-flex;align-items:center;gap:7px;color:var(--dsw-alias-label-secondary);font-size:12px;white-space:nowrap;overflow:hidden}.dshRemoteSessionHeader>svg{width:15px;height:15px;flex:0 0 auto}.dshRemoteModePrefix{flex:0 0 auto}.dshRemoteSessionTarget{flex:0 1 auto;min-width:0;max-width:260px;overflow:hidden;text-overflow:ellipsis}.dshRemoteNetwork{flex:0 0 auto;border:0;background:transparent;color:inherit;font:inherit;padding:3px 2px;display:inline-flex;align-items:center;gap:5px;cursor:pointer}.dshRemoteNetwork:hover:not(:disabled){color:var(--dsw-alias-label-primary);text-decoration:underline}.dshRemoteNetwork:disabled{cursor:default}.dshRemoteNetwork>i{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary)}.dshRemoteNetwork.isOnline>i{background:var(--dsw-alias-state-success-primary)}.dshRemoteNetwork.isOffline{color:var(--dsw-alias-state-error-primary)}.dshRemoteNetwork.isOffline>i{background:currentColor}.dshRemoteEncrypted{flex:0 0 auto;color:var(--dsw-alias-label-tertiary)}.dshRemoteNetwork:focus-visible,.dshRemoteRoutePanel>header button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.dshRemoteRouteBackdrop{position:fixed;inset:0;z-index:26}.dshRemoteRoutePanel{box-sizing:border-box;position:absolute;top:48px;right:28px;width:min(680px,calc(100vw - 32px));max-height:calc(100vh - 72px);overflow:auto;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:16px;white-space:normal}.dshRemoteRoutePanel>header{position:sticky;top:-16px;z-index:1;display:flex;align-items:center;justify-content:space-between;margin:-16px -16px 0;padding:16px;background:var(--dsw-alias-bg-layer-1)}.dshRemoteRoutePanel>header strong{font-size:14px}.dshRemoteRoutePanel>header button{width:28px;height:28px;border:0;border-radius:7px;background:transparent;color:inherit;font-size:20px;cursor:pointer}.dshRemoteRoutePanel>header button:hover{background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteRoutePanel ol{display:flex;align-items:stretch;margin:12px 0 0;padding:0 0 16px;border-bottom:1px solid var(--dsw-alias-border-l2);list-style:none}.dshRemoteRoutePanel li{position:relative;min-width:0;flex:1;display:flex;flex-direction:column;gap:4px;padding-right:20px}.dshRemoteRoutePanel li:not(:last-child)::after{content:"→";position:absolute;right:7px;top:21px;color:var(--dsw-alias-label-tertiary)}.dshRemoteRoutePanel li small{color:var(--dsw-alias-label-tertiary)}.dshRemoteRoutePanel li strong,.dshRemoteRoutePanel li span{overflow:hidden;text-overflow:ellipsis}.dshRemoteRoutePanel li strong{font-size:13px}.dshRemoteRoutePanel li span{color:var(--dsw-alias-label-secondary);font-size:11px}.dshRemoteRouteSection{padding-top:16px}.dshRemoteRouteSection h3{margin:0 0 10px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}.dshRemoteRouteSection dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 24px;margin:0}.dshRemoteRouteSection dl>div{min-width:0;display:grid;grid-template-columns:minmax(104px,auto) minmax(0,1fr);gap:10px;padding:7px 0;border-bottom:1px solid var(--dsw-alias-border-l2);font-size:12px;line-height:1.45}.dshRemoteRouteSection dt{color:var(--dsw-alias-label-tertiary)}.dshRemoteRouteSection dd{min-width:0;margin:0;text-align:right;overflow-wrap:anywhere}.dshRemoteRouteSection dd.isMono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}.dshRemoteRoutePanel>p{margin:16px 0 0;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}@media(max-width:620px){.dshRemoteSessionHeader{top:8px;max-width:calc(100vw - 112px)}.dshRemoteSessionHeader>svg{display:none}.dshRemoteSessionTarget{max-width:130px}.dshRemoteEncrypted{display:none}.dshRemoteRoutePanel{top:42px;right:12px;max-height:calc(100vh - 56px)}.dshRemoteRoutePanel ol{flex-direction:column;gap:18px}.dshRemoteRoutePanel li:not(:last-child)::after{content:"↓";top:auto;right:auto;bottom:-16px;left:3px}.dshRemoteRouteSection dl{grid-template-columns:1fr}.dshRemoteRouteSection dl>div{grid-template-columns:1fr;gap:2px}.dshRemoteRouteSection dd{text-align:left}}',
        // Both the DSH-client header and the browser-workspace header share this compact,
        // right-anchored layout. The right inset reserves the native SessionPanelToggle
        // ("background tasks") controls; narrow screens shrink the content rather than
        // covering the session title or those controls.
        '.dshRemoteSessionHeader{box-sizing:border-box;position:fixed;z-index:25;top:12px;left:auto;right:300px;transform:none;max-width:calc(100vw - 420px);height:28px;display:flex;justify-content:flex-end;align-items:center;gap:0;color:var(--dsw-alias-label-secondary);font-size:12px;white-space:nowrap;overflow:visible;pointer-events:none;padding:0;border:0;border-radius:0;background:transparent}.dshRemoteHeaderContent{box-sizing:border-box;height:28px;max-width:100%;display:inline-flex;align-items:center;gap:7px;color:inherit;font-size:12px;white-space:nowrap;overflow:hidden;pointer-events:auto}.dshRemoteHeaderContent>svg{width:15px;height:15px;flex:0 0 auto}.dshRemoteEncryptedIcon{flex:0 0 auto;display:inline-flex;align-items:center;color:var(--dsw-alias-label-tertiary)}.dshRemoteEncryptedIcon>svg{width:12px;height:12px}.dshRemoteRouteBackdrop{pointer-events:auto}@media(max-width:1100px){.dshRemoteHeaderContent .dshRemoteModePrefix{display:none}.dshRemoteHeaderContent .dshRemoteSessionTarget{max-width:140px}}@media(max-width:760px){.dshRemoteSessionHeader{right:150px;max-width:calc(100vw - 270px)}.dshRemoteHeaderContent{max-width:100%;padding:3px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}.dshRemoteHeaderContent .dshRemoteEncryptedIcon{display:none}.dshRemoteHeaderContent .dshRemoteSessionTarget{max-width:120px}}@media(max-width:620px){.dshRemoteSessionHeader{top:8px;right:150px;max-width:calc(100vw - 270px)}.dshRemoteHeaderContent{max-width:100%}.dshRemoteHeaderContent>svg{display:none}.dshRemoteHeaderContent .dshRemoteSessionTarget{max-width:110px}}@media(max-width:540px){.dshRemoteSessionHeader{right:133px;max-width:calc(100vw - 253px)}.dshRemoteHeaderContent .dshRemoteSessionTarget{display:none}}@media(max-width:450px){.dshRemoteHeaderContent{padding:0;border:0;background:transparent}.dshRemoteHeaderContent .dshRemoteNetworkLabel{display:none}.dshRemoteHeaderContent .dshRemoteNetwork{box-sizing:border-box;width:20px;height:20px;padding:0;justify-content:center;border:1px solid var(--dsw-alias-border-l1);border-radius:50%;background:var(--dsw-alias-bg-layer-1)}}',
        '.dshRemoteModeButton:focus-visible,.dshRemotePage button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
        '.dshRemotePage{width:min(720px,100%);max-height:min(760px,calc(100vh - 40px));display:flex;flex-direction:column;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:14px;overflow:hidden;animation:dshRemotePageIn .18s cubic-bezier(.25,1,.5,1)}',
        '.dshRemotePageHeader{min-height:72px;display:flex;align-items:center;justify-content:space-between;gap:24px;padding:14px 24px;border-bottom:1px solid var(--dsw-alias-border-l2)}.dshRemotePageIntro{min-width:0;flex:1}.dshRemotePageHeader strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:18px;line-height:1.4}.dshRemotePageHeader p{min-width:0;max-width:70ch;margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:13px;line-height:1.5}.dshRemotePageActions{flex:0 0 auto;display:flex;align-items:center;gap:4px}.dshRemotePageActions>button{height:40px;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;border:0;border-radius:8px;background:transparent;color:inherit;line-height:1;cursor:pointer}.dshRemotePageActions>button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.dshRemotePageActions>button:disabled{opacity:.45;cursor:default}.dshRemotePageBack,.dshRemotePageRefresh{min-width:48px;padding:0 10px;font:inherit;font-size:13px}.dshRemotePageBack{color:var(--dsw-alias-label-secondary)!important}.dshRemotePageClose{width:40px;padding:0;font-size:24px}',
        '.dshRemotePageBody{padding:24px;overflow:auto;display:flex;flex-direction:column;gap:24px}.dshRemotePageBody button{font:inherit;color:inherit}',
        '.dshRemotePageTitleRow{display:flex;align-items:center;gap:10px;min-width:0}.dshRemotePageTitleRow>strong{min-width:0;flex:0 1 auto}',
        '.dshRemoteSectionHeading{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:10px}.dshRemoteSectionTitle{min-width:0;display:flex;align-items:center;gap:10px}.dshRemoteSectionTitle>strong{font-size:14px}.dshRemoteSectionActions{display:flex;align-items:center;gap:14px}.dshRemoteSectionActions>button{border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:5px 0;font-size:12px}.dshRemoteSectionActions>button:hover:not(:disabled){color:var(--dsw-alias-label-primary);text-decoration:underline}',
        '.dshRemoteSectionTitle{flex:1}.dshRemoteSectionTitle>.dshRemoteConnectedMenu{margin-left:auto}',
        '.dshRemoteSectionHeading .dshRemoteSectionTitle>strong{display:inline-flex;align-items:center;height:24px;line-height:24px}.dshRemoteSectionHeading .dshRemoteHostControlToggle{height:24px;line-height:24px}.dshRemoteSectionHeading .dshRemoteHostControlToggle>span{display:inline-flex;align-items:center;height:24px;line-height:24px}.dshRemoteSectionHeading .dshRemotePageActions{height:24px}.dshRemoteSectionHeading .dshRemotePageActions>button{height:24px;line-height:24px;display:inline-flex;align-items:center;padding:0 4px}.dshRemoteSectionHeading .dshRemoteConnectedMenu{height:24px;display:flex;align-items:center}.dshRemoteSectionHeading .dshRemoteConnectedCount{height:24px;line-height:24px;display:inline-flex;align-items:center}',
        '.dshRemoteAcpSetting{display:block!important;width:100%;padding:0}.dshRemoteAcpSetting>summary{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;cursor:pointer;list-style:none}.dshRemoteAcpSetting>summary::-webkit-details-marker{display:none}.dshRemoteAcpSetting>summary::after{content:"⌄";color:var(--dsw-alias-label-secondary);transition:transform .18s ease-out}.dshRemoteAcpSetting[open]>summary::after{transform:rotate(180deg)}.dshRemoteAcpSummaryText{min-width:0}.dshRemoteAcpSummaryText strong{display:block}.dshRemoteAcpSummaryText p{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.4}.dshRemoteAcpCheckLink{grid-column:2;grid-row:1;color:var(--dsw-alias-brand-primary);font-size:12px;text-decoration:underline;text-underline-offset:3px}.dshRemoteAcpCheckLink:hover{color:var(--dsw-alias-label-primary)}.dshRemoteAcpCheckResult{grid-column:3;grid-row:1;font-size:11px;line-height:1.4;white-space:nowrap}.dshRemoteAcpCheckResult.isPassed{color:var(--dsw-alias-state-success-primary)}.dshRemoteAcpCheckResult.isFailed{color:var(--dsw-alias-state-danger-primary)}.dshRemoteAcpList{display:flex;flex-direction:column;gap:0;margin-top:12px;padding-top:0;border-top:0}.dshRemoteAcpList>.dshRemoteAuthorizationSetting{display:grid;width:100%;grid-template-columns:minmax(0,1fr) auto auto auto auto;align-items:center;column-gap:18px;line-height:1.4}.dshRemoteAcpList>.dshRemoteAuthorizationSetting>span:first-child{min-width:0;line-height:1.4}.dshRemoteAcpList>.dshRemoteAuthorizationSetting>input{grid-column:4;grid-row:1}',
        '.dshRemoteAcpAddLink{align-self:flex-start;margin-top:12px;color:var(--dsw-alias-brand-primary);font-size:12px;text-decoration:underline;text-underline-offset:3px}.dshRemoteAcpAddForm{display:grid;grid-template-columns:minmax(100px,.8fr) minmax(140px,1fr) minmax(100px,1fr) auto;gap:8px;margin-top:12px}.dshRemoteAcpAddForm input{min-width:0;height:34px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:inherit;padding:0 10px}.dshRemoteAcpAddForm button{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);padding:0 12px;cursor:pointer;font:inherit;font-size:12px}.dshRemoteAcpAddForm button:hover{background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteAcpRemoveLink{grid-column:3;grid-row:1;color:var(--dsw-alias-label-secondary);font-size:12px;text-decoration:underline;text-underline-offset:3px}.dshRemoteAcpRemoveLink:hover{color:var(--dsw-alias-state-danger-primary)}',
        '.dshRemoteAcpCheckResult.isPassed,.dshRemoteAcpCheckResult.isFailed{color:var(--dsw-alias-label-secondary)}',
        '.dshRemoteAcpList>.dshRemoteAuthorizationSetting{grid-template-columns:minmax(0,1fr) 190px 40px 56px;column-gap:18px}.dshRemoteAcpCheckCell{grid-column:2;display:flex;align-items:center;gap:10px;min-width:0}.dshRemoteAcpCheckLink,.dshRemoteAcpRemoveLink{justify-self:start}.dshRemoteAcpCheckResult{position:static}',
        '.dshRemoteAcpCheckLink.isPassed{color:var(--dsw-alias-state-success-primary)}.dshRemoteAcpCheckLink.isFailed{color:var(--dsw-alias-state-danger-primary)}.dshRemoteAcpCheckLink.isChecking{color:var(--dsw-alias-label-secondary)}',
        '.dshRemoteCancelWorkspace{min-height:36px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:6px 0;cursor:pointer}.dshRemoteCancelWorkspace:hover:not(:disabled){color:var(--dsw-alias-label-primary);text-decoration:underline}.dshRemoteCancelWorkspace:disabled{opacity:.5;cursor:default}',
        '.dshRemoteHostList{display:flex;flex-direction:column;border-top:1px solid var(--dsw-alias-border-l2);max-height:296px;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable}.dshRemoteHostList.isCollapsed{max-height:none;overflow-y:visible}.dshRemoteHostList>button{min-height:58px;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:16px;text-align:left;border:0;border-bottom:1px solid var(--dsw-alias-border-l2);background:transparent;padding:10px 4px;cursor:pointer}.dshRemoteHostList>button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteHostList>button:disabled{opacity:.5;cursor:default}.dshRemoteHostList>button[aria-current="true"]{background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteHostList>button>span{min-width:0;display:flex;flex-direction:column;gap:3px}.dshRemoteHostList>button strong{font-size:14px;font-weight:500}.dshRemoteHostList small{color:var(--dsw-alias-label-secondary);font-size:12px}',
        '.dshRemoteConnectedMenu{position:relative;flex:0 0 auto;margin-right:4px}.dshRemoteConnectedCount{appearance:none;display:inline-flex;align-items:center;justify-content:center;height:22px;border:0;border-radius:999px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);box-shadow:0 1px 2px rgba(0,0,0,.18),0 0 0 1px rgba(255,255,255,.04) inset;padding:0 10px;font:inherit;font-size:11px;font-weight:500;line-height:17px;white-space:nowrap;cursor:default}.dshRemoteConnectedCount.isOnline{color:var(--dsw-alias-state-success-primary)}.dshRemoteConnectedCount.isInteractive{cursor:pointer}.dshRemoteConnectedCount.isInteractive:hover{filter:brightness(1.08)}.dshRemoteConnectedCount:disabled{opacity:1;cursor:default}.dshRemoteConnectedCount:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.dshRemoteConnectedPanel{position:absolute;top:calc(100% + 8px);right:0;z-index:4;width:min(320px,calc(100vw - 48px));max-height:min(280px,40vh);overflow:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-2);box-shadow:0 10px 28px rgba(0,0,0,.28);padding:10px 12px}.dshRemoteConnectedPanelTitle{display:block;margin:0 0 6px;color:var(--dsw-alias-label-primary);font-size:12px;font-weight:600}.dshRemoteClientList{display:flex;flex-direction:column}.dshRemoteClientRow{min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--dsw-alias-border-l2)}.dshRemoteClientRow:last-child{border-bottom:0}.dshRemoteClientRow>span{min-width:0;display:flex;flex-direction:column;gap:2px}.dshRemoteClientRow strong{font-size:13px;font-weight:500}.dshRemoteClientRow small{color:var(--dsw-alias-label-secondary);font-size:11px}.dshRemoteClientOnline{display:inline-flex;align-items:center;gap:6px;color:var(--dsw-alias-state-success-primary)!important}.dshRemoteClientOnline::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}',
        '.dshRemoteConnectedCount{height:auto;border-radius:0;background:transparent;box-shadow:none;padding:0 4px;text-decoration:underline;text-decoration-color:color-mix(in srgb,currentColor 45%,transparent);text-underline-offset:3px}.dshRemoteConnectedCount.isInteractive:hover{filter:none;text-decoration-color:currentColor}.dshRemoteConnectedCount:focus-visible{outline-offset:3px;border-radius:3px}',
        '.dshRemoteProgress{display:flex;flex-direction:column;gap:8px;margin:12px 0;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2)}.dshRemoteProgressHeader{display:flex;align-items:center;justify-content:space-between;gap:12px}.dshRemoteProgressHeader strong{font-size:13px;font-weight:600}.dshRemoteProgressHeader span{color:var(--dsw-alias-label-secondary);font-size:12px}.dshRemoteProgressBar{height:6px;overflow:hidden;border-radius:999px;background:var(--dsw-alias-bg-layer-3)}.dshRemoteProgressBar>span{display:block;width:100%;height:100%;border-radius:inherit;background:var(--dsw-alias-brand-primary);transform-origin:left center;transition:transform .22s ease-out}[dir="rtl"] .dshRemoteProgressBar>span{transform-origin:right center}.dshRemoteProgress p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.45}.dshRemoteProgressRoute{font-weight:500}.dshRemoteProgressRoute .isActive{color:var(--dsw-alias-state-success-primary);font-weight:700}.dshRemoteProgressRouteArrow{color:var(--dsw-alias-label-tertiary)}@media(prefers-reduced-motion:reduce){.dshRemoteProgressBar>span{transition:none}}',
        '.dshRemoteBrowser{display:flex;flex-direction:column}.dshRemoteCrumbs{display:flex;align-items:center;gap:4px;overflow:auto;padding:2px 0 10px}.dshRemoteCrumbs>button{flex:0 0 auto;border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:5px 7px;border-radius:6px;cursor:pointer}.dshRemoteCrumbs>button:not(:last-child)::after{content:" /";color:var(--dsw-alias-label-tertiary)}.dshRemoteCrumbs>button:disabled{color:var(--dsw-alias-label-primary);font-weight:600}',
        '.dshRemoteWorkspaceLists{overflow:visible}',
        '.dshRemoteDirectoryList{min-height:72px;display:flex;flex-direction:column;border-top:1px solid var(--dsw-alias-border-l2)}.dshRemoteDirectoryList>button{min-height:52px;display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:10px;text-align:left;border:0;border-bottom:1px solid var(--dsw-alias-border-l2);background:transparent;padding:8px 4px;cursor:pointer}.dshRemoteDirectoryList>button:hover,.dshRemoteDirectoryList>button.isSelected{background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteDirectoryList>button.isSelected{color:var(--dsw-alias-label-primary)}.dshRemoteDirectoryList>button>span:first-child,.dshRemoteDirectoryList>button>.dshRemoteWorkspaceIcon{grid-row:1/3}.dshRemoteWorkspaceIcon{box-sizing:border-box;width:22px;height:22px;align-self:center;object-fit:contain}.dshRemoteWorkspaceIcon.isGpt{border-radius:6px}.dshRemoteDirectoryList>button>span:not(:first-child),.dshRemoteDirectoryList>button>small{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dshRemoteDirectoryList>button>small{grid-column:2;color:var(--dsw-alias-label-secondary)}.dshRemoteDirectoryList>p,.dshRemoteHint{margin:12px 0;color:var(--dsw-alias-label-secondary);font-size:13px}',
        '.dshRemoteAddWorkspace{box-sizing:border-box;width:40px;height:40px;display:inline-grid;place-items:center;flex:0 0 auto;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);padding:0;cursor:pointer}.dshRemoteAddWorkspace:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteAddWorkspace:disabled{opacity:.5;cursor:default}.dshRemoteAddWorkspaceIcon{width:20px;height:20px}.dshRemoteCodexWorkspaceGroup{margin-top:16px}.dshRemoteWorkspaceSourceHeading{min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 4px 7px}.dshRemoteWorkspaceSourceText{min-width:0;display:flex;flex-direction:column;gap:2px}.dshRemoteWorkspaceSourceText>strong{font-size:13px}.dshRemoteWorkspaceSourceText>small{color:var(--dsw-alias-label-secondary);font-size:11px}.dshRemoteCodexWorkspaceList{min-height:0}.dshRemoteDirectoryList>.dshRemoteWorkspaceMore,.dshRemoteCodexWorkspaceGroup>.dshRemoteWorkspaceMore{box-sizing:border-box;width:100%;min-height:48px;display:flex;align-items:center;justify-content:center;border:0;border-bottom:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);padding:8px 4px;text-align:center;font-size:16px;cursor:pointer}.dshRemoteWorkspaceMore>span{display:block;line-height:1;transform:translateY(-2px)}.dshRemoteWorkspaceMore:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:transparent}.dshRemoteWorkspaceMore:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}.dshRemoteWorkspaceMore:disabled{opacity:.5;cursor:default}',
        '.dshRemotePreviewAction,.dshRemotePreviewForm{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap}.dshRemotePreviewForm input{width:90px;color:inherit;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);padding:6px}.dshRemotePreviewForm [role=alert]{max-width:360px;white-space:normal}.dshRemoteDevelopmentSettings{margin:16px 0}.dshRemoteDevelopmentSettings .dshRemotePathField{margin:8px 0}.dshRemoteDevelopmentSettings .dshRemotePortsRow{display:flex;gap:8px;align-items:stretch}.dshRemoteDevelopmentSettings .dshRemotePortsRow>input{flex:1;min-width:0;min-height:40px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-3);color:inherit;padding:0 12px;font:inherit}.dshRemoteDevelopmentSettings button{min-height:36px;color:inherit;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:6px 12px;white-space:nowrap}',
        '.dshRemoteFolderBrowser{margin-top:14px}.dshRemoteFolderBrowser>p,.dshRemoteFolderList>p{margin:12px 0;color:var(--dsw-alias-label-secondary);font-size:13px}.dshRemoteFolderList{max-height:260px;overflow:auto;border-block:1px solid var(--dsw-alias-border-l2)}.dshRemoteFolderList>button{width:100%;min-height:42px;display:flex;align-items:center;gap:9px;border:0;border-bottom:1px solid var(--dsw-alias-border-l2);background:transparent;padding:7px 6px;text-align:left;cursor:pointer}.dshRemoteFolderList>button:hover{background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteFolderBrowser>small{display:block;margin-top:8px;color:var(--dsw-alias-state-warn-label)}',
        '.dshRemotePathField{display:flex;flex-direction:column;gap:6px;margin-top:20px}.dshRemotePathField>span{font-size:13px;font-weight:600}.dshRemotePathField>input{min-height:40px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-3);color:inherit;padding:0 12px;font:inherit}.dshRemotePathField>small{color:var(--dsw-alias-label-secondary)}',
        '.dshRemoteOpenBar{position:sticky;bottom:-96px;display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:20px;padding:14px 0;background:var(--dsw-alias-bg-layer-1);border-top:1px solid var(--dsw-alias-border-l2)}.dshRemoteOpenBar>div{min-width:0;display:flex;flex-direction:column;gap:3px}.dshRemoteOpenBar span{color:var(--dsw-alias-label-secondary);font-size:12px}.dshRemoteOpenBar strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.dshRemoteOpenBar>button,.dshRemoteEnable>button{min-height:40px;flex:0 0 auto;border:0;border-radius:8px;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-1);padding:8px 16px;cursor:pointer}.dshRemoteOpenBar>button:disabled,.dshRemoteEnable>button:disabled{opacity:.5;cursor:default}',
        '.dshRemoteEnable{box-sizing:border-box;width:min(440px,100%);max-width:100%;min-height:388px;margin:0 auto;display:flex;flex-direction:column;align-items:stretch;gap:10px}.dshRemoteEnable p{margin:0;color:var(--dsw-alias-label-secondary);line-height:1.5}',
        '.dshRemoteLoginTabs{width:min(440px,100%);display:flex;border-bottom:1px solid var(--dsw-alias-border-l2)}.dshRemoteLoginTabs>button{position:relative;min-height:38px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:6px 14px;font:inherit;font-size:13px;cursor:pointer}.dshRemoteLoginTabs>button:hover:not(:disabled){color:var(--dsw-alias-label-primary)}.dshRemoteLoginTabs>button.isActive{color:var(--dsw-alias-label-primary);font-weight:600}.dshRemoteLoginTabs>button.isActive::after{content:"";position:absolute;right:12px;bottom:-1px;left:12px;height:2px;border-radius:2px 2px 0 0;background:var(--dsw-alias-brand-primary)}.dshRemoteLoginTabs>button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px;border-radius:6px}',
        '.dshRemoteClientLogin{width:min(440px,100%);display:flex;flex-direction:column;gap:8px}.dshRemoteClientLogin input{min-height:40px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-3);color:inherit;padding:0 12px;font:inherit}.dshRemoteClientLogin button{align-self:flex-start;min-height:40px;border:0;border-radius:8px;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-1);padding:8px 16px;cursor:pointer}',
        '.dshRemoteQrLogin{width:min(440px,100%);display:flex;flex-direction:column;align-items:center;gap:8px;padding:6px 0 2px;text-align:center}.dshRemoteQrLogin img,.dshRemoteQrPlaceholder{box-sizing:border-box;width:200px;height:200px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:#fff;padding:8px}.dshRemoteQrOpen{display:flex;flex-direction:column;align-items:center;gap:5px;color:var(--dsw-alias-label-secondary);font-size:12px;text-decoration:none}.dshRemoteQrOpen:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}.dshRemoteQrOpen:hover img{border-color:var(--dsw-alias-label-dimmed)}.dshRemoteQrOpen:focus-visible{border-radius:12px;outline:2px solid var(--dsw-alias-brand-primary);outline-offset:3px}.dshRemoteQrPlaceholder{display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary)}.dshRemoteQrLogin>strong{font-size:14px}.dshRemoteQrLogin>p{max-width:48ch;margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5}.dshRemoteQrLogin>.dshRemoteServiceAddress{margin-top:2px;color:var(--dsw-alias-label-tertiary)}.dshRemoteServerRow{display:flex;align-items:center;justify-content:center;min-width:0}.dshRemoteClientLogin .dshRemoteServerValue{align-self:center;min-height:0;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:0;border-radius:8px;background:transparent;color:inherit;padding:6px 10px;font:inherit;font-size:13px;cursor:pointer}.dshRemoteClientLogin .dshRemoteServerValue:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteClientLogin .dshRemoteServerValue:disabled{cursor:default;opacity:.45}.dshRemoteClientLogin .dshRemoteServerValue:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.dshRemoteServerInput{text-align:center}.dshRemoteServiceAddress>a{color:var(--dsw-alias-label-secondary);text-decoration:none}.dshRemoteServiceAddress>a:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}.dshRemoteQrLogin>button,.dshRemoteClientLogin>.dshRemoteLoginSwitch{min-height:32px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:4px 8px;font:inherit;font-size:12px;cursor:pointer}.dshRemoteQrLogin>button:hover,.dshRemoteClientLogin>.dshRemoteLoginSwitch:hover{color:var(--dsw-alias-label-primary);text-decoration:underline}.dshRemoteClientLogin>.dshRemoteLoginSwitch{align-self:flex-start;background:transparent;color:var(--dsw-alias-label-secondary);padding-left:0}',
        '.dshRemoteLoginTabs{box-sizing:border-box;width:100%}.dshRemoteLoginTabs>button{min-width:0;flex:1;display:flex;align-items:center;justify-content:center;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:center}.dshRemoteLoginTabs>button.isActive::after{right:0;left:0;border-radius:0}.dshRemoteClientLogin,.dshRemoteQrLogin{box-sizing:border-box;width:100%;height:300px;min-height:300px}.dshRemoteClientLogin{align-items:stretch;padding-top:16px}.dshRemoteClientLogin>button{align-self:stretch;width:100%}.dshRemoteQrLogin{padding-top:12px}',
        '.dshRemoteHostControlToggle{display:flex;align-items:center;gap:7px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:nowrap;cursor:default}.dshRemoteHostControlToggle>input{appearance:none;box-sizing:border-box;position:relative;width:32px;height:18px;flex:0 0 auto;margin:0;border:1px solid var(--dsw-alias-label-secondary);border-radius:999px;background:var(--dsw-alias-bg-layer-3);cursor:pointer;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2);transition:background .16s ease-out,border-color .16s ease-out,box-shadow .16s ease-out}.dshRemoteHostControlToggle>input::after{content:"";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .16s ease-out,background .16s ease-out}.dshRemoteHostControlToggle>input:checked{border-color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-primary);box-shadow:none}.dshRemoteHostControlToggle>input:checked::after{transform:translateX(14px);background:var(--dsw-alias-bg-layer-1)}.dshRemoteHostControlToggle>input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.dshRemoteHostControlToggle>input:disabled{opacity:.5;cursor:default}@media(prefers-reduced-motion:reduce){.dshRemoteHostControlToggle>input,.dshRemoteHostControlToggle>input::after{transition:none}}',
        '.dshRemoteAccountFooter{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:14px;color:var(--dsw-alias-label-secondary);font-size:12px}.dshRemoteAccountExit{flex:0 0 auto;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;padding:5px 0;font-size:12px;line-height:1.5;white-space:nowrap}.dshRemoteAccountExit:hover:not(:disabled){color:var(--dsw-alias-label-primary);text-decoration:underline}.dshRemoteAccountExit:disabled{opacity:.5;cursor:default;text-decoration:none}',
        '.dshRemoteLocalLink{align-self:flex-start;border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:4px 0;cursor:pointer}.dshRemoteLocalLink:hover{color:var(--dsw-alias-label-primary)}',
        '@keyframes dshRemotePageIn{from{opacity:0;transform:translateY(6px) scale(.99)}to{opacity:1;transform:none}}@media(prefers-reduced-motion:reduce){.dshRemotePage{animation:none}}@media(max-width:620px){.dshRemoteBackdrop{padding:12px}.dshRemotePage{max-height:calc(100vh - 24px)}.dshRemotePageHeader{gap:8px;padding:12px 16px}.dshRemotePage.hasSelectedHost .dshRemotePageBack{max-width:112px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dshRemoteSectionHeading{align-items:stretch;flex-direction:column;gap:8px}.dshRemoteSectionTitle{width:100%}.dshRemoteWorkspaceHeading{align-items:center;flex-direction:row}.dshRemoteSectionActions{width:100%;justify-content:space-between}.dshRemotePageBody{padding:20px 16px}.dshRemoteOpenBar{align-items:flex-end}.dshRemoteOpenBar>button{min-height:48px}}',
        '.dshRemoteBackdrop{position:fixed;inset:0;z-index:1000;background:var(--dsw-alias-bg-mask-3);display:grid;place-items:center;padding:20px}',
        '.dshRemoteDialog{width:min(460px,100%);max-height:80vh;overflow:auto;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:18px;display:grid;gap:12px;box-shadow:var(--dsw-shadow-lv2)}',
        '.dshRemoteDialog button,.dshRemoteDialog input{font:inherit;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:9px 10px;background:transparent;color:inherit}',
        '.dshRemoteDialog button:not(:disabled){cursor:pointer}.dshRemoteDialog button:disabled{opacity:.5}',
        '.dshRemoteHeader{display:flex;align-items:center;justify-content:space-between}.dshRemoteHeader button{border:0;font-size:22px;padding:0 6px}',
        '.dshRemoteDevices{display:grid;gap:8px}.dshRemoteDevices p{margin:4px 0;color:var(--dsw-alias-label-secondary)}',
        '.dshRemoteError{margin:0;color:var(--dsw-alias-state-error-primary)}',
        '.dshRemoteHostAccount{display:grid;gap:8px;border-top:1px solid var(--dsw-alias-border-l3);padding-top:12px}.dshRemoteHostAccount p{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px}',
        '.dshRemoteLogin{display:grid;grid-template-columns:1fr 1fr;gap:8px}.dshRemoteLogin button{grid-column:1/-1}',
        '.dshRemotePluginCard{list-style:none;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:12px;transition:border-color .16s,background .16s}',
        '.dshRemotePluginModern{box-sizing:border-box;width:100%;max-width:768px;box-shadow:none}.dshRemotePluginModern>.dshRemotePluginCardHeader{display:none}.dshRemotePluginModern>.dshRemotePluginCardBody{border-top:0;margin:0;padding:8px 20px}',
        '.dshRemotePluginCard:hover{border-color:var(--dsw-alias-label-dimmed)}.dshRemotePluginCard.isOpen{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}',
        '.dshRemotePluginCardHeader{display:flex;align-items:center}.dshRemotePluginCardToggle{appearance:none;width:100%;min-width:0;font:inherit;color:inherit;text-align:left;cursor:pointer;background:transparent;border:0;border-radius:12px;display:flex;align-items:center;gap:12px;padding:14px 16px}.dshRemotePluginCardToggle:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}',
        '.dshRemotePluginCardHeading{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}.dshRemotePluginCardHeading>strong{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600;line-height:1.4}.dshRemotePluginCardHeading>span{color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}.dshRemotePluginCardStatus{white-space:nowrap;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);border-radius:999px;padding:1px 8px;font-size:11px;font-weight:500;line-height:17px}.dshRemotePluginCardStatus.isOnline{color:var(--dsw-alias-state-success-primary)}.dshRemotePluginCardStatus.isReconnecting{color:var(--dsw-alias-state-warn-label)}.dshRemotePluginCardStatus.isOffline{color:var(--dsw-alias-state-error-primary)}.dshRemotePluginCardChevron{color:var(--dsw-alias-label-tertiary);font-size:18px;line-height:14px;transition:transform .16s}.dshRemotePluginCard.isOpen .dshRemotePluginCardChevron{transform:rotate(180deg)}',
        '.dshRemotePluginCardBody{border-top:1px solid var(--dsw-alias-border-l2);margin:0 16px;padding-bottom:8px}.dshRemoteSettings{display:flex;flex-direction:column;max-width:720px}.dshRemoteSettingsTop{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:12px 0}.dshRemoteSettingsState{margin:0;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}',
        '.dshRemoteHostIdentity{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:12px 0;border-top:1px solid var(--dsw-alias-border-l2);border-bottom:1px solid var(--dsw-alias-border-l2)}.dshRemoteHostIdentity>div{min-width:0;display:flex;flex-direction:column;gap:3px}.dshRemoteHostIdentity span{color:var(--dsw-alias-label-tertiary);font-size:12px}.dshRemoteHostIdentity strong,.dshRemoteHostIdentity code{min-width:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500}.dshRemoteHostIdentity code{font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-weight:400}',
        '.dshRemoteField{display:flex;flex-direction:column;gap:6px;padding:12px 0}.dshRemoteField+.dshRemoteField{border-top:1px solid var(--dsw-alias-border-l2)}.dshRemoteField label{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:1.5}.dshRemoteField input{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);height:34px;font:inherit;color:var(--dsw-alias-label-primary);border-radius:8px;padding:0 12px;font-size:13px;line-height:1.5}.dshRemoteField input:focus-visible{border-color:var(--dsw-alias-brand-primary);outline:none}.dshRemoteField input:disabled{color:var(--dsw-alias-label-tertiary);cursor:default}.dshRemoteField p{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}',
        '.dshRemoteAuthorizationSetting{border-top:1px solid var(--dsw-alias-border-l2);display:flex;align-items:center;justify-content:space-between;gap:20px;padding:12px 0}.dshRemoteAuthorizationSetting>div{min-width:0}.dshRemoteAuthorizationSetting strong{font-size:13px;font-weight:500}.dshRemoteAuthorizationSetting p{margin:3px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px}.dshRemoteAuthorizationSetting>input{appearance:none;position:relative;width:38px;height:22px;flex:0 0 auto;margin:0;border:1px solid var(--dsw-alias-label-secondary);border-radius:999px;background:var(--dsw-alias-bg-layer-3);cursor:pointer;box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2);transition:background .16s ease-out,border-color .16s ease-out,box-shadow .16s ease-out}.dshRemoteAuthorizationSetting>input::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .16s ease-out,background .16s ease-out}.dshRemoteAuthorizationSetting>input:checked{border-color:var(--dsw-alias-state-success-primary);background:var(--dsw-alias-state-success-primary);box-shadow:none}.dshRemoteAuthorizationSetting>input:checked::after{transform:translateX(16px);background:var(--dsw-alias-bg-layer-1)}.dshRemoteAuthorizationSetting>input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.dshRemoteAuthorizationSetting>input:disabled{opacity:.5;cursor:default}@media(prefers-reduced-motion:reduce){.dshRemoteAuthorizationSetting>input,.dshRemoteAuthorizationSetting>input::after{transition:none}}.dshRemoteCodexBinary{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:0 0 12px}.dshRemoteCodexBinary input{flex:1 1 320px;min-width:0;font:inherit;font-size:12px;padding:5px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary)}.dshRemoteCodexBinary input.isDiscovered{color:var(--dsw-alias-label-tertiary);cursor:default}.dshRemoteCodexBinary input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}.dshRemoteCodexBinary p{flex:1 1 100%;margin:0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}',
        '.dshRemoteAssociation{min-width:0;flex:1;display:flex;flex-direction:column;gap:4px}.dshRemoteAssociation>span{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}.dshRemoteAssociation strong{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:1.5}.dshRemoteAssociation p{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}',
        '.dshRemoteConnection{border-top:1px solid var(--dsw-alias-border-l2);display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 0}.dshRemoteConnectionSummary{min-width:0;display:flex;flex-direction:column;gap:4px}.dshRemoteConnectionSummary>span{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:1.5}.dshRemoteConnectionSummary strong{display:flex;align-items:center;gap:7px;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500;line-height:1.5}.dshRemoteConnectionSummary p,.dshRemoteConnectionIssue{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}.dshRemoteConnectionDot{width:8px;height:8px;flex:0 0 auto;border-radius:999px;background:var(--dsw-alias-label-tertiary)}.dshRemoteConnectionDot.isOnline{background:var(--dsw-alias-state-success-primary)}.dshRemoteConnectionDot.isReconnecting{background:var(--dsw-alias-state-warn-primary)}.dshRemoteConnectionDot.isOffline{background:var(--dsw-alias-state-error-primary)}.dshRemoteConnectionIssue{color:var(--dsw-alias-state-error-primary);padding:0 0 12px}.dshRemoteReconnect{appearance:none;flex:0 0 auto;font:inherit;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);min-height:34px;padding:5px 14px;font-size:13px;line-height:1.5}.dshRemoteReconnect:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed);background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteReconnect:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}.dshRemoteReconnect:disabled{opacity:.4;cursor:default}',
        '.dshRemoteSettingsFooter{border-top:1px solid var(--dsw-alias-border-l2);display:flex;justify-content:flex-end;align-items:center;gap:8px;padding:12px 0 4px}.dshRemoteSettingsFooter .dshRemoteError,.dshRemoteNotice{min-width:0;flex:1;margin:0;font-size:12px;line-height:1.5}.dshRemoteNotice{color:var(--dsw-alias-label-tertiary)}.dshRemoteDiscard,.dshRemoteSave{appearance:none;font:inherit;cursor:pointer;border:1px solid transparent;border-radius:8px;padding:5px 14px;font-size:13px;line-height:1.5}.dshRemoteDiscard{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:transparent}.dshRemoteDiscard:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed)}.dshRemoteSave{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3)}.dshRemoteDiscard:disabled,.dshRemoteSave:disabled{opacity:.4;cursor:default}.dshRemoteDiscard:focus-visible,.dshRemoteSave:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
        '@media(max-width:620px){.dshRemotePluginCardStatus{display:none}.dshRemoteSettingsTop{gap:10px}.dshRemoteConnection{align-items:flex-start}.dshRemoteReconnect{min-height:40px}}',
        '.dshRemoteWebBackdrop{position:fixed;inset:0;z-index:1100;display:grid;place-items:center;padding:20px;background:var(--dsw-alias-bg-mask-3)}.dshRemoteWebDialog{box-sizing:border-box;width:min(560px,100%);max-height:calc(100vh - 40px);overflow:auto;display:flex;flex-direction:column;gap:16px;padding:20px;border:1px solid var(--dsw-alias-border-l1);border-radius:16px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:var(--dsw-shadow-lv2)}.dshRemoteWebDialogHeader{display:flex;align-items:center;justify-content:space-between;gap:16px}.dshRemoteWebDialogHeader>strong{font-size:15px}.dshRemoteWebClose{width:34px;height:34px;display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:22px;line-height:1;cursor:pointer}.dshRemoteWebClose:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}.dshRemoteWebClose:focus-visible,.dshRemoteWebDialog button:focus-visible,.dshRemoteWebDialog a:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}.dshRemoteWebLoading{min-height:180px;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);font-size:13px}.dshRemoteWebRefresh,.dshRemoteWebRotate{box-sizing:border-box;width:116px;height:36px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);padding:0 12px;font:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer}.dshRemoteWebRefresh:hover:not(:disabled),.dshRemoteWebRotate:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteWebRefresh:disabled,.dshRemoteWebRotate:disabled{opacity:.5;cursor:default}.dshRemoteWebBody{display:flex;align-items:flex-start;gap:18px;min-width:0}.dshRemoteWebQr{box-sizing:border-box;width:176px;height:176px;flex:0 0 auto;padding:6px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:#fff;object-fit:contain}.dshRemoteWebDetails{min-width:0;flex:1;display:flex;flex-direction:column;align-items:flex-start;gap:10px}.dshRemoteWebUrl{display:block;width:100%;min-width:0;max-height:96px;overflow:auto;overflow-wrap:anywhere;white-space:pre-wrap;font-family:var(--dsw-font-mono,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:11px;line-height:1.5;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-3);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:9px}.dshRemoteWebActions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.dshRemoteWebActions>button,.dshRemoteWebActions>a{box-sizing:border-box;width:116px;height:36px;flex:0 0 116px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);padding:0 12px;font:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;text-decoration:none;cursor:pointer}.dshRemoteWebActions>button:hover:not(:disabled),.dshRemoteWebActions>a:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteWebActions>button:disabled{opacity:.5;cursor:default}.dshRemoteWebDetails>p{margin:0;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:1.5}.dshRemoteWebConfirm{display:flex;align-items:center;flex-wrap:wrap;gap:8px;width:100%;padding:9px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:1.4}.dshRemoteWebConfirm>span{flex:1 1 100%;color:var(--dsw-alias-state-warn-label)}.dshRemoteWebConfirm>button{box-sizing:border-box;width:116px;height:36px;flex:0 0 116px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);padding:0 12px;font:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer}.dshRemoteWebConfirm>button:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}.dshRemoteWebConfirm>button.isDanger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}.dshRemoteWebConfirm>button:disabled{opacity:.5;cursor:default}.dshRemotePageActions>.dshRemoteBrowserButton{height:34px;min-height:34px;padding:0 12px;display:inline-flex;align-items:center;gap:6px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1}.dshRemoteBrowserButton>svg{width:15px;height:15px;flex:0 0 auto}.dshRemotePageActions>.dshRemoteBrowserButton:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-label-dimmed)}.dshRemoteBrowserHost{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-2);font-size:13px}.dshRemoteBrowserHostDot{width:7px;height:7px;flex:0 0 auto;border-radius:50%;background:var(--dsw-alias-state-success-primary)}.dshRemotePage.isBrowserWorkspace .dshRemoteEnable,.dshRemotePage.isBrowserWorkspace .dshRemoteHosts,.dshRemotePage.isBrowserWorkspace .dshRemoteAccountFooter,.dshRemotePage.isBrowserWorkspace .dshRemoteProgress,.dshRemotePage.isBrowserWorkspace .dshRemoteLocalLink,.dshRemotePage.isBrowserWorkspace .dshRemoteHint{display:none}@media(max-width:560px){.dshRemoteWebBody{flex-direction:column;align-items:stretch}.dshRemoteWebQr{width:160px;height:160px;align-self:center}.dshRemoteWebDetails{align-items:flex-start}}',

      ].join('')
      document.head.append(style)
      return () => style.remove()
    }

    function apply(ctx: {
      connection: { rpc: { call(channel: string, endpoint: string, payload: unknown): Promise<ControlResult> } }
      effect(effect: () => (() => void), label: string): void
      inject(services: string[], callback: (ctx: {
        effect(effect: () => (() => void), label: string): void
        get<T = unknown>(name: string): T | undefined
      }) => void): void
      get<T = unknown>(name: string): T | undefined
      workspaces: WorkspacesClientServiceLike
      uiWorkspace: UiWorkspaceClientServiceLike
      sessions: SessionsClientServiceLike
      locale: {
        bind(namespace: string): Translate
        getLocale(): { active: 'zh' | 'en' }
        register(namespace: string, dictionaries: { zh: typeof zh; en: typeof en }): () => void
      }
      slots: {
        inject(name: string, factory: () => unknown): void
        register(options: Record<string, unknown>, component: unknown): unknown
      }
    }): void {
      if (window.__DS_HARNESS_REMOTE_CLIENT_ACTIVE__) return
      window.__DS_HARNESS_REMOTE_CLIENT_ACTIVE__ = true
      ctx.effect(() => () => { window.__DS_HARNESS_REMOTE_CLIENT_ACTIVE__ = false }, 'ds-harness-remote: client singleton')

      const t = ctx.locale.bind(localeNamespace)
      let controlRouteRetryAfter = 0
      let controlRouteBackoffIndex = 0
      const control = async <T,>(endpoint: string, payload: unknown = {}): Promise<T> => {
        if (endpoint === 'status' && Date.now() < controlRouteRetryAfter) {
          return controlRouteUnavailableStatus() as T
        }
        let result: ControlResult
        try {
          result = await ctx.connection.rpc.call(CONTROL_RPC_PREFIX, endpoint, payload)
          controlRouteRetryAfter = 0
          controlRouteBackoffIndex = 0
        } catch (reason) {
          if (!isMissingControlRoute(reason)) throw reason
          const delayMs = controlRouteBackoffStepsMs[Math.min(controlRouteBackoffIndex, controlRouteBackoffStepsMs.length - 1)]!
          controlRouteBackoffIndex += 1
          controlRouteRetryAfter = Date.now() + delayMs
          if (endpoint === 'status') return controlRouteUnavailableStatus() as T
          throw new ControlRouteUnavailableError(t('remoteControlUnavailable'))
        }
        if (!result.ok) throw controlFailure(result.error, t)
        return result.value as T
      }
      // One pushed status stream feeds every Host-status render in this page.
      // Hosts without the event stream keep answering the unary status control
      // call, which the feed itself polls at the interval this replaced.
      // A Remote Web page is proxied under /app/remote/<hostId>/ and does not
      // own the Host-local SSE route; it reads the unary status control instead.
      const remoteWeb = document.querySelector('meta[name="dsh-remote-host-id"]') !== null
      const statusFeed = createStatusFeed<RemoteStatus>({
        url: STATUS_STREAM_PATH,
        stream: !remoteWeb,
        readStatus: () => control<RemoteStatus>('status'),
        ...(remoteWeb
          ? { visibility: document, pollIntervalMs: 6_000 }
          : {
            onFallback: reason => {
              console.warn('ds-harness-remote: status event stream unavailable, polling status instead:', reason)
            },
          }),
      })
      ctx.effect(() => () => statusFeed.close(), 'ds-harness-remote: status stream')
      const browserContext = remoteWeb ? remoteBrowserContext() : undefined
      const browserLinkUrl = browserContext?.linkStatusUrl
      const browserLinkFeed = browserContext !== undefined && browserLinkUrl !== undefined
        ? createBrowserLinkFeed(browserLinkUrl, browserContext)
        : undefined
      ctx.effect(() => () => browserLinkFeed?.close(), 'ds-harness-remote: browser link status')
      // The fallback answers remote data from the local shell, so a reconnect can leave the renderer
      // holding the local list it read while the peer was away - which is why the remote view stays
      // broken until the page is reloaded. Re-reading the Host-authoritative list as soon as a
      // reconnect finishes is the same work that reload does, without the reload.
      let firstSnapshot = true
      let wasRemoteView = false
      let wasFallenBack = false
      // A fallback makes the renderer read the local shell's Workspaces, and that store cannot be
      // re-read from here - so a page that ever saw the fallback has to be reloaded on recovery too,
      // even if it had shown the remote view earlier.
      let sawFallback = false
      let wasReconnecting = false
      let lastFallbackReloadAt = 0
      let lastRecoveryReloadAt = 0
      const unsubscribeReconnectRefresh = statusFeed.subscribe(() => {
        const current = statusFeed.getSnapshot()
        if (current === undefined) return
        // Whatever this page loaded into is its starting point: a fallback already in progress must not
        // be mistaken for a fresh transition, or a renderer that reloads would reload forever.
        if (firstSnapshot) {
          firstSnapshot = false
          wasRemoteView = current.mode === 'remote'
          wasFallenBack = current.fellBackToLocal === true
          sawFallback = wasFallenBack
          wasReconnecting = current.reconnecting !== undefined
          return
        }
        // Read the flag before updating it: a snapshot that carries the recovery also carries the remote
        // mode, and testing the updated flag would make the recovery reload unreachable.
        const sawRemoteViewBefore = wasRemoteView
        if (current.mode === 'remote') wasRemoteView = true
        if (current.fellBackToLocal === true) sawFallback = true
        if (current.fellBackToLocal === true) {
          if (!wasFallenBack) {
            wasFallenBack = true
            // DSH exposes no way to make the renderer re-read its Workspace store - the Workspaces
            // service has no refresh - so the remote Workspace this page is showing cannot be turned
            // into the local one from here. Reloading is what the user does by hand in this situation,
            // and the recovery path re-opens the remote Workspace on its own once the link is back.
            if (wasRemoteView && Date.now() - lastFallbackReloadAt > 20_000) {
              lastFallbackReloadAt = Date.now()
              window.location.reload()
            }
          }
        } else {
          wasFallenBack = false
        }
        if (current.reconnecting !== undefined) {
          wasReconnecting = true
          return
        }
        if (!wasReconnecting) return
        wasReconnecting = false
        if (current.connected !== true) return
        void ctx.sessions.refresh().catch(() => undefined)
        // A page that reloaded into the local shell during the fallback holds local Workspaces, and the
        // store cannot be re-read from here, so the remote Workspace it should show after recovery is not
        // in it - which is why the sessions come back ungrouped. Landing on the remote carriers again is
        // the only way to a Workspace store that has them.
        //
        // Only a page that actually went local needs this: a quick reconnect keeps the remote store, so it
        // refreshes the Session list instead of reloading. Reloading on every reconnect re-issued the
        // slowest request of the session immediately after the link came back and turned a busy Host into
        // a reconnect loop (measured against a Desktop Host loading a large history).
        if ((!sawRemoteViewBefore || sawFallback) && Date.now() - lastRecoveryReloadAt > 5_000) {
          lastRecoveryReloadAt = Date.now()
          window.location.reload()
        }
      })
      ctx.effect(
        () => () => unsubscribeReconnectRefresh(),
        'ds-harness-remote: refresh the Session list after a reconnect',
      )
      ctx.effect(() => {
        let disposed = false
        let unsubscribeWorkspaces: (() => void) | undefined
        let unsubscribeSessions: (() => void) | undefined
        let selection: RemoteWorkspaceSelection | undefined
        let opening = false

        const reconcile = (): void => {
          if (disposed || opening || selection === undefined) return
          const pending = selection
          const workspaceSnapshot = ctx.workspaces.list.getSnapshot()
          if (!workspacesReady(workspaceSnapshot)
            || !workspaceSnapshot.items.some(workspace => workspace.workspaceId === pending.workspaceId)) return
          const sessionSnapshot = ctx.sessions.list.getSnapshot()
          if (pending.backend === 'codex' && pending.sessionId !== undefined
            && sessionSnapshot.phase !== 'ready') return

          opening = true
          unsubscribeWorkspaces?.()
          unsubscribeSessions?.()
          unsubscribeWorkspaces = undefined
          unsubscribeSessions = undefined
          const open = pending.backend === 'codex' && pending.sessionId !== undefined
            ? sessionSnapshot.ids.includes(pending.sessionId)
              ? Promise.resolve(pending.sessionId)
              : ctx.uiWorkspace.connectWorkspace(pending.workspaceId)
            : ctx.uiWorkspace.connectWorkspace(pending.workspaceId)
          void open.then(async sessionId => {
            if (disposed) return
            // `sessions.open` is not part of every DSH client build (remote sessions expose only
            // list/refresh there), so the workspace navigation service is the one to select it;
            // the old call threw and left the page on the local Workspace with a remote badge.
            if (ctx.uiWorkspace.openSession !== undefined) ctx.uiWorkspace.openSession(sessionId)
            else ctx.sessions.open?.(sessionId)
            // The stored selection is what lets a reload land back in this Workspace: a recovery that
            // reloads the page (see the reconnect refresh below) has no status selection to consume,
            // because the page it replaced already consumed it. The tab therefore keeps remembering the
            // Workspace it was in, which is also the behaviour a reload should have.
            await control('workspace.selection.consume', pending).catch(() => undefined)
          }).catch(reason => {
            if (!disposed) console.warn('remote workspace selection failed:', reason)
          })
        }

        void control<RemoteStatus>('status').then(status => {
          const pending = status.workspaceSelection ?? storedWorkspaceSelection()
          if (disposed || status.mode !== 'remote' || pending === undefined
            || status.target?.deviceId !== pending.targetDeviceId) return
          selection = pending
          unsubscribeWorkspaces = ctx.workspaces.list.subscribe(reconcile)
          unsubscribeSessions = ctx.sessions.list.subscribe(reconcile)
          reconcile()
        }).catch(() => undefined)

        return () => {
          disposed = true
          unsubscribeWorkspaces?.()
          unsubscribeSessions?.()
        }
      }, 'ds-harness-remote: resume selected workspace')
      ctx.inject(['fileViewer'], fileViewerContext => {
        const viewer = fileViewerContext.get<FileViewerClientServiceLike>('fileViewer')
        if (viewer === undefined) return
        fileViewerContext.effect(() => {
          let unregister: (() => void) | undefined
          let latestSaveAsAllowed = false
          let latestSaveAsMaxBytes = REMOTE_FILE_SAVE_AS_MAX_BYTES
          // The pushed status decides whether the remote content provider stays
          // registered; an unreadable status keeps the last known registration
          // and remote calls still fail closed at the authenticated Host bridge.
          const unsubscribe = statusFeed.subscribe(status => {
            const supported = shouldUseRemoteFileViewer(status)
            latestSaveAsAllowed = shouldAllowRemoteFileSaveAs(status)
            latestSaveAsMaxBytes = remoteFileSaveAsMaxBytes(status)
            if (supported && unregister === undefined) {
              unregister = viewer.registerContentProvider(createRemoteFileContentProvider(
                (endpoint, payload) => control(endpoint, payload),
                { saveAsAllowed: () => latestSaveAsAllowed, saveAsMaxBytes: () => latestSaveAsMaxBytes },
              ))
            } else if (!supported && unregister !== undefined) {
              unregister()
              unregister = undefined
              latestSaveAsAllowed = false
              latestSaveAsMaxBytes = REMOTE_FILE_SAVE_AS_MAX_BYTES
            }
          })
          return () => {
            unsubscribe()
            unregister?.()
          }
        }, 'ds-harness-remote: remote file viewer provider')
      })
      ctx.effect(() => ctx.locale.register(localeNamespace, { zh, en }), 'ds-harness-remote: dictionaries')
      ctx.effect(installStyle, 'ds-harness-remote: client styles')
      ctx.effect(() => installTerminalAvailabilityNotice(statusFeed, t), 'ds-harness-remote: terminal availability notice')
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'ds-harness-remote-global-context',
        order: 20,
        locale: localeNamespace,
        inject: () => ({ control, statusFeed }),
      }, RemoteSessionHeaderAction))
      if (browserLinkFeed !== undefined && browserContext !== undefined) {
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'ds-harness-remote-browser-link',
          order: 21,
          locale: localeNamespace,
          inject: () => ({ browserLinkFeed, hostName: browserContext.hostName, hostId: browserContext.hostId }),
        }, RemoteBrowserLinkHeader))
      }
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'ds-harness-remote-workspace',
        order: -20,
        locale: localeNamespace,
        inject: () => ({
          control,
          statusFeed,
        }),
      }, RemoteWorkspaceAction))
      // The plugin manager looks up third-party configuration by the installed package name.
      // Row-scoped: keyed `<package>#<row id>` from the bundle's own patch
      // (`cordis.patch.yml` row `ds-harness-remote`).
      ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config',
        key: clientModuleId + '#ds-harness-remote',
        locale: localeNamespace,
        inject: () => ({ control, statusFeed }),
      }, RemotePluginOptions))
      // Bundle-scoped: installed-bundle details resolve configuration by
      // package name.
      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
        name: 'plugins.bundle.config',
        key: clientModuleId,
        locale: localeNamespace,
        inject: () => ({ control, statusFeed }),
      }, RemotePluginOptions))
    }

    function isMissingControlRoute(reason: unknown): boolean {
      return reason instanceof Error
        && reason.message.startsWith(`transport failure for ${CONTROL_RPC_PREFIX}/`)
        && (reason.message.endsWith(': HTTP 404') || reason.message.endsWith(': HTTP 405'))
    }

    function installTerminalAvailabilityNotice(
      feed: StatusFeed<RemoteStatus>,
      t: Translate,
    ): () => void {
      let latest: RemoteStatus | undefined
      let notice: HTMLElement | undefined
      const update = (): void => {
        const terminal = document.querySelector<HTMLElement>('[data-sidebar-terminal]')
        const unavailable = latest?.mode === 'remote' && latest.remoteFeatures?.terminal !== true
        if (!terminal || !unavailable) {
          notice?.remove()
          notice = undefined
          return
        }
        if (notice !== undefined && notice.isConnected) return
        notice = document.createElement('div')
        notice.className = 'dshRemoteTerminalUnavailable'
        notice.setAttribute('role', 'alert')
        notice.textContent = t('terminalRemoteUnavailable')
        terminal.prepend(notice)
      }
      const unsubscribe = feed.subscribe(status => { latest = status; update() })
      const observer = new MutationObserver(update)
      observer.observe(document.body, { childList: true, subtree: true })
      update()
      return () => { unsubscribe(); observer.disconnect(); notice?.remove() }
    }

    function messageOf(reason: unknown): string { return reason instanceof Error ? reason.message : String(reason) }

    function formatPlatform(value: string): string {
      const normalized = value.toLowerCase()
      if (normalized === 'darwin' || normalized === 'macos') return 'macOS'
      if (normalized === 'win32' || normalized === 'windows') return 'Windows'
      if (normalized === 'linux') return 'Linux'
      if (normalized === 'android') return 'Android'
      return value
    }

    function connectedClientModeLabel(
      mode: 'LAN' | 'P2P' | 'TURN' | 'Relay' | undefined,
      t: Translate,
    ): string {
      if (mode === 'LAN') return t('remoteNetworkLan')
      if (mode === 'P2P') return t('remoteNetworkP2p')
      if (mode === 'TURN') return t('remoteNetworkTurn')
      if (mode === 'Relay') return t('remoteNetworkRelay')
      return t('connected')
    }

    module.exports.apply = apply
    module.exports.inject = inject
    return module.exports
  },
})
