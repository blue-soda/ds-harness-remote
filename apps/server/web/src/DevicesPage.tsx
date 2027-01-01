// Account-level Host management for the browser workspace. The workspace itself
// remains each Host's own DSH Web UI, proxied through /app/remote/<hostId>/.
import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react'
import { api, apiDelete, RequestError, type Device, type DeviceList } from './api'
import { ArrowRightIcon, RefreshIcon, TrashIcon } from './icons'
import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function platformLabel(platform: string): string {
  return ({ darwin: 'macOS', win32: 'Windows', linux: 'Linux', android: 'Android', ios: 'iOS' } as Record<string, string>)[platform] ?? platform
}

function hostStatus(device: Device): { label: string; tone: 'online' | 'offline' | 'paused' } {
  if (device.online) return { label: '在线', tone: 'online' }
  if (device.hostControl === false) return { label: '未允许控制', tone: 'paused' }
  return { label: '离线', tone: 'offline' }
}

/**
 * Read the browser access key out of whatever the user pasted: the full Host
 * link, its `#key=...` fragment, `key=...`, or the bare key. Installed PWAs
 * start at `/app/remote/` without a fragment, so this form is how an existing
 * install can be handed a Host link later.
 */
function hostKeyFromInput(input: string): string | undefined {
  const text = input.trim()
  if (text === '') return undefined
  const keyPattern = /^[A-Za-z0-9_-]{43}$/
  try {
    const url = new URL(text)
    const key = new URLSearchParams(url.hash.slice(1)).get('key') ?? url.searchParams.get('key')
    return key !== null && keyPattern.test(key) ? key : undefined
  } catch {
    // Not a URL; accept the fragment/query form and the bare key below.
  }
  const params = new URLSearchParams(text.replace(/^[#?]/, ''))
  const key = params.get('key')
  if (key !== null) return keyPattern.test(key) ? key : undefined
  return keyPattern.test(text) ? text : undefined
}

function InstallAppButton() {
  const [prompt, setPrompt] = useState<InstallPromptEvent>()
  useEffect(() => {
    const onPrompt = (event: Event): void => {
      event.preventDefault()
      setPrompt(event as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])
  if (prompt === undefined) return null
  const install = async (): Promise<void> => {
    const current = prompt
    setPrompt(undefined)
    await current.prompt()
    await current.userChoice.catch(() => undefined)
  }
  return <button type="button" className="nav-action" title="安装应用" onClick={() => void install()}>安装应用</button>
}

function DeleteHostDialog(props: {
  device: Device
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const { device, busy, onCancel, onConfirm } = props
  useEffect(() => {
    const close = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [busy, onCancel])
  return <div className="dialog-backdrop" role="presentation" onMouseDown={event => {
    if (event.target === event.currentTarget && !busy) onCancel()
  }}>
    <section className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-host-title">
      <h2 id="delete-host-title">删除 Host</h2>
      <p>从账号移除 <strong>{device.name}</strong> 并断开连接。</p>
      <div className="dialog-actions">
        <button type="button" className="button button-gray" disabled={busy} autoFocus onClick={onCancel}>取消</button>
        <button type="button" className="button button-danger" disabled={busy} onClick={onConfirm}>
          {busy ? '删除中…' : '删除'}
        </button>
      </div>
    </section>
  </div>
}

export function AccessRequired({ linkExpired = false, message }: { linkExpired?: boolean; message?: string }) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function connect(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (busy) return
    const key = hostKeyFromInput(input)
    if (key === undefined) {
      setError('请粘贴 Host 提供的浏览器链接或密钥。')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api('/auth/browser-access/redeem', { key })
      window.location.replace('/app/remote/')
    } catch (err) {
      setError(err instanceof RequestError && err.status === 401
        ? '此链接已失效，请在 Host 重新生成。'
        : err instanceof Error ? err.message : '无法连接 Server。')
      setBusy(false)
    }
  }

  return <div className="site">
    <SiteHeader />
    <main className="access-main">
      <div className="access-content">
        <p className="eyebrow">Browser Workspace</p>
        <h1>需要 Host 链接</h1>
        <p>在 Host 插件的 Remote 面板中打开浏览器工作区。</p>
        <form className="access-form" onSubmit={event => void connect(event)}>
          <label className="access-label" htmlFor="host-link">Host 链接</label>
          <input
            id="host-link"
            className="access-input"
            type="text"
            inputMode="text"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="粘贴 Host 链接或密钥"
            value={input}
            disabled={busy}
            onChange={event => setInput(event.target.value)}
          />
          <button type="submit" className="button button-primary access-submit" disabled={busy || input.trim() === ''}>
            {busy ? '连接中…' : '连接 Host'}
          </button>
        </form>
        <p className="access-hint">手机上的应用独立运行时不会共享浏览器里的登录，贴入一次 Host 链接即可。</p>
        {linkExpired ? <p className="access-note">此链接已失效，请在 Host 重新生成。</p> : null}
        {error === '' ? null : <p className="access-note" role="alert">{error}</p>}
        {linkExpired || message === undefined || error !== '' ? null : <p className="access-note">{message}</p>}
      </div>
    </main>
    <SiteFooter />
  </div>
}

export function DevicesPage({ onUnauthorized }: { onUnauthorized: () => void }) {
  const [result, setResult] = useState<DeviceList>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<Device>()
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true)
      setError('')
    }
    try {
      const data = await api<DeviceList>('/account/devices')
      setResult(data)
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) onUnauthorized()
      else if (!silent) setError(err instanceof Error ? err.message : '加载失败，请重试。')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [onUnauthorized])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(true), 15_000)
    return () => window.clearInterval(timer)
  }, [load])

  async function deleteHost(): Promise<void> {
    if (confirmDelete === undefined) return
    setDeleting(true)
    setError('')
    try {
      await apiDelete(`/account/devices/${encodeURIComponent(confirmDelete.deviceId)}`)
      setResult(current => current === undefined
        ? current
        : { ...current, items: current.items.filter(item => item.deviceId !== confirmDelete.deviceId) })
      setConfirmDelete(undefined)
      await load(true)
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) onUnauthorized()
      else setError(err instanceof Error ? err.message : '删除失败，请重试。')
      setConfirmDelete(undefined)
    } finally {
      setDeleting(false)
    }
  }

  const devices = [...(result?.items ?? [])].sort((a, b) => Number(b.online) - Number(a.online))
  const onlineCount = devices.filter(device => device.online).length

  return <div className="site">
    <SiteHeader actions={<InstallAppButton />} />
    <main className="remote-main">
      <header className="remote-heading">
        <div>
          <p className="eyebrow is-left">Browser Workspace</p>
          <h1>主机</h1>
          {result === undefined ? null : <p className="remote-count">{onlineCount} 在线 · {devices.length} 台</p>}
        </div>
        <button
          type="button"
          className={`icon-button refresh-button${loading ? ' is-spinning' : ''}`}
          aria-label="刷新"
          title="刷新"
          disabled={loading}
          onClick={() => void load()}
        ><RefreshIcon /></button>
      </header>

      {error === '' ? null : <div className="notice" role="alert">
        <span>{error}</span>
        <button type="button" onClick={() => void load()}>重试</button>
      </div>}

      {loading && result === undefined
        ? <div className="host-grid" aria-label="正在加载主机">
          {[0, 1, 2].map(index => <div key={index} className="host-card host-skeleton" aria-hidden="true">
            <span /><strong /><i />
          </div>)}
        </div>
        : devices.length === 0
          ? <section className="empty-state">
            <h2>还没有 Host</h2>
            <p>从 Host 插件的 Remote 面板打开浏览器工作区。</p>
          </section>
          : <div className="host-grid">
            {devices.map((device, index) => {
              const status = hostStatus(device)
              const metadata = [
                platformLabel(device.platform),
                device.harnessVersion === undefined ? undefined : `Harness ${device.harnessVersion}`,
                device.clientVersion === undefined ? undefined : `插件 ${device.clientVersion}`,
              ].filter(Boolean).join(' · ')
              return <article
                key={device.deviceId}
                className="host-card"
                style={{ '--i': index } as CSSProperties}
              >
                <div className="host-card-top">
                  <span className={`host-status is-${status.tone}`}><i aria-hidden="true" />{status.label}</span>
                  <button
                    type="button"
                    className="host-delete"
                    aria-label={`删除 ${device.name}`}
                    title="删除 Host"
                    onClick={() => setConfirmDelete(device)}
                  ><TrashIcon /></button>
                </div>
                <h2>{device.name}</h2>
                <p className="host-meta">{metadata}</p>
                <div className="host-card-foot">
                  {device.online
                    ? <a className="host-open" href={`/app/remote/${encodeURIComponent(device.deviceId)}/`}>
                      打开工作区 <ArrowRightIcon />
                    </a>
                    : <span className="host-open isDisabled">{device.hostControl === false ? '未允许控制' : '离线'}</span>}
                </div>
              </article>
            })}
          </div>}
    </main>
    <SiteFooter />
    {confirmDelete === undefined ? null : <DeleteHostDialog
      device={confirmDelete}
      busy={deleting}
      onCancel={() => { if (!deleting) setConfirmDelete(undefined) }}
      onConfirm={() => void deleteHost()}
    />}
  </div>
}
