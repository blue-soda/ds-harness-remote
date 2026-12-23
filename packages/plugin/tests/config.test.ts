import { describe, expect, it } from 'vitest'
import { normalizeServerUrl, resolveConfig, withVolatileSchema } from '../src/config.js'

describe('plugin config', () => {
  it('applies safe defaults', () => {
    expect(resolveConfig({}, {})).toMatchObject({
      enabled: true,

      hostControl: { enabled: true },
      terminal: { enabled: true },
      forceRelay: false,
      reconnect: { enabled: true, initialDelayMs: 1_000, maxDelayMs: 30_000, jitter: 0.2 },
      codex: { enabled: false, binary: 'codex' },
    })
    expect(resolveConfig({}, { DSH_REMOTE_TERMINAL_ENABLED: 'false' }).terminal.enabled).toBe(false)
  })

  it('keeps the Codex domain off by default and lets it be switched on, and rejects obsolete workspace filters', () => {
    // Carrying another agent's workspaces is opt-in (2026-10-14): the domain launches a second process and, while
    // unavailable, retries every minute, so it must not start on a machine whose user never asked for it.
    expect(resolveConfig({}, {}).codex.enabled).toBe(false)
    expect(resolveConfig({ codex: { enabled: false } }, {})).toMatchObject({
      codex: { enabled: false, binary: 'codex' },
    })
    expect(resolveConfig({ codex: {
      enabled: true,
      binary: '/opt/codex/bin/codex',
    } }, {})).toMatchObject({
      codex: { enabled: true, binary: '/opt/codex/bin/codex' },
    })
    expect(() => resolveConfig({ codex: { enabled: true, allowedRoots: ['/workspace'] } } as never)).toThrow()
  })

  it('rejects insecure non-local servers and embedded credentials', () => {
    expect(() => resolveConfig({ serverUrl: 'http://remote.example.com' })).toThrow(/HTTPS/)
    expect(() => resolveConfig({ serverUrl: 'https://user:password@remote.example.com' })).toThrow(/credentials/)
    expect(() => resolveConfig({ serverUrl: 'https://remote.example.com?token=secret' })).toThrow(/query parameters/)
    expect(() => resolveConfig({ serverUrl: 'https://remote.example.com/api' })).toThrow(/without a path/)
    expect(resolveConfig({ serverUrl: 'http://localhost:8080' }).serverUrl).toBe('http://localhost:8080')
    expect(normalizeServerUrl('http://[::1]:8080/')).toBe('http://[::1]:8080')
    expect(normalizeServerUrl('https://REMOTE.example.com/')).toBe('https://remote.example.com')
  })

  it('validates standby delay and prefers an explicit setting over the environment', () => {
    const env = { DSH_REMOTE_RECONNECT_REPLACED_RETRY_MS: '1200' }
    expect(resolveConfig({}, env).reconnect.replacedRetryMs).toBe(1200)
    expect(resolveConfig({ reconnect: { replacedRetryMs: 750 } }, env).reconnect.replacedRetryMs).toBe(750)
    expect(() => resolveConfig({ reconnect: { replacedRetryMs: -1 } })).toThrow()
    expect(resolveConfig({}, { DSH_REMOTE_RECONNECT_REPLACED_RETRY_MS: '' }).reconnect.replacedRetryMs).toBe(300_000)
  })

  it('merges legacy ACP command options without overriding per-backend settings', () => {
    const config = resolveConfig({ acp: {
      backend: 'cursor', command: 'legacy', args: ['--stdio'],
      backends: [{ id: 'cursor', command: 'custom' }],
    } })
    expect(config.acp?.backends.filter(item => item.id === 'cursor')).toEqual([
      { id: 'cursor', command: 'custom', args: ['--stdio'], enabled: true },
    ])
  })

  it('rejects an inverted reconnect range', () => {
    expect(() => resolveConfig({ reconnect: { initialDelayMs: 5_000, maxDelayMs: 1_000 } })).toThrow(/maxDelayMs/)
  })

  it('keeps old DSH hosts importable when Schemastery has no volatile mode', () => {
    const plain = { kind: 'plain' }
    expect(withVolatileSchema(plain)).toBe(plain)
  })

  it('marks the schema live when the host exposes volatile mode', () => {
    const marked = { kind: 'volatile' }
    const schema = {
      volatile() {
        return marked
      },
    }
    expect(withVolatileSchema(schema)).toBe(marked)
  })
})
describe('upgrade compatibility', () => {
  it('accepts the role key older patches still seed, without carrying it into the resolved config', () => {
    // Every installation that existed before the identity rework seeds this key. Rejecting it made the
    // plugin fail to activate - the patch could not even be applied - so it is accepted and ignored.
    const resolved = resolveConfig({ role: 'client', serverUrl: 'https://example.test' })
    expect(resolved).not.toHaveProperty('role')
    expect(resolveConfig({ role: 'host' }).serverUrl).toBeUndefined()
    expect(resolveConfig({ role: 'both', serverUrl: 'https://example.test' }).serverUrl).toBe('https://example.test')
  })
})