import { Buffer } from 'node:buffer'
import { lstat, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { HISTORY_BUDGET_BYTES, HISTORY_PAGE_SIZES, historyPageSizes } from './history-policy.js'
import type {
  HarnessApiTransferChunkParams,
  HarnessApiTransferCommitResult,
  HarnessApiTransferOpenParams,
  HarnessApiTransferReadParams,
  HarnessApiTransferReadResult,
  HarnessRemoteCallParams,
  HarnessRemoteFrameData,
  HarnessRemoteStreamClosedData,
  HarnessRemoteStreamOpenParams,
} from '@dsh-remote/protocol'
import {
  HARNESS_API_TRANSFER_CHUNK_BYTES,
  MAX_ACTIVE_TRANSFERS_PER_DIRECTION,
  MAX_ALPHA_STREAMS_PER_CONNECTION,
  MAX_HARNESS_API_TRANSFER_BYTES,
  MAX_SECURE_MESSAGE_BYTES,
  TRANSFER_IDLE_MS,
} from '@dsh-remote/protocol'
import { z } from 'zod'
import { TerminalPolicy, TERMINAL_CALLS, TERMINAL_STREAMS } from './terminal-policy.js'
import { harnessSessionGeneration } from './harness-version.js'
import type { SafeLogger } from './logging.js'
import { listRemoteDirectory } from './remote-directory-browser.js'
import { RpcError } from './rpc-router.js'
import { collectRpcAttachments } from './rpc-binary-attachments.js'
import type { LocalTypertGateway, TypertRpcResult } from './typert-gateway-contract.js'
import { CodexWorkspaceBridge } from './codex-workspace-bridge.js'

// Older Hosts only expose the Session header. Newer Hosts resolve both
// persisted and live Sessions through the same scope as the native file RPC.
export type WorkspaceRootResolver = (sessionId: string, signal: AbortSignal) =>
  string | undefined | Promise<string | undefined>

type PublishRemoteFrame = (
  event: 'harness.remote.frame' | 'harness.remote.stream.closed',
  data: HarnessRemoteFrameData | HarnessRemoteStreamClosedData,
) => Promise<void>

interface ActiveRemoteStream {
  controller: AbortController
}

interface IncomingTransfer {
  totalBytes: number
  totalChunks: number
  chunks: Uint8Array[]
  receivedBytes: number
  touchedAt: number
}

interface OutgoingTransfer {
  bytes: Uint8Array
  totalChunks: number
  nextIndex: number
  touchedAt: number
}

const endpointSchema = z.string().min(1).max(128).regex(/^(?:\$events(?:\/result)?|[A-Za-z0-9_$.-]+\/[A-Za-z0-9_$.-]+)$/)
const callSchema = z.object({ endpoint: endpointSchema, payload: z.unknown() }).strict()
const streamOpenSchema = z.object({
  streamId: z.string().min(1).max(128),
  endpoint: endpointSchema,
  payload: z.unknown(),
}).strict()
const streamCloseSchema = z.object({ streamId: z.string().min(1).max(128) }).strict()
const commandExecuteArgsSchema = z.object({
  agentId: z.string().min(1).max(128),
  line: z.string().min(1).max(2048),
  // dsh-commands <= 0.1.2 calls this field `images`; dsh-commands 0.1.5
  // renamed it to `submittedAttachments`. Only empty arrays are exposed by
  // the Remote bridge; command attachments are deliberately out of scope.
  images: z.array(z.never()).length(0).optional(),
  submittedAttachments: z.array(z.never()).length(0).optional(),
}).strict().superRefine((value, context) => {
  if (value.images !== undefined && value.submittedAttachments !== undefined) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Use either images or submittedAttachments, not both.',
      path: ['submittedAttachments'],
    })
  }
})
const commandExecutePayloadSchema = z.object({ args: commandExecuteArgsSchema }).strict()
const transferOpenSchema = z.object({
  transferId: z.string().uuid(),
  totalBytes: z.number().int().positive().max(MAX_HARNESS_API_TRANSFER_BYTES),
  totalChunks: z.number().int().positive(),
}).strict()
const transferChunkSchema = z.object({
  transferId: z.string().uuid(),
  index: z.number().int().nonnegative(),
  data: z.string().min(1),
}).strict()
const transferIdSchema = z.object({ transferId: z.string().uuid() }).strict()
const transferReadSchema = z.object({
  transferId: z.string().uuid(),
  index: z.number().int().nonnegative(),
}).strict()
const directoryListSchema = z.object({
  path: z.string().min(1).max(4096).optional(),
}).strict()

const MAX_ACTIVE_STREAMS = MAX_ALPHA_STREAMS_PER_CONNECTION
const MAX_ACTIVE_TRANSFERS = MAX_ACTIVE_TRANSFERS_PER_DIRECTION
const INLINE_TRANSFER_RESPONSE_BYTES = 2 * 1024 * 1024
/** Envelope bytes a published stream event adds around the frame it carries. */
const STREAM_FRAME_ENVELOPE_BYTES = 4 * 1024
/** Workspace-file endpoints whose locator the Host resolves against the Session header cwd. */
const WORKSPACE_FILE_ENDPOINTS = new Set(['workspaceFiles/stat', 'workspaceFiles/read', 'workspaceFiles/readBytes', 'workspaceFiles/list'])
/** Native reads that must be proven inside the Session workspace before dispatch. */
const WORKSPACE_FILE_READ_ENDPOINTS = new Set(['workspaceFiles/stat', 'workspaceFiles/read', 'workspaceFiles/readBytes', 'workspaceFiles/readAll', 'workspaceFiles/list'])
/** Workspace-file endpoints whose DSH 0.4 wire signature is (scope, location, ...). */
const WORKSPACE_FILE_LOCATION_ENDPOINTS = new Set([
  'workspaceFiles/stat',
  'workspaceFiles/read',
  'workspaceFiles/readBytes',
  'workspaceFiles/list',
  'workspaceFiles/search',
  'workspaceFiles/changes',
])
const MAX_WORKSPACE_READ_BYTES = 4 * 1024 * 1024
/** Unary endpoints whose single page has to fit in one secure message. */
const REMOTE_HISTORY_CALL_ENDPOINTS = new Set(['session/page', 'session/events'])
/** Stream endpoints whose opening page has to fit in one secure message frame. */
const REMOTE_HISTORY_STREAM_ENDPOINTS = new Set(['session/follow'])
/** How many sessions remember the page size that last fit. */
const MAX_CACHED_HISTORY_PAGES = 64

/** Typert Remote endpoints exposed to authenticated peers. */
export const HARNESS_REMOTE_ALLOWLIST = [
  '$events',
  '$events/result',
  'agentPresets/list',
  'agentPresets/read',
  'agentPresets/select',
  'commands/execute',
  'commands/list',
  'credentials/describe',
  'credentials/set',
  'credentials/unset',
  'directoryPicker/list',
  'fileReferences/list',
  'goals/clear',
  'goals/complete',
  'goals/create',
  'goals/edit',
  'goals/pause',
  'goals/resume',
  'job/follow',
  'job/kill',
  'job/list',
  'llm/discoverModels',
  'llm/listConfigurableProviders',
  'llm/listProviders',
  'messageFeedback/delete',
  'messageFeedback/list',
  'messageFeedback/put',
  'pluginInventory/list',
  'permissionPresets/catalog',
  'session/attachment',
  'session/cancel',
  'session/canOpenWorkspacePath',
  'session/control',
  'session/create',
  'session/events',
  'session/follow',
  'session/fork',
  'session/list',
  'session/modelCatalog',
  'session/observeEvent',
  'session/observeProjections',
  'session/observeState',
  'session/page',
  'session/prompt',
  'session/projections',
  'session/initializeDefaultModel',
  'session/workspacePathApplications',
  'session/rename',
  'session/resumeQueue',
  'session/search',
  'session/searchStream',
  'session/selectModel',
  'session/state',
  'session/updateQueue',
  'session/wait',
  'sessionReferenceResolver/candidates',
  'settings/describe',
  'settings/mutate',
  'settings/replace',
  'settings/update',
  'skills/list',
  'subagents/interruptByParent',
  'subagents/list',
  'subagents/prompt',
  'workspaceFiles/list',
  'workspaceFiles/stat',
  'workspaceFiles/read',
  'workspaceFiles/readBytes',
  'workspaceFiles/readAll',
  'workspaceFiles/readRelated',
  'workspaceFiles/search',
  'workspaceFiles/changes',
  'officeToPdf/render',
  'officeToPdf/generation',
  'workspace/archiveSession',
  'workspace/archiveAllSessions',
  'workspace/checkResources',
  'workspace/create',
  'workspace/delete',
  'workspace/follow',
  'workspace/insertBefore',
  'workspace/insertSessionBefore',
  'workspace/rename',
  'workspace/unarchiveSession',
  'workspace/initializeDefault',
  'workspace/pinSession',
  'workspace/unpinSession',
  'workspace/updateEnvironment',
] as const

const allowedEndpoints = new Set<string>(HARNESS_REMOTE_ALLOWLIST)

/** Host-side adapter from the encrypted peer channel to the official Typert Gateway carrier. */
export class HarnessRemoteBridge {
  private readonly streams = new Map<string, ActiveRemoteStream>()
  private readonly incomingTransfers = new Map<string, IncomingTransfer>()
  private readonly outgoingTransfers = new Map<string, OutgoingTransfer>()
  /** Last page size that fit one secure message, per session, so probing is paid once. */
  private readonly historyPageSizes = new Map<string, number>()
  /** Last working directory read per Session, so a file open does not re-project on every chunk. */
  private readonly sessionWorkingDirectories = new Map<string, { cwd?: string; at: number }>()

  constructor(
    private readonly gateway: LocalTypertGateway,
    private readonly publish: PublishRemoteFrame,
    private readonly logger?: SafeLogger,
    private readonly harnessVersion?: string,
    private readonly terminal = new TerminalPolicy(() => false, "", new Map()),
    private readonly codexWorkspace?: CodexWorkspaceBridge,
    private readonly workspaceRoot?: WorkspaceRootResolver,
  ) {}

  /**
   * Answer one remote Gateway call.
   *
   * Bytes have to leave in DSH's own form: this result is JSON-encoded on its way to the client, and a
   * \`Uint8Array\` would arrive there as \`{"0":…}\` and fail the generated schema (the image-preview
   * failure). Tagging here, hydrating on the client, keeps one convention on both sides.
   */
  async call(input: unknown): Promise<TypertRpcResult> {
    return collectRpcAttachments(await this.dispatchCall(input))
  }

  private async dispatchCall(input: unknown): Promise<TypertRpcResult> {
    const params = callSchema.parse(input) as HarnessRemoteCallParams
    this.assertAllowed(params.endpoint)
    if (TERMINAL_STREAMS.has(params.endpoint)) throw new RpcError('METHOD_NOT_ALLOWED', 'Use a stream for this terminal endpoint.')
    if (['settings/update', 'settings/replace', 'settings/mutate'].includes(params.endpoint)) {
      const args = requestArgs(params.payload)
      if (args.ns === 'ds-harness-remote' || args.ns === 'dsh-remote') {
        throw new RpcError('PERMISSION_DENIED', 'Remote access settings can only be changed locally on the Host.')
      }
    }
    const reservation = params.endpoint.startsWith('terminal/') ? this.terminal.check(params.endpoint, params.payload) : undefined
    let codexResult: TypertRpcResult | undefined
    if (this.codexWorkspace !== undefined) {
      try {
        codexResult = await this.codexWorkspace.call(params.endpoint, params.payload, AbortSignal.timeout(60_000))
      } catch (error) {
        // A failed allocation must release the device ownership it reserved.
        if (reservation !== undefined) {
          this.terminal.result(params.endpoint, params.payload, { ok: false, error: { code: 'FAILED', message: '', details: {} } }, reservation)
        }
        throw error
      }
    }
    if (codexResult !== undefined) return reservation === undefined ? codexResult : this.terminal.result(params.endpoint, params.payload, codexResult, reservation)
    if (params.endpoint === 'session/canOpenWorkspacePath') {
      return { ok: true, value: true }
    }
    const startedAt = performance.now()
    const signal = AbortSignal.timeout(60_000)
    try {
      const preparedPayload = await this.normalizeWorkspaceFileCall(params.endpoint, params.payload, signal)
      const nativePayload = normalizeWorkspaceRequestPayload(params.endpoint, preparedPayload, this.harnessVersion)
      const nativeResult = REMOTE_HISTORY_CALL_ENDPOINTS.has(params.endpoint)
        ? await this.dispatchHistoryPage(params.endpoint, nativePayload, signal)
        : params.endpoint === 'commands/execute'
          ? await dispatchCommandForHost(this.gateway, params.payload, signal, this.harnessVersion)
          : await this.dispatchWorkspaceFile(params.endpoint, nativePayload, signal)
      const result = params.endpoint === 'directoryPicker/list' && needsDirectoryFallback(nativeResult)
        ? await this.directoryList(params.payload, signal)
        : nativeResult
      if (params.endpoint === 'workspace/create' && isInvalidWorkspacePath(result)) {
        const recovered = await this.recoverWorkspaceCreate(params.payload, signal)
        if (recovered !== undefined) return recovered
      }
      this.logger?.debug('harness remote call ok', {
        endpoint: params.endpoint,
        durationMs: Math.round(performance.now() - startedAt),
      })
      return reservation === undefined ? result : this.terminal.result(params.endpoint, params.payload, result, reservation)
    } catch (error) {
      if (reservation !== undefined) this.terminal.result(params.endpoint, params.payload, { ok: false, error: { code: 'FAILED', message: '', details: {} } }, reservation)
      if (params.endpoint === 'workspace/create' && isInvalidWorkspacePath(error)) {
        const recovered = await this.recoverWorkspaceCreate(params.payload, signal)
        if (recovered !== undefined) return recovered
      }
      if (params.endpoint === 'directoryPicker/list') {
        const result = await this.directoryList(params.payload, signal)
        this.logger?.debug('harness remote call ok', {
          endpoint: params.endpoint,
          durationMs: Math.round(performance.now() - startedAt),
          fallback: 'directory-browser',
        })
        return result
      }
      this.logger?.warn('harness remote call failed', {
        endpoint: params.endpoint,
        durationMs: Math.round(performance.now() - startedAt),
        code: this.gateway.failure(error).code,
        // The code alone is what the client sees; the message is the only thing that says WHY the
        // Host threw (a strict-schema rejection, an oversized page, a session the gateway lost).
        message: error instanceof Error ? error.message : String(error),
      })
      throw error
    }
  }

  private async directoryList(payload: unknown, signal: AbortSignal): Promise<TypertRpcResult> {
    const args = requestArgs(payload)
    const params = directoryListSchema.parse(args)
    return { ok: true, value: await listRemoteDirectory(params.path, signal) }
  }

  /**
   * Prove a native workspace read stays inside the Session's workspace.
   *
   * DSH's workspace-file endpoints are also reachable from the local UI, but
   * this bridge is the trust boundary for a remote peer: a client-controlled
   * absolute path, `..`, or symlink must never leave the Session cwd.
   * @param endpoint - allowlisted native workspace read endpoint.
   * @param payload - original endpoint payload.
   * @param root - canonical root used by the Host's file service.
   * @returns the payload with a canonical, workspace-relative locator.
   */
  private async assertNativeWorkspaceFileCall(endpoint: string, payload: unknown, root: string): Promise<unknown> {
    const location = workspaceFileLocation(payload)
    if (!location) throw new RpcError('WORKSPACE_UNAVAILABLE', 'The workspace locator is missing.')
    const { args, path } = location
    const options = isRecord(args.options) ? args.options : undefined
    const rawBaseFile = options !== undefined && 'baseFile' in options ? options.baseFile : args.baseFile
    if (rawBaseFile !== undefined && typeof rawBaseFile !== 'string') {
      throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is outside the workspace.')
    }
    if (rawBaseFile !== undefined) {
      const baseCandidate = isAbsolute(rawBaseFile) ? resolve(rawBaseFile) : resolve(root, rawBaseFile)
      await this.verifyWorkspacePathContainment(root, baseCandidate, 'workspaceFiles/stat')
      const target = isAbsolute(path) ? resolve(path) : resolve(dirname(baseCandidate), path)
      await this.verifyWorkspacePathContainment(root, target, endpoint)
      // Keep DSH's baseFile-relative spelling; both the base and the target
      // have now been proven to canonicalize inside the Session workspace.
      return payload
    }
    const safeRel = await this.verifyWorkspacePathContainment(root, path, endpoint)
    return replaceWorkspaceFilePath(payload, safeRel)
  }

  private async verifyWorkspacePathContainment(root: string, path: string, endpoint: string): Promise<string> {
    const candidate = isAbsolute(path) ? resolve(path) : resolve(root, path)
    if (process.platform === 'win32' && parse(root).root.toLowerCase() !== parse(candidate).root.toLowerCase()) {
      throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is outside the workspace.')
    }
    const relativeToRoot = relative(root, candidate)
    if (isPathOutside(relativeToRoot)) {
      throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is outside the workspace.')
    }

    try {
      const rootInfo = await lstat(root)
      if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
        throw new RpcError('WORKSPACE_PATH_DENIED', 'The workspace root is invalid or a symlink.')
      }
      const segments = relativeToRoot.split(sep).filter(segment => segment.length > 0 && segment !== '.')
      let current = root
      for (const segment of segments.slice(0, -1)) {
        current = join(current, segment)
        if (isPathOutside(relative(root, current))) {
          throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is outside the workspace.')
        }
        const info = await lstat(current)
        if (info.isSymbolicLink() || !info.isDirectory()) {
          throw new RpcError('WORKSPACE_PATH_DENIED', 'An ancestor directory is invalid or a symlink.')
        }
      }
      const target = await lstat(candidate)
      if (target.isSymbolicLink()) {
        throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is not a regular file.')
      }
      const canonical = await realpath(candidate)
      if (isPathOutside(relative(root, canonical))) {
        throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is outside the workspace.')
      }
      const info = await stat(canonical)
      const directoryAllowed = endpoint === 'workspaceFiles/stat' || endpoint === 'workspaceFiles/list'
      if (!directoryAllowed && !info.isFile()) {
        throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is not a regular file.')
      }
      if (endpoint === 'workspaceFiles/readAll' && info.size > MAX_WORKSPACE_READ_BYTES) {
        throw new RpcError('WORKSPACE_TOO_LARGE', 'The requested workspace file is too large.')
      }
      const safeRel = relativeToRoot === '' ? '.' : relativeToRoot
      return process.platform === 'win32' ? safeRel.replaceAll('\\', '/') : safeRel
    } catch (error) {
      if (error instanceof RpcError) throw error
      throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is unavailable.')
    }
  }

  /**
   * Resolve an existing Workspace when `workspace/create` cannot realpath a
   * deleted directory.
   *
   * DSH keeps a registered Workspace open after its directory disappears, but
   * `workspace/create` canonicalizes the path first and fails with ENOENT. The
   * Client can still open the Workspace it sees in the Host's list; resolve that
   * list by lexical path and return the existing row instead of failing.
   * @param payload - workspace/create request payload.
   * @param signal - call lifetime.
   * @returns an existing-workspace result, or undefined when none matches.
   */
  private async recoverWorkspaceCreate(payload: unknown, signal: AbortSignal): Promise<TypertRpcResult | undefined> {
    const path = requestArgs(payload).path
    if (typeof path !== 'string' || path === '') return undefined
    let source: AsyncIterable<unknown>
    try {
      source = await this.gateway.open('workspace/follow', { args: {} }, signal)
    } catch {
      return undefined
    }
    const iterator = source[Symbol.asyncIterator]()
    let first: IteratorResult<unknown>
    try {
      first = await iterator.next()
    } catch {
      return undefined
    } finally {
      await iterator.return?.().catch(() => undefined)
    }
    const frame = isRecord(first.value) ? first.value : {}
    const baseline = isRecord(frame.value) ? frame.value : frame
    const items = Array.isArray(baseline.items) ? baseline.items : []
    const target = workspacePathIdentity(path)
    const workspace = items.find(item => isRecord(item)
      && typeof item.path === 'string'
      && workspacePathIdentity(item.path) === target)
    return workspace === undefined ? undefined : { ok: true, value: { workspace, created: false } }
  }

  openTransfer(input: unknown): { opened: true; transferId: string } {
    this.pruneTransfers()
    const params = transferOpenSchema.parse(input) as HarnessApiTransferOpenParams
    if (params.totalChunks !== Math.ceil(params.totalBytes / HARNESS_API_TRANSFER_CHUNK_BYTES)) {
      throw new RpcError('INVALID_MESSAGE', 'The Harness Remote transfer chunk count is invalid.')
    }
    if (this.incomingTransfers.has(params.transferId) || this.outgoingTransfers.has(params.transferId)) {
      throw new RpcError('REQUEST_CONFLICT', 'The Harness Remote transfer id is already active.')
    }
    if (this.incomingTransfers.size >= MAX_ACTIVE_TRANSFERS) {
      throw new RpcError('RATE_LIMITED', 'Too many Harness Remote transfers are active.', undefined, true)
    }
    this.incomingTransfers.set(params.transferId, {
      totalBytes: params.totalBytes,
      totalChunks: params.totalChunks,
      chunks: [],
      receivedBytes: 0,
      touchedAt: Date.now(),
    })
    return { opened: true, transferId: params.transferId }
  }

  appendTransfer(input: unknown): { accepted: true; transferId: string; index: number } {
    this.pruneTransfers()
    const params = transferChunkSchema.parse(input) as HarnessApiTransferChunkParams
    const transfer = this.incomingTransfers.get(params.transferId)
    if (transfer === undefined) throw new RpcError('TRANSFER_NOT_FOUND', 'The Harness Remote transfer is not active.')
    if (params.index !== transfer.chunks.length || params.index >= transfer.totalChunks) {
      this.incomingTransfers.delete(params.transferId)
      throw new RpcError('INVALID_MESSAGE', 'Harness Remote transfer chunks must arrive exactly once and in order.')
    }
    const chunk = decodeCanonicalBase64(params.data)
    const expectedBytes = Math.min(
      HARNESS_API_TRANSFER_CHUNK_BYTES,
      transfer.totalBytes - params.index * HARNESS_API_TRANSFER_CHUNK_BYTES,
    )
    if (chunk.byteLength !== expectedBytes) {
      this.incomingTransfers.delete(params.transferId)
      throw new RpcError('INVALID_MESSAGE', 'The Harness Remote transfer chunk size is invalid.')
    }
    transfer.chunks.push(chunk)
    transfer.receivedBytes += chunk.byteLength
    transfer.touchedAt = Date.now()
    return { accepted: true, transferId: params.transferId, index: params.index }
  }

  async commitTransfer(input: unknown): Promise<HarnessApiTransferCommitResult> {
    this.pruneTransfers()
    const params = transferIdSchema.parse(input)
    const transfer = this.incomingTransfers.get(params.transferId)
    if (transfer === undefined) throw new RpcError('TRANSFER_NOT_FOUND', 'The Harness Remote transfer is not active.')
    this.incomingTransfers.delete(params.transferId)
    if (transfer.chunks.length !== transfer.totalChunks || transfer.receivedBytes !== transfer.totalBytes) {
      throw new RpcError('INVALID_MESSAGE', 'The Harness Remote transfer is incomplete.')
    }
    let request: unknown
    try {
      request = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(concatChunks(transfer.chunks, transfer.totalBytes)))
    } catch {
      throw new RpcError('INVALID_MESSAGE', 'The Harness Remote transfer does not contain a valid request.')
    }
    const response = await this.call(callSchema.parse(request))
    const responseBytes = new TextEncoder().encode(JSON.stringify(response))
    if (responseBytes.byteLength <= INLINE_TRANSFER_RESPONSE_BYTES) return { kind: 'inline', response }
    if (responseBytes.byteLength > MAX_HARNESS_API_TRANSFER_BYTES) {
      throw new RpcError('RESPONSE_TOO_LARGE', 'The Harness Remote response exceeds the bounded transfer limit.')
    }
    if (this.outgoingTransfers.size >= MAX_ACTIVE_TRANSFERS) {
      throw new RpcError('RATE_LIMITED', 'Too many Harness Remote response transfers are active.', undefined, true)
    }
    const totalChunks = Math.ceil(responseBytes.byteLength / HARNESS_API_TRANSFER_CHUNK_BYTES)
    this.outgoingTransfers.set(params.transferId, {
      bytes: responseBytes,
      totalChunks,
      nextIndex: 0,
      touchedAt: Date.now(),
    })
    return { kind: 'chunked', transferId: params.transferId, totalBytes: responseBytes.byteLength, totalChunks }
  }

  readTransfer(input: unknown): HarnessApiTransferReadResult {
    this.pruneTransfers()
    const params = transferReadSchema.parse(input) as HarnessApiTransferReadParams
    const transfer = this.outgoingTransfers.get(params.transferId)
    if (transfer === undefined) throw new RpcError('TRANSFER_NOT_FOUND', 'The Harness Remote response transfer is not active.')
    if (params.index !== transfer.nextIndex || params.index >= transfer.totalChunks) {
      this.outgoingTransfers.delete(params.transferId)
      throw new RpcError('INVALID_MESSAGE', 'Harness Remote response chunks must be read exactly once and in order.')
    }
    const start = params.index * HARNESS_API_TRANSFER_CHUNK_BYTES
    const end = Math.min(start + HARNESS_API_TRANSFER_CHUNK_BYTES, transfer.bytes.byteLength)
    transfer.nextIndex += 1
    transfer.touchedAt = Date.now()
    return {
      transferId: params.transferId,
      index: params.index,
      data: Buffer.from(transfer.bytes.subarray(start, end)).toString('base64'),
    }
  }

  closeTransfer(input: unknown): { closed: boolean; transferId: string } {
    const params = transferIdSchema.parse(input)
    const closed = this.incomingTransfers.delete(params.transferId) || this.outgoingTransfers.delete(params.transferId)
    return { closed, transferId: params.transferId }
  }

  async openStream(input: unknown): Promise<{ opened: true; streamId: string }> {
    const params = streamOpenSchema.parse(input) as HarnessRemoteStreamOpenParams
    this.assertAllowed(params.endpoint)
    if (params.endpoint.startsWith('settings/')) throw new RpcError('METHOD_NOT_ALLOWED', 'Settings endpoints are not streams.')
    if (TERMINAL_CALLS.has(params.endpoint)) throw new RpcError('METHOD_NOT_ALLOWED', 'This terminal endpoint is not a stream.')
    if (TERMINAL_STREAMS.has(params.endpoint)) this.terminal.check(params.endpoint, params.payload)
    if (this.streams.has(params.streamId)) throw new RpcError('REQUEST_CONFLICT', 'The Harness Remote stream is already open.')
    if (this.streams.size >= MAX_ACTIVE_STREAMS) {
      throw new RpcError('RATE_LIMITED', 'Too many Harness Remote streams are open.', undefined, true)
    }
    const controller = new AbortController()
    this.streams.set(params.streamId, { controller })
    try {
      const preparedPayload = await this.normalizeWorkspaceFileCall(params.endpoint, params.payload, controller.signal)
      const nativePayload = normalizeWorkspaceChangesPayload(params.endpoint, preparedPayload, this.harnessVersion)
      if (REMOTE_HISTORY_STREAM_ENDPOINTS.has(params.endpoint)) {
        // The opening snapshot is the page that has to fit. Probe it here, so an oversized
        // page steps down before the client is told the stream is open; the accepted first
        // frame is buffered and published by the pump before the live tail.
        const opened = await this.openHistoryStream(params, nativePayload, controller.signal)
        void this.pump(params.streamId, opened.source, controller.signal, opened.frame)
        return { opened: true, streamId: params.streamId }
      }
      const source = (this.codexWorkspace === undefined ? undefined : await this.codexWorkspace.open(params.endpoint, params.payload, controller.signal))
        ?? await this.gateway.open(params.endpoint, nativePayload, controller.signal)
      controller.signal.throwIfAborted()
      void this.pump(params.streamId, source, controller.signal)
      return { opened: true, streamId: params.streamId }
    } catch (error) {
      this.streams.delete(params.streamId)
      controller.abort()
      // The RPC router only reports a code for a failed open; the message says whether the Host
      // refused the request, the opening page was oversized, or measuring it threw.
      this.logger?.warn('harness remote stream open failed', {
        endpoint: params.endpoint,
        message: error instanceof Error ? error.message : String(error),
      })
      throw error
    }
  }

  /**
   * Open a history stream with its opening page chosen by byte budget.
   *
   * `session/follow` yields one snapshot page and then live events. The snapshot cannot be
   * retried after the stream is handed to the client, so each attempt is pulled here, measured,
   * and closed again when it would not fit one secure message. The accepted iterator continues
   * after that first frame, which the pump publishes before the live tail.
   * @param params - the validated stream-open request.
   * @param payload - the request payload after endpoint normalization.
   * @param signal - the stream's cancellation signal.
   * @returns the remaining source and the measured first frame.
   */
  private async openHistoryStream(
    params: HarnessRemoteStreamOpenParams,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<{ source: AsyncIterable<unknown>; frame?: HarnessRemoteFrameData }> {
    const { key, sizes } = this.historyPageSizesFor(payload)
    for (const size of sizes) {
      const source = await this.gateway.open(params.endpoint, withHistoryWindow(payload, size), signal)
      const iterator = source[Symbol.asyncIterator]()
      let first: IteratorResult<unknown>
      try {
        first = await iterator.next()
      } catch (error) {
        await iterator.return?.()
        throw error
      }
      if (first.done === true) {
        await iterator.return?.()
        return { source: EMPTY_ASYNC_ITERABLE }
      }
      const frame: HarnessRemoteFrameData = {
        streamId: params.streamId,
        hasValue: true,
        ...(first.value === undefined ? {} : { value: collectRpcAttachments(first.value) }),
      }
      const bytes = streamFrameBytes(frame)
      this.logger?.debug('history stream attempt', { endpoint: params.endpoint, size, bytes })
      if (bytes <= MAX_SECURE_MESSAGE_BYTES - STREAM_FRAME_ENVELOPE_BYTES) {
        this.rememberHistoryPageSize(key, size)
        return { source: remainingIterable(iterator), frame }
      }
      await iterator.return?.()
    }
    throw new RpcError(
      'RESPONSE_TOO_LARGE',
      'The Harness history page is too large for the secure Remote channel. Request a smaller page.',
      { maxBytes: MAX_SECURE_MESSAGE_BYTES },
      true,
    )
  }

  /**
   * Answer one unary history page with the largest window that still fits.
   *
   * DSH's client asks for 500 messages; a session whose only Turn is long answers that with
   * its whole log, which the 4 MiB secure-message limit cannot carry. Each page is measured
   * after attachment tagging (the form the wire carries) and the request steps down through
   * {@link HISTORY_PAGE_SIZES} until it fits. Only a size overflow retries: a business failure
   * is returned immediately.
   * @param endpoint - the history endpoint being called.
   * @param payload - the request payload after endpoint normalization.
   * @param signal - the call's timeout signal.
   * @returns the page, or `RESPONSE_TOO_LARGE` when even one message cannot cross.
   */
  private async dispatchHistoryPage(
    endpoint: string,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<TypertRpcResult> {
    const { key, sizes } = this.historyPageSizesFor(payload)
    for (const size of sizes) {
      const startedAt = performance.now()
      const result = await this.gateway.dispatch(endpoint, withHistoryWindow(payload, size), signal)
      if (!result.ok) return result
      const value = (result as { value?: { records?: unknown; hasMore?: unknown } }).value
      const wire = collectRpcAttachments(result)
      const bytes = responseBytes(wire)
      this.logger?.debug('history page attempt', {
        endpoint,
        size,
        durationMs: Math.round(performance.now() - startedAt),
        ok: result.ok,
        records: Array.isArray(value?.records) ? value.records.length : undefined,
        hasMore: value?.hasMore,
        bytes,
      })
      if (bytes <= HISTORY_BUDGET_BYTES) {
        this.rememberHistoryPageSize(key, size)
        return wire
      }
    }
    return {
      ok: false,
      error: {
        code: 'RESPONSE_TOO_LARGE',
        message: 'The Harness history page is too large for the secure Remote channel. Request a smaller page.',
        details: { maxBytes: MAX_SECURE_MESSAGE_BYTES },
      },
    }
  }

  /** The ladder for one history request, starting from what last fit for this session. */
  private historyPageSizesFor(payload: unknown): { key: string; sizes: number[] } {
    const key = historyPageKey(payload)
    const requested = requestedMaxMessages(payload) ?? HISTORY_PAGE_SIZES[0]
    const remembered = this.historyPageSizes.get(key)
    // The ladder is the clamp: a client asking for 500 gets the same first paint as one asking
    // for 50, and only a measured overflow moves to a smaller window.
    const start = Math.max(1, Math.min(requested, HISTORY_PAGE_SIZES[0], remembered ?? requested))
    this.logger?.debug('history window', { key: key.slice(0, 120), requested, remembered, start })
    return { key, sizes: historyPageSizes(start) }
  }

  private rememberHistoryPageSize(key: string, size: number): void {
    if (this.historyPageSizes.size >= MAX_CACHED_HISTORY_PAGES && !this.historyPageSizes.has(key)) {
      const oldest = this.historyPageSizes.keys().next().value
      if (oldest !== undefined) this.historyPageSizes.delete(oldest)
    }
    this.historyPageSizes.set(key, size)
  }

  /**
   * Convert a workspace-file call to the DSH 0.4 shape.
   *
   * DSH 0.4 addresses files through `location: { path, hostId? }` with an
   * absolute local path instead of a Session-relative `path`. Peers from older
   * Remote releases still send the old shape, so the Host resolves their
   * relative paths against the Session's local root before dispatch. A modern
   * payload already carrying an absolute location passes through untouched
   * apart from the exact fields the generated endpoint declares.
   * @param endpoint - allowlisted workspace-file endpoint.
   * @param payload - request payload in either wire shape.
   * @param signal - call lifetime.
   * @returns the translated payload, or the original for non-0.4 endpoints.
   */
  private async normalizeWorkspaceFileCall(
    endpoint: string,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<unknown> {
    if (!isDshV04OrNewer(this.harnessVersion) || !WORKSPACE_FILE_LOCATION_ENDPOINTS.has(endpoint)) return payload
    const call = workspaceFileCall(payload)
    if (call === undefined) return payload
    const args = call.args
    let location = call.location
    if (location === undefined) {
      if (endpoint === 'workspaceFiles/search') {
        location = { path: await this.absoluteWorkspaceRoot(call.sessionId, signal) }
      } else if (call.path !== undefined) {
        location = { path: call.path }
      } else {
        return payload
      }
    }

    const options = isRecord(args.options) ? args.options : undefined
    const rawBaseFile = options !== undefined && Object.hasOwn(options, 'baseFile') ? options.baseFile : args.baseFile
    if (rawBaseFile !== undefined && typeof rawBaseFile !== 'string') return payload

    let path = location.path
    let baseFile: string | undefined
    if (endpoint === 'workspaceFiles/readBytes' && typeof rawBaseFile === 'string' && rawBaseFile.length > 0) {
      // With a base file the target path stays relative to that file, while
      // DSH 0.4 requires the base file itself to be absolute.
      baseFile = isAbsolute(rawBaseFile)
        ? rawBaseFile
        : await this.absoluteWorkspacePath(call.sessionId, rawBaseFile, signal)
      if (isAbsolute(path)) {
        const relativeToBase = relative(dirname(baseFile), resolve(path))
        if (!isPathOutside(relativeToBase)) path = relativeToBase
      }
    } else if (!isAbsolute(path)) {
      // An execution-host path cannot be resolved against this Host's local
      // root; leave it to the Host's own absolute-path refusal.
      if (location.hostId !== undefined) return payload
      path = await this.absoluteWorkspacePath(call.sessionId, path, signal)
    }

    const nextLocation: Record<string, unknown> = { path }
    if (location.hostId !== undefined) nextLocation.hostId = location.hostId
    const wire: Record<string, unknown> = {
      workspaceFileScopeId: call.sessionId,
      location: nextLocation,
    }
    if (endpoint === 'workspaceFiles/read') {
      const range = args.range ?? rangeOf(args.options)
      if (range !== undefined) wire.range = range
    } else if (endpoint === 'workspaceFiles/readBytes') {
      const nextOptions: Record<string, unknown> = { ...(options ?? {}) }
      if (nextOptions.range === undefined && args.range !== undefined) nextOptions.range = args.range
      if (baseFile !== undefined) nextOptions.baseFile = baseFile
      wire.options = nextOptions
    } else if (endpoint === 'workspaceFiles/search') {
      wire.request = isRecord(args.request) ? args.request : {}
    }
    return { args: wire }
  }

  private async absoluteWorkspaceRoot(sessionId: string, signal: AbortSignal): Promise<string> {
    const root = await this.workspaceRoot?.(sessionId, signal)
    if (root === undefined) throw new RpcError('WORKSPACE_UNAVAILABLE', 'The workspace is unavailable.')
    const resolved = await realpath(root).catch(() => undefined)
    if (resolved === undefined) throw new RpcError('WORKSPACE_UNAVAILABLE', 'The workspace directory is unavailable.')
    return resolved
  }

  private async absoluteWorkspacePath(sessionId: string, path: string, signal: AbortSignal): Promise<string> {
    if (isAbsolute(path)) return path
    return resolve(await this.absoluteWorkspaceRoot(sessionId, signal), path)
  }

  /**
   * Dispatch a workspace-file call, re-rooting a path written against the Session's current
   * directory onto the header root the Host resolves against.
   *
   * DSH names the workspace root from the Session header, so a Session that changed its working
   * directory mid-run resolves relative links (and deliverables built from the root) against the
   * stale header. The live `workingDirectory` projection is the correction; when the re-rooted
   * path misses, the original path is tried so a file created before the change still opens.
   */
  private async dispatchWorkspaceFile(endpoint: string, payload: unknown, signal: AbortSignal): Promise<TypertRpcResult> {
    // DSH 0.4 resolves and authorizes the location itself. The Host bridge has
    // already translated older peers into that shape, so there is no second
    // Session-relative containment check to perform here.
    if (isDshV04OrNewer(this.harnessVersion)) {
      return this.gateway.dispatch(endpoint, payload, signal)
    }
    if (!WORKSPACE_FILE_READ_ENDPOINTS.has(endpoint) || this.workspaceRoot === undefined) {
      return this.gateway.dispatch(endpoint, payload, signal)
    }
    const location = workspaceFileLocation(payload)
    if (location === undefined) {
      // Pre-0.4 search has no path argument and searches the authorized
      // Session workspace on the Host.
      if (endpoint === 'workspaceFiles/search') return this.gateway.dispatch(endpoint, payload, signal)
      throw new RpcError('WORKSPACE_UNAVAILABLE', 'The workspace locator is missing.')
    }
    const cwd = await this.workspaceRoot(location.sessionId, signal)
    if (!cwd) throw new RpcError('WORKSPACE_UNAVAILABLE', 'The workspace is unavailable.')
    const root = await realpath(cwd).catch(() => undefined)
    if (!root) throw new RpcError('WORKSPACE_UNAVAILABLE', 'The workspace directory is unavailable.')
    signal.throwIfAborted()

    const { args } = location
    const baseFile = isRecord(args.options) ? args.options.baseFile : args.baseFile
    if (baseFile === undefined && isPathOutside(relative(root, resolve(root, location.path)))) {
      throw new RpcError('WORKSPACE_PATH_DENIED', 'The requested workspace path is outside the workspace.')
    }
    if (WORKSPACE_FILE_ENDPOINTS.has(endpoint) && baseFile === undefined) {
      const live = await this.sessionWorkingDirectory(location.sessionId, signal)
      const next = live && rerootWorkspacePath(root, live, location.path)
      if (next && next !== location.path) {
        // Check the final locator, including any directory introduced by the projection.
        const rewritten = replaceWorkspaceFilePath(payload, next)
        const guarded = await this.assertNativeWorkspaceFileCall(endpoint, rewritten, root).catch(error => {
          if (error instanceof RpcError && error.code === 'WORKSPACE_PATH_DENIED') return undefined
          throw error
        })
        if (guarded !== undefined) {
          const result = await this.gateway.dispatch(endpoint, guarded, signal)
          if (!workspaceFileMiss(endpoint, result)) return result
        }
      }
    }
    const original = await this.assertNativeWorkspaceFileCall(endpoint, payload, root)
    return this.gateway.dispatch(endpoint, original, signal)
  }

  /** Read the Session's live working directory from its projections, cached briefly. */
  private async sessionWorkingDirectory(sessionId: string, signal: AbortSignal): Promise<string | undefined> {
    const cached = this.sessionWorkingDirectories.get(sessionId)
    if (cached !== undefined && Date.now() - cached.at < 5_000) return cached.cwd
    let cwd: string | undefined
    try {
      const result = await this.gateway.dispatch('session/projections', { args: { request: { sessionId } } }, signal)
      const value = result.ok ? (result as { value?: unknown }).value : undefined
      const values = isRecord(value) && isRecord(value.values) ? value.values : undefined
      const raw = values?.workingDirectory
      if (typeof raw === 'string' && raw.length > 0) cwd = raw
    } catch {
      cwd = undefined
    }
    if (this.sessionWorkingDirectories.size >= MAX_CACHED_HISTORY_PAGES && !this.sessionWorkingDirectories.has(sessionId)) {
      const oldest = this.sessionWorkingDirectories.keys().next().value
      if (oldest !== undefined) this.sessionWorkingDirectories.delete(oldest)
    }
    this.sessionWorkingDirectories.set(sessionId, { cwd, at: Date.now() })
    return cwd
  }

  closeStream(input: unknown): { closed: boolean; streamId: string } {
    const params = streamCloseSchema.parse(input)
    const active = this.streams.get(params.streamId)
    if (active !== undefined) {
      this.streams.delete(params.streamId)
      active.controller.abort('client-closed')
    }
    return { closed: active !== undefined, streamId: params.streamId }
  }

  async closeAll(reason: HarnessRemoteStreamClosedData['reason'] = 'peer-disconnected'): Promise<void> {
    const streams = [...this.streams.entries()]
    this.streams.clear()
    this.incomingTransfers.clear()
    this.outgoingTransfers.clear()
    this.historyPageSizes.clear()
    for (const [, stream] of streams) stream.controller.abort(reason)
    await this.codexWorkspace?.closeAll()
  }

  private assertAllowed(endpoint: string): void {
    if (!allowedEndpoints.has(endpoint) && !TERMINAL_CALLS.has(endpoint) && !TERMINAL_STREAMS.has(endpoint)) {
      throw new RpcError('METHOD_NOT_ALLOWED', 'The requested Harness Remote endpoint is not allowed.')
    }
    if (endpoint === '$events' && !this.gateway.supportsCarrier) {
      throw new RpcError('FEATURE_NOT_SUPPORTED', 'This Harness version does not support Remote event transport.')
    }
  }

  private async pump(
    streamId: string,
    source: AsyncIterable<unknown>,
    signal: AbortSignal,
    initialFrame?: HarnessRemoteFrameData,
  ): Promise<void> {
    let reason: HarnessRemoteStreamClosedData['reason'] = 'completed'
    let failure: HarnessRemoteStreamClosedData['failure']
    try {
      // A history opener already measured its first frame against the same budget, so it is
      // published as measured; everything after it still passes the size guard below.
      if (initialFrame !== undefined && !signal.aborted) await this.publish('harness.remote.frame', initialFrame)
      for await (const value of source) {
        if (signal.aborted) break
        const frame = {
          streamId,
          hasValue: true as const,
          ...(value === undefined ? {} : { value: collectRpcAttachments(value) }),
        }
        // A frame that cannot be encrypted must fail this stream, not the peer
        // connection: the transport closes the channel when a send throws, which
        // used to leave every other Session on the same connection unanswerable.
        if (streamFrameBytes(frame) > MAX_SECURE_MESSAGE_BYTES - STREAM_FRAME_ENVELOPE_BYTES) {
          failure = {
            code: 'RESPONSE_TOO_LARGE',
            message: 'The Harness stream frame is too large for the secure Remote channel.',
            details: { maxBytes: MAX_SECURE_MESSAGE_BYTES },
          }
          reason = 'failed'
          break
        }
        await this.publish('harness.remote.frame', frame)
      }
      if (signal.aborted) reason = 'cancelled'
    } catch (error) {
      reason = signal.aborted ? 'cancelled' : 'failed'
      if (!signal.aborted) failure = this.gateway.failure(error)
    } finally {
      this.streams.delete(streamId)
      await this.publish('harness.remote.stream.closed', {
        streamId,
        reason,
        ...(failure === undefined ? {} : { failure }),
      }).catch(() => undefined)
    }
  }

  private pruneTransfers(): void {
    const cutoff = Date.now() - TRANSFER_IDLE_MS
    for (const [id, transfer] of this.incomingTransfers) if (transfer.touchedAt < cutoff) this.incomingTransfers.delete(id)
    for (const [id, transfer] of this.outgoingTransfers) if (transfer.touchedAt < cutoff) this.outgoingTransfers.delete(id)
  }
}

/**
 * Rewrite one history request to a page window that may fit the secure channel.
 *
 * Only the window changes: the cursor (`throughSeq` / `beforeSeq`) and every other argument
 * stay as the client sent them, so a smaller page simply cuts later and `hasMore` reports the
 * rest. `turnWindow.minMessages` is clamped too, because DSH rejects a minimum above the page.
 * @param payload - the call payload as the client sent it.
 * @param maxMessages - the window this attempt uses.
 * @returns the payload with the bounded window, in the shape it arrived.
 */
function withHistoryWindow(payload: unknown, maxMessages: number): unknown {
  if (!isRecord(payload)) return payload
  // The wire shape depends on the carrier: the official RPC sends positional arguments
  // (`{ args: [params] }`) whose params may themselves be `{ request }`, the unary Typert client
  // sends `{ request }`, older callers `{ args: {...} }`, and some pass the request directly.
  // Rewriting the wrong level leaves `maxMessages` beside the wrapper, which the Host rejects as
  // an internal error (`args fields do not match the descriptor`).
  if (Array.isArray(payload.args)) {
    const [first, ...rest] = payload.args
    return isRecord(first) ? { ...payload, args: [windowedParams(first, maxMessages), ...rest] } : payload
  }
  if (isRecord(payload.args)) return { ...payload, args: windowedParams(payload.args, maxMessages) }
  return windowedParams(payload, maxMessages)
}

/** One params object, whose request may sit behind `request`, with a bounded page window. */
function windowedParams(params: Record<string, unknown>, maxMessages: number): Record<string, unknown> {
  return isRecord(params.request)
    ? { ...params, request: windowedRequest(params.request, maxMessages) }
    : windowedRequest(params, maxMessages)
}

/** One history request with a bounded page window; every other field is preserved. */
function windowedRequest(request: Record<string, unknown>, maxMessages: number): Record<string, unknown> {
  const turnWindow = isRecord(request.turnWindow) ? request.turnWindow : undefined
  const next: Record<string, unknown> = { ...request, maxMessages }
  if (turnWindow !== undefined) {
    next.turnWindow = typeof turnWindow.minMessages === 'number' && Number.isFinite(turnWindow.minMessages)
      ? { ...turnWindow, minMessages: Math.min(turnWindow.minMessages, maxMessages) }
      : turnWindow
  }
  return next
}

/** Windows to try for one page come from the shared history policy. */

/** The innermost history request object, whichever wrapper the carrier used. */
function historyRequestOf(payload: unknown): Record<string, unknown> | undefined {
  let node: unknown = payload
  for (let depth = 0; depth < 4; depth += 1) {
    if (!isRecord(node)) return undefined
    if (Array.isArray(node.args)) { node = node.args[0]; continue }
    if (isRecord(node.args)) { node = node.args; continue }
    if (isRecord(node.request)) { node = node.request; continue }
    return node
  }
  return undefined
}

/** The window the client asked for, or undefined when it asked for none. */
function requestedMaxMessages(payload: unknown): number | undefined {
  const value = historyRequestOf(payload)?.maxMessages
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined
}

interface WorkspaceFileCall {
  sessionId: string
  args: Record<string, unknown>
  path?: string
  location?: { path: string; hostId?: string }
}

/** The absolute location DSH 0.4 uses for a workspace-file target, when the payload carries one. */
function workspaceFileLocationValue(value: unknown): { path: string; hostId?: string } | undefined {
  if (!isRecord(value) || typeof value.path !== 'string' || value.path.length === 0) return undefined
  if (Object.hasOwn(value, 'hostId') && value.hostId !== undefined
    && (typeof value.hostId !== 'string' || value.hostId.length === 0)) return undefined
  return {
    path: value.path,
    ...(typeof value.hostId === 'string' ? { hostId: value.hostId } : {}),
  }
}

/**
 * Session id and target carried by a workspace-file call, in every wire shape
 * DSH has used: named arguments with a relative `path`, named arguments with
 * the 0.4 `location`, and the positional rc.2 arrays.
 */
function workspaceFileCall(payload: unknown): WorkspaceFileCall | undefined {
  if (!isRecord(payload)) return undefined
  if (Array.isArray(payload.args)) {
    const first = payload.args[0]
    if (typeof first === 'string') {
      const second = payload.args[1]
      const third = payload.args[2]
      if (typeof second === 'string') {
        return { sessionId: first, path: second, args: { options: third } }
      }
      if (isRecord(second)) {
        const location = workspaceFileLocationValue(second)
        if (location !== undefined) {
          return {
            sessionId: first,
            path: location.path,
            location,
            args: isRecord(third) ? { options: third, request: third } : {},
          }
        }
        // The pre-0.4 search signature was (session, request). Keep the request
        // so a 0.4 Host can attach the Session's root as its location.
        return { sessionId: first, args: { request: second } }
      }
      return undefined
    }
    if (!isRecord(first)) return undefined
    return workspaceFileCall({ args: first })
  }
  const candidate = isRecord(payload.args) ? payload.args : isRecord(payload.request) ? payload.request : payload
  const sessionId = [candidate.workspaceFileScopeId, candidate.workspaceFileScope, candidate.sessionId, candidate.agentId]
    .find(value => typeof value === 'string' && value.length > 0)
  if (typeof sessionId !== 'string') return undefined
  const location = workspaceFileLocationValue(candidate.location)
  if (location !== undefined) {
    return { sessionId, path: location.path, location, args: candidate }
  }
  if (typeof candidate.path === 'string' && candidate.path.length > 0) {
    return { sessionId, path: candidate.path, args: candidate }
  }
  // A search request (or any pre-location call) may name only the Session.
  return { sessionId, args: candidate }
}

/** Session id and relative/absolute path carried by a legacy workspace-file call. */
function workspaceFileLocation(payload: unknown): {
  sessionId: string
  path: string
  args: Record<string, unknown>
} | undefined {
  const call = workspaceFileCall(payload)
  if (call === undefined || call.path === undefined) return undefined
  return { sessionId: call.sessionId, path: call.path, args: call.args }
}

/** Rewrite the path in the same wire shape {@link workspaceFileLocation} read it from. */
function replaceWorkspaceFilePath(payload: unknown, nextPath: string): unknown {
  if (!isRecord(payload)) return payload
  if (Array.isArray(payload.args)) {
    if (payload.args.length >= 2 && typeof payload.args[0] === 'string' && typeof payload.args[1] === 'string') {
      const args = [...payload.args]
      args[1] = nextPath
      return { ...payload, args }
    }
    const first = payload.args[0]
    if (!isRecord(first)) return payload
    return { ...payload, args: [{ ...first, path: nextPath }, ...payload.args.slice(1)] }
  }
  if (isRecord(payload.args)) return { ...payload, args: { ...payload.args, path: nextPath } }
  if (isRecord(payload.request)) return { ...payload, request: { ...payload.request, path: nextPath } }
  return { ...payload, path: nextPath }
}

/** A stat/read result that means the path itself was wrong, not the request. */
function workspaceFileMiss(endpoint: string, result: TypertRpcResult): boolean {
  if (!result.ok) return true
  if (endpoint !== 'workspaceFiles/stat') return false
  const value = (result as { value?: unknown }).value
  return isRecord(value) && value.exists === false
}

/**
 * Re-root a path written against the Session's live working directory onto the header root.
 *
 * A relative path becomes relative to the header root (`kotlin/<path>`), which makes the Host's
 * header-based resolver land on the live directory. An absolute path under the header loses that
 * prefix and gains the live one. Unrelated paths (a different drive, a sibling) stay untouched.
 */
function rerootWorkspacePath(headerCwd: string, liveCwd: string, target: string): string | undefined {
  if (samePath(headerCwd, liveCwd)) return undefined
  if (isAbsolute(target)) {
    const suffix = relative(headerCwd, target)
    if (suffix === '' || suffix === '.' || isAbsolute(suffix) || suffix.startsWith(`..${sep}`) || suffix === '..') return undefined
    return join(liveCwd, suffix)
  }
  const prefix = relative(headerCwd, liveCwd)
  if (prefix !== '' && prefix !== '.' && !isAbsolute(prefix) && !prefix.startsWith(`..${sep}`) && prefix !== '..') {
    return join(prefix, target)
  }
  return join(liveCwd, target)
}

function samePath(left: string, right: string): boolean {
  const normalize = (value: string): string => {
    const trimmed = value.replace(/[\\/]+$/u, '')
    return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed
  }
  return normalize(left) === normalize(right)
}

/**
 * Per-session cache key.
 *
 * Both history endpoints address the same session, so a window that fit the opening snapshot
 * also seeds the older-page reads and vice versa; the page shape, not the endpoint, is what
 * determines the size.
 */
function historyPageKey(payload: unknown): string {
  const request = historyRequestOf(payload)
  if (request === undefined) return 'default'
  const address = request.address ?? request.request ?? request.threadId ?? request.sessionId
  if (address === undefined) return 'default'
  try {
    return JSON.stringify(address)
  } catch {
    return 'default'
  }
}

/** Bytes the encoded wire result occupies; attachments were already tagged by the caller. */
function responseBytes(result: TypertRpcResult): number {
  return Buffer.byteLength(JSON.stringify(result), 'utf8')
}

/** Bytes one published stream frame occupies before the event envelope is added. */
function streamFrameBytes(frame: HarnessRemoteFrameData): number {
  return Buffer.byteLength(JSON.stringify(frame), 'utf8')
}

/** The rest of an iterator that already produced its first value. */
function remainingIterable(iterator: AsyncIterator<unknown>): AsyncIterable<unknown> {
  return { [Symbol.asyncIterator]: () => iterator }
}

/** A stream that yields nothing. */
const EMPTY_ASYNC_ITERABLE: AsyncIterable<unknown> = { async *[Symbol.asyncIterator]() {} }

/**
 * DSH 0.1.7 changed workspaceFiles/changes from a Session-wide feed to a
 * target-scoped feed that requires `path`. Older Web/Client bundles still
 * open the Session-wide form. Keep that request working on a 0.1.7 Host by
 * watching the workspace root; the legacy client continues filtering frames
 * by the file it has opened. Do not add the field to older Hosts, whose
 * generated Typert schema rejects unknown arguments.
 */
function normalizeWorkspaceChangesPayload(endpoint: string, payload: unknown, harnessVersion?: string): unknown {
  if (endpoint !== 'workspaceFiles/changes' || !requiresWorkspaceChangePath(harnessVersion)) return payload
  if (!isRecord(payload) || !isRecord(payload.args)) return payload
  if (Object.hasOwn(payload.args, 'path') || isRecord(payload.args.location)) return payload
  return { ...payload, args: { ...payload.args, path: '.' } }
}

/**
 * DSH 0.1.7 nests the byte range under `options`, while older clients send
 * it directly on the request args. Keep the translation Host-version gated:
 * older generated descriptors reject the new `options` field.
 */
function normalizeWorkspaceRequestPayload(endpoint: string, payload: unknown, harnessVersion?: string): unknown {
  if (!isRecord(payload) || !isRecord(payload.args)) return payload
  const args = payload.args
  if (endpoint === 'workspaceFiles/readBytes' && requiresWorkspaceChangePath(harnessVersion)) {
    if (!Object.hasOwn(args, 'range') || Object.hasOwn(args, 'options')) return payload
    const { range, ...rest } = args
    return { ...payload, args: { ...rest, options: { range } } }
  }
  // DSH 0.2 removes the first-use naming request; accept a legacy client
  // payload while keeping the generated 0.2 endpoint's zero-argument shape.
  if (endpoint === 'workspace/initializeDefault' && isDshV02OrNewer(harnessVersion) && Object.hasOwn(args, 'request')) {
    const { request: _request, ...rest } = args
    return { ...payload, args: rest }
  }
  return payload
}

function isDshV02OrNewer(version: string | undefined): boolean {
  const match = /^(?:dsh-)?v?(\d+)\.(\d+)\.(\d+)(?:-|$)/u.exec(version?.trim() ?? '')
  if (match === null) return false
  return Number(match[1]) === 0 && Number(match[2]) >= 2
}

function isDshV04OrNewer(version: string | undefined): boolean {
  const match = /^(?:dsh-)?v?(\d+)\.(\d+)\.(\d+)(?:-|$)/u.exec(version?.trim() ?? '')
  if (match === null) return false
  return Number(match[1]) === 0 && Number(match[2]) >= 4
}

function requiresWorkspaceChangePath(version: string | undefined): boolean {
  const match = /^(?:dsh-)?v?(\d+)\.(\d+)\.(\d+)(?:-|$)/u.exec(version?.trim() ?? '')
  if (match === null) return false
  return Number(match[1]) === 0
    && ((Number(match[2]) === 1 && Number(match[3]) >= 7) || Number(match[2]) >= 2)
}

/** The line/byte window carried by a legacy `options` or positional argument. */
function rangeOf(value: unknown): unknown {
  if (!isRecord(value)) return undefined
  if (value.range !== undefined) return value.range
  return value.offset !== undefined || value.limit !== undefined ? value : undefined
}

async function dispatchCommandForHost(
  gateway: LocalTypertGateway,
  payload: unknown,
  signal: AbortSignal,
  harnessVersion?: string,
): Promise<TypertRpcResult> {
  const parsed = commandExecutePayloadSchema.parse(payload)
  const legacyPayload = {
    args: {
      agentId: parsed.args.agentId,
      line: parsed.args.line,
      images: parsed.args.images ?? [],
    },
  }
  const currentPayload = {
    args: {
      agentId: parsed.args.agentId,
      line: parsed.args.line,
      submittedAttachments: parsed.args.submittedAttachments ?? [],
    },
  }
  const args = harnessSessionGeneration(harnessVersion) === 'v3' ? currentPayload : legacyPayload
  return gateway.dispatch(
    'commands/execute',
    args,
    signal,
  )
}

function decodeCanonicalBase64(value: string): Uint8Array {
  const bytes = Buffer.from(value, 'base64')
  if (bytes.toString('base64') !== value) throw new RpcError('INVALID_MESSAGE', 'The Harness Remote transfer chunk is invalid.')
  return bytes
}

function concatChunks(chunks: readonly Uint8Array[], totalBytes: number): Uint8Array {
  const result = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

function needsDirectoryFallback(result: TypertRpcResult): boolean {
  if (result.ok) return false
  const code = result.error.code.toLocaleLowerCase()
  const message = result.error.message.toLocaleLowerCase()
  return code.includes('capability')
    || code === 'directory-picker/unavailable'
    || code === 'directory-picker-unavailable'
    || message.includes('browse capability')
    || message.includes('browser capability')
    || message.includes('brower capability')
    || message.includes('directory-picker-unavailable')
}

function requestArgs(payload: unknown): Record<string, unknown> {
  const root = record(payload)
  const args = isRecord(root.args) ? root.args : root
  return record(args.request ?? args._request ?? args)
}

function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {}
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** True when a relative path escapes its root. */
function isPathOutside(relativePath: string): boolean {
  return relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)
}

/** The canonical comparison spelling for a Workspace path (Windows is case-insensitive). */
function workspacePathIdentity(path: string): string {
  const normalized = resolve(path).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

/**
 * Whether a `workspace/create` result/error means the directory no longer
 * realpaths while a registered Workspace may still own that path.
 */
function isInvalidWorkspacePath(input: unknown): boolean {
  const error = isRecord(input) && input.ok === false && isRecord(input.error) ? input.error : input
  if (!isRecord(error)) return false
  const code = typeof error.code === 'string' ? error.code : ''
  const message = typeof error.message === 'string' ? error.message : ''
  return code === 'workspace/invalid-path'
    || (message.includes('cannot create a Workspace at') && message.includes('ENOENT'))
}
