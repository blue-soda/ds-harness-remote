import { describe, expect, it, vi } from 'vitest'
import { HISTORY_PAGE_SIZES } from '../src/history-policy.js'
import {
  CodexVirtualHarness,
  discoverCodexVirtualWorkspaces,
  paginateCodexNativeHistory,
  projectCodexNativeHistory,
  type CodexHistoryCacheStats,
} from '../src/codex/virtual-harness.js'

describe('CodexVirtualHarness', () => {
  it('forwards CodeX workspace files and terminal calls to the Host carrier', async () => {
    const client = fakeCodex()
    const hostCarrier = {
      invoke: vi.fn(async () => undefined),
      dispatch: vi.fn(async (endpoint: string) => ({ ok: true as const, value: { endpoint } })),
      open: vi.fn(async () => (async function* () { yield { type: 'ready' } })()),
    }
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' }, 'legacy', hostCarrier)
    const signal = new AbortController().signal
    await expect(target.dispatch('workspaceFiles/list', { args: { workspaceFileScopeId: 'codex:thr_1', path: '.' } }, signal))
      .resolves.toEqual({ ok: true, value: { endpoint: 'workspaceFiles/list' } })
    await expect(target.dispatch('terminal/environment', { args: { agentId: 'codex:thr_1' } }, signal))
      .resolves.toEqual({ ok: true, value: { endpoint: 'terminal/environment' } })
    const stream = await target.open('terminal/follow', { args: { agentId: 'codex:thr_1', id: 't1' } }, signal)
    await expect(stream[Symbol.asyncIterator]().next()).resolves.toEqual({ done: false, value: { type: 'ready' } })
    expect(hostCarrier.open).toHaveBeenCalledWith('terminal/follow', expect.anything(), signal)
    await target.close()
  })

  it('answers endpoints outside the CodeX domain from the local shell', async () => {
    // Selecting this Harness as the Codex target makes it answer every `/api`
    // endpoint, so anything outside the CodeX domain - the shell's settings bootstrap,
    // plugin registry and account reads - has to come from the local shell. Refusing it
    // failed the Desktop's native start; forwarding it to the remote Host showed the
    // remote Host's welcome flow and account instead of the local ones.
    const client = fakeCodex()
    const localCarrier = {
      dispatch: vi.fn(async (endpoint: string) => ({ ok: true as const, value: { endpoint } })),
      open: vi.fn(async () => (async function* () { yield { type: 'local' } })()),
    }
    const hostCarrier = {
      invoke: vi.fn(async () => undefined),
      dispatch: vi.fn(async () => ({ ok: true as const, value: { endpoint: 'remote' } })),
      open: vi.fn(async () => (async function* () { yield { type: 'remote' } })()),
    }
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' }, 'legacy', hostCarrier)
    target.setLocalCarrier(localCarrier)
    const signal = new AbortController().signal

    await expect(target.dispatch('settings/describe', { args: {} }, signal))
      .resolves.toEqual({ ok: true, value: { endpoint: 'settings/describe' } })
    expect(localCarrier.dispatch).toHaveBeenCalledWith('settings/describe', { args: {} }, signal)
    expect(hostCarrier.dispatch).not.toHaveBeenCalled()

    const stream = await target.open('plugins/events', { args: {} }, signal)
    await expect(stream[Symbol.asyncIterator]().next()).resolves.toEqual({ done: false, value: { type: 'local' } })
    expect(localCarrier.open).toHaveBeenCalledWith('plugins/events', { args: {} }, signal)
    expect(hostCarrier.open).not.toHaveBeenCalled()
    await target.close()
  })

  it('groups visible CodeX threads into virtual DSH workspaces and sessions', async () => {
    const client = fakeCodex()

    const workspaces = await discoverCodexVirtualWorkspaces(client)
    expect(workspaces).toHaveLength(1)
    expect(workspaces[0]).toMatchObject({
      path: '/workspace/repo',
      title: 'repo',
      sessionIds: ['codex:thr_1'],
      sessionCount: 1,
    })

    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const result = await target.dispatch('session/list', { args: {} }, new AbortController().signal)
    expect(result).toMatchObject({
      ok: true,
      value: {
        items: [{
          sessionId: 'codex:thr_1',
          running: false,
          blank: false,
          cwd: '/workspace/repo',
          projections: {
            // `SessionProjectionHints` is a discriminated union; the kind is part of
            // the payload the client switches on.
            kind: 'sequenced',
            values: {
              title: 'Native renderer',
              modelSelection: {
                lastUsed: { provider: 'codex', model: 'gpt-5.6-sol', reasoningEffort: 'low' },
                next: { provider: 'codex', model: 'gpt-5.6-sol', reasoningEffort: 'low' },
              },
              permissions: {
                options: [{ value: 'workspace-write' }, { value: 'danger-full-access' }],
                currentValue: 'Host settings (not reported)',
              },
              imageLimits: {
                maxImageBytes: 20 * 1024 * 1024,
                maxImagesPerMessage: 16,
                mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
              },
            },
          },
        }],
      },
    })
    await expect(target.api.sessions.models({
      rpcId: 'models-1' as never,
      payload: { sessionId: 'codex:thr_1' as never },
    })).resolves.toMatchObject({
      result: {
        ok: true,
        value: {
          current: { provider: 'codex', model: 'gpt-5.6-sol', reasoningEffort: 'low' },
          routable: true,
          groups: [{ id: 'codex', models: [
            { id: 'gpt-5.6-sol', reasoning: { defaultEffort: 'low' } },
            { id: 'gpt-5.6-terra', reasoning: { defaultEffort: 'medium' } },
          ] }],
        },
      },
    })
    await target.close()
  })

  it('switches the native Session permission projection between workspace and Full access', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const signal = new AbortController().signal
    const control = await target.open('session/control', { args: {} }, signal)
    const iterator = control[Symbol.asyncIterator]()
    await iterator.next()

    await expect(target.invoke({ namespace: 'commands', method: 'list', args: { agentId: 'codex:thr_1' } }))
      .resolves.toEqual([expect.objectContaining({ name: 'permission' })])
    await expect(target.invoke({
      namespace: 'commands',
      method: 'execute',
      args: { agentId: 'codex:thr_1', line: '/permission danger-full-access', images: [] },
    })).resolves.toMatchObject({ result: { kind: 'success' } })
    await expect(iterator.next()).resolves.toMatchObject({ value: {
      type: 'projection',
      sessionId: 'codex:thr_1',
      key: 'permissions',
      value: { currentValue: 'danger-full-access' },
    } })

    const prompted = await target.dispatch('session/prompt', { args: { request: {
      sessionId: 'codex:thr_1',
      content: [{ type: 'text', text: 'Use full access' }],
    } } }, signal)
    expect(prompted.ok).toBe(true)
    expect(client.request).toHaveBeenCalledWith('turn/start', expect.objectContaining({
      threadId: 'thr_1',
    }), expect.any(AbortSignal))
    expect(client.request.mock.calls.find(([method]) => method === 'turn/start')?.[1]).not.toHaveProperty('permissionPreset')
    await iterator.return?.()
    await target.close()
  })

  it('uses the CodeX project list as the virtual Workspace baseline', async () => {
    const client = fakeCodex([], {
      projects: [
        codexProject('repo-project', 'Repo from CodeX', ['/workspace/repo'], 2),
        codexProject('empty-project', 'Empty CodeX', ['/workspace/empty'], 1),
      ],
    })

    const workspaces = await discoverCodexVirtualWorkspaces(client)
    expect(workspaces).toHaveLength(2)
    expect(workspaces.map(item => item.title)).toEqual(['Empty CodeX', 'Repo from CodeX'])
    expect(workspaces[0]).toMatchObject({
      workspaceId: 'codex-workspace:project:empty-project',
      path: '/workspace/empty',
      sessionIds: [],
      sessionCount: 0,
    })
    expect(workspaces[1]).toMatchObject({
      workspaceId: 'codex-workspace:project:repo-project',
      path: '/workspace/repo',
      sessionIds: ['codex:thr_1'],
      sessionCount: 1,
    })

    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    await target.selectWorkspace('codex-workspace:project:repo-project')
    const result = await target.dispatch('workspace/list', { args: {} }, new AbortController().signal)
    expect(result).toMatchObject({ ok: true, value: { items: [
      { workspaceId: 'codex-workspace:project:repo-project', sessionIds: ['codex:thr_1'] },
    ] } })
    expect(result).not.toMatchObject({ value: { items: [
      expect.objectContaining({ workspaceId: 'codex-workspace:project:empty-project' }),
    ] } })
    await target.close()

    const emptyTarget = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    await emptyTarget.selectWorkspace('codex-workspace:project:empty-project')
    const emptyResult = await emptyTarget.dispatch('workspace/list', { args: {} }, new AbortController().signal)
    expect(emptyResult).toMatchObject({ ok: true, value: { items: [
      { workspaceId: 'codex-workspace:project:empty-project', sessionIds: [] },
      { workspaceId: 'codex-workspace:project:repo-project', sessionIds: ['codex:thr_1'] },
    ] } })
    await emptyTarget.close()
  })

  it.runIf(process.platform === 'win32')('reports a Project Session under the root spelling when Codex changed the case', async () => {
    const client = fakeCodex([
      codexThread('thr_low', 'C:\\Workspace\\opencood', 'lower'),
      codexThread('thr_cap', 'C:\\Workspace\\OpenCOOD\\research', 'capital'),
    ], {
      projects: [codexProject('opencood', 'opencood', ['C:\\Workspace\\opencood'], 0)],
    })
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })

    const result = await target.dispatch('session/list', { args: {} }, new AbortController().signal) as {
      ok: true
      value: { items: Array<{ sessionId: string; cwd?: string }> }
    }
    const items = result.value.items.filter(item => item.sessionId === 'codex:thr_low' || item.sessionId === 'codex:thr_cap')
    expect(items).toEqual([
      expect.objectContaining({ sessionId: 'codex:thr_low', cwd: 'C:\\Workspace\\opencood' }),
      expect.objectContaining({ sessionId: 'codex:thr_cap', cwd: 'C:\\Workspace\\opencood\\research' }),
    ])
    await target.close()
  })

  it.runIf(process.platform === 'win32')('serves thread/list with the project root spelling and every matched thread', async () => {
    const client = fakeCodex([
      codexThread('thr_low', 'C:\\Workspace\\opencood', 'lower'),
      codexThread('thr_cap', 'C:\\Workspace\\OpenCOOD\\research', 'capital'),
    ], {
      projects: [codexProject('opencood', 'opencood', ['C:\\Workspace\\opencood'], 0)],
    })
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })

    const result = await target.dispatch('thread/list', { args: {} }, new AbortController().signal) as {
      ok: true
      value: { data: Array<{ id: string; cwd?: string }> }
    }
    const byId = new Map(result.value.data.map(row => [row.id, row.cwd]))
    expect(byId.get('thr_low')).toBe('C:\\Workspace\\opencood')
    expect(byId.get('thr_cap')).toBe('C:\\Workspace\\opencood\\research')
    await target.close()
  })

  it('hydrates read-only permission snapshots in both carriers and clears unsupported live policies', async () => {
    for (const carrier of ['api', 'typert']) {
      const client = fakeCodex()
      const request = client.request.getMockImplementation()!
      client.request.mockImplementation(async (method: string, params: unknown, signal?: AbortSignal) => {
        const response = await request(method, params, signal)
        return method === 'dsh/sessionHistory' ? { ...response, permissionPreset: 'danger-full-access' } : response
      })
      const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
      const signal = new AbortController().signal
      let stream: AsyncIterator<unknown> | undefined
      if (carrier === 'api') {
        expect(await target.dispatch('session/history', { args: { request: { sessionId: 'codex:thr_1' } } }, signal))
          .toMatchObject({ value: { projections: { kind: 'sequenced', values: { permissions: { currentValue: 'danger-full-access' } } } } })
      } else {
        stream = (await target.open('session/follow', { args: { request: { address: { kind: 'session', sessionId: 'codex:thr_1' } } } }, signal))[Symbol.asyncIterator]()
        expect(await stream.next()).toMatchObject({ value: { projections: { kind: 'sequenced', values: { permissions: { currentValue: 'danger-full-access' } } } } })
      }
      expect(client.request.mock.calls.some(([method]) => method === 'thread/resume')).toBe(false)
      client.emit('thr_1', { method: 'thread/settings/updated', params: { threadSettings: {
        approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly' },
      } } })
      expect(await target.dispatch('session/list', { args: {} }, signal)).toMatchObject({ value: {
        items: [expect.objectContaining({ projections: expect.objectContaining({ values: expect.objectContaining({
          permissions: expect.objectContaining({ currentValue: 'Host settings (not reported)' }),
        }) }) })],
      } })
      await stream?.return?.()
      await target.close()
    }
  })

  it('exposes selected CodeX workspace directory browsing to the native UI', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const workspace = (await target.workspaces())[0]!
    await target.selectWorkspace(workspace.workspaceId)
    const signal = new AbortController().signal

    await expect(target.dispatch('session/canOpenWorkspacePath', { args: {} }, signal))
      .resolves.toEqual({ ok: true, value: true })
    await expect(target.api.host.describe({ rpcId: 'host-1' as never, payload: {} }))
      .resolves.toMatchObject({
        result: {
          ok: true,
          value: {
            cwd: '/workspace/repo',
            home: '/workspace/repo',
            canOpenPath: true,
          },
        },
      })

    await expect(target.dispatch('directoryPicker/list', { args: {} }, signal))
      .resolves.toMatchObject({
        ok: true,
        value: {
          path: '/workspace/repo',
          home: '/workspace/repo',
          entries: [{ name: 'src', path: '/workspace/repo/src', hidden: false }],
        },
      })
    await expect(target.api.host.listDirectory({
      rpcId: 'dir-1' as never,
      payload: { path: '/workspace/repo/src' },
    }, signal)).resolves.toMatchObject({
      result: {
        ok: true,
        value: { path: '/workspace/repo/src' },
      },
    })
    await expect(target.dispatch('directoryPicker/list', {
      args: { path: '/workspace/other' },
    }, signal)).resolves.toMatchObject({
      ok: false,
      error: { code: 'workspace-not-found' },
    })
    expect(client.request).toHaveBeenCalledWith('dsh/directoryList', {
      path: '/workspace/repo',
    }, expect.any(AbortSignal))
    expect(client.request).toHaveBeenCalledWith('dsh/directoryList', {
      path: '/workspace/repo/src',
    }, expect.any(AbortSignal))
    await target.close()
  })

  it('derives exact cwd workspaces when CodeX project/list is unavailable', async () => {
    const client = fakeCodex([
      codexThread('thr_2', '/workspace/other', 'Other workspace'),
    ], {
      projectListError: Object.assign(new Error('The requested Codex method is not available over Remote.'), {
        code: 'METHOD_NOT_ALLOWED',
      }),
    })

    const workspaces = await discoverCodexVirtualWorkspaces(client)
    expect(workspaces).toHaveLength(2)
    expect(workspaces).toEqual([
      expect.objectContaining({ path: '/workspace/repo', title: 'repo', sessionIds: ['codex:thr_1'] }),
      expect.objectContaining({ path: '/workspace/other', title: 'other', sessionIds: ['codex:thr_2'] }),
    ])

    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const sessions = await target.dispatch('session/list', { args: {} }, new AbortController().signal)
    expect(sessions).toMatchObject({ ok: true, value: { items: [
      { sessionId: 'codex:thr_1' },
      { sessionId: 'codex:thr_2' },
    ] } })
    await target.close()
  })

  it('derives exact cwd workspaces when CodeX project/list is empty', async () => {
    const client = fakeCodex([], { projects: [] })

    const workspaces = await discoverCodexVirtualWorkspaces(client)
    expect(workspaces).toEqual([
      expect.objectContaining({ path: '/workspace/repo', title: 'repo', sessionIds: ['codex:thr_1'] }),
    ])

    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const sessions = await target.dispatch('session/list', { args: {} }, new AbortController().signal)
    expect(sessions).toMatchObject({ ok: true, value: { items: [{ sessionId: 'codex:thr_1' }] } })
    await target.close()
  })

  it('groups CodeX threads outside every project into the default workspace', async () => {
    const client = fakeCodex([
      codexThread('thr_2', '/workspace/other', 'Other workspace'),
      codexThread('thr_3', undefined, 'Project metadata only', 'repo-project'),
    ])

    const workspaces = await discoverCodexVirtualWorkspaces(client)
    expect(workspaces).toHaveLength(2)
    expect(workspaces.find(item => item.workspaceId === 'codex-workspace:project:repo-project')).toMatchObject({
      sessionIds: ['codex:thr_1', 'codex:thr_3'],
      sessionCount: 2,
    })
    expect(workspaces.find(item => item.workspaceId === 'codex-workspace:default')).toMatchObject({
      title: '默认工作区',
      path: '/workspace/other',
      sessionIds: ['codex:thr_2'],
      sessionCount: 1,
    })

    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const sessions = await target.dispatch('session/list', { args: {} }, new AbortController().signal) as {
      ok: true
      value: { items: Array<{ sessionId: string }> }
    }
    expect(sessions.value.items.map(item => item.sessionId)).toEqual(expect.arrayContaining([
      'codex:thr_1',
      'codex:thr_2',
      'codex:thr_3',
    ]))
    await target.close()
  })

  // Regression: Codex lists a thread whose history was rewritten (a re-send, a fork) once per rollout
  // file, under one thread id. Two rows produced two Sessions with the same id, and the release that
  // "fixed" that by publishing `<id>~<createdAt>~<n>` broke every Session id consumer instead. One
  // Session per thread, under the real id, is what both the App Server and the wire contract support.
  it('lists a rewritten CodeX thread once, under its real id, and keeps the current rollout', async () => {
    const client = fakeCodex([
      { ...codexThread('thr_1', '/workspace/repo', 'Superseded rollout'), updatedAt: 1_700_000_050 },
      { ...codexThread('thr_1', '/workspace/repo', 'Current rollout'), updatedAt: 1_700_000_200 },
    ])
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })

    const result = await target.dispatch('session/list', { args: {} }, new AbortController().signal)

    expect(result).toMatchObject({ ok: true, value: { items: [expect.objectContaining({ sessionId: 'codex:thr_1' })] } })
    expect(JSON.stringify(result)).toContain('Current rollout')
    expect(JSON.stringify(result)).not.toContain('Superseded rollout')
    await target.close()
  })

  // A Client that cached a Session id from the composite-row-key release must not be left with a
  // history that cannot load: the key resolves to its thread, and the projected history is the
  // thread's, so the id the native UI holds keeps working until the next catalog read replaces it.
  it('exposes history cache metadata without message content', async () => {
    const attributes = new Map<string, string>()
    const documentElement = {
      setAttribute: (name: string, value: string) => { attributes.set(name, value) },
      removeAttribute: (name: string) => { attributes.delete(name) },
    }
    const scope = globalThis as unknown as {
      window?: Record<string, unknown>
      document?: { documentElement?: typeof documentElement }
    }
    const win: Record<string, unknown> = {}
    const previous = scope.window
    const previousDocument = scope.document
    scope.window = win
    scope.document = { documentElement }
    try {
      const client = fakeCodex()
      const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
      const signal = new AbortController().signal
      const request = { sessionId: 'codex:thr_1' }
      await target.dispatch('session/history', { args: { request } }, signal)
      await target.dispatch('session/history', { args: { request } }, signal)

      const inspect = win.__dshCodexHistoryCacheStats as (() => CodexHistoryCacheStats) | undefined
      expect(typeof inspect).toBe('function')
      const stats = inspect!()
      expect(stats).toMatchObject({
        ttlMs: 60_000,
        hits: 1,
        misses: 1,
        entries: [expect.objectContaining({ sessionId: 'codex:thr_1', records: expect.any(Number) })],
      })
      expect(JSON.stringify(stats)).not.toContain('Use native UI')
      expect(JSON.stringify(stats)).not.toContain('Done.')

      const attribute = attributes.get('data-dsh-codex-history-cache-stats')
      expect(attribute).toBeDefined()
      expect(attribute).toContain('codex:thr_1')
      expect(attribute).not.toContain('Use native UI')
      expect(attribute).not.toContain('Done.')

      await target.close()
      expect(win.__dshCodexHistoryCacheStats).toBeUndefined()
      expect(attributes.has('data-dsh-codex-history-cache-stats')).toBe(false)
    } finally {
      if (previous === undefined) delete scope.window
      else scope.window = previous
      if (previousDocument === undefined) delete scope.document
      else scope.document = previousDocument
    }
  })

  it('reuses the last history page when a Session is reopened', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const signal = new AbortController().signal
    const request = { sessionId: 'codex:thr_1' }

    const first = await target.dispatch('session/history', { args: { request } }, signal)
    const calls = client.request.mock.calls.filter(([method]) => method === 'dsh/sessionHistory').length
    const second = await target.dispatch('session/history', { args: { request } }, signal)

    expect(calls).toBeGreaterThan(0)
    expect(client.request.mock.calls.filter(([method]) => method === 'dsh/sessionHistory')).toHaveLength(calls)
    expect(second).toEqual(first)
    await target.close()
  })

  it('loads history for a Session id cached from the composite-row-key release', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })

    const result = await target.dispatch('session/history', {
      args: { request: { sessionId: 'codex:thr_1~1700000100~0' } },
    }, new AbortController().signal)

    expect(result).toMatchObject({ ok: true, value: { events: expect.any(Array), hasMore: expect.any(Boolean) } })
    expect((result as { value: { events: unknown[] } }).value.events.length).toBeGreaterThan(0)
    // The App Server was asked for the thread, not for the row key.
    expect(client.request.mock.calls.find(([method]) => method === 'dsh/sessionHistory')?.[1])
      .toMatchObject({ threadId: 'thr_1' })
    await target.close()
  })

  it('does not mark listed CodeX Sessions blank when thread/list omits turns', async () => {
    const client = fakeCodex()
    const originalRequest = client.request.getMockImplementation() as
      | ((method: string, params?: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>)
      | undefined
    client.request.mockImplementation(async (method: string, params?: Record<string, unknown>, signal?: AbortSignal) => {
      if (method === 'thread/list') return { data: [codexThread('thr_1', '/workspace/repo', 'Native renderer')] }
      return originalRequest?.(method, params, signal)
    })

    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const result = await target.dispatch('session/list', { args: {} }, new AbortController().signal)

    expect(result).toMatchObject({
      ok: true,
      value: { items: [expect.objectContaining({ sessionId: 'codex:thr_1', blank: false })] },
    })
    await target.close()
  })

  it('projects persisted CodeX history and live frames into native session events', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const controller = new AbortController()
    const source = await target.open('session/follow', {
      args: { request: { address: { kind: 'session', sessionId: 'codex:thr_1' } } },
    }, controller.signal)
    const iterator = source[Symbol.asyncIterator]()

    const snapshot = await iterator.next()
    expect(snapshot.value).toMatchObject({
      type: 'snapshot',
      header: { id: 'codex:thr_1', cwd: '/workspace/repo' },
      projections: { kind: 'sequenced', values: { modelSelection: { next: {
        provider: 'codex', model: 'gpt-5.6-sol', reasoningEffort: 'low',
      } } } },
      records: [
        { event: { type: 'turn/start', seq: 0 } },
        { event: { type: 'step/start', seq: 1 } },
        { event: { type: 'user/message', seq: 2, data: { content: [{ type: 'text', text: 'Use native UI' }] } } },
        { event: { type: 'assistant/message', seq: 3 } },
        { event: { type: 'tool/call', seq: 4 } },
        { event: { type: 'tool/result', seq: 5 } },
        { event: { type: 'tool/call', seq: 6 } },
        { event: { type: 'tool/result', seq: 7 } },
        { event: { type: 'step/end', seq: 8 } },
        { event: { type: 'turn/end', seq: 9 } },
      ],
    })
    expect(snapshot.value.records[2].event.surfaceOp).toBe('append')
    expect(snapshot.value.records[3].event.surfaceOp).toBe('append')
    expect(snapshot.value.records[4].view).toEqual({
      for: 'call',
      view: { card: 'terminal', title: 'pnpm test' },
    })
    expect(snapshot.value.records[5]).toMatchObject({
      event: { surfaceOp: 'append' },
      view: { for: 'result', view: { card: 'terminal', output: '3 passed', exitCode: 0 } },
    })
    expect(snapshot.value.records[6]).toMatchObject({
      view: { for: 'call', view: { card: 'generic', kind: 'edit', locations: [{ path: 'src/native.ts' }] } },
    })
    expect(snapshot.value.records[7].event.surfaceOp).toBe('append')
    expect(JSON.stringify(snapshot.value)).not.toContain('private diff body')

    client.emit('thr_1', {
      method: 'turn/started',
      params: { turn: { id: 'turn_2', status: 'inProgress', items: [] } },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'event', event: { type: 'turn/start', seq: 10 } } })
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'event', event: { type: 'step/start', seq: 11 } } })

    client.emit('thr_1', {
      method: 'item/agentMessage/delta',
      params: { turnId: 'turn_2', itemId: 'assistant_2', delta: 'Streaming' },
    })
    await expect(iterator.next()).resolves.toMatchObject({
      value: { type: 'event', event: { type: 'assistant/chunk', data: { chunk: { type: 'block-start' } } } },
    })
    await expect(iterator.next()).resolves.toMatchObject({
      value: { type: 'event', event: { type: 'assistant/chunk', data: { chunk: { type: 'text-delta', text: 'Streaming' } } } },
    })

    client.emit('thr_1', {
      method: 'item/completed',
      params: { turnId: 'turn_2', item: { id: 'assistant_2', type: 'agentMessage', text: 'Streaming', status: 'completed' } },
    })
    await expect(iterator.next()).resolves.toMatchObject({
      value: { type: 'event', event: { type: 'assistant/chunk', data: { chunk: {
        type: 'block-end', block: { type: 'text', text: 'Streaming' },
      } } } },
    })
    await expect(iterator.next()).resolves.toMatchObject({
      value: { type: 'event', event: { type: 'assistant/chunk', data: { chunk: {
        type: 'finish', reason: { kind: 'stop' },
      } } } },
    })
    await expect(iterator.next()).resolves.toMatchObject({
      value: { type: 'event', event: { type: 'assistant/message', data: {
        message: { content: [{ type: 'text', text: 'Streaming' }] },
      } } },
    })

    controller.abort()
    await iterator.return?.()
    await target.close()
  })

  it('projects CodeX message and MCP result images into native image blocks and virtual attachments', async () => {
    const imageData = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lJihxwAAAABJRU5ErkJggg=='
    const client = fakeCodex([{
      id: 'thr_image',
      name: 'Image prompt',
      cwd: '/workspace/repo',
      createdAt: 1_700_000_000,
      updatedAt: 1_700_000_100,
      status: { type: 'idle' },
      turns: [{
        id: 'turn_image',
        status: 'completed',
        items: [
          {
            id: 'user_image',
            type: 'userMessage',
            content: [
              { type: 'text', text: 'Describe this image' },
              { type: 'image', url: `data:image/png;base64,${imageData}`, name: 'screen.png' },
              { type: 'image', url: 'https://example.test/not-allowed.png', name: 'external.png' },
            ],
          },
          {
            id: 'screenshot_tool',
            type: 'mcpToolCall',
            server: 'cua_repl',
            tool: 'js',
            status: 'completed',
            result: {
              content: [
                { type: 'text', text: '/workspace/current-browser.png' },
                { type: 'image', data: imageData, mimeType: 'image/png', name: 'current-browser.png' },
              ],
              isError: false,
            },
          },
          {
            id: 'assistant_image',
            type: 'agentMessage',
            content: [{ type: 'text', text: '![Current browser](/workspace/current-browser.png)' }],
            status: 'completed',
          },
        ],
      }],
    }])
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })

    const history = await target.api.sessions.history({
      rpcId: 'history-image' as never,
      payload: { sessionId: 'codex:thr_image' as never },
    })

    expect(history.result.ok).toBe(true)
    if (!history.result.ok) throw new Error('history failed')
    const message = history.result.value.events.find(entry => entry.event.type === 'user/message')!.event.data as {
      content: Array<{ type: string; attachment?: { attachmentId?: string }; data?: string; url?: string; name?: string }>
    }
    expect(message.content).toMatchObject([
      { type: 'text', text: 'Describe this image' },
      {
        type: 'image',
        mediaType: 'image/png',
        data: imageData,
        url: `data:image/png;base64,${imageData}`,
        name: 'screen.png',
        attachment: { mediaType: 'image/png', width: 1, height: 1, name: 'screen.png' },
      },
    ])
    expect(JSON.stringify(message)).not.toContain('example.test')

    const assistant = history.result.value.events.find(entry => entry.event.type === 'assistant/message')!.event.data as {
      message: { content: Array<{ type: string; attachment?: { attachmentId?: string }; data?: string; name?: string }> }
    }
    expect(assistant.message.content).toMatchObject([
      { type: 'text', text: '![Current browser](/workspace/current-browser.png)' },
      {
        type: 'image',
        mediaType: 'image/png',
        data: imageData,
        name: 'current-browser.png',
        attachment: { mediaType: 'image/png', width: 1, height: 1, name: 'current-browser.png' },
      },
    ])

    const attachmentId = message.content[1]!.attachment!.attachmentId!
    const attachment = await target.api.sessions.attachment({
      rpcId: 'attachment-image' as never,
      payload: { sessionId: 'codex:thr_image' as never, attachmentId: attachmentId as never },
    })
    expect(attachment.result).toMatchObject({
      ok: true,
      value: {
        attachment: { attachmentId, mediaType: 'image/png', name: 'screen.png' },
        data: imageData,
      },
    })
    const toolAttachmentId = assistant.message.content[1]!.attachment!.attachmentId!
    await expect(target.api.sessions.attachment({
      rpcId: 'attachment-tool-image' as never,
      payload: { sessionId: 'codex:thr_image' as never, attachmentId: toolAttachmentId as never },
    })).resolves.toMatchObject({ result: {
      ok: true,
      value: {
        attachment: { attachmentId: toolAttachmentId, mediaType: 'image/png', name: 'current-browser.png' },
        data: imageData,
      },
    } })
    await target.close()
  })

  it('maps CodeX reasoning, plans, tool progress, status, reroutes, and extended items live', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const controller = new AbortController()
    const source = await target.open('session/follow', {
      args: { request: { address: { kind: 'session', sessionId: 'codex:thr_1' } } },
    }, controller.signal)
    const iterator = source[Symbol.asyncIterator]()
    await iterator.next()

    const controlController = new AbortController()
    const control = await target.open('session/control', { args: {} }, controlController.signal)
    const controlIterator = control[Symbol.asyncIterator]()
    await controlIterator.next()
    const eventsController = new AbortController()
    const events = await target.open('$events', { args: {} }, eventsController.signal)
    const eventsIterator = events[Symbol.asyncIterator]()
    await eventsIterator.next()

    client.emit('thr_1', {
      method: 'turn/started',
      params: { turn: { id: 'turn_2', status: 'inProgress', items: [] } },
    })
    await iterator.next()
    await iterator.next()
    await expect(eventsIterator.next()).resolves.toMatchObject({ value: {
      type: 'emit', event: 'api-session/status', args: ['codex:thr_1', true],
    } })

    client.emit('thr_1', {
      method: 'item/reasoning/summaryTextDelta',
      params: { turnId: 'turn_2', itemId: 'reasoning_2', summaryIndex: 0, delta: 'Checking' },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: { data: { chunk: {
      type: 'block-start', blockType: 'reasoning', index: 0,
    } } } } })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: { data: { chunk: {
      type: 'reasoning-delta', text: 'Checking', index: 0,
    } } } } })

    client.emit('thr_1', {
      method: 'item/plan/delta',
      params: { turnId: 'turn_2', itemId: 'plan_2', delta: 'Implement mapping' },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: { data: { chunk: {
      type: 'block-start', blockType: 'reasoning', index: 1,
    } } } } })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: { data: { chunk: {
      type: 'reasoning-delta', text: 'Implement mapping', index: 1,
    } } } } })

    client.emit('thr_1', {
      method: 'turn/plan/updated',
      params: { turnId: 'turn_2', plan: [{ step: 'Map events', status: 'inProgress' }] },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: {
      type: 'todo/write', data: { todos: [{ content: 'Map events', status: 'in_progress' }] },
    } } })

    client.emit('thr_1', {
      method: 'item/started',
      params: { turnId: 'turn_2', item: {
        id: 'command_2', type: 'commandExecution', command: 'pnpm test', cwd: '/workspace/repo', status: 'inProgress',
      } },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: {
      event: { type: 'tool/call' }, view: { view: { card: 'terminal', title: 'pnpm test' } },
    } })
    client.emit('thr_1', {
      method: 'item/commandExecution/outputDelta',
      params: { turnId: 'turn_2', itemId: 'command_2', delta: 'first\n' },
    })
    const firstOutput = await iterator.next()
    expect(firstOutput.value).toMatchObject({ event: { type: 'tool/result', surfaceOp: 'append' }, view: { view: {
      card: 'terminal', output: 'first\n',
    } } })
    client.emit('thr_1', {
      method: 'item/commandExecution/outputDelta',
      params: { turnId: 'turn_2', itemId: 'command_2', delta: 'second' },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: {
      type: 'tool/result',
      surfaceOp: { op: 'replace', start: firstOutput.value.event.seq, end: firstOutput.value.event.seq },
      sourceEventSeqs: [firstOutput.value.event.seq],
    }, view: { view: { output: 'first\nsecond' } } } })

    client.emit('thr_1', {
      method: 'item/started',
      params: { turnId: 'turn_2', item: { id: 'files_2', type: 'fileChange', changes: [], status: 'inProgress' } },
    })
    await iterator.next()
    client.emit('thr_1', {
      method: 'item/fileChange/patchUpdated',
      params: { turnId: 'turn_2', itemId: 'files_2', changes: [{
        path: 'src/live.ts', kind: { type: 'update' }, diff: 'must not cross the virtual carrier',
      }] },
    })
    const patchUpdate = await iterator.next()
    expect(patchUpdate.value).toMatchObject({ event: { type: 'tool/result' } })
    expect(patchUpdate.value.view).toMatchObject({ view: { card: 'generic' } })
    expect(JSON.stringify(patchUpdate.value)).toContain('src/live.ts')
    expect(JSON.stringify(patchUpdate.value)).not.toContain('must not cross')

    client.emit('thr_1', {
      method: 'item/started',
      params: { turnId: 'turn_2', item: {
        id: 'mcp_2', type: 'mcpToolCall', server: 'demo', tool: 'scan', arguments: {}, status: 'inProgress',
      } },
    })
    await iterator.next()
    client.emit('thr_1', {
      method: 'item/mcpToolCall/progress',
      params: { turnId: 'turn_2', itemId: 'mcp_2', message: 'Scanning repository' },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: {
      event: { type: 'tool/result' },
      view: { view: { title: 'CodeX MCP tool in progress', content: [{ text: 'Scanning repository' }] } },
    } })

    const liveImageData = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lJihxwAAAABJRU5ErkJggg=='
    client.emit('thr_1', {
      method: 'item/completed',
      params: { turnId: 'turn_2', item: {
        id: 'mcp_2', type: 'mcpToolCall', server: 'demo', tool: 'scan', status: 'completed',
        result: { content: [{ type: 'image', data: liveImageData, mimeType: 'image/png', name: 'live.png' }] },
      } },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: {
      type: 'tool/result', surfaceOp: { op: 'replace' },
    } } })
    client.emit('thr_1', {
      method: 'item/completed',
      params: { turnId: 'turn_2', item: {
        id: 'assistant_after_image', type: 'agentMessage', text: 'Here is the live image.', status: 'completed',
      } },
    })
    const liveAssistant = await iterator.next()
    expect(liveAssistant.value).toMatchObject({ event: { type: 'assistant/message', data: { message: { content: [
      { type: 'text', text: 'Here is the live image.' },
      { type: 'image', data: liveImageData, attachment: { mediaType: 'image/png', name: 'live.png' } },
    ] } } } })
    const liveAttachmentId = liveAssistant.value.event.data.message.content[1].attachment.attachmentId
    await expect(target.api.sessions.attachment({
      rpcId: 'live-tool-image' as never,
      payload: { sessionId: 'codex:thr_1' as never, attachmentId: liveAttachmentId as never },
    })).resolves.toMatchObject({ result: { ok: true, value: { data: liveImageData } } })

    client.emit('thr_1', {
      method: 'thread/status/changed',
      params: { threadId: 'thr_1', status: { type: 'active', activeFlags: ['waitingOnApproval'] } },
    })
    await expect(eventsIterator.next()).resolves.toMatchObject({ value: {
      type: 'emit', event: 'api-session/status', args: ['codex:thr_1', true],
    } })
    client.emit('thr_1', {
      method: 'thread/status/changed',
      params: { threadId: 'thr_1', status: { type: 'idle' } },
    })
    await expect(eventsIterator.next()).resolves.toMatchObject({ value: {
      type: 'emit', event: 'api-session/status', args: ['codex:thr_1', false],
    } })

    client.emit('thr_1', {
      method: 'thread/name/updated',
      params: { threadId: 'thr_1', threadName: 'Generated CodeX title' },
    })
    await expect(controlIterator.next()).resolves.toMatchObject({ value: {
      type: 'projection',
      sessionId: 'codex:thr_1',
      key: 'title',
      value: 'Generated CodeX title',
    } })

    client.emit('thr_1', {
      method: 'model/rerouted',
      params: { threadId: 'thr_1', turnId: 'turn_2', fromModel: 'gpt-5.6-sol', toModel: 'gpt-5.6-terra', reason: 'highRiskCyberActivity' },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: {
      type: 'request/context', data: { provider: 'codex', model: 'gpt-5.6-terra' },
    } } })
    await expect(controlIterator.next()).resolves.toMatchObject({ value: {
      type: 'projection', sessionId: 'codex:thr_1', key: 'modelSelection',
      value: { next: { provider: 'codex', model: 'gpt-5.6-terra' } },
    } })

    client.emit('thr_1', {
      method: 'item/completed',
      params: { turnId: 'turn_2', item: { id: 'search_2', type: 'webSearch', query: 'DSH events', results: [{ title: 'Result' }] } },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: {
      event: { type: 'tool/call', data: { name: 'codex.webSearch' } },
      view: { view: { kind: 'search', title: 'DSH events' } },
    } })
    await expect(iterator.next()).resolves.toMatchObject({ value: { event: {
      type: 'tool/result', data: { message: { content: [{ content: [{ text: 'Web search returned 1 result.' }] }] } },
    } } })

    const extendedItems = [
      {
        item: {
          id: 'subagent_2', type: 'collabAgentToolCall', tool: 'spawnAgent', status: 'completed',
          senderThreadId: 'thr_1', receiverThreadIds: ['thr_child'], agentsStates: {}, model: 'gpt-5.6-luna',
        },
        name: 'codex.subagent', title: 'Subagent: spawnAgent',
      },
      {
        item: { id: 'image_2', type: 'imageGeneration', status: 'completed', result: 'private-base64-image', savedPath: '/tmp/image.png' },
        name: 'codex.image', title: 'Generate image',
      },
      {
        item: { id: 'compact_2', type: 'contextCompaction' },
        name: 'codex.compaction', title: 'Compact conversation context',
      },
      {
        item: { id: 'review_2', type: 'enteredReviewMode', review: 'Review current changes' },
        name: 'codex.reviewMode', title: 'Enter review mode',
      },
    ]
    for (const value of extendedItems) {
      client.emit('thr_1', { method: 'item/completed', params: { turnId: 'turn_2', item: value.item } })
      await expect(iterator.next()).resolves.toMatchObject({ value: {
        event: { type: 'tool/call', data: { name: value.name } },
        view: { view: { title: value.title } },
      } })
      const result = await iterator.next()
      expect(result.value).toMatchObject({ event: { type: 'tool/result' } })
      expect(JSON.stringify(result.value)).not.toContain('private-base64-image')
    }

    controller.abort()
    controlController.abort()
    eventsController.abort()
    await iterator.return?.()
    await controlIterator.return?.()
    await eventsIterator.return?.()
    await target.close()
  })

  it('emits Session V3 history, replacements, and assistant stream frames for v0.1.5', async () => {
    const sessionSurface = await import('@deepseek-ai/dsh-session/types') as unknown as {
      validateSurfaceMetadata(event: unknown): void
      validateSessionEventData(event: unknown, subject: string): void
    }
    const assertV3Event = (event: unknown): void => {
      sessionSurface.validateSurfaceMetadata(event)
      sessionSurface.validateSessionEventData(event, 'CodeX V3 fixture')
    }
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' }, 'v3')
    const controller = new AbortController()
    const source = await target.open('session/follow', {
      args: { request: {
        address: { kind: 'session', sessionId: 'codex:thr_1' },
        assistantStream: true,
      } },
    }, controller.signal)
    const iterator = source[Symbol.asyncIterator]()
    const snapshot = await iterator.next()
    expect(snapshot.value).toMatchObject({
      type: 'snapshot',
      header: { version: 3, id: 'codex:thr_1', isSeeded: false },
      assistantStream: { revision: 0 },
    })
    for (const record of snapshot.value.records) {
      expect(() => assertV3Event(record.event)).not.toThrow()
      if (record.event.type === 'assistant/message') expect(record.event.data.stream).toEqual([])
    }

    client.emit('thr_1', {
      method: 'turn/started',
      params: { turn: { id: 'turn_v3', status: 'inProgress', items: [] } },
    })
    await iterator.next()
    await iterator.next()
    client.emit('thr_1', {
      method: 'item/started',
      params: { turnId: 'turn_v3', item: {
        id: 'command_v3', type: 'commandExecution', command: 'pnpm test', status: 'inProgress',
      } },
    })
    await iterator.next()
    client.emit('thr_1', {
      method: 'item/commandExecution/outputDelta',
      params: { turnId: 'turn_v3', itemId: 'command_v3', delta: 'one' },
    })
    const firstResult = await iterator.next()
    client.emit('thr_1', {
      method: 'item/commandExecution/outputDelta',
      params: { turnId: 'turn_v3', itemId: 'command_v3', delta: ' two' },
    })
    const replacement = await iterator.next()
    expect(replacement).toMatchObject({ value: { event: {
      type: 'tool/result',
      surfaceOp: {
        op: 'replace',
        startSeq: firstResult.value.event.seq,
        endSeq: firstResult.value.event.seq,
      },
      sourceEventSeqs: [firstResult.value.event.seq],
    } } })
    expect(() => assertV3Event(replacement.value.event)).not.toThrow()

    client.emit('thr_1', {
      method: 'item/agentMessage/delta',
      params: { turnId: 'turn_v3', itemId: 'assistant_v3', delta: 'hello' },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'assistant-stream', frame: {
      type: 'start', attemptId: expect.any(String), revision: 1,
    } } })
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'assistant-stream', frame: {
      type: 'chunk', index: 0, chunk: { type: 'block-start' },
    } } })
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'assistant-stream', frame: {
      type: 'chunk', index: 1, chunk: { type: 'text-delta', text: 'hello' },
    } } })
    client.emit('thr_1', {
      method: 'item/completed',
      params: { turnId: 'turn_v3', item: {
        id: 'assistant_v3', type: 'agentMessage', text: 'hello', status: 'completed',
      } },
    })
    await iterator.next()
    await iterator.next()
    const settlement = await iterator.next()
    expect(settlement.value).toMatchObject({ type: 'event', event: {
      type: 'assistant/message',
      surfaceOp: 'append',
      data: { stream: expect.any(Array), message: { content: [{ type: 'text', text: 'hello' }] } },
    } })
    expect(() => assertV3Event(settlement.value.event)).not.toThrow()
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'assistant-stream', frame: {
      type: 'end',
      outcome: { kind: 'committed', eventType: 'assistant/message', seq: settlement.value.event.seq },
    } } })

    controller.abort()
    await iterator.return?.()
    await target.close()
  })

  it('routes the native composer prompt back to CodeX resume and turn/start', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    await expect(target.dispatch('session/selectModel', {
      args: { request: {
        sessionId: 'codex:thr_1',
        provider: 'codex',
        model: 'gpt-5.6-terra',
        reasoningEffort: 'high',
      } },
    }, new AbortController().signal)).resolves.toEqual({
      ok: true,
      value: { selected: { provider: 'codex', model: 'gpt-5.6-terra', reasoningEffort: 'high' } },
    })
    const result = await target.dispatch('session/prompt', {
      args: {
        request: {
          sessionId: 'codex:thr_1',
          requestId: 'rpc-1',
          content: [{ type: 'text', text: 'Continue here' }],
        },
      },
    }, new AbortController().signal)

    expect(result).toEqual({ ok: true, value: { accepted: true } })
    expect(client.request).toHaveBeenCalledWith('thread/resume', {
      threadId: 'thr_1',
      model: 'gpt-5.6-terra',
    }, expect.any(AbortSignal))
    expect(client.request).toHaveBeenCalledWith('turn/start', {
      threadId: 'thr_1',
      input: [{ type: 'text', text: 'Continue here' }],
      model: 'gpt-5.6-terra',
      effort: 'high',
    }, expect.any(AbortSignal))
    await target.close()
  })

  it('routes pasted Composer images through the CodeX prompt input', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const result = await target.dispatch('session/prompt', {
      args: {
        request: {
          sessionId: 'codex:thr_1',
          requestId: 'rpc-image-1',
          content: [
            { type: 'text', text: 'Describe this screenshot' },
            { type: 'image', mediaType: 'image/png', data: 'aW1hZ2U=' },
          ],
        },
      },
    }, new AbortController().signal)

    expect(result).toEqual({ ok: true, value: { accepted: true } })
    expect(client.request).toHaveBeenCalledWith('turn/start', expect.objectContaining({
      threadId: 'thr_1',
      input: [
        { type: 'text', text: 'Describe this screenshot' },
        { type: 'image', mediaType: 'image/png', data: 'aW1hZ2U=' },
      ],
    }), expect.any(AbortSignal))
    await target.close()
  })

  it('uses the effective App Server permission returned by resume', async () => {
    const client = fakeCodex([codexThread('thr_full', '/workspace/repo', 'Full access thread')])
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const result = await target.dispatch('session/prompt', {
      args: {
        request: {
          sessionId: 'codex:thr_full',
          content: [{ type: 'text', text: 'Continue with the saved permission' }],
        },
      },
    }, new AbortController().signal)

    expect(result).toEqual({ ok: true, value: { accepted: true } })
    expect(client.request).toHaveBeenCalledWith('thread/resume', {
      threadId: 'thr_full',
      model: 'gpt-5.6-sol',
    }, expect.any(AbortSignal))
    expect(client.request).toHaveBeenCalledWith('turn/start', expect.objectContaining({
      threadId: 'thr_full',
    }), expect.any(AbortSignal))
    expect(client.request.mock.calls.find(([method]) => method === 'turn/start')?.[1]).not.toHaveProperty('permissionPreset')
    expect(await target.dispatch('session/list', { args: {} }, new AbortController().signal))
      .toMatchObject({ value: { items: expect.arrayContaining([expect.objectContaining({
        sessionId: 'codex:thr_full', projections: { kind: 'sequenced', asOfSeq: 0, values: expect.objectContaining({ permissions: expect.objectContaining({ currentValue: 'danger-full-access' }) }) },
      })]) } })
    await target.close()
  })

  it('keeps active CodeX history open and exposes the turn id for cancellation', async () => {
    const history = projectCodexNativeHistory({
      id: 'thr_active',
      cwd: '/workspace/repo',
      status: { type: 'active', activeFlags: [] },
      turns: [{
        id: 'turn_active',
        status: 'inProgress',
        items: [{ id: 'assistant_active', type: 'agentMessage', text: 'Working', status: 'inProgress' }],
      }],
    }, 'codex:thr_active')

    expect(history.activeTurnId).toBe('turn_active')
    expect(history.entries.map(entry => entry.event.type)).toEqual([
      'turn/start',
      'step/start',
      'assistant/message',
    ])
    expect(paginateCodexNativeHistory(history, {}).activeTurnId).toBe('turn_active')
  })

  it('uses the active turn id restored from paginated history when cancelling', async () => {
    const client = fakeCodex([{
      id: 'thr_active',
      cwd: '/workspace/repo',
      name: 'Active',
      status: { type: 'active', activeFlags: [] },
      turns: [{ id: 'turn_active', status: 'inProgress', items: [] }],
    }])
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })

    await target.dispatch('session/history', {
      args: { request: { sessionId: 'codex:thr_active' } },
    }, new AbortController().signal)
    await expect(target.dispatch('session/cancel', {
      args: { request: { sessionId: 'codex:thr_active' } },
    }, new AbortController().signal)).resolves.toEqual({ ok: true, value: { accepted: true } })

    expect(client.request).toHaveBeenCalledWith('turn/interrupt', {
      threadId: 'thr_active',
      turnId: 'turn_active',
    }, expect.any(AbortSignal))
    await target.close()
  })

  it('creates a blank Thread in the selected CodeX Workspace and searches visible Sessions locally', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const workspace = (await target.workspaces())[0]!
    await target.selectWorkspace(workspace.workspaceId)
    const controlController = new AbortController()
    const control = await target.open('session/control', { args: {} }, controlController.signal)
    const controlIterator = control[Symbol.asyncIterator]()
    await controlIterator.next()
    const eventsController = new AbortController()
    const events = await target.open('$events', { args: {} }, eventsController.signal)
    const eventsIterator = events[Symbol.asyncIterator]()
    await eventsIterator.next()
    const muxController = new AbortController()
    const muxIterator = target.api.events.mux(
      { rpcId: 'mux-create-1' as never, payload: {} },
      muxController.signal,
    )[Symbol.asyncIterator]()
    await muxIterator.next()

    const created = await target.api.sessions.create({
      rpcId: 'create-1' as never,
      payload: { workspaceId: workspace.workspaceId as never },
    })
    expect(created.result).toMatchObject({ ok: true, value: { sessionId: 'codex:new_1' } })
    const added = await eventsIterator.next()
    expect(added.value).toMatchObject({
      type: 'emit',
      event: 'api-session/added',
    })
    const summary = (added.value as { args: Array<{ projections?: { values?: Record<string, unknown> } }> }).args[0]!
    expect(summary).toMatchObject({
      sessionId: 'codex:new_1',
      projections: {
        kind: 'sequenced',
        values: {
          title: null,
          sessionListMetadata: { blank: true, lastPromptAt: null },
          modelSelection: { next: { provider: 'codex', model: 'gpt-5.6-sol', reasoningEffort: 'low' } },
        },
      },
    })
    await expect(controlIterator.next()).resolves.toMatchObject({ value: {
      type: 'projection',
      sessionId: 'codex:new_1',
      key: 'title',
      value: null,
    } })
    await expect(muxIterator.next()).resolves.toMatchObject({ value: { payload: {
      type: 'session/projection',
      sessionId: 'codex:new_1',
      key: 'title',
      value: null,
    } } })
    expect(client.request).toHaveBeenCalledWith('thread/start', expect.objectContaining({
      cwd: '/workspace/repo',
      model: 'gpt-5.6-sol',
    }), expect.any(AbortSignal))

    const listed = await target.api.workspace.list({ rpcId: 'workspace-1' as never, payload: {} })
    expect(listed.result).toMatchObject({ ok: true, value: { items: [{
      workspaceId: workspace.workspaceId,
      sessionIds: expect.arrayContaining(['codex:new_1']),
    }] } })
    const sessions = await target.api.sessions.list({ rpcId: 'sessions-1' as never, payload: {} })
    expect(sessions.result).toMatchObject({ ok: true, value: { items: expect.arrayContaining([
      expect.objectContaining({ sessionId: 'codex:new_1', cwd: '/workspace/repo', blank: true }),
    ]) } })

    const search = await target.api.sessions.search(
      { rpcId: 'search-1' as never, payload: { query: 'native renderer' } },
      new AbortController().signal,
    )
    expect(search.result).toMatchObject({ ok: true, value: {
      items: [{ sessionId: 'codex:thr_1', snippet: 'Native renderer' }],
      hasMore: false,
    } })
    const searchStream = await target.open(
      'session/searchStream',
      { args: { request: { query: 'native renderer', archived: 'include' } } },
      new AbortController().signal,
    )
    const frames = []
    for await (const frame of searchStream) frames.push(frame)
    expect(frames).toEqual([
      {
        type: 'matches',
        items: [expect.objectContaining({
          sessionId: 'codex:thr_1',
          snippet: 'Native renderer',
          field: expect.any(String),
          highlights: expect.any(Array),
        })],
      },
      { type: 'done', hasMore: false, available: true, complete: true },
    ])

    await target.api.sessions.prompt({
      rpcId: 'prompt-created-1' as never,
      payload: {
        sessionId: 'codex:new_1' as never,
        mode: 'queue',
        content: [{ type: 'text', text: 'Generate a title' }],
      },
    })
    client.emit('new_1', {
      method: 'thread/name/updated',
      params: { threadId: 'new_1', threadName: 'Fresh Thread Title' },
    })
    await expect(controlIterator.next()).resolves.toMatchObject({ value: {
      type: 'projection',
      sessionId: 'codex:new_1',
      key: 'title',
      value: 'Fresh Thread Title',
    } })
    await expect(muxIterator.next()).resolves.toMatchObject({ value: { payload: {
      type: 'session/projection',
      sessionId: 'codex:new_1',
      key: 'title',
      value: 'Fresh Thread Title',
    } } })

    controlController.abort()
    eventsController.abort()
    muxController.abort()
    await controlIterator.return?.()
    await eventsIterator.return?.()
    await muxIterator.return?.()
    await target.close()
  })

  it('projects a history window with absolute turn numbers and stable seqs', () => {
    const thread = {
      turns: [
        { id: 'turn-1', status: 'completed', items: [{ id: 'user-1', type: 'userMessage', text: 'a' }] },
        { id: 'turn-2', status: 'completed', items: [{ id: 'user-2', type: 'userMessage', text: 'b' }] },
      ],
    }
    const history = projectCodexNativeHistory(thread, 'codex:thr_1', 'legacy', {
      stable: true,
      turnNumbers: new Map([['turn-1', 3], ['turn-2', 7]]),
    })
    expect(history.entries[0]!.event.seq).toBe(3 * 4096)
    const secondStart = history.entries.find(entry => entry.event.type === 'turn/start'
      && (entry.event.data as { turn: number }).turn === 7)
    expect(secondStart?.event.seq).toBe(7 * 4096)
    expect(history.nextTurn).toBe(7)
    expect(history.lastSeq).toBe(history.entries.at(-1)!.event.seq)
  })

  it('serves rc.2 and alpha History as message-aligned backwards pages', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const tail = await target.api.sessions.history({
      rpcId: 'history-tail' as never,
      payload: { sessionId: 'codex:thr_1' as never, maxMessages: 3 },
    })
    expect(tail.result).toMatchObject({ ok: true, value: { hasMore: true } })
    if (!tail.result.ok) throw new Error('tail history failed')
    expect(tail.result.value.events.map(entry => entry.event.seq)).toEqual([3, 4, 5, 6, 7, 8, 9])

    const older = await target.dispatch('session/page', { args: { request: {
      address: { kind: 'session', sessionId: 'codex:thr_1' },
      throughSeq: 9,
      beforeSeq: 3,
      maxMessages: 3,
    } } }, new AbortController().signal)
    expect(older).toMatchObject({ ok: true, value: { hasMore: false } })
    if (!older.ok) throw new Error('older history failed')
    expect((older.value as { records: Array<{ event: { seq: number } }> }).records.map(entry => entry.event.seq))
      .toEqual([0, 1, 2])
    await target.close()
  })

  it('clamps a requested history page to the call policy limit', async () => {
    // The native UI asks for a far larger page than the Host's call policy admits, and
    // forwarding it failed the whole history load with "maxMessages: too_big".
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    await target.dispatch('session/page', { args: { request: {
      address: { kind: 'session', sessionId: 'codex:thr_1' },
      maxMessages: 5000,
    } } }, new AbortController().signal)
    const historyCalls = client.request.mock.calls.filter(([method]) => method === 'dsh/sessionHistory')
    expect(historyCalls.length).toBeGreaterThan(0)
    for (const call of historyCalls) {
      expect((call[1] as { maxMessages?: number }).maxMessages).toBeLessThanOrEqual(HISTORY_PAGE_SIZES[0])
    }
    await target.close()
  })

  it('starts the first turn in a freshly created CodeX Thread without resuming it first', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    await target.selectWorkspace('codex-workspace:project:repo-project')

    const created = await target.dispatch('session/create', {
      args: { request: { workspaceId: 'codex-workspace:project:repo-project' } },
    }, new AbortController().signal)
    expect(created).toEqual({ ok: true, value: { sessionId: 'codex:new_1' } })

    const prompted = await target.dispatch('session/prompt', {
      args: {
        request: {
          sessionId: 'codex:new_1',
          content: [{ type: 'text', text: 'Start here' }],
        },
      },
    }, new AbortController().signal)

    expect(prompted).toEqual({ ok: true, value: { accepted: true } })
    expect(client.request).not.toHaveBeenCalledWith('thread/resume', expect.objectContaining({
      threadId: 'new_1',
    }), expect.any(AbortSignal))
    expect(client.request).toHaveBeenCalledWith('turn/start', {
      threadId: 'new_1',
      input: [{ type: 'text', text: 'Start here' }],
      model: 'gpt-5.6-sol',
      effort: 'low',
    }, expect.any(AbortSignal))
    await target.close()
  })

  it('attaches rc.2 live updates when the native client reads session history', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const controller = new AbortController()
    const iterator = target.api.events.mux(
      { rpcId: 'mux-1' as never, payload: {} },
      controller.signal,
    )[Symbol.asyncIterator]()

    await expect(iterator.next()).resolves.toMatchObject({
      value: { payload: { type: 'session/subscribed', sessionId: 'codex:thr_1' } },
    })
    const history = await target.api.sessions.history({
      rpcId: 'history-1' as never,
      payload: { sessionId: 'codex:thr_1' as never },
    })
    expect(history.result.ok).toBe(true)
    if (!history.result.ok) throw new Error('history failed')
    const events = history.result.value.events
    expect(events[2]).toMatchObject({ event: { type: 'user/message', surfaceOp: 'append' } })
    expect(events[3]).toMatchObject({ event: { type: 'assistant/message', surfaceOp: 'append' } })
    expect(events[4]).toMatchObject({ view: { for: 'call', view: { card: 'terminal' } } })

    client.emit('thr_1', {
      method: 'turn/started',
      params: { turn: { id: 'turn_2', status: 'inProgress', items: [] } },
    })
    await expect(iterator.next()).resolves.toMatchObject({
      value: { payload: { type: 'session/event', sessionId: 'codex:thr_1', event: { type: 'turn/start', seq: 10 } } },
    })
    await expect(iterator.next()).resolves.toMatchObject({
      value: { payload: { type: 'session/event', event: { type: 'step/start', seq: 11 } } },
    })
    client.emit('thr_1', {
      method: 'item/started',
      params: { turnId: 'turn_2', item: {
        id: 'command_2', type: 'commandExecution', command: 'pnpm test', status: 'inProgress',
      } },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { payload: {
      type: 'session/event', event: { type: 'tool/call', seq: 12 },
    } } })
    client.emit('thr_1', {
      method: 'item/commandExecution/outputDelta',
      params: { turnId: 'turn_2', itemId: 'command_2', delta: 'one' },
    })
    const firstResult = await iterator.next()
    expect(firstResult.value).toMatchObject({ payload: {
      type: 'session/event', event: { type: 'tool/result', seq: 13, surfaceOp: 'append' },
    } })
    client.emit('thr_1', {
      method: 'item/commandExecution/outputDelta',
      params: { turnId: 'turn_2', itemId: 'command_2', delta: ' two' },
    })
    await expect(iterator.next()).resolves.toMatchObject({ value: { payload: {
      type: 'session/event', event: {
        type: 'tool/result', seq: 14,
        surfaceOp: { op: 'replace', start: 13, end: 13 },
        sourceEventSeqs: [13],
      },
    } } })

    controller.abort()
    await iterator.return?.()
    await target.close()
  })

  it('reopens rc.2 live follow after the Host closes a CodeX stream', async () => {
    const client = fakeCodex()
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })

    const first = await target.api.sessions.history({
      rpcId: 'history-1' as never,
      payload: { sessionId: 'codex:thr_1' as never },
    })
    expect(first.result.ok).toBe(true)
    expect(client.subscribe).toHaveBeenCalledTimes(1)

    client.closeStream('thr_1', 'failed')

    const second = await target.api.sessions.history({
      rpcId: 'history-2' as never,
      payload: { sessionId: 'codex:thr_1' as never },
    })
    expect(second.result.ok).toBe(true)
    expect(client.subscribe).toHaveBeenCalledTimes(2)
    await target.close()
  })

  it('loads every CodeX workspace while using the Remote picker selection only for initial navigation', async () => {
    const client = fakeCodex([
      codexThread('thr_2', '/workspace/other', 'Other workspace'),
      codexThread('thr_3', undefined, 'Ungrouped thread'),
    ], {
      projects: [
        codexProject('repo-project', 'repo', ['/workspace/repo'], 0),
        codexProject('other-project', 'other', ['/workspace/other'], 1),
      ],
    })
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const workspace = (await target.workspaces()).find(item => item.path === '/workspace/repo')
    expect(workspace).toBeDefined()
    await target.selectWorkspace(workspace!.workspaceId)
    await expect(target.preferredSessionId()).resolves.toBe('codex:thr_1')

    const workspaces = await target.dispatch('workspace/list', { args: {} }, new AbortController().signal)
    expect(workspaces).toMatchObject({ ok: true, value: { items: [
      { workspaceId: workspace!.workspaceId, sessionIds: ['codex:thr_1'] },
      { sessionIds: ['codex:thr_2'] },
      { workspaceId: 'codex-workspace:default', sessionIds: ['codex:thr_3'] },
    ] } })
    const sessions = await target.dispatch('session/list', { args: {} }, new AbortController().signal)
    expect(sessions).toMatchObject({ ok: true, value: { items: [
      { sessionId: 'codex:thr_1' },
      { sessionId: 'codex:thr_2' },
      { sessionId: 'codex:thr_3' },
    ] } })

    const events = await target.open('$events', { args: {} }, new AbortController().signal)
    const iterator = events[Symbol.asyncIterator]()
    await expect(iterator.next()).resolves.toMatchObject({ value: { type: 'ready' } })
    await iterator.return?.()
    await target.close()
  })

  it('skips an unreadable latest thread when choosing the initial workspace session', async () => {
    const client = fakeCodex([codexThread('thr_2', '/workspace/repo', 'Readable fallback')])
    const originalRequest = client.request.getMockImplementation() as
      | ((method: string, params?: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>)
      | undefined
    client.request.mockImplementation(async (method: string, params?: Record<string, unknown>) => {
      if (method === 'thread/list') return {
        data: [codexThread('thr_1', '/workspace/repo', 'Busy latest'), codexThread('thr_2', '/workspace/repo', 'Readable fallback')],
      }
      if (method === 'thread/read' && params?.threadId === 'thr_1') throw new Error('busy')
      if (method === 'thread/read') return { thread: codexThread('thr_2', '/workspace/repo', 'Readable fallback') }
      return originalRequest?.(method, params)
    })
    const target = new CodexVirtualHarness(client, { deviceId: 'host-1', name: 'Host' })
    const workspace = (await target.workspaces())[0]!
    await target.selectWorkspace(workspace.workspaceId)

    await expect(target.preferredSessionId()).resolves.toBe('codex:thr_2')
    await target.close()
  })
})

interface FakeCodexOptions {
  projects?: Array<Record<string, unknown>>
  projectListError?: Error
}

function fakeCodex(extraThreads: Array<Record<string, unknown>> = [], options: FakeCodexOptions = {}): {
  request: ReturnType<typeof vi.fn>
  subscribe: ReturnType<typeof vi.fn>
  respond: ReturnType<typeof vi.fn>
  emit(threadId: string, frame: { method: string; params: unknown }): void
  closeStream(threadId: string, reason: 'cancelled' | 'completed' | 'failed' | 'peer-disconnected'): void
} {
  const subscribers = new Map<string, Set<{
    onFrame: (frame: { method: string; params: unknown }) => void
    onClose?: (reason: 'cancelled' | 'completed' | 'failed' | 'peer-disconnected') => void
  }>>()
  const thread = {
    id: 'thr_1',
    name: 'Native renderer',
    cwd: '/workspace/repo',
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_100,
    status: { type: 'idle' },
    turns: [{
      id: 'turn_1',
      status: 'completed',
      createdAt: 1_700_000_000,
      updatedAt: 1_700_000_100,
      items: [
        { id: 'user_1', type: 'userMessage', content: [{ type: 'text', text: 'Use native UI' }] },
        { id: 'assistant_1', type: 'agentMessage', text: 'Done.', status: 'completed' },
        {
          id: 'command_1',
          type: 'commandExecution',
          command: 'pnpm test',
          aggregatedOutput: '3 passed',
          exitCode: 0,
          status: 'completed',
        },
        {
          id: 'files_1',
          type: 'fileChange',
          status: 'completed',
          changes: [{ path: 'src/native.ts', kind: { type: 'update' }, diff: 'private diff body' }],
        },
      ],
    }],
  }
  const threads = [thread, ...extraThreads]
  const projects = options.projects ?? [codexProject('repo-project', 'repo', ['/workspace/repo'], 0)]
  let nextThread = 1
  const request = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    if (method === 'model/list') return { data: [
      {
        id: 'gpt-5.6-sol',
        model: 'gpt-5.6-sol',
        displayName: 'GPT-5.6-Sol',
        description: 'Latest frontier agentic coding model.',
        supportedReasoningEfforts: [
          { reasoningEffort: 'low', description: 'Fast responses with lighter reasoning' },
          { reasoningEffort: 'high', description: 'Greater reasoning depth for complex problems' },
        ],
        defaultReasoningEffort: 'low',
        isDefault: true,
      },
      {
        id: 'gpt-5.6-terra',
        model: 'gpt-5.6-terra',
        displayName: 'GPT-5.6-Terra',
        supportedReasoningEfforts: [
          { reasoningEffort: 'medium' },
          { reasoningEffort: 'high' },
        ],
        defaultReasoningEffort: 'medium',
        isDefault: false,
      },
    ], nextCursor: null }
    if (method === 'project/list') {
      if (options.projectListError !== undefined) throw options.projectListError
      return { data: projects, nextCursor: null }
    }
    if (method === 'thread/list') return { data: threads }
    if (method === 'thread/read') {
      return { thread: threads.find(item => item.id === params?.threadId) ?? thread }
    }
    if (method === 'dsh/sessionHistory') {
      const source = threads.find(item => item.id === params?.threadId) ?? thread
      return paginateCodexNativeHistory(
        projectCodexNativeHistory(source, `codex:${String(source.id)}`),
        {
          beforeSeq: typeof params?.beforeSeq === 'number' ? params.beforeSeq : undefined,
          throughSeq: typeof params?.throughSeq === 'number' ? params.throughSeq : undefined,
          maxMessages: typeof params?.maxMessages === 'number' ? params.maxMessages : undefined,
        },
      )
    }
    if (method === 'dsh/directoryList') {
      const path = String(params?.path ?? '/workspace/repo')
      return {
        path,
        home: '/workspace/repo',
        crumbs: path === '/workspace/repo'
          ? [{ name: 'repo', path: '/workspace/repo', hidden: false }]
          : [
              { name: 'repo', path: '/workspace/repo', hidden: false },
              { name: 'src', path: '/workspace/repo/src', hidden: false },
            ],
        entries: path === '/workspace/repo'
          ? [{ name: 'src', path: '/workspace/repo/src', hidden: false }]
          : [],
        truncated: false,
      }
    }
    if (method === 'thread/start') {
      const created = codexThread(`new_${nextThread++}`, String(params?.cwd), '')
      threads.push(created)
      return { thread: created }
    }
    if (method === 'thread/resume') {
      const resumed = threads.find(item => item.id === params?.threadId) ?? thread
      return params?.threadId === 'thr_full' || params?.permissionPreset === 'danger-full-access'
        ? { thread: resumed, approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } }
        : { thread: resumed }
    }
    if (method === 'turn/start') return { turn: { id: 'turn_2', status: 'inProgress', items: [] } }
    return {}
  })
  const subscribe = vi.fn(async (
    threadId: string,
    onFrame: (frame: { method: string; params: unknown }) => void,
    _signal?: AbortSignal,
    onClose?: (reason: 'cancelled' | 'completed' | 'failed' | 'peer-disconnected') => void,
  ) => {
    const listeners = subscribers.get(threadId) ?? new Set()
    const listener = { onFrame, onClose }
    listeners.add(listener)
    subscribers.set(threadId, listeners)
    return { close: vi.fn(async () => { listeners.delete(listener) }) }
  })
  return {
    request,
    subscribe,
    respond: vi.fn(async () => undefined),
    emit(threadId, frame) {
      for (const listener of subscribers.get(threadId) ?? []) listener.onFrame(frame)
    },
    closeStream(threadId, reason) {
      const listeners = subscribers.get(threadId)
      for (const listener of [...(listeners ?? [])]) {
        listeners?.delete(listener)
        listener.onClose?.(reason)
      }
    },
  }
}

function codexThread(id: string, cwd: string | undefined, name: string, projectId?: string): Record<string, unknown> {
  return {
    id,
    name,
    ...(projectId === undefined ? {} : { projectId }),
    ...(cwd === undefined ? {} : { cwd }),
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_100,
    status: { type: 'idle' },
    turns: [],
  }
}

function codexProject(id: string, name: string, roots: string[], position: number): Record<string, unknown> {
  return {
    id,
    name,
    roots: roots.map(path => ({ path })),
    metadata: {},
    position,
    createdAt: 1_700_000_000,
    updatedAt: 1_700_000_100,
  }
}
