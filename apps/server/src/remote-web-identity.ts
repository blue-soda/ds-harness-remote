import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { generateKeyPair } from '@dsh-remote/crypto'
import { z } from 'zod'

const identitySchema = z.object({
  deviceId: z.string(),
  publicKey: z.string(),
  privateKey: z.string(),
}).strict()
const fileSchema = z.object({
  version: z.literal(1),
  identities: z.record(identitySchema),
}).strict()
type IdentityFile = z.infer<typeof fileSchema>

/** Private X25519 identity the Server uses as one browser bridge client. */
export interface RemoteWebIdentity {
  deviceId: string
  publicKey: string
  privateKey: string
}

function targetKey(account: string, hostDeviceId: string): string {
  return createHash('sha256').update(`${account}\0${hostDeviceId}`).digest('hex')
}

/**
 * Server-side clients that reach a Host as the browser bridge.
 *
 * Each (account, Host) pair owns one stable client device, so two browser tabs
 * that open different Hosts never displace each other's Relay link. The private
 * keys live beside the Server state file with owner-only permissions and are
 * never exposed over HTTP.
 */
export class RemoteWebIdentityStore {
  private state: IdentityFile

  constructor(private readonly file: string) {
    this.state = this.load()
  }

  private load(): IdentityFile {
    if (!existsSync(this.file)) return { version: 1, identities: {} }
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      throw new Error(`${this.file} is not valid JSON; refusing to use Relay browser identities.`)
    }
    const parsed = fileSchema.safeParse(raw)
    if (!parsed.success) throw new Error(`${this.file} is not a recognized Remote Web identity file.`)
    return parsed.data
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 })
    renameSync(tmp, this.file)
  }

  /** Stable bridge identity for one account's Host, created on first use. */
  forHost(account: string, hostDeviceId: string): RemoteWebIdentity {
    const key = targetKey(account, hostDeviceId)
    const existing = this.state.identities[key]
    if (existing !== undefined) return existing
    const keys = generateKeyPair()
    const created: RemoteWebIdentity = {
      deviceId: randomUUID(),
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
    }
    this.state.identities[key] = created
    this.save()
    return created
  }
}
