import { LoopbackHost } from './loopback-host.js'
import type { DshWebRemote } from './remote-web-host.js'
import { TerminalPolicy } from './terminal-policy.js'
import { randomUUID } from 'node:crypto'
import type { ApiProxy } from '@deepseek-ai/dsh-host-apiproxy/api'
import { createEvent } from '@dsh-remote/protocol'
import { ConnectionController } from './connection-controller.js'
import type { ResolvedCodexConfig, ResolvedConfig } from './config.js'
import type { HostIdentity, IdentityStore } from './identity-store.js'
import {
  harnessSessionGeneration,
  normalizeHarnessVersion,
  readHarnessDistributionVersion,
  selectHarnessVersion,
} from './harness-version.js'
import type { SafeLogger } from './logging.js'
import { RpcRouter } from './rpc-router.js'
import { RemoteFileViewerBridge, type FileViewerHostServiceLike } from './file-viewer-bridge.js'
import {
  HostServerApi,
  ServerApiError,
  type DeviceAuthorization,
  type OAuthProvider,
  type OAuthQrPollResult,
  type OAuthQrSession,
} from './server-api.js'
import { HostServerConnection } from './server-connection.js'
import { ServerCredentialStore } from './server-credentials.js'
import { HarnessApiBridge, type TypertGatewayLike } from './harness-api-bridge.js'
import { HarnessRemoteBridge, type WorkspaceRootResolver } from './harness-remote-bridge.js'
import type { LocalTypertGateway } from './typert-gateway-contract.js'
import { loadNodeRtcFactory } from './werift-rtc.js'
import type { AuthenticatedPeerChannel } from './types.js'
import { CodexRemoteDomain } from './codex/domain.js'
import { AcpGateway, StdioAcpAdapter } from './acp.js'
import { execFileSync } from 'node:child_process'
import type { CodexPeerBridge, PublishCodexFrame } from './codex/peer-bridge.js'
import { RpcError, safeErrorCode } from './safe-error.js'
import { CodexWorkspaceBridge, CodexWorkspaceState, type RemoteTerminalSpawner } from './codex-workspace-bridge.js'

export interface HostConnectedClient {
  deviceId: string
  name: string
  platform?: string
  mode?: 'LAN' | 'P2P' | 'TURN' | 'Relay'
}

export interface HostRemoteStatus {
  deviceId?: string
  configured: boolean
  online: boolean
  reconnecting: boolean
  /** True until start() has wired the Server connection, so the UI can tell it from offline. */
  starting: boolean
  lastActiveAt?: number
  error?: string
  account?: string
  authorized: boolean
  accountRequired: boolean
  /** Set when the user paused remote availability while staying signed in. */
  paused: boolean
  connectedClients: HostConnectedClient[]
}

export class HostPluginRuntime {
  readonly connections: ConnectionController
  private readonly terminalOwners = new Map<string, string>()
  private readonly loopbackHosts = new Set<LoopbackHost>()
  private terminalEnabled: boolean
  private loopbackPorts: readonly number[]
  private identity?: HostIdentity
  private readonly serverApi?: HostServerApi
  private serverConnection?: HostServerConnection
  /**
   * Whether the user asked this machine to stay unreachable.
   *
   * Pausing keeps the credentials and the device identity: it only stops the
   * outbound connection, so resuming needs no re-authorization and consumes no
   * device identity, unlike clearing the authorization.
   */
  private paused: boolean
  /**
   * Whether start() has finished wiring the Server connection.
   *
   * The Codex domain is optional business that waits on an external binary, so it runs in the
   * background; without this flag a Host that is merely still starting would report itself as
   * offline and look broken to the user and to other clients.
   */
  private starting = true
  private harnessVersion?: string
  private closed = false
  private codex: CodexRemoteDomain
  private readonly codexWorkspaceState = new CodexWorkspaceState()
  private localCodexPeer?: CodexPeerBridge
  private localCodexPublish: PublishCodexFrame = async () => undefined

  constructor(
    private readonly config: ResolvedConfig,
    private readonly identities: IdentityStore,
    private readonly apiProxy: ApiProxy | undefined,
    private readonly logger: SafeLogger,
    private readonly localGateway?: LocalTypertGateway,
    private readonly fileViewerHost?: () => FileViewerHostServiceLike | undefined,
    /** PTY-backed terminal provider from the Host `subprocess` service, when present. */
    private readonly terminalSpawner?: RemoteTerminalSpawner,
    private readonly workspaceRoot?: WorkspaceRootResolver,
    /** Creates the per-connection tunnel to this Host's DSH Web UI. */
    private readonly remoteWebFactory?: () => DshWebRemote,
  ) {
    this.terminalEnabled = config.terminal.enabled
    this.loopbackPorts = [...config.loopback.ports]
    // Honour a pause recorded by an earlier run, so "do not connect me" is not
    // silently undone by restarting DSH.
    this.paused = config.hostControl?.paused === true
    this.codex = new CodexRemoteDomain(config.codex, logger)
    this.connections = new ConnectionController(this.identities, (context, send) => {
      const harnessApi = this.apiProxy === undefined
        ? undefined
        : new HarnessApiBridge(
            this.apiProxy,
            (event, data) => send(createEvent(event, data)),
            undefined,
            this.logger,
            this.localGateway as TypertGatewayLike | undefined,
            this.harnessVersion,
          )
      const harnessRemote = this.localGateway?.supportsCarrier === true
        ? new HarnessRemoteBridge(
            this.localGateway,
            (event, data) => send(createEvent(event, data)),
            this.logger,
            this.harnessVersion,
            new TerminalPolicy(() => this.terminalEnabled, context.peerDeviceId, this.terminalOwners),
            new CodexWorkspaceBridge(
              threadId => this.codex.resolveThreadWorkspace(context.connectionId, threadId),
              () => this.terminalEnabled,
              this.codexWorkspaceState,
              this.terminalSpawner,
            ),
            this.workspaceRoot,
          )
        : undefined
      const fileViewer = new RemoteFileViewerBridge(
        () => this.fileViewerHost?.(),
        this.logger,
      )
      const codex = this.codex.createPeer(
        context,
        (event, data) => send(createEvent(event, data)),
      )
      const adapters = (config.acp?.backends ?? []).filter(item => item.enabled && this.acpAvailable(item.command)).map(item => new StdioAcpAdapter(item))
      const acp = config.acp?.enabled && adapters.length > 0 ? new AcpGateway(adapters) : undefined
      return new RpcRouter(
        harnessApi,
        undefined,
        this.logger,
        fileViewer,
        harnessRemote,
        () => this.hostCapabilities(),
        codex,
        acp,
        // Handles and their lifetime belong to this connection; only policy is shared.
        this.createLoopbackHost(),
        this.remoteWebFactory?.(),
      )
    }, this.logger)
    if (config.serverUrl !== undefined) {
      this.serverApi = new HostServerApi(config.serverUrl, new ServerCredentialStore(identities.directory))
    }
  }

  setTerminalEnabled(enabled: boolean): void {
    this.terminalEnabled = enabled
  }

  setLoopbackPorts(ports: readonly number[]): void {
    this.loopbackPorts = [...ports]
    for (const loopback of this.loopbackHosts) loopback.setPorts(this.loopbackPorts)
  }

  private createLoopbackHost(): LoopbackHost {
    let loopback: LoopbackHost
    loopback = new LoopbackHost(() => this.loopbackPorts, () => this.loopbackHosts.delete(loopback))
    this.loopbackHosts.add(loopback)
    return loopback
  }

  async start(): Promise<void> {
    if (this.closed) throw new Error('remote runtime is closed')
    this.identity = await this.identities.loadOrCreate(this.config.deviceName)
    this.logger.info('host identity ready', {
      deviceId: shortId(this.identity.deviceId),
      fingerprint: this.identity.fingerprint,
      server: this.config.serverUrl ?? 'not configured',
    })
    if (this.serverApi !== undefined) {
      this.harnessVersion = await this.readHarnessVersion()
      this.serverApi.setHarnessVersion(this.harnessVersion)
      this.serverApi.bindIdentity(this.identity)
      this.serverConnection = this.createServerConnection(this.identity)
      // A paused installation stays quiet until the user resumes it; a restart
      // must not turn a paused machine reachable again.
      if (!this.paused) this.serverConnection.start()
    }
    this.starting = false
    // Awaiting the Codex domain here used to delay the Server connection - and with it every
    // remote client - by the whole Codex start budget on a machine whose Codex install is missing
    // or broken. It is optional business, so it starts in the background and reports through
    // codex.status(); its failure never prevents this Host from being reachable.
    void this.codex.start().catch(() => {
      // start() already records its own failure in the domain status.
    })
  }

  currentIdentity(): HostIdentity {
    if (this.identity === undefined) throw new Error('remote runtime has not started')
    return this.identity
  }

  acceptAuthenticatedPeer(channel: AuthenticatedPeerChannel): Promise<void> {
    this.currentIdentity()
    return this.connections.accept(channel)
  }

  hostStatus(): HostRemoteStatus {
    const error = this.serverConnection?.lastError()
    const authorization = this.serverApi?.currentAuthorization()
    return {
      ...(this.identity === undefined ? {} : { deviceId: this.identity.deviceId }),
      configured: this.serverApi !== undefined,
      online: this.serverConnection?.isOnline() ?? false,
      reconnecting: this.serverConnection?.isReconnecting() ?? false,
      starting: this.starting,
      ...(this.serverConnection?.lastActivity() === undefined
        ? {}
        : { lastActiveAt: this.serverConnection.lastActivity() }),
      ...(error === undefined ? {} : { error }),
      ...(authorization?.account === undefined ? {} : { account: authorization.account }),
      authorized: authorization !== undefined,
      accountRequired: error === 'ACCOUNT_AUTH_REQUIRED' || error === 'AUTH_INVALID' || error === 'TOKEN_EXPIRED',
      paused: this.paused,
      connectedClients: this.listConnectedClients(),
    }
  }

  async hasStoredAuthorization(): Promise<boolean> {
    return this.serverApi?.hasStoredAuthorization() ?? false
  }

  /** Return the Host-local browser workspace key after registering its digest. */
  async browserAccessKey(options: { rotate?: boolean } = {}): Promise<string> {
    if (this.serverApi === undefined) {
      throw new RpcError('METHOD_NOT_ALLOWED', 'This Host is not configured for a Remote Server.')
    }
    return this.serverApi.browserAccessKey(options)
  }

  /** Revoke every browser session opened from this Host. */
  async revokeBrowserAccess(): Promise<void> {
    await this.serverApi?.revokeBrowserAccess()
  }

  private listConnectedClients(): HostConnectedClient[] {
    return this.connections.connectedPeers().map(peer => {
      const trusted = this.identities.trustedPeer(peer.deviceId)
      return {
        deviceId: peer.deviceId,
        name: trusted?.name.trim() ?? '',
        ...(trusted === undefined ? {} : { platform: trusted.platform }),
        ...(peer.mode === undefined ? {} : { mode: peer.mode }),
      }
    })
  }

  localHarnessVersion(): string | undefined {
    return this.harnessVersion
  }

  /**
   * Stop this machine from being reachable without releasing its authorization.
   *
   * Clearing the authorization revokes the device and rotates its identity, so a
   * user who only wants to stop being remotely reachable would have to authorize
   * again and would consume a device identity. Pausing closes the connection and
   * keeps both.
   *
   * The Server's own flag is written here as well, not only by the panel's authorization endpoint:
   * it is what makes the device read as "not accepting control" to other clients and what makes the
   * Server refuse the next `role=host` hello. Leaving it to one entry point is how a device could
   * look online and controlling while its switch said off.
   */
  async pauseHostConnection(): Promise<void> {
    this.paused = true
    await this.recordHostControl(false)
    await this.serverConnection?.stop()
    this.logger.info('Host connection paused')
  }

  /** Resume a paused connection with the same credentials and identity. */
  async resumeHostConnection(): Promise<void> {
    const wasPaused = this.paused
    this.paused = false
    // The flag first: the Server refuses a host hello while it still believes control is off, so
    // resuming before it knows would only get the connection refused.
    await this.recordHostControl(true)
    this.serverConnection?.resume()
    if (wasPaused) this.logger.info('Host connection resumed')
  }

  /**
   * Mirror the control switch onto the Server.
   *
   * A machine that is signed out has no credential to write it with, and that is not an error: the
   * local pause still holds, and the next sign-in writes the flag from the switch.
   * @param enabled - whether this machine accepts control.
   */
  private async recordHostControl(enabled: boolean): Promise<void> {
    try {
      await this.serverApi?.setHostControl(enabled)
    } catch (error) {
      this.logger.warn('could not record the control switch on the Server', { code: errorCode(error) })
    }
  }

  /** Re-read this device's credentials from disk, so a sign-in is picked up without a restart. */
  reloadCredentials(): void {
    this.serverApi?.reloadCredentials()
  }

  /**
   * Record whether this machine accepts control, on the Server.
   *
   * This is the explicit, failing form, used when the panel asks for the switch and must be told if the
   * Server refused. {@link pauseHostConnection} and {@link resumeHostConnection} write the same flag
   * best-effort, so the two stay consistent whichever entry point the caller used.
   */
  async setHostControl(enabled: boolean): Promise<void> {
    await this.serverApi?.setHostControl(enabled)
    this.logger.info(enabled ? 'Host control enabled' : 'Host control disabled')
  }

  reconnectHost(): void {
    if (this.closed) throw new Error('remote runtime is closed')
    if (this.serverConnection === undefined) {
      throw new ServerApiError('SERVER_NOT_CONFIGURED', 'Configure serverUrl before reconnecting.', false)
    }
    // A pause is the user's own decision, not a broken connection. Reconnecting used to lift it, which
    // made "this machine does not accept control" quietly untrue - the switch is the only way back.
    if (this.paused) {
      throw new ServerApiError(
        'CONTROL_DISABLED',
        'This device is not accepting control. Turn on "Allow control of this device" first.',
        false,
      )
    }
    this.serverConnection.reconnect()
  }

  async startHostOAuthQrLogin(provider: OAuthProvider): Promise<OAuthQrSession> {
    if (this.serverApi === undefined) {
      throw new ServerApiError('SERVER_NOT_CONFIGURED', 'Remote Host Server is unavailable.', false)
    }
    return this.serverApi.startOAuthQrLogin(provider)
  }

  async pollHostOAuthQrLogin(qrId: string): Promise<OAuthQrPollResult> {
    if (this.serverApi === undefined) {
      throw new ServerApiError('SERVER_NOT_CONFIGURED', 'Remote Host Server is unavailable.', false)
    }
    const result = await this.serverApi.pollOAuthQrLogin(this.currentIdentity(), qrId, async () => {
      await this.serverConnection?.stop()
      this.identity = await this.identities.reset(this.config.deviceName)
      this.serverApi!.bindIdentity(this.identity)
      this.serverConnection = this.createServerConnection(this.identity)
      return this.identity
    })
    if (result.status === 'complete') {
      this.serverConnection?.reconnect()
      this.logger.info('Host account authorized through OAuth QR login')
    }
    return result
  }

  /**
   * Stop this Host from being authorized, keeping its device identity.
   *
   * Revoking the device here would force a new identity on the next sign-in and
   * register a second device for the same installation. An account holds at most
   * 256 devices and the count only grows for new identities, so signing out
   * often enough could exhaust it. The credentials themselves are cleared by the
   * caller; this device simply stops authenticating.
   */
  async clearHostAuthorization(): Promise<void> {
    await this.serverConnection?.stop()
    // Clearing the stored credential is not enough: this API caches the
    // authorization in memory too, and the stale copy keeps reporting the Host as
    // authorized. That makes `authorizeHostByDefault()` skip re-authorization and
    // leaves the connection retrying tokens the Server no longer accepts.
    await this.serverApi?.clearAuthorization()
    // The connection survives, bound to the identity it keeps.
    if (this.serverApi !== undefined && this.identity !== undefined) {
      this.serverConnection = this.createServerConnection(this.identity)
    }
    this.logger.info('Host authorization cleared')
  }

  async authorizeHostWithAccount(email: string, password: string): Promise<DeviceAuthorization> {
    if (this.serverApi === undefined) {
      throw new ServerApiError('SERVER_NOT_CONFIGURED', 'Configure serverUrl before signing in.', false)
    }
    const result = await this.serverApi.authorizeWithAccount(this.currentIdentity(), email, password)
    // The account login wrote new credentials; the old Host connection was
    // constructed against the previous credential object. Rebuild it so the
    // first hello can only use the freshly stored authorization.
    this.serverApi.reloadCredentials()
    await this.serverConnection?.stop()
    if (this.identity !== undefined) {
      this.serverConnection = this.createServerConnection(this.identity)
      // An authorization does not lift an explicit pause: the UI shows the
      // paused state with its own resume action, so the user's choice stays in force.
      if (!this.paused) this.serverConnection.start()
    }
    this.logger.info('Host account authorized')
    return result
  }

  async authorizeHostWithCode(code: string): Promise<DeviceAuthorization> {
    if (this.serverApi === undefined) {
      throw new ServerApiError('SERVER_NOT_CONFIGURED', 'Configure serverUrl before entering a Host registration code.', false)
    }
    const result = await this.serverApi.authorizeHostWithCode(this.currentIdentity(), code)
    this.serverApi.reloadCredentials()
    // An authorization does not lift an explicit pause: the UI shows the paused
    // state with its own resume action, so the user's choice stays in force.
    if (!this.paused) {
      this.serverConnection?.resume()
      this.serverConnection?.reconnect()
    }
    this.logger.info('Host registration code authorized')
    return result
  }

  async revokePeer(deviceId: string): Promise<boolean> {
    const revoked = await this.identities.revokePeer(deviceId)
    if (revoked) await this.connections.revoke(deviceId)
    return revoked
  }

  /**
   * Restart the Codex connection so a changed setting can apply without restarting DSH.
   *
   * The domain is restarted in place, which keeps every connection's Codex bridge alive across the change.
   * Replacing the instance instead (close the old, build a new one) left each attached client holding a bridge
   * that belonged to a retired domain: every later Codex call answered "The Codex connection is closed" until
   * that client happened to reconnect on its own - and nothing in the panel could bring it back.
   * @returns when the restart attempt finished.
   */
  async restartCodex(config: ResolvedCodexConfig): Promise<void> {
    await this.codex.restart(config)
    this.logger.info('Codex Remote domain restarted', {
      enabled: config.enabled,
      available: this.codex.isAvailable(),
    })
  }

  codexStatus(): ReturnType<CodexRemoteDomain['status']> {
    return this.codex.status()
  }

  codexCall(input: unknown): Promise<unknown> {
    return this.requireLocalCodexPeer().call(input)
  }

  codexRespond(input: unknown): Promise<{ resolved: true }> {
    return this.requireLocalCodexPeer().respond(input)
  }

  codexOpenStream(input: unknown, publish: PublishCodexFrame): Promise<unknown> {
    this.localCodexPublish = publish
    return this.requireLocalCodexPeer().openStream(input)
  }

  async codexCloseStream(input: unknown): Promise<unknown> {
    const peer = this.localCodexPeer
    if (peer !== undefined) return peer.closeStream(input)
    const streamId = isPlainRecord(input) && typeof input.streamId === 'string' ? input.streamId : undefined
    if (streamId === undefined) throw new RpcError('INVALID_MESSAGE', 'A Codex stream is required.')
    return { closed: false, streamId }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.serverConnection?.stop()
    await this.connections.close()
    await this.localCodexPeer?.closeAll()
    this.localCodexPeer = undefined
    await this.codex.close()
    this.logger.info('host runtime stopped')
  }

  diagnostics() {
    return {
      loaded: this.identity !== undefined,
      deviceId: this.identity === undefined ? undefined : shortId(this.identity.deviceId),
      identityValid: this.identity !== undefined,
      serverConfigured: this.config.serverUrl !== undefined,
      serverOnline: this.serverConnection?.isOnline() ?? false,
      serverError: this.serverConnection?.lastError(),
      online: this.connections.isOnline(),
      activeConnections: this.connections.connectionCount(),
      peerDeviceId: this.connections.peerDeviceId() === undefined ? undefined : shortId(this.connections.peerDeviceId()!),
      peerDeviceIds: this.connections.peerDeviceIds().map(shortId),
      trustedPeers: this.identities.listTrustedPeers().length,
      capabilities: this.hostCapabilities(),
      codex: this.codex.status(),
    }
  }

  private createServerConnection(identity: HostIdentity): HostServerConnection {
    return new HostServerConnection(
      this.config,
      identity,
      this.identities,
      this.serverApi!,
      this.connections,
      this.logger,
      undefined,
      this.config.forceRelay
        ? undefined
        : () => loadNodeRtcFactory({ routeTargets: this.config.serverUrl === undefined ? [] : [this.config.serverUrl] }),
      () => this.hostCapabilities(),
      this.harnessVersion,
    )
  }

  private async readHarnessVersion(): Promise<string | undefined> {
    let reportedVersion: string | undefined
    let errorCode: string | undefined
    try {
      const response = await this.apiProxy?.host.describe({ rpcId: randomUUID() as never, payload: {} })
      if (response === undefined) throw new Error('ApiProxy is unavailable')
      if (!response.result.ok) {
        errorCode = response.result.error.code
      } else {
        reportedVersion = normalizeHarnessVersion(response.result.value.version)
      }
    } catch {
      // Older Harness builds may not expose host.describe.
    }
    const distributionVersion = reportedVersion === undefined || reportedVersion === '0.0.1'
      ? await readHarnessDistributionVersion()
      : undefined
    const version = selectHarnessVersion(reportedVersion, distributionVersion)
    if (version !== undefined) return version
    this.logger.warn('Harness version is unavailable', errorCode === undefined ? undefined : { code: errorCode })
    return undefined
  }

  private hostCapabilities(): string[] {
    const capabilities: string[] = []
    if (this.loopbackPorts.length > 0) capabilities.push('loopback.http-ws.v1')
    if (this.localGateway?.supportsCarrier === true) {
      capabilities.push(
        harnessSessionGeneration(this.harnessVersion) === 'v3' ? 'harness.remote.v3' : 'harness.remote.v1',
        'harness.remote.transfer.v1',
      )
    }
    if (this.localGateway?.supportsCarrier && this.terminalEnabled) capabilities.push('harness.terminal.v1')
    if (this.apiProxy !== undefined) {
      capabilities.push('harness.api.v1', 'harness.api.transfer.v1')
    }
    if (this.fileViewerHost?.() !== undefined) capabilities.push('fileviewer.read.v1')
    if (this.codex.isAvailable()) capabilities.push('codex.appserver.v1', 'codex.appserver.transfer.v1')
    if (this.config.acp?.enabled) for (const item of this.config.acp.backends) if (item.enabled && this.acpAvailable(item.command)) capabilities.push(`agent.acp.v1.${item.id}`)
    return capabilities
  }

  private acpAvailable(command: string): boolean {
    try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], { stdio: 'ignore' }); return true } catch { return false }
  }

  private requireLocalCodexPeer(): CodexPeerBridge {
    if (!this.codex.isAvailable()) {
      throw new RpcError('CODEX_UNAVAILABLE', 'Local CodeX is disabled or unavailable on this Host.')
    }
    if (this.localCodexPeer !== undefined) return this.localCodexPeer
    const identity = this.currentIdentity()
    const peer = this.codex.createPeer({
      connectionId: `loopback:${identity.deviceId}`,
      peerDeviceId: identity.deviceId,
    }, (event, data) => this.localCodexPublish(event, data))
    if (peer === undefined) {
      throw new RpcError('CODEX_UNAVAILABLE', 'Local CodeX is disabled or unavailable on this Host.')
    }
    this.localCodexPeer = peer
    return peer
  }
}

function shortId(value: string): string { return value.length <= 12 ? value : `${value.slice(0, 8)}…${value.slice(-4)}` }

/** The stable code of a failure, including the Server API's own errors. Identifier only - never a message. */
function errorCode(error: unknown): string {
  const own = error !== null && typeof error === 'object' && 'code' in error
    && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : undefined
  return own ?? safeErrorCode(error)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
