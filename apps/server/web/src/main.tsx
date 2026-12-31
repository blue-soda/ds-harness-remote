import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useState } from 'react'
import { ThemeProvider } from './theme'
import { AccessRequired, DevicesPage } from './DevicesPage'
import { HomePage } from './HomePage'
import { api, RequestError, type Account } from './api'
import './site.css'

function keyFromHash(): string | undefined {
  if (window.location.pathname !== '/app/remote' && window.location.pathname !== '/app/remote/') return undefined
  const key = new URLSearchParams(window.location.hash.slice(1)).get('key')
  return key === null || key === '' ? undefined : key
}

function isRemotePath(path: string): boolean {
  return path === '/app/remote' || path === '/app/remote/'
}

function BootScreen() {
  return <div className="boot" role="status" aria-label="正在加载">
    <span className="boot-brand"><span>DSH</span><span>Remote</span></span>
    <span className="boot-line" aria-hidden="true" />
  </div>
}

function App() {
  const [account, setAccount] = useState<Account | null>()
  const [linkExpired, setLinkExpired] = useState(false)
  const [linkError, setLinkError] = useState<string>()
  const [path, setPath] = useState(() => window.location.pathname)

  useEffect(() => {
    const onPopState = (): void => setPath(window.location.pathname)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const key = keyFromHash()
      if (key !== undefined) {
        try {
          await api('/auth/browser-access/redeem', { key })
        } catch (error) {
          if (!cancelled) {
            if (error instanceof RequestError && error.status === 401) setLinkExpired(true)
            else setLinkError(error instanceof Error ? error.message : '无法连接 Server。')
          }
        }
      }
      try {
        const next = await api<Account>('/auth/me')
        if (!cancelled) setAccount(next)
      } catch (error) {
        if (cancelled) return
        if (!(error instanceof RequestError) || error.status !== 401) {
          setLinkError(error instanceof Error ? error.message : '无法连接 Server。')
        }
        setAccount(null)
      }
    })()
    return () => { cancelled = true }
  }, [])

  const unauthorized = useCallback(() => setAccount(null), [])

  if (isRemotePath(path)) {
    if (account === undefined) return <BootScreen />
    if (account === null) return <AccessRequired linkExpired={linkExpired} message={linkError} />
    return <DevicesPage onUnauthorized={unauthorized} />
  }
  return <HomePage />
}

createRoot(document.getElementById('root')!).render(<ThemeProvider><App /></ThemeProvider>)
