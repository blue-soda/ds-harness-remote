import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { accountDeviceDescriptorSchema, type AccountDeviceDescriptor } from '@dsh-remote/protocol'
import { z } from 'zod'

export class ApiError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code) }
}
export const hash = (value: string): string => createHash('sha256').update(value).digest('hex')
export const secret = (): string => randomBytes(32).toString('base64url')
export const equal = (left: string, right: string): boolean => timingSafeEqual(Buffer.from(hash(left)), Buffer.from(hash(right)))

const tokenSchema = z.object({ kind: z.enum(['access', 'refresh']), deviceId: z.string(), expires: z.number(), used: z.boolean() })
const savedDeviceSchema = z.object({
  /** Account this device belongs to; membership is scoped to it. */
  account: z.string(),
  descriptor: accountDeviceDescriptorSchema,
  revoked: z.boolean(),
  // Whether this device accepts control. Defaulted, so files written before the switch existed load as
  // "yes", which is what they meant.
  hostControl: z.boolean().default(true),
  lastSeenAt: z.number(),
  /**
   * SHA-256 of the Host-local browser workspace key. The key itself never
   * leaves the Host, so a Server state file only contains this digest.
   */
  browserAccessHash: z.string().regex(/^[0-9a-f]{64}$/u).optional(),
  /**
   * Server-owned client identity (currently the Remote Web browser bridge). It is hidden from normal
   * device lists and host discovery but remains resolvable so a Host can validate the peer it is asked
   * to admit. Absent for every device the user registered.
   */
  managed: z.string().max(64).optional(),
})
/**
 * One account's credentials and its own device/token namespace. Accounts are
 * independent: devices and tokens never cross the boundary, and a password
 * change invalidates only that account's tokens.
 */
const savedAccountSchema = z.object({
  salt: z.string(),
  verifier: z.string(),
  devices: z.record(savedDeviceSchema),
  tokens: z.record(tokenSchema),
  createdAt: z.number(),
  /**
   * External identities bound to this account, as `provider:subject` -> bound-at
   * timestamp. A QR login only succeeds for a subject already listed here, unless
   * the server was explicitly told to create accounts for new subjects.
   */
  oauthLinks: z.record(z.number()).default({}),
})
const savedWebSessionSchema = z.object({
  account: z.string(),
  expires: z.number(),
  /**
   * Host whose browser workspace key issued this session. Rotating that key,
   * or removing the Host, revokes every session it opened.
   */
  sourceDeviceId: z.string().optional(),
})
const stateSchema = z.object({
  version: z.literal(2),
  accounts: z.record(savedAccountSchema),
  /**
   * Long-lived browser sessions created by a Host-issued workspace link. The
   * PWA uses these so closing the app or restarting the Server does not force
   * the user back through a fresh link. Only token digests are stored; the
   * cookie value itself never reaches disk.
   */
  webSessions: z.record(savedWebSessionSchema).default({}),
})
type SavedDevice = z.infer<typeof savedDeviceSchema>
type SavedAccount = z.infer<typeof savedAccountSchema>

/**
 * Read the state file, tolerating an older format.
 *
 * A single-account file stores one `account` with its own `devices`/`tokens`.
 * That layout cannot be merged into the account-scoped one (two accounts may
 * legitimately hold a device with the same id), so the file is preserved
 * alongside as `<file>.v1.bak` and the server starts empty: every device
 * re-registers and re-authorizes, but no data is destroyed and startup never
 * fails on an old file.
 */
function loadState(file: string): z.infer<typeof stateSchema> {
  if (!existsSync(file)) return { version: 2, accounts: {}, webSessions: {} }
  let raw: unknown
  try { raw = JSON.parse(readFileSync(file, 'utf8')) } catch { throw new Error(`${file} is not valid JSON.`) }
  const parsed = stateSchema.safeParse(raw)
  if (parsed.success) {
    // Sessions created by the removed web-login/ticket paths have no Host
    // source. They are not part of the current trust model, so they do not
    // survive an upgrade; a user opens a Host link again to renew access.
    for (const [key, session] of Object.entries(parsed.data.webSessions)) {
      if (session.sourceDeviceId === undefined) delete parsed.data.webSessions[key]
    }
    return parsed.data
  }
  const legacy = z.object({ version: z.literal(1), account: z.string() }).safeParse(raw)
  if (legacy.success) {
    let backup = `${file}.v1.bak`
    for (let ordinal = 2; existsSync(backup); ordinal += 1) backup = `${file}.v1.bak${ordinal}`
    renameSync(file, backup)
    console.warn(`Remote Server: ${file} used the single-account format; kept it as ${backup} and started with no accounts.`)
    return { version: 2, accounts: {}, webSessions: {} }
  }
  throw new Error(`${file} is not a recognised state file; refusing to overwrite it.`)
}

/**
 * Single-process multi-account store. Only token digests and public identities
 * reach disk; passwords are stored as scrypt verifiers, never in clear text.
 */
export class Store {
  private state: z.infer<typeof stateSchema>
  onSessionRevoked: (digest: string) => void = () => {}

  webSessionExpiry(digest: string): number | undefined {
    return this.state.webSessions[digest]?.expires
  }

  private dropWebSession(digest: string): void {
    delete this.state.webSessions[digest]
    this.onSessionRevoked(digest)
  }

  onInvalidate: (id: string, account: string) => void = () => {}
  /** Called after a password change, so process-local browser sessions can be dropped too. */
  onPasswordChanged: (account: string) => void = () => {}

  constructor(private readonly file: string) {
    this.state = loadState(file)
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 })
    renameSync(tmp, this.file)
  }

  /** Accounts known to this server, newest last. */
  listAccounts(): string[] { return Object.keys(this.state.accounts) }

  /** Issue a long-lived browser session for one Host link; only its digest is persisted. */
  createWebSession(accountName: string, ttlMs: number, sourceDeviceId?: string): string {
    if (this.account(accountName) === undefined) throw new ApiError('AUTH_INVALID', 401)
    for (const [key, session] of Object.entries(this.state.webSessions)) {
      if (session.expires <= Date.now()) this.dropWebSession(key)
    }
    if (Object.keys(this.state.webSessions).length >= 4096) throw new ApiError('RATE_LIMITED', 429)
    const value = secret()
    this.state.webSessions[hash(value)] = {
      account: accountName,
      expires: Date.now() + ttlMs,
      ...(sourceDeviceId === undefined ? {} : { sourceDeviceId }),
    }
    this.save()
    return value
  }

  /** Resolve a persistent browser session, dropping it once it has expired. */
  resolveWebSession(value: string): string | undefined {
    const digest = hash(value)
    const session = this.state.webSessions[digest]
    if (session === undefined) return undefined
    if (session.expires <= Date.now()) {
      this.dropWebSession(digest)
      this.save()
      return undefined
    }
    return session.account
  }

  /** Revoke one persistent browser session. */
  revokeWebSession(value: string): void {
    const digest = hash(value)
    if (this.state.webSessions[digest] === undefined) return
    this.dropWebSession(digest)
    this.save()
  }

  /** Remove every browser session opened from one Host's workspace link. */
  private dropWebSessionsFromDevice(deviceId: string): void {
    for (const [key, session] of Object.entries(this.state.webSessions)) {
      if (session.sourceDeviceId === deviceId) this.dropWebSession(key)
    }
  }

  /** The Host that presented this browser workspace key digest, if it is still active. */
  findByBrowserAccessHash(digest: string): SavedDevice | undefined {
    for (const account of Object.values(this.state.accounts)) {
      for (const device of Object.values(account.devices)) {
        if (!device.revoked && device.managed === undefined && device.browserAccessHash === digest) return device
      }
    }
    return undefined
  }

  /**
   * Register or rotate a Host's browser workspace key digest.
   *
   * A digest belongs to exactly one device. Allowing it on several would let a
   * Host in one account claim a link issued by another account. A changed
   * digest immediately drops the sessions opened from the previous key.
   */
  setBrowserAccessHash(accountName: string, deviceId: string, digest: string): void {
    const device = this.get(deviceId, accountName)
    if (device.managed !== undefined) throw new ApiError('DEVICE_NOT_FOUND', 404)
    for (const account of Object.values(this.state.accounts)) {
      for (const other of Object.values(account.devices)) {
        if (other.descriptor.deviceId !== deviceId && other.browserAccessHash === digest) {
          throw new ApiError('BROWSER_ACCESS_CONFLICT', 409)
        }
      }
    }
    if (device.browserAccessHash !== digest) {
      this.dropWebSessionsFromDevice(deviceId)
      device.browserAccessHash = digest
      this.save()
    }
  }

  /** Remove a Host's browser workspace key and every session it opened. */
  clearBrowserAccessHash(accountName: string, deviceId: string): void {
    const device = this.get(deviceId, accountName)
    this.dropWebSessionsFromDevice(deviceId)
    if (device.browserAccessHash !== undefined) {
      delete device.browserAccessHash
      this.save()
    }
  }

  /** The account an external identity is bound to, if any. */
  findAccountByOAuth(link: string): string | undefined {
    for (const [name, account] of Object.entries(this.state.accounts)) {
      if (account.oauthLinks[link] !== undefined) return name
    }
    return undefined
  }

  /** Bind an external identity to an existing account, replacing any other binding for it. */
  linkOAuth(accountName: string, link: string): void {
    const account = this.account(accountName)
    if (account === undefined) throw new ApiError('AUTH_INVALID', 401)
    for (const [name, other] of Object.entries(this.state.accounts)) {
      if (name !== accountName) delete other.oauthLinks[link]
    }
    account.oauthLinks[link] = Date.now()
    this.save()
  }

  /** One account's record, or undefined when it does not exist. */
  private account(name: string): SavedAccount | undefined {
    return Object.hasOwn(this.state.accounts, name) ? this.state.accounts[name] : undefined
  }

  /**
   * Create the account, or update its password. A changed verifier drops that
   * account's tokens (devices stay registered, as they re-authorize with the
   * new password), matching the single-account behaviour this replaces.
   */
  upsertAccount(name: string, password: string): void {
    const existing = this.account(name)
    const salt = existing?.salt ?? secret()
    const verifier = scryptSync(password, salt, 32).toString('hex')
    if (existing === undefined) {
      this.state.accounts[name] = { salt, verifier, devices: {}, tokens: {}, createdAt: Date.now(), oauthLinks: {} }
      this.save()
      return
    }
    if (!equal(existing.verifier, verifier)) {
      existing.salt = salt
      existing.verifier = verifier
      for (const id of Object.keys(existing.devices)) this.onInvalidate(id, name)
      existing.tokens = {}
      // Long-lived PWA sessions are an account credential too: a password change
      // must not leave a browser signed in with the old key.
      for (const [key, session] of Object.entries(this.state.webSessions)) {
        if (session.account === name) this.dropWebSession(key)
      }
      this.save()
      this.onPasswordChanged(name)
      return
    }
    this.save()
  }

  /** Whether the account exists and the password matches, without issuing anything. */
  verifyAccount(name: string, password: string): boolean {
    const account = this.account(name)
    if (account === undefined) return false
    return equal(account.verifier, scryptSync(password, account.salt, 32).toString('hex'))
  }

  /** Number of active (non-revoked) devices on an account. */
  deviceCount(name: string): number {
    return Object.values(this.account(name)?.devices ?? {}).filter(d => !d.revoked && d.managed === undefined).length
  }

  /** Devices of one account, excluding revoked ones. */
  devicesFor(name: string): SavedDevice[] {
    return Object.values(this.account(name)?.devices ?? {}).filter(d => !d.revoked && d.managed === undefined)
  }

  /**
   * Resolve a device scoped to one account. Tokens are per-account, so a token
   * issued for one account can never resolve a device of another.
   */
  get(id: string, accountName?: string): SavedDevice {
    const device = accountName === undefined
      ? Object.values(this.state.accounts).map(a => a.devices[id]).find(d => d !== undefined)
      : this.account(accountName)?.devices[id]
    if (!device) throw new ApiError('DEVICE_NOT_FOUND', 404)
    if (device.revoked) throw new ApiError('DEVICE_REVOKED', 403)
    return device
  }

  /** Every non-revoked device on the server, across accounts. */
  list(): SavedDevice[] {
    return Object.values(this.state.accounts).flatMap(a => Object.values(a.devices)).filter(d => !d.revoked && d.managed === undefined)
  }

  /**
   * Register a device on an account. The device namespace is per account, so the
   * same machine may hold a device on several accounts.
   */
  register(accountName: string, descriptor: AccountDeviceDescriptor, managed?: string): ReturnType<Store['issue']> {
    const account = this.account(accountName)
    if (account === undefined) throw new ApiError('AUTH_INVALID', 401)
    const old = account.devices[descriptor.deviceId]
    // A revoked row left behind by an older server build stays unusable unless the same identity key
    // proves it is the same installation asking to come back; a different key claiming the id is
    // refused, so ids can never be taken over.
    if (old?.revoked && old.descriptor.identityKey !== descriptor.identityKey) throw new ApiError('DEVICE_REVOKED', 403)
    // The identity key decides ownership: a different key claiming the same id is refused, which is what keeps
    // an id from being taken over now that no role pins a device.
    if (old && old.descriptor.identityKey !== descriptor.identityKey) throw new ApiError('PEER_IDENTITY_MISMATCH', 409)
    if (!old && Object.values(account.devices).length >= 256) throw new ApiError('RATE_LIMITED', 429)
    // A fresh device authorization is a new security boundary. A browser link
    // issued before it must not silently stay valid: its key is rotated on the
    // Host side and every browser session it opened is dropped here.
    if (old !== undefined) this.dropWebSessionsFromDevice(descriptor.deviceId)
    const managedOwner = managed ?? old?.managed
    account.devices[descriptor.deviceId] = {
      account: accountName,
      descriptor,
      revoked: false,
      // Signing in again must not silently switch control back on.
      hostControl: old?.hostControl ?? true,
      lastSeenAt: old?.lastSeenAt ?? 0,
      ...(managedOwner === undefined ? {} : { managed: managedOwner }),
    }
    this.invalidate(descriptor.deviceId, accountName)
    return this.issue(accountName, descriptor.deviceId)
  }

  private issue(accountName: string, deviceId: string, refreshTokenExpiresAt = Date.now() + 30 * 86400_000) {
    const account = this.account(accountName)
    if (account === undefined) throw new ApiError('AUTH_INVALID', 401)
    for (const [key, value] of Object.entries(account.tokens)) if (value.expires <= Date.now()) delete account.tokens[key]
    if (Object.keys(account.tokens).length >= 16384) throw new ApiError('RATE_LIMITED', 429)
    const accessToken = secret(), refreshToken = secret()
    const accessTokenExpiresAt = Date.now() + 60 * 60_000
    account.tokens[hash(accessToken)] = { kind: 'access', deviceId, expires: accessTokenExpiresAt, used: false }
    account.tokens[hash(refreshToken)] = { kind: 'refresh', deviceId, expires: refreshTokenExpiresAt, used: false }
    this.save()
    return { accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt }
  }

  /** Resolve a device from its access token, within the account that issued it. */
  authenticate(token: string): SavedDevice {
    for (const account of Object.values(this.state.accounts)) {
      const record = account.tokens[hash(token)]
      if (!record || record.kind !== 'access') continue
      if (record.expires <= Date.now()) throw new ApiError('TOKEN_EXPIRED', 401)
      return this.get(record.deviceId)
    }
    throw new ApiError('AUTH_INVALID', 401)
  }

  /** The account a device token belongs to, without exposing the device. */
  accountForToken(token: string): string {
    return this.authenticate(token).account
  }

  refresh(deviceId: string, token: string) {
    const digest = hash(token)
    for (const [accountName, account] of Object.entries(this.state.accounts)) {
      const record = account.tokens[digest]
      if (!record || record.kind !== 'refresh' || record.deviceId !== deviceId) continue
      this.get(deviceId, accountName)
      if (record.expires <= Date.now()) throw new ApiError('TOKEN_EXPIRED', 401)
      // A reused refresh token drops the whole family for that device.
      if (record.used) { this.invalidate(deviceId, accountName); throw new ApiError('AUTH_INVALID', 401) }
      record.used = true
      return this.issue(accountName, deviceId, record.expires)
    }
    throw new ApiError('AUTH_INVALID', 401)
  }

  /** Drop every token of one device; reports the device id and account for socket teardown. */
  invalidate(deviceId: string, accountName?: string): void {
    const accounts = accountName === undefined
      ? Object.entries(this.state.accounts)
      : Object.entries(this.state.accounts).filter(([name]) => name === accountName)
    for (const [, account] of accounts) {
      for (const [key, value] of Object.entries(account.tokens)) if (value.deviceId === deviceId) delete account.tokens[key]
    }
    this.onInvalidate(deviceId, accountName ?? '')
    this.save()
  }

  /** Register or refresh a Server-owned browser bridge identity without adding it to user device lists. */
  registerManaged(accountName: string, descriptor: AccountDeviceDescriptor, kind: string): ReturnType<Store['issue']> {
    return this.register(accountName, descriptor, kind)
  }

  /**
   * Remove a device from its account for good.
   *
   * The row is deleted rather than marked, which is what makes a device identity stable: the device
   * keeps its own id, so registering again after a fresh login recreates *this* device instead of
   * forcing a new identity - the rotation the client used to perform, which burned an account's 256
   * device slots and made one installation look like several. Deleting the row also drops every token
   * it held, so the cut-off is immediate rather than "on next login".
   *
   * A device is only eligible to return by signing in again: registration requires an account session
   * or a registration code, never just a device token.
   */
  /** Record whether a device accepts control. Persisted, so it survives a Server restart. */
  setHostControl(id: string, enabled: boolean): void {
    const device = this.get(id)
    device.hostControl = enabled
    this.save()
  }

  revoke(id: string): void {
    const device = this.get(id)
    this.dropWebSessionsFromDevice(id)
    delete this.account(device.account)!.devices[id]
    this.invalidate(id, device.account)
  }

  touch(id: string, clientVersion?: string, harnessVersion?: string): void {
    const d = this.get(id)
    d.lastSeenAt = Date.now()
    if (clientVersion) d.descriptor.clientVersion = clientVersion.slice(0, 64)
    if (harnessVersion) d.descriptor.harnessVersion = harnessVersion.slice(0, 64)
    this.save()
  }
}
