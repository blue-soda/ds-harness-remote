import { z } from 'zod'

export const LOOPBACK_CHUNK_BYTES = 64 * 1024
export const LOOPBACK_MAX_BODY_BYTES = 1024 * 1024
export const LOOPBACK_MAX_WS_BYTES = 256 * 1024
export const LOOPBACK_MAX_CONNECTIONS = 16
const id = z.string().uuid()
const data = z.string().max(Math.ceil(LOOPBACK_MAX_BODY_BYTES / 3) * 4).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
export const REMOTE_WEB_WS_BYTES = 32 * 1024 * 1024
export const REMOTE_WEB_PART_BYTES = 768 * 1024
const part = z.object({ data, binary: z.boolean(), more: z.literal(true).optional() }).strict()
export type RemoteWebPart = z.infer<typeof part>
const target = {
  port: z.number().int().min(1024).max(65535),
  path: z.string().min(1).max(8192).regex(/^\/(?!\/)[^\x00-\x20\x7f\\]*$/),
  headers: z.array(z.tuple([z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/), z.string().max(8192).regex(/^[^\x00-\x08\x0a-\x1f\x7f]*$/)])).max(64),
}
/** Every handle is local to one authenticated encrypted connection. No URL/host/DNS input. */
export const loopbackRequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('describe') }).strict(),
  z.object({
    op: z.literal('http.open'), id, ...target,
    method: z.enum(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']),
    body: data.optional(),
    /** When true, the request stays open for `http.write`/`http.end`; the response follows `http.head`. */
    stream: z.literal(true).optional(),
  }).strict(),
  z.object({ op: z.literal('http.write'), id, data }).strict(),
  z.object({ op: z.literal('http.end'), id }).strict(),
  z.object({ op: z.literal('http.head'), id }).strict(),
  z.object({ op: z.literal('http.read'), id }).strict(),
  z.object({ op: z.literal('close'), id }).strict(),
  z.object({ op: z.literal('ws.open'), id, framed: z.literal(true).optional(), ...target, protocols: z.array(z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,128}$/)).max(16) }).strict(),
  z.object({ op: z.literal('ws.read'), id }).strict(),
  z.object({ op: z.literal('ws.sendBatch'), id, messages: z.array(part).min(1).max(256)
    .refine(items => items.reduce((sum, item) => sum + item.data.length, 0) <= 1024 * 1024) }).strict(),
  z.object({ op: z.literal('ws.send'), id, data, binary: z.boolean() }).strict(),
])
export type LoopbackRequest = z.infer<typeof loopbackRequestSchema>
export interface LoopbackHttpHead { status: number; headers: Array<[string, string]> }
export interface LoopbackRead { data: string; done: boolean }
export interface LoopbackWsRead { messages: RemoteWebPart[]; closed: boolean }
