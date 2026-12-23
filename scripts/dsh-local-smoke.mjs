// Run a packed plugin against two fresh web profiles and a loopback-only Remote Server.
// See docs/development.md for prerequisites. No model, platform token or public Server is used.
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { promisify } from 'node:util'
import { createRemoteServer } from '../apps/server/dist/server.js'

const { DSH_CHECKOUT: checkout, DSH_REMOTE_TEST_ROOT: root } = process.env
assert(checkout && root && process.argv[2], 'Set DSH_CHECKOUT and DSH_REMOTE_TEST_ROOT and pass the plugin .tgz')
const tarball = resolve(process.argv[2])
const cli = ['apps/cli/lib/bin.js']
await mkdir(root, { recursive: true })
const run = await mkdtemp(join(root, 'smoke-'))
const email = 'smoke@example.org'
const password = randomUUID()
const serverUrl = 'http://127.0.0.1:63701'
const app = createRemoteServer({
  account: email, password, dataFile: join(run, 'server.json'), publicUrl: serverUrl, oauth: { provider: 'off' },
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
  const options = { cwd: checkout, env }
  await exec(process.execPath, [...cli, 'plugin', '--profile', 'web', 'add', '-w', '--prefer-offline',
    tarball], { ...options, timeout: 180000 })
  const profile = join(home, 'profiles', 'web')
  const manifest = JSON.parse(await readFile(join(profile, 'package.json'), 'utf8'))
  assert(manifest.dsh.profile.bundles.includes('@blue-soda/dsh-remote'))
  await writeFile(join(profile, 'cordis.patch.yml'), JSON.stringify([{
    id: 'ds-harness-remote',
    config: { enabled: true, serverUrl, deviceName: name, forceRelay: !process.argv.includes('--auto'), codex: { enabled: false }, acp: { enabled: false } },
  }]))
  const child = spawn(process.execPath, [...cli, 'web', '--patch', 'apps/web/tests/pin-browse-picker.overlay.yml',
    '--port', String(port), '--host', '127.0.0.1', '--no-open'], { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
  children.push(child)
  let log = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
    log = (log + chunk).slice(-65536)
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
  return { name, project, control, api, id: status.deviceId }
}

async function connect(client, host) {
  const targetDeviceId = host.id
  const devices = await client.control('devices')
  assert(devices.some(d => d.deviceId === targetDeviceId && d.online))
  await client.control('workspaces.list', { targetDeviceId })
  const opened = await client.control('workspace.open', { targetDeviceId, path: host.project })
  assert.equal(opened.mode, 'remote')
  if (!process.argv.includes('--auto')) assert.equal(opened.transport, 'Relay')
  assert.equal(opened.connectedTargetDeviceId, targetDeviceId)
  const workspaceId = opened.workspace.workspace.workspaceId
  assert(workspaceId)
  const { sessionId } = await client.api('session/create', { request: { workspaceId } })
  assert(sessionId)
  const page = await client.api('session/events', { request: { address: { kind: 'session', sessionId }, maxMessages: 5 } })
  assert(Array.isArray(page.records) && Number.isInteger(page.cursor))
  const file = await client.api('workspaceFiles/read', { workspaceFileScopeId: sessionId, path: 'probe.txt', range: {} })
  assert.equal(file.text.trim(), host.name)
  await client.control('mode.set', { mode: 'local', targetDeviceId })
  assert.equal((await client.control('status')).mode, 'local')
  const stored = await host.api('session/events', { request: { address: { kind: 'session', sessionId }, maxMessages: 5 } })
  assert.deepEqual(stored.records, page.records)
  const workspaces = await client.control('workspaces.list', { targetDeviceId })
  assert(workspaces.some(row => row.path === host.project))
  await client.control('mode.set', { mode: 'local', targetDeviceId })
  console.log(client.name, '->', host.name, opened.transport, 'workspace, session, events, file and return to local passed')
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
} finally {
  for (const child of children) if (child.exitCode === null) child.kill()
  await app.close()
}
