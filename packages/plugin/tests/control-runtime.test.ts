import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RpcResult } from '@deepseek-ai/dsh-host-apiproxy/api'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClientModeRuntime, HostAuthorizationControl, HostConnectionHandle } from '../src/client-runtime.js'
import { resolveConfig, type Config } from '../src/config.js'
import { CONTROL_RPC_PREFIX } from '../src/control-route.js'
import { PluginControlRuntime, type PluginSettingsBinding } from '../src/control-runtime.js'
import { serverStorageDirectory } from '../src/identity-store.js'

const directories: string[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('PluginControlRuntime settings setup', () => {
  it('coexists with a Remote Web UI that already owns /remote', async () => {
    const channels = new Set(['/remote'])
    const connection = {
      rpc: {
        handle: vi.fn((channel: string) => {
          if (channels.has(channel)) throw new Error(`webserver: duplicate prefix route "${channel}"`)
          channels.add(channel)
          return async () => { channels.delete(channel) }
        }),
      },
    } as unknown as HostConnectionHandle
    const runtime = new PluginControlRuntime(
      resolveConfig(), '/unused', undefined, undefined, undefined,
    )

    const dispose = runtime.register(connection)

    expect(channels).toEqual(new Set(['/remote', CONTROL_RPC_PREFIX]))
    await dispose()
    expect(channels).toEqual(new Set(['/remote']))
  })

  it('registers loopback control directly on webServer when dsh-v0.1.5 exposes request rejection', async () => {
    const legacyHandle = vi.fn(() => async () => undefined)
    const requestRejection = vi.fn(() => undefined)
    const registerRoute = vi.fn(() => async () => undefined)
    const runtime = new PluginControlRuntime(
      resolveConfig(), '/unused', undefined, undefined, undefined,
    )

    const dispose = runtime.register({
      requestRejection,
      rpc: { handle: legacyHandle },
    } as unknown as HostConnectionHandle, {
      register: registerRoute,
    })

    expect(legacyHandle).not.toHaveBeenCalled()
    expect(registerRoute).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'prefix',
      path: CONTROL_RPC_PREFIX,
      handler: expect.any(Function),
    }))
    await dispose()
  })

  it('updates the Server address without creating a separate authorization', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({
      serverUrl: 'https://old.example.com',
      codex: { enabled: true, binary: '/opt/codex' },
    })
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
    ))

    await expect(handler('settings.server.set', {
      serverUrl: 'https://remote.example.com/',
    }, signal())).resolves.toMatchObject({
      ok: true,
      value: {
        config: {
          serverUrl: 'https://remote.example.com',
          codex: { enabled: true, binary: '/opt/codex' },
        },
        associations: {},
        applies: 'restart',
      },
    })
    expect(settings.get()).toMatchObject({
      serverUrl: 'https://remote.example.com',
      codex: { enabled: true, binary: '/opt/codex' },
    })

    await expect(handler('settings.codex.set', { enabled: false }, signal())).resolves.toMatchObject({
      ok: true,
      value: { config: { codex: { enabled: false, binary: '/opt/codex' } } },
    })
    expect(settings.get()).toMatchObject({ codex: { enabled: false, binary: '/opt/codex' } })
  })

  it('exposes Host activity and starts a manual reconnect through loopback control', async () => {
    const reconnectHost = vi.fn()
    const host = {
      hostStatus: vi.fn(() => ({
        configured: true,
        online: false,
        reconnecting: true,
        lastActiveAt: 1_723_456_789_000,
        error: 'CONNECTION_FAILED',
        authorized: false,
        accountRequired: false,
      })),
      reconnectHost,
      clearHostAuthorization: vi.fn(),
        authorizeHostWithAccount: vi.fn(),
      authorizeHostWithCode: vi.fn(),
    } satisfies HostAuthorizationControl
    const handler = register(new PluginControlRuntime(
      resolveConfig({ serverUrl: 'https://dsh.r2049.cn' }), '/unused', undefined, undefined, host,
    ))

    await expect(handler('host.reconnect', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: {
        host: {
          reconnecting: true,
          lastActiveAt: 1_723_456_789_000,
          error: 'CONNECTION_FAILED',
        },
      },
    })
    expect(reconnectHost).toHaveBeenCalledOnce()
  })

  it('authorizes a Host before saving its Server without persisting the password or dropping its name', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({ serverUrl: 'https://old.example.com', deviceName: 'Configured Host' })
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      if (url.endsWith('/auth/login')) return json({
        token: 'web-account-token-value',
        expiresAt: Date.now() + 600_000,
        account: 'host@example.com',
        profile: {},
        isAdmin: false,
      })
      if (url.endsWith('/devices/register')) return json(tokens())
      if (url.endsWith('/devices/register-owned-role')) return json(tokens({
        accessToken: 'client-access-token-value',
        refreshToken: 'client-refresh-token-value',
      }))
      throw new Error(`unexpected request: ${url}`)
    }))
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
    ))

    const result = await handler('settings.configure', {
      serverUrl: 'https://dsh.r2049.cn/',
      email: 'host@example.com',
      password: 'correct horse battery staple',
    }, signal())

    expect(result).toMatchObject({
      ok: true,
      value: {
        status: 'authorized',
        account: 'host@example.com',
        settings: { association: { method: 'account', account: 'host@example.com' } },
      },
    })
    expect(settings.get()).toMatchObject({ serverUrl: 'https://dsh.r2049.cn', deviceName: 'Configured Host' })
    expect(JSON.parse(String(calls[1]?.init?.body))).toMatchObject({ device: { name: 'Configured Host' } })
    expect(JSON.stringify(settings.get())).not.toContain('correct horse battery staple')

    // One identity means there is no role to switch, and the credential lives in the device directory.
    expect(calls).toHaveLength(2)
    const deviceDirectory = serverStorageDirectory(directory, 'https://dsh.r2049.cn', 'device')
    await expect(readFile(join(deviceDirectory, 'server-credentials.json'), 'utf8')).resolves.toContain('host@example.com')

    await expect(handler('settings.logout', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: { associations: {} },
    })
    await expect(readFile(join(deviceDirectory, 'server-credentials.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('authorizes a Client with its site account and persists only device credentials', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, init })
      if (url.endsWith('/auth/login')) return json({
        token: 'web-account-token-value',
        expiresAt: Date.now() + 600_000,
        account: 'client@example.com',
        profile: {},
        isAdmin: false,
      })
      if (url.endsWith('/devices/register')) return json(tokens())
      throw new Error(`unexpected request: ${url}`)
    }))
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
    ))

    const configured = await handler('settings.configure', {
      serverUrl: 'https://dsh.r2049.cn',
      email: 'client@example.com',
      password: 'correct horse battery staple',
    }, signal())
    expect(configured).toMatchObject({
      ok: true,
      value: {
        status: 'authorized',
        account: 'client@example.com',
        settings: { association: { method: 'account', account: 'client@example.com' } },
      },
    })
    expect(JSON.parse(String(calls[1]?.init?.body))).toMatchObject({ device: { name: hostname() } })
    const deviceDirectory = serverStorageDirectory(directory, 'https://dsh.r2049.cn', 'device')
    const stored = await readFile(join(deviceDirectory, 'server-credentials.json'), 'utf8')
    expect(stored).toContain('client@example.com')
    expect(stored).not.toContain('correct horse battery staple')
    expect(stored).not.toContain('web-account-token-value')
  })

  it('authorizes a Host with a website-generated one-time registration code', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init })
      return json(tokens())
    }))
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
    ))

    const configured = await handler('settings.configure', {
      serverUrl: 'https://dsh.r2049.cn',
      registrationCode: 'ABCD-EFGH',
    }, signal())

    expect(configured).toMatchObject({
      ok: true,
      value: {
        status: 'authorized',
        settings: { association: { method: 'host_registration_code' } },
      },
    })
    expect(calls[0]?.url).toBe('https://dsh.r2049.cn/api/v1/devices/register-with-code')
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      code: 'ABCD-EFGH',
      device: { name: hostname() },
    })

    // A device no longer has a role to switch: the registration above is the device's whole identity.
    expect(calls).toHaveLength(1)
  })
})

describe('PluginControlRuntime local authorization', () => {
  /**
   * The panel choice must not depend on a network round trip, so this endpoint
   * answers purely from stored credentials. A regression here reintroduces a
   * sign-in prompt that appears only after the Server times out.
   */
  it('reports signed in from stored Client credentials', async () => {
    const client = { hasStoredAuthorization: vi.fn(async () => true) }
    const handler = register(new PluginControlRuntime(
      resolveConfig({ serverUrl: 'https://sakakibara.ink:8443' }), '/unused', undefined,
      client as unknown as ClientModeRuntime, undefined,
    ))

    await expect(handler('authorization.local', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: { stored: true, client: true, host: false },
    })
  })

  it('stays signed out when only Host credentials exist', async () => {
    const client = { hasStoredAuthorization: vi.fn(async () => false) }
    const host = { hasStoredAuthorization: vi.fn(async () => true) }
    const handler = register(new PluginControlRuntime(
      resolveConfig({ serverUrl: 'https://sakakibara.ink:8443' }), '/unused', undefined,
      client as unknown as ClientModeRuntime, host as unknown as HostAuthorizationControl,
    ))

    // Device discovery is a Client operation: Host credentials alone cannot list
    // Hosts, so the installation still needs the sign-in panel.
    await expect(handler('authorization.local', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: { stored: false, client: false, host: true },
    })
  })

  it('reports signed out when no Client runtime is mounted', async () => {
    const handler = register(new PluginControlRuntime(
      resolveConfig({ serverUrl: 'https://sakakibara.ink:8443' }), '/unused', undefined, undefined, undefined,
    ))

    await expect(handler('authorization.local', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: { stored: false },
    })
  })
})

describe('PluginControlRuntime sign out', () => {
  /**
   * Signing in borrows DSH's own DeepSeek authorization. Leaving it behind would
   * make this sign-out invisible: the next sign-in would silently reuse the same
   * account, which reads as "sign out did nothing".
   */
  it('releases the borrowed DeepSeek authorization and says so', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const signOut = vi.fn(async () => true)
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
      { read: async () => undefined, startSignIn: async () => ({}), signOut },
    ))

    await expect(handler('settings.logout', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: { deepseekSignedOut: true },
    })
    expect(signOut).toHaveBeenCalledOnce()
  })

  it('reports a DeepSeek sign-out that did not take effect', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
      { read: async () => undefined, startSignIn: async () => ({}), signOut: async () => false },
    ))

    // The caller must be able to tell the user that the account is still signed
    // in, rather than claiming a sign-out that did not happen.
    await expect(handler('settings.logout', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: { deepseekSignedOut: false },
    })
  })

  it('survives a DeepSeek sign-out that throws', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const signOut = vi.fn(async () => { throw new Error('platform unavailable') })
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
      { read: async () => undefined, startSignIn: async () => ({}), signOut },
    ))

    // A platform failure must not turn a completed local sign-out into an error.
    await expect(handler('settings.logout', {}, signal())).resolves.toMatchObject({
      ok: true,
      value: { deepseekSignedOut: false },
    })
    expect(signOut).toHaveBeenCalledOnce()
  })
})

describe('PluginControlRuntime automatic DeepSeek authorization', () => {
  function authorizationRuntime(client: Record<string, unknown>, settings = settingsBinding({})) {
    return new PluginControlRuntime(
      resolveConfig(settings.get()), '/unused', settings, client as unknown as ClientModeRuntime, undefined,
      { read: async () => ({ token: 'deepseek-grant' }), startSignIn: async () => ({}), signOut: async () => true },
    )
  }

  it.each(['account', 'deepseek', 'host_registration_code', 'owned_device'])(
    'only releases a DeepSeek authorization on DSH sign-out (source %s)', async method => {
      const settings = settingsBinding({})
      const client = {
        hasServerAuthorization: async () => true,
        authorizationMethod: async () => method,
      }
      const runtime = new PluginControlRuntime(
        resolveConfig({}), '/unused', settings, client as unknown as ClientModeRuntime, undefined,
        { read: async () => undefined, startSignIn: async () => ({}), signOut: async () => true },
      )
      const internals = runtime as unknown as {
        logout: (options: { releaseDeepSeek: boolean }) => Promise<void>
        reconcileWithDeepSeek: () => Promise<void>
      }
      const logout = vi.spyOn(internals, 'logout').mockResolvedValue(undefined)
      await internals.reconcileWithDeepSeek()
      if (method === 'deepseek') expect(logout).toHaveBeenCalledWith({ releaseDeepSeek: false })
      else expect(logout).not.toHaveBeenCalled()
    },
  )

  /**
   * The settings poll runs while the card is open. Starting one exchange per poll re-armed the signing-in flag
   * before the previous exchange finished, so a card that had already been authorized kept reading "signing in".
   */
  it('starts at most one authorization while one is in flight', async () => {
    const client = { hasServerAuthorization: vi.fn(async () => false), authorizingWithDeepSeek: false }
    const runtime = authorizationRuntime(client)
    const internals = runtime as unknown as {
      configure: (payload: unknown) => Promise<Record<string, unknown>>
      reconcileWithDeepSeek: () => Promise<void>
    }
    const configure = vi.spyOn(internals, 'configure').mockImplementation(() => new Promise(() => undefined))

    await internals.reconcileWithDeepSeek()
    await internals.reconcileWithDeepSeek()

    expect(configure).toHaveBeenCalledTimes(1)
    expect(client.authorizingWithDeepSeek).toBe(true)
  })

  it('clears the signing-in flag when an exchange fails and tries again later', async () => {
    const client = { hasServerAuthorization: vi.fn(async () => false), authorizingWithDeepSeek: false }
    const runtime = authorizationRuntime(client)
    const internals = runtime as unknown as {
      configure: (payload: unknown) => Promise<Record<string, unknown>>
      reconcileWithDeepSeek: () => Promise<void>
    }
    const configure = vi.spyOn(internals, 'configure')
      .mockRejectedValueOnce(new Error('platform unavailable'))
      .mockImplementationOnce(() => new Promise(() => undefined))

    await internals.reconcileWithDeepSeek()
    await vi.waitFor(() => expect(client.authorizingWithDeepSeek).toBe(false))
    await internals.reconcileWithDeepSeek()

    expect(configure).toHaveBeenCalledTimes(2)
  })
})

function register(runtime: PluginControlRuntime) {
  let handler: ((endpoint: string, payload: unknown, signal: AbortSignal) => Promise<RpcResult<unknown>>) | undefined
  let channel: string | undefined
  runtime.register({
    rpc: {
      handle: (registeredChannel, next) => {
        channel = registeredChannel
        handler = next
        return async () => undefined
      },
    },
  } satisfies HostConnectionHandle)
  expect(channel).toBe(CONTROL_RPC_PREFIX)
  if (handler === undefined) throw new Error('control handler was not registered')
  return handler
}

function settingsBinding(initial: Config): PluginSettingsBinding {
  let value = structuredClone(initial)
  return {
    get: () => structuredClone(value),
    replace: async section => { value = structuredClone(section) },
  }
}

function signal(): AbortSignal { return new AbortController().signal }

describe('PluginControlRuntime DeepSeek sign-in', () => {
  /**
   * The user has to authorize in the browser, and only the grant that arrives *after* that click may sign this
   * device in. DSH's own platform session is not that answer: accepting it silently signed a new device into
   * whichever DeepSeek account DSH happened to hold, and with account creation enabled on the Server that
   * produced a brand-new *empty* account - the "a new device lands in an empty account" report.
   */
  it('authorizes with the DSH session nobody clicked for, because DSH and the plugin sign in together', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/api/v1/auth/deepseek')) {
        return json({
          token: 'account-token-value',
          expiresAt: Date.now() + 600_000,
          account: 'deepseek@example.com',
          profile: {},
          isAdmin: false,
        })
      }
      if (url.endsWith('/devices/register')) return json(tokens())
      throw new Error(`unexpected request: ${url}`)
    }))
    const startSignIn = vi.fn(async () => ({ authorizeUrl: 'https://platform.example/authorize' }))
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
      { read: async () => ({ token: 'platform-grant-value' }), startSignIn, signOut: async () => true },
    ))

    const answer = await handler('settings.configure', { serverUrl: 'https://sakakibara.ink:8443', provider: 'deepseek' }, signal())

    expect(answer).toMatchObject({ ok: true, value: { status: 'authorized' } })
    // The browser round trip is not requested: the session is already there.
    expect(startSignIn).not.toHaveBeenCalled()
    expect(calls.filter(url => url.endsWith('/api/v1/auth/deepseek'))).toHaveLength(1)
    expect(calls.filter(url => url.endsWith('/devices/register'))).toHaveLength(1)
  })

  it('accepts the grant DSH already holds without asking for a browser round trip', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/api/v1/auth/deepseek')) {
        return json({
          token: 'account-token-value',
          expiresAt: Date.now() + 600_000,
          account: 'deepseek@example.com',
          profile: {},
          isAdmin: false,
        })
      }
      if (url.endsWith('/devices/register')) return json(tokens())
      throw new Error(`unexpected request: ${url}`)
    }))
    // DSH is signed in and the platform hands the *same* grant back, which is what re-authorizing as the same
    // account looks like. Refusing it would loop the user through the browser for nothing.
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
      { read: async () => ({ token: 'same-grant' }), startSignIn: async () => ({ authorizeUrl: 'https://platform.example/authorize' }), signOut: async () => true },
    ))
    const payload = { serverUrl: 'https://sakakibara.ink:8443', provider: 'deepseek' }

    // B (2026-10-29): an existing DSH session is enough; nothing asks first and nothing is left pending.
    await expect(handler('settings.configure', payload, signal())).resolves.toMatchObject({ ok: true })
    expect(calls.filter(url => url.endsWith('/api/v1/auth/deepseek'))).toHaveLength(1)
    // Once they have asked, the account DSH holds is the one they authorized.
    await expect(handler('settings.configure', payload, signal())).resolves.toMatchObject({ ok: true })
    expect(calls.filter(url => url.endsWith('/api/v1/auth/deepseek'))).toHaveLength(1)
  })

  /**
   * The client polls `settings.configure` while the browser sign-in page is open.
   * Every call used to re-run the authorization, which re-verifies the grant with
   * the platform and re-registers the device — rotating the tokens the Host
   * connection was already using, so it failed with AUTH_INVALID intermittently
   * right after a sign-in. A completed grant is verified once.
   */
  it('authorizes a completed grant once across repeated polls', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/api/v1/auth/deepseek')) {
        return json({
          token: 'account-token-value',
          expiresAt: Date.now() + 600_000,
          account: 'deepseek@example.com',
          profile: {},
          isAdmin: false,
        })
      }
      if (url.endsWith('/devices/register')) return json(tokens())
      throw new Error(`unexpected request: ${url}`)
    }))
    // DSH is signed out when the user clicks, so the grant that arrives afterwards is the one they authorized.
    let grant: string | undefined
    const read = vi.fn(async () => (grant === undefined ? undefined : { token: grant }))
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, undefined,
      {
        read,
        startSignIn: async () => {
          grant = 'platform-grant-value'
          return {}
        },
        signOut: async () => { grant = undefined; return true },
      },
    ))
    const payload = { serverUrl: 'https://sakakibara.ink:8443', provider: 'deepseek' }

    // The click asks for the browser authorization, and does not authorize anything yet.
    await expect(handler('settings.configure', payload, signal())).resolves.toMatchObject({ ok: true, value: { status: 'deepseek-sign-in-required' } })
    expect(calls).toHaveLength(0)

    await expect(handler('settings.configure', payload, signal())).resolves.toMatchObject({ ok: true })
    // Neither the mutation response nor the next poll may launch another sign-in.
    expect(read).toHaveBeenCalledTimes(2)
    const afterFirst = calls.length
    expect(calls.filter(url => url.endsWith('/api/v1/auth/deepseek'))).toHaveLength(1)

    // A second poll must reuse the verified authorization: no further platform
    // request and no second registration that would rotate the tokens again.
    await expect(handler('settings.configure', payload, signal())).resolves.toMatchObject({ ok: true })
    expect(calls).toHaveLength(afterFirst)

    // Signing out discards it, so the next sign-in verifies anew.
    await expect(handler('settings.logout', {}, signal())).resolves.toMatchObject({ ok: true })
    await expect(handler('settings.configure', payload, signal())).resolves.toMatchObject({ ok: true, value: { status: 'deepseek-sign-in-required' } })
    await expect(handler('settings.configure', payload, signal())).resolves.toMatchObject({ ok: true })
    expect(calls.filter(url => url.endsWith('/api/v1/auth/deepseek'))).toHaveLength(2)
  })
})

describe('PluginControlRuntime host connection', () => {
  /**
   * The switch that stops this machine being reachable used to clear the
   * authorization, which revokes the device and rotates its identity. A user who
   * only wanted to stop being reachable paid for that with a re-authorization and
   * a consumed device identity, so the two paths must stay separate.
   */
  it('pauses without releasing the authorization, and remembers it', async () => {
    const directory = await temporaryDirectory()
    const settings = settingsBinding({})
    const pauseHostConnection = vi.fn(async () => undefined)
    const resumeHostConnection = vi.fn(async () => undefined)
    const clearHostAuthorization = vi.fn(async () => undefined)
    const host = {
      hostStatus: () => ({
        configured: true, online: true, reconnecting: false,
        authorized: true, accountRequired: false, paused: false, connectedClients: [],
      }),
      pauseHostConnection,
      resumeHostConnection,
      clearHostAuthorization,
    } as unknown as HostAuthorizationControl
    const handler = register(new PluginControlRuntime(
      resolveConfig(settings.get()), directory, settings, undefined, host,
    ))

    await expect(handler('host.connection.set', { connected: false }, signal()))
      .resolves.toMatchObject({ ok: true })
    expect(pauseHostConnection).toHaveBeenCalledOnce()
    // The destructive path must stay untouched: no revoke, no identity rotation.
    expect(clearHostAuthorization).not.toHaveBeenCalled()
    // Persisted, so restarting DSH does not silently make the machine reachable.
    expect(resolveConfig(settings.get()).hostControl?.paused).toBe(true)

    await expect(handler('host.connection.set', { connected: true }, signal()))
      .resolves.toMatchObject({ ok: true })
    expect(resumeHostConnection).toHaveBeenCalledOnce()
    expect(resolveConfig(settings.get()).hostControl?.paused).toBe(false)
  })

  it('rejects a connection state that is not a boolean', async () => {
    const handler = register(new PluginControlRuntime(
      resolveConfig({}), '/unused', undefined, undefined, undefined,
    ))

    await expect(handler('host.connection.set', { connected: 'yes' }, signal()))
      .resolves.toMatchObject({ ok: false })
  })
})

function tokens(overrides: Partial<ReturnType<typeof baseTokens>> = {}) {
  return { ...baseTokens(), ...overrides }
}

function baseTokens() {
  return {
    accessToken: 'access-token-value',
    accessTokenExpiresAt: Date.now() + 600_000,
    refreshToken: 'refresh-token-value',
    refreshTokenExpiresAt: Date.now() + 86_400_000,
  }
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
}

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-remote-control-'))
  directories.push(directory)
  return directory
}
