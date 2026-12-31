/**
 * Compatibility entry point: the shared implementation now lives in
 * `@dsh-remote/client-core` so the Server Remote Web bridge uses exactly the
 * same Noise IK wrapper as the plugin client runtime.
 */
export { ClientSecureTransport } from '@dsh-remote/client-core'
export type { SecureTransportIdentity, SecureTransportPeer } from '@dsh-remote/client-core'
