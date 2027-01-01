// Run a packed plugin against two fresh web profiles and a loopback-only Remote Server.
// See docs/development.md for prerequisites. No model, platform token or public Server is used.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { WebSocket } from 'ws'
import { createRemoteServer } from '../apps/server/dist/server.js'

const {
  DSH_CHECKOUT: checkout,
  DSH_REMOTE_TEST_ROOT: root,
  DSH_CLI: cliPath,
  DSH_WEB_OVERLAY: webOverlay,
  DSH_SMOKE_RUN: smokeRun,
} = process.env
assert((checkout || cliPath) && root && process.argv[2],
  'Set DSH_CHECKOUT or DSH_CLI, DSH_REMOTE_TEST_ROOT, and pass the plugin .tgz')
const tarball = resolve(process.argv[2])
// A source checkout carries the compiled CLI at apps/cli/lib/bin.js. A
// released DSH installation can be pointed at directly with DSH_CLI.
const cli = cliPath === undefined ? ['apps/cli/lib/bin.js'] : [resolve(cliPath)]
const workingDirectory = checkout ?? root
const webPatch = webOverlay === undefined
  ? checkout === undefined ? undefined : 'apps/web/tests/pin-browse-picker.overlay.yml'
  : resolve(webOverlay)
await mkdir(root, { recursive: true })
const run = smokeRun === undefined ? await mkdtemp(join(root, 'smoke-')) : resolve(smokeRun)
await mkdir(run, { recursive: true })
const cliManifestPath = cliPath === undefined
  ? join(workingDirectory, 'apps/cli/package.json')
  : join(dirname(resolve(cliPath)), '..', 'package.json')
const cliVersion = String(JSON.parse(await readFile(cliManifestPath, 'utf8')).version)
const versionMatch = /^(?:dsh-)?v?(\d+)\.(\d+)\.(\d+)/u.exec(cliVersion)
// DSH 0.4 addresses workspace files with an absolute location instead of a
// Session-relative path.
const modernWorkspaceFiles = versionMatch !== null
  && Number(versionMatch[1]) === 0 && Number(versionMatch[2]) >= 4
const email = 'smoke@example.org'
const password = randomUUID()
const serverUrl = 'http://127.0.0.1:63701'
const app = createRemoteServer({
  account: email, password, dataFile: join(run, 'server.json'), publicUrl: serverUrl, oauth: { provider: 'off' },
  // Local LAN candidates need no STUN; enabling WebRTC here exercises the
  // actual P2P signaling, while the forceRelay smoke still verifies Relay.
  webRtc: { iceServers: [] },
})
const children = []
const exec = promisify(execFile)

async function waitFor(label, read) {
  const deadline = Date.now() + 60000
  while (Date.now() < deadline) {
    const value = await read()
    if (value) return value
    await sleep(250)
  }
  throw new Error('Timed out waiting for ' + label)
}

async function start(name, port) {
  const home = join(run, name)
  const project = join(home, 'workspace')
  await mkdir(project, { recursive: true })
  await writeFile(join(project, 'probe.txt'), name)
  const env = { ...process.env, DSH_HOME: home, NO_PROXY: '127.0.0.1,localhost' }
  for (const key of ['DSH_PROFILE', 'DSH_PROFILE_DIR', 'DSH_SESSION_ID', 'DSH_WEB_URL', 'DSH_SHELL',
    'DEEPSEEK_API_KEY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY']) delete env[key]
  const options = { cwd: workingDirectory, env }
  await exec(process.execPath, [...cli, 'plugin', '--profile', 'web', 'add', '-w', '--prefer-offline',
    tarball], { ...options, timeout: 180000 })
  const profile = join(home, 'profiles', 'web')
  const manifest = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert(manifest.dsh.profile.bundles.includes('@blue-soda/dsh-remote'))
  await writeFile(join(profile, 'cordis.patch.yml'), JSON.stringify([{
    id: 'ds-harness-remote',
    config: { enabled: true, serverUrl, deviceName: name, forceRelay: !process.argv.includes('--auto'), codex: { enabled: false }, acp: { enabled: false } },
  }]))
  const child = spawn(process.execPath, [
    ...cli,
    'web',
    ...(webPatch === undefined ? [] : ['--patch', webPatch]),
    '--port', String(port), '--host', '127.0.0.1', '--no-open',
  ], { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
  children.push(child)
  let log = ''
  // Keep the full instance log for post-mortem diagnostics, redacting the launch credential.
  const logFile = createWriteStream(join(home, 'dsh.log'), { flags: 'a' })
  child.once('exit', () => logFile.end())
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
    const text = String(chunk)
    log = (log + text).slice(-65536)
    logFile.write(text.replace(/token=[A-Za-z0-9_-]+/gu, 'token=[redacted]'))
  })
  const origin = 'http://127.0.0.1:' + port
  const launch = await waitFor(name + ' launch', () => {
    if (child.exitCode !== null) throw new Error(name + ' exited: ' + log.replace(/token=\S+/g, '[redacted]'))
    return log.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+\/\?token=\S+)/)?.[1]
  })
  assert.equal(new URL(launch).origin, origin)
  const response = await fetch(launch, { redirect: 'manual' })
  const cookie = response.headers.get('set-cookie')?.split(';')[0]
  assert(cookie, 'DSH did not issue a session cookie')
  const streamUrl = origin + '/ds-harness-remote/status.events'
  const unauthenticated = await fetch(streamUrl, { signal: AbortSignal.timeout(5000) })
  assert.equal(unauthenticated.status, 401)
  const events = await fetch(streamUrl, { headers: { cookie }, signal: AbortSignal.timeout(5000) })
  assert.equal(events.status, 200)
  assert.match(events.headers.get('content-type'), /^text\/event-stream/)
  await events.body.cancel()
  if (process.env.DSH_SMOKE_PLAYWRIGHT) {
    const { chromium } = await import(process.env.DSH_SMOKE_PLAYWRIGHT)
    const browser = await chromium.launch()
    const page = await browser.newPage()
    try {
      const sep = cookie.indexOf('=')
      await page.context().addCookies([{ name: cookie.slice(0, sep), value: cookie.slice(sep + 1), url: origin }])
      const stream = page.waitForResponse(r => r.url() === streamUrl && r.status() === 200)
      await Promise.all([stream, page.goto(origin)])
      await page.waitForFunction(() => window.__DS_HARNESS_REMOTE_CLIENT_ACTIVE__)
      const welcome = page.getByText(/^(继续|Continue)$/)
      const remote = page.getByText('Remote', { exact: true }).first()
      await remote.waitFor()
      // Fresh DSH 0.3 profiles show a preview notice after the sidebar mounts.
      await welcome.click({ timeout: 8000 })
      await welcome.waitFor({ state: 'hidden', timeout: 8000 })
      // Dismiss the optional model setup without signing in or adding an API key.
      const setup = page.getByText(/^(开始使用|Get started|Getting started)$/i)
      await setup.waitFor({ timeout: 8000 })
      await page.keyboard.press('Escape')
      await setup.waitFor({ state: 'hidden', timeout: 8000 })
      await remote.click({ timeout: 8000 })
      await page.locator('.dshRemotePage[role="dialog"]').waitFor({ timeout: 8000 })
      const login = page.getByRole('button', { name: /使用 DeepSeek 账号登录|Sign in with DeepSeek account/i })
      await login.waitFor({ timeout: 8000 })
      assert(await login.isEnabled(), 'Fresh device should offer sign-in')
      await page.screenshot({ path: join(home, 'web.png'), animations: 'disabled' })
      await page.locator('.dshRemotePageClose').click({ timeout: 8000 })
      // Model a failed exchange while the DSH account remains signed in.
      // Older servers can return [] even without a local credential.
      const statusUrl = origin + '/ds-harness-remote/status'
      const devicesUrl = origin + '/ds-harness-remote/devices'
      await page.route(statusUrl, async route => {
        const response = await route.fetch()
        const json = await response.json()
        Object.assign(json.result.value, { hasDeepSeekSession: true, authorizing: false })
        await route.fulfill({ response, json })
      })
      await page.route(devicesUrl, route => route.fulfill({
        json: { rpcId: route.request().postDataJSON().rpcId, type: 'server-response', result: { ok: true, value: [] } },
      }))
      await remote.click({ timeout: 8000 })
      await page.locator('.dshRemoteClientLogin [role="alert"]').waitFor({ timeout: 8000 })
      assert(await login.isEnabled(), 'A failed exchange should allow retry')
      await page.locator('.dshRemotePageClose').click({ timeout: 8000 })
      await page.unroute(statusUrl)
      await page.unroute(devicesUrl)
      await page.getByRole('button', { name: /^(插件|Plugins)$/i }).first().click({ timeout: 8000 })
      const card = page.locator('[data-plugin-package="@blue-soda/dsh-remote"]')
      await card.locator('button').first().click({ timeout: 10000 })
      await page.locator('[data-plugin-config] .dshRemotePluginCard').first().waitFor({ timeout: 8000 })
      await page.screenshot({ path: join(home, 'settings.png'), animations: 'disabled' })
      console.log(name, 'Remote sign-in, plugin settings and authenticated status stream passed')
    } catch (error) {
      await page.screenshot({ path: join(home, 'failure.png'), animations: 'disabled' }).catch(() => {})
      throw error
    } finally {
      await browser.close()
    }
  }
  async function rpc(channel, method, payload) {
    const result = await fetch(origin + '/' + channel + '/' + method, {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload }),
      signal: AbortSignal.timeout(45000),
    })
    assert(result.ok, method + ' HTTP ' + result.status)
    const { result: envelope } = await result.json()
    if (!envelope?.ok) throw new Error(name + ' ' + method + ' ' + JSON.stringify(envelope?.error))
    return envelope.value
  }
  const control = (method, payload = {}) => rpc('ds-harness-remote', method, payload)
  const api = (method, args) => rpc('api', method, { args })
  const status = await waitFor(name + ' plugin', async () => {
    const state = await control('status')
    return state.deviceId && state
  })
  assert.equal(status.serverUrl, serverUrl)
  await control('settings.configure', { serverUrl, email, password })
  await waitFor(name + ' online', async () => (await control('status')).host?.online)
  console.log(name, 'installed and online')
  return { name, project, control, api, id: status.deviceId, origin, cookie }
}

async function openSearchStream(client, query) {
  const url = client.origin.replace(/^http/u, 'ws') + '/api/remote.mux'
  const streamId = 'search-stream-040'
  const messages = []
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { origin: client.origin, headers: { cookie: client.cookie } })
    const timer = setTimeout(() => {
      socket.terminate()
      reject(new Error('Timed out waiting for the Remote session search stream'))
    }, 15000)
    const finish = (error) => {
      clearTimeout(timer)
      socket.terminate()
      if (error === undefined) resolve()
      else reject(error)
    }
    socket.on('open', () => {
      socket.send(JSON.stringify({
        type: 'open',
        streamId,
        endpoint: 'session/searchStream',
        payload: { args: { request: { query, archived: 'include' } } },
      }))
    })
    socket.on('message', data => {
      const frame = JSON.parse(String(data))
      if (frame.streamId !== streamId) return
      messages.push(frame)
      if (frame.type === 'error') {
        finish(new Error('Remote session search stream failed: ' + JSON.stringify(frame.error)))
      } else if (frame.type === 'end') {
        finish()
      }
    })
    socket.on('error', error => finish(error))
    socket.on('close', () => finish(new Error('Remote session search stream socket closed before completion')))
  })
  const done = messages.find(frame => frame.type === 'item' && frame.value?.type === 'done')
  assert(done, 'Remote session search stream ended without a done frame')
}

async function connect(client, host) {
  const targetDeviceId = host.id
  const devices = await client.control('devices')
  assert(devices.some(d => d.deviceId === targetDeviceId && d.online))
  await client.control('workspaces.list', { targetDeviceId })
  const opened = await client.control('workspace.open', { targetDeviceId, path: host.project })
  assert.equal(opened.mode, 'remote')
  if (process.argv.includes('--auto')) {
    assert(['LAN', 'P2P'].includes(opened.transport), `auto transport was ${opened.transport}`)
  } else {
    assert.equal(opened.transport, 'Relay')
  }
  assert.equal(opened.connectedTargetDeviceId, targetDeviceId)
  const workspaceId = opened.workspace.workspace.workspaceId
  assert(workspaceId)
  const { sessionId } = await client.api('session/create', { request: { workspaceId } })
  assert(sessionId)
  const page = await client.api('session/events', { request: { address: { kind: 'session', sessionId }, maxMessages: 5 } })
  assert(Array.isArray(page.records) && Number.isInteger(page.cursor))
  const file = await client.api('workspaceFiles/read', modernWorkspaceFiles
    ? { workspaceFileScopeId: sessionId, location: { path: join(host.project, 'probe.txt') }, range: {} }
    : { workspaceFileScopeId: sessionId, path: 'probe.txt', range: {} })
  assert.equal(file.text.trim(), host.name)
  if (modernWorkspaceFiles) {
    const environmentId = opened.workspace.workspace.defaultEnvironmentId
    assert(environmentId)
    const checked = await client.api('workspace/checkResources', {
      request: { resources: [{ kind: 'dir', path: host.project }] },
    })
    assert.deepEqual(checked.unavailable, [])
    const updated = await client.api('workspace/updateEnvironment', {
      request: { environmentId, resources: [{ kind: 'dir', path: host.project }] },
    })
    assert.equal(updated.environment.environmentId, environmentId)
    await openSearchStream(client, 'probe')
    const archived = await client.api('workspace/archiveAllSessions', { request: { workspaceId } })
    assert(archived.newlyArchivedSessionIds.includes(sessionId))
  }
  await client.control('mode.set', { mode: 'local', targetDeviceId })
  assert.equal((await client.control('status')).mode, 'local')
  const stored = await host.api('session/events', { request: { address: { kind: 'session', sessionId }, maxMessages: 5 } })
  assert.deepEqual(stored.records, page.records)
  const workspaces = await client.control('workspaces.list', { targetDeviceId })
  assert(workspaces.some(row => row.path === host.project))
  await client.control('mode.set', { mode: 'local', targetDeviceId })
  console.log(client.name, '->', host.name, opened.transport, 'workspace, session, events, file and return to local passed')
}

/** The authorized Host's own DSH page must show the account link and QR in the Remote panel. */
async function remoteWebPanelUi(host) {
  const { chromium } = await import(process.env.DSH_SMOKE_PLAYWRIGHT)
  const browser = await chromium.launch()
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    const separator = host.cookie.indexOf('=')
    await context.addCookies([{
      name: host.cookie.slice(0, separator),
      value: host.cookie.slice(separator + 1),
      url: host.origin,
    }])
    await page.goto(host.origin)
    const welcome = page.getByText(/^(继续|Continue)$/)
    if (await welcome.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
      await welcome.click({ timeout: 8000 })
      await welcome.waitFor({ state: 'hidden', timeout: 8000 })
    }
    const setup = page.getByText(/^(开始使用|Get started|Getting started)$/i)
    if (await setup.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
      await page.keyboard.press('Escape')
      await setup.waitFor({ state: 'hidden', timeout: 8000 })
    }
    const remote = page.getByText('Remote', { exact: true }).first()
    await remote.waitFor({ timeout: 15000 })
    await remote.click({ timeout: 8000 })
    await page.locator('.dshRemotePage[role="dialog"]').waitFor({ timeout: 8000 })
    const button = page.locator('.dshRemoteBrowserButton')
    await button.waitFor({ timeout: 15000 })
    assert(!(await page.locator('.dshRemoteWebDialog').count()), 'the browser workspace should start collapsed')
    await page.waitForFunction(() => {
      const target = document.querySelector('.dshRemoteBrowserButton')
      return target instanceof HTMLButtonElement && !target.disabled
    })
    // Opening the modal covers the header button on the next frame. Dispatch
    // the click directly so Playwright does not retry against the overlay.
    await button.evaluate(element => element.click())
    const dialog = page.locator('.dshRemoteWebDialog')
    await dialog.waitFor({ timeout: 15000 })
    const qr = dialog.locator('.dshRemoteWebQr')
    await qr.waitFor({ timeout: 10000 })
    assert((await qr.getAttribute('src'))?.startsWith('data:image/svg+xml'), 'the plugin did not render the account QR')
    const url = await dialog.locator('.dshRemoteWebUrl').textContent()
    assert(url?.includes('/app/remote/#key='), 'the plugin dialog did not show the long-lived account link')
    const buttonSizes = await dialog.locator('.dshRemoteWebActions > *, .dshRemoteWebRotate').evaluateAll(nodes =>
      nodes.map(node => {
        const rect = node.getBoundingClientRect()
        return [Math.round(rect.width), Math.round(rect.height)]
      }))
    assert.deepEqual(buttonSizes, [[116, 36], [116, 36], [116, 36]], 'the browser workspace dialog buttons must have one size')
    await page.screenshot({ path: join(run, 'remote-web-plugin.png'), animations: 'disabled' })
    assert.equal(await page.locator('.dshRemoteWebDialog .dshRemoteWebExpired').count(), 0)
    console.log('plugin Remote panel keeps the browser workspace behind a compact button')
  } catch (error) {
    await page.screenshot({ path: join(run, 'remote-web-plugin-failure.png'), animations: 'disabled' }).catch(() => undefined)
    throw error
  } finally {
    await browser.close()
  }
}

/** Stream a multi-megabyte attachment through the browser bridge into the Host's DSH upload route. */
async function remoteWebUpload(host, serverCookie) {
  const created = await host.api('workspace/create', { request: { path: host.project } })
  const { sessionId } = await host.api('session/create', {
    request: { workspaceId: created.workspace.workspaceId },
  })
  assert(sessionId, 'could not create a host session for the upload test')
  const uploadUrl = `${serverUrl}/app/remote/${encodeURIComponent(host.id)}/api/session/uploadFileBinary`
    + `?sessionId=${encodeURIComponent(sessionId)}&name=remote-web-upload.bin`
  const body = Buffer.alloc(2 * 1024 * 1024 + 13, 0x5a)
  const modes = [
    { label: 'length-known', body },
    {
      label: 'chunked',
      body: new ReadableStream({
        start(controller) {
          for (let offset = 0; offset < body.length; offset += 256 * 1024) {
            controller.enqueue(body.subarray(offset, Math.min(offset + 256 * 1024, body.length)))
          }
          controller.close()
        },
      }),
      duplex: 'half',
    },
  ]
  for (const mode of modes) {
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: { cookie: serverCookie, 'content-type': 'application/octet-stream' },
      body: mode.body,
      ...(mode.duplex === undefined ? {} : { duplex: mode.duplex }),
      signal: AbortSignal.timeout(120000),
    })
    const payload = await response.json()
    assert.equal(response.status, 200, `Remote Web upload (${mode.label}) HTTP ${response.status}: ${JSON.stringify(payload)}`)
    assert.equal(payload.ok, true, `Remote Web upload (${mode.label}) failed: ${JSON.stringify(payload)}`)
    assert.equal(payload.value.file.bytes, body.length, `Remote Web upload (${mode.label}) stored the wrong size`)
  }
  console.log('proxied DSH Web 2 MB attachment upload passed (length-known and chunked)')
}

/** Open a DSH API stream through the Server's per-Host Remote Web tunnel. */
async function openServerSearchStream(serverCookie, hostId) {
  const url = serverUrl.replace(/^http/u, 'ws') + `/app/remote/${encodeURIComponent(hostId)}/api/remote.mux`
  const streamId = 'remote-web-search'
  const messages = []
  await new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { origin: serverUrl, headers: { cookie: serverCookie } })
    const timer = setTimeout(() => {
      socket.terminate()
      reject(new Error('Timed out waiting for the Remote Web DSH stream'))
    }, 30000)
    const finish = error => {
      clearTimeout(timer)
      socket.terminate()
      if (error === undefined) resolve()
      else reject(error)
    }
    socket.on('open', () => {
      socket.send(JSON.stringify({
        type: 'open',
        streamId,
        endpoint: 'session/searchStream',
        payload: { args: { request: { query: 'probe', archived: 'include' } } },
      }))
    })
    socket.on('message', data => {
      const frame = JSON.parse(String(data))
      if (frame.streamId !== streamId) return
      messages.push(frame)
      if (frame.type === 'error') finish(new Error('Remote Web DSH stream failed: ' + JSON.stringify(frame.error)))
      else if (frame.type === 'end') finish()
    })
    socket.on('error', error => finish(error))
    socket.on('close', () => finish(new Error('Remote Web DSH stream socket closed before completion')))
  })
  assert(messages.some(frame => frame.type === 'item' && frame.value?.type === 'done'),
    'Remote Web DSH stream ended without a done frame')
}

/**
 * Account-level browser workspace: a Host exposes a long-lived link backed by
 * its own local key, a fresh browser redeems it, picks that Host, and the
 * Server proxies the Host's real DSH Web UI (HTML, API and WebSocket).
 */
async function remoteWeb(host, other) {
  let link = await host.control('remoteWeb.link')
  assert.match(link.url, new RegExp('^' + serverUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/app/remote/#key='))
  assert(link.qrDataUrl.startsWith('data:image/svg+xml'), 'Remote Web link did not include an SVG QR')
  assert.equal(link.expiresAt, undefined, 'the browser workspace link must not expire')
  const firstKey = new URL(link.url).hash.slice('#key='.length)
  assert(firstKey.length >= 43, 'browser workspace key missing from the URL fragment')
  const again = await host.control('remoteWeb.link')
  assert.equal(again.url, link.url, 'reopening the Remote panel must not generate a new browser link')
  // Keep the local panel connected to B while both browser transports read A.
  const grant = await fetch(serverUrl + '/api/v1/auth/browser-access/redeem', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: firstKey }),
  })
  const cookie = grant.headers.get('set-cookie')?.split(';')[0]
  assert(cookie)
  const base = serverUrl + '/app/remote/' + encodeURIComponent(host.id)
  const live = new WebSocket(base.replace(/^http/, 'ws') + '/api/remote.mux', { origin: serverUrl, headers: { cookie } })
  await once(live, 'open', { signal: AbortSignal.timeout(15000) })
  const linkStatus = await (await fetch(base + '/__dsh_remote_link__', { headers: { cookie } })).json()
  assert.equal(linkStatus.state, 'connected', `browser link was ${JSON.stringify(linkStatus)}`)
  if (process.argv.includes('--auto')) {
    assert(['LAN', 'P2P'].includes(linkStatus.mode), `browser link transport was ${linkStatus.mode}`)
  } else {
    assert.equal(linkStatus.mode, 'Relay')
  }
  console.log(`browser link transport: ${linkStatus.mode}`)
  const local = await host.api('workspace/create', { request: { path: host.project } })
  const { sessionId } = await host.api('session/create', { request: { workspaceId: local.workspace.workspaceId } })
  const selected = await host.control('workspace.open', { targetDeviceId: other.id, path: other.project })
  assert.equal(selected.connectedTargetDeviceId, other.id)
  const method = 'workspaceFiles/read'
  const args = { workspaceFileScopeId: sessionId, range: {}, ...(modernWorkspaceFiles
    ? { location: { path: join(host.project, 'probe.txt') } } : { path: 'probe.txt' }) }
  const read = await fetch(base + '/api/' + method, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method, payload: { args } }),
  })
  const { result } = await read.json()
  assert.equal(result?.value?.text?.trim(), host.name, JSON.stringify(result?.error))
  assert.equal((await host.control('status')).mode, 'remote')
  await host.control('mode.set', { mode: 'local', targetDeviceId: other.id })
  console.log('browser stayed on the selected Host while its panel used another Host')
  assert.equal(live.readyState, WebSocket.OPEN, 'leaving panel remote mode disconnected the browser')
  const revoked = once(live, 'close', { signal: AbortSignal.timeout(15000) })
  const previousKey = firstKey
  link = await host.control('remoteWeb.link', { rotate: true })
  await revoked
  assert.equal((await fetch(serverUrl + '/api/v1/auth/me', { headers: { cookie } })).status, 401)
  console.log('rotation closed the active browser WebSocket and revoked HTTP access')
  assert.notEqual(link.url, again.url, 'rotating the browser link must generate a new key')
  const stale = await fetch(serverUrl + '/api/v1/auth/browser-access/redeem', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: previousKey }),
  })
  assert.equal(stale.status, 401, 'the rotated browser key must stop working')
  const key = new URL(link.url).hash.slice('#key='.length)

  const manifestResponse = await fetch(serverUrl + '/app/remote/manifest.webmanifest')
  assert.equal(manifestResponse.status, 200)
  assert.equal(manifestResponse.headers.get('content-type'), 'application/manifest+json; charset=utf-8')
  const manifest = await manifestResponse.json()
  assert.equal(manifest.start_url, '/app/remote/')
  assert.equal(manifest.scope, '/app/remote/')
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.icons.length, 2)
  assert(manifest.icons.every(icon => icon.purpose === 'any'))
  assert.equal((await fetch(serverUrl + '/app/remote/sw.js')).status, 200)
  assert.equal((await fetch(serverUrl + '/app/remote/remote-web.js')).status, 200)

  const accountHtml = await (await fetch(serverUrl + '/app/remote/')).text()
  assert(accountHtml.includes('/app/remote/manifest.webmanifest'), 'account page is missing the PWA manifest')
  assert(accountHtml.includes('/app/remote/remote-web.js'), 'account page is missing the PWA worker registration')

  if (!process.env.DSH_SMOKE_PLAYWRIGHT) {
    const redeemed = await fetch(serverUrl + '/api/v1/auth/browser-access/redeem', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }),
    })
    assert.equal(redeemed.status, 200)
    const serverCookie = redeemed.headers.get('set-cookie')?.split(';')[0]
    assert(serverCookie, 'browser workspace key did not issue a Server session')
    const me = await (await fetch(serverUrl + '/api/v1/auth/me', { headers: { cookie: serverCookie } })).json()
    assert.equal(me.account, email)
    const reused = await fetch(serverUrl + '/api/v1/auth/browser-access/redeem', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key }),
    })
    assert.equal(reused.status, 200)
    const hostPage = await fetch(serverUrl + `/app/remote/${encodeURIComponent(host.id)}/`, { headers: { cookie: serverCookie } })
    assert.equal(hostPage.status, 200)
    const hostHtml = await hostPage.text()
    assert(hostHtml.includes('__DSH_BOOT__'), 'the Host page was not the DSH Web application')
    assert(hostHtml.includes('/app/remote/manifest.webmanifest'), 'the Host page is missing the PWA manifest')
    console.log('account browser link, PWA manifest, worker and Host page passed')
    return
  }

  const { chromium } = await import(process.env.DSH_SMOKE_PLAYWRIGHT)
  const browser = await chromium.launch()
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await remoteWebPanelUi(host)
    const standalone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
    try {
      const pwa = await standalone.newPage()
      await pwa.goto(serverUrl + manifest.start_url)
      await pwa.locator('#host-link').fill(link.url)
      await pwa.locator('.access-submit').click()
      await pwa.getByRole('heading', { name: '主机' }).waitFor({ timeout: 15000 })
      await pwa.evaluate(async () => { await navigator.serviceWorker.ready })
      await pwa.goto(serverUrl + manifest.start_url)
      await pwa.locator('.host-card').filter({ hasText: host.name }).getByRole('link', { name: /打开工作区/ }).click()
      await pwa.waitForFunction(() => window.__DS_HARNESS_REMOTE_CLIENT_ACTIVE__, undefined, { timeout: 30000 })
      assert.equal(await pwa.locator('meta[name="dsh-remote-host-id"]').getAttribute('content'), host.id)
      assert.equal((await standalone.cookies(serverUrl)).filter(cookie => cookie.name === 'dsh_session').length, 1)
      assert.equal((await context.cookies(serverUrl)).length, 0)
      console.log('isolated mobile PWA start URL, pasted link, relaunch and Host identity passed')
    } finally {
      await standalone.close()
    }
    await page.goto(link.url)
    await page.getByRole('heading', { name: '主机' }).waitFor({ timeout: 30000 })
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, { timeout: 15000 })
    const manifestFromPage = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]')?.getAttribute('href')
      if (!href) return undefined
      const response = await fetch(href)
      return { href, json: await response.json() }
    })
    assert.equal(manifestFromPage?.href, '/app/remote/manifest.webmanifest')
    assert.equal(manifestFromPage?.json.start_url, '/app/remote/')
    console.log('browser link login, account Host picker, service worker and PWA manifest passed')

    const serverCookie = (await context.cookies(serverUrl)).find(cookie => cookie.name === 'dsh_session')
    assert(serverCookie, 'the browser link did not leave a Server session cookie')
    await remoteWebUpload(host, `dsh_session=${serverCookie.value}`)
    if (modernWorkspaceFiles) await openServerSearchStream(`dsh_session=${serverCookie.value}`, host.id)

    const card = page.locator('.host-card').filter({ hasText: host.name })
    await card.waitFor({ timeout: 15000 })
    await card.getByRole('link', { name: /打开工作区/ }).click()
    await page.waitForURL(url => url.pathname === `/app/remote/${encodeURIComponent(host.id)}/`, { timeout: 30000 })
    await page.waitForFunction(() => window.__DS_HARNESS_REMOTE_CLIENT_ACTIVE__, undefined, { timeout: 30000 })
    // The browser workspace renders the same top-bar connection status as a
    // DSH Client, backed by the Server's per-link status endpoint.
    const browserHeader = page.locator('.dshRemoteSessionHeader[data-connection-mode]')
    await browserHeader.waitFor({ timeout: 20000 })
    const browserMode = await browserHeader.getAttribute('data-connection-mode')
    if (process.argv.includes('--auto')) {
      assert(['LAN', 'P2P'].includes(browserMode), `browser header transport was ${browserMode}`)
    } else {
      assert.equal(browserMode, 'Relay')
    }
    console.log(`browser workspace header transport: ${browserMode}`)
    // The proxied DSH Web can show the one-time model setup modal in a fresh
    // browser context. Dismiss it before clicking the Remote sidebar entry.
    const setup = page.getByText(/^(开始使用|Get started|Getting started)$/i)
    if (await setup.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
      await page.keyboard.press('Escape')
      await setup.waitFor({ state: 'hidden', timeout: 8000 })
    }
    const remoteEntry = page.getByText(new RegExp(`Connected to .* Host|已连接 .* Host`)).first()
    await remoteEntry.waitFor({ timeout: 30000 })
    await remoteEntry.click()
    await page.locator('.dshRemotePage[role="dialog"]').waitFor({ timeout: 8000 })
    await page.locator('.dshRemoteBrowserHost').waitFor({ timeout: 8000 })
    assert(!(await page.locator('.dshRemoteHosts').isVisible()), 'browser workspace still offered other Hosts')
    assert(!(await page.locator('.dshRemoteHint').isVisible()), 'browser workspace still suggested choosing another Host')
    assert.equal(await page.locator('.dshRemoteBrowserButton').count(), 0, 'browser workspace still offered its link button')
    await page.screenshot({ path: join(run, 'remote-web.png'), animations: 'disabled' })
    console.log('host picker -> proxied DSH Web UI -> connected Host status passed')

    await page.goto(serverUrl + '/app/remote/')
    const ownHost = page.locator('.host-card').filter({ hasText: host.name })
    await ownHost.waitFor({ timeout: 15000 })
    await ownHost.getByRole('button', { name: `删除 ${host.name}` }).click()
    await page.locator('.dialog').waitFor({ timeout: 8000 })
    await page.screenshot({ path: join(run, 'remote-web-delete.png'), animations: 'disabled' })
    await page.getByRole('button', { name: '删除', exact: true }).click()
    await page.getByRole('heading', { name: '需要 Host 链接' }).waitFor({ timeout: 15000 })
    console.log('removing a Host disconnects it and revokes the browser session')
  } catch (error) {
    await page.screenshot({ path: join(run, 'remote-web-failure.png'), animations: 'disabled' }).catch(() => undefined)
    throw error
  } finally {
    await browser.close()
  }
}

console.log('DSH smoke directory', run)
app.server.listen(63701, '127.0.0.1')
await once(app.server, 'listening')
try {
  const a = await start('host', 63731)
  const b = await start('client', 63721)
  assert.notEqual(a.id, b.id)
  await connect(b, a)
  await connect(a, b)
  await remoteWeb(a, b)
} finally {
  for (const child of children) if (child.exitCode === null) child.kill()
  await app.close()
}
