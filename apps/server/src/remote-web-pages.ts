import type { IncomingMessage } from 'node:http'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => (
    character === '&' ? '&amp;'
      : character === '<' ? '&lt;'
        : character === '>' ? '&gt;'
          : character === '"' ? '&quot;'
            : '&#39;'
  ))
}

/** Whether a request is a browser document navigation rather than an asset or API call. */
export function isDocumentRequest(request: IncomingMessage): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  if (request.headers['sec-fetch-mode'] === 'navigate' || request.headers['sec-fetch-dest'] === 'document') return true
  const accept = request.headers.accept ?? ''
  return accept.includes('text/html')
}

/** Account-level Remote Web application path and PWA assets. */
export const REMOTE_WEB_ACCOUNT_PATH = '/app/remote/'
export const REMOTE_WEB_MANIFEST_PATH = '/app/remote/manifest.webmanifest'
export const REMOTE_WEB_SERVICE_WORKER_PATH = '/app/remote/sw.js'
export const REMOTE_WEB_REGISTRATION_PATH = '/app/remote/remote-web.js'

/** Host identity stamped into a proxied DSH page so the plugin can show its context. */
export interface RemoteWebContext {
  hostId: string
  hostName: string
}

/** Server-owned path for the browser workspace connection-status JSON. */
export const REMOTE_WEB_LINK_STATUS_SEGMENT = '/__dsh_remote_link__'
export function remoteWebLinkStatusPath(hostId: string): string {
  return `/app/remote/${encodeURIComponent(hostId)}${REMOTE_WEB_LINK_STATUS_SEGMENT}`
}

/**
 * One installable app for the account; its pages then switch between Hosts.
 *
 * Desktop and Android use the same full-bleed transparent artwork. The manifest
 * deliberately omits `purpose: maskable`: Android/Edge renders maskable icons
 * over a system background and paints transparent areas black, while the plain
 * `any` icon keeps the transparent, full-size artwork everywhere.
 */
export function remoteWebManifest(): string {
  return JSON.stringify({
    id: REMOTE_WEB_ACCOUNT_PATH,
    name: 'DeepSeek Harness Remote',
    short_name: 'DSH Remote',
    description: 'Your DeepSeek Harness workspaces on this Server',
    start_url: REMOTE_WEB_ACCOUNT_PATH,
    scope: REMOTE_WEB_ACCOUNT_PATH,
    display: 'standalone',
    background_color: '#f7f9fc',
    theme_color: '#f7f9fc',
    icons: [
      { src: '/icon-192.png?v=20261231-6', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png?v=20261231-6', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  })
}

/**
 * Pass-through service worker. It only proves the app is installable; it never
 * caches authenticated workspace content, so signing out or switching Hosts
 * cannot leave stale private data in the browser cache.
 */
export const REMOTE_WEB_SERVICE_WORKER = `self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim())
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  event.respondWith(fetch(event.request))
})
`

/** Registers the Host application's worker using the script's own directory. */
export const REMOTE_WEB_REGISTRATION = `(() => {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/app/remote/sw.js', { scope: '/app/remote/' }).catch(error => {
    console.warn('[dsh-remote] Remote Web service worker registration failed', error)
  })
})()
`

const ACCOUNT_PWA_HEAD = `<link rel="manifest" href="${REMOTE_WEB_MANIFEST_PATH}">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="theme-color" content="#f7f9fc">`

const ACCOUNT_PWA_SCRIPT = `<script src="${REMOTE_WEB_REGISTRATION_PATH}" defer></script>`

/**
 * Add the minimum PWA hooks to DSH's own index or the Server account page
 * without replacing their UI. The installed app is deliberately one account
 * app; opening a Host page later keeps the same installation and worker.
 */
export function injectRemoteWebHtml(html: string, context?: RemoteWebContext): string {
  const manifestLink = `<link rel="manifest" href="${REMOTE_WEB_MANIFEST_PATH}">`
  const existingManifest = /<link\b[^>]*\brel\s*=\s*["']manifest["'][^>]*>/i
  if (existingManifest.test(html)) html = html.replace(existingManifest, manifestLink)
  const additions: string[] = []
  if (context !== undefined) {
    for (const [name, content] of [
      ['dsh-remote-host-id', context.hostId],
      ['dsh-remote-host-name', context.hostName],
      ['dsh-remote-link-status', remoteWebLinkStatusPath(context.hostId)],
    ] as const) {
      const tag = `<meta name="${name}" content="${escapeHtml(content)}">`
      const existing = new RegExp(`<meta\\b[^>]*\\bname\\s*=\\s*["']${name}["'][^>]*>`, 'i')
      if (existing.test(html)) html = html.replace(existing, tag)
      else additions.push(tag)
    }
  }
  if (!/<meta\b[^>]*\bname\s*=\s*["']mobile-web-app-capable["'][^>]*>/i.test(html)) {
    additions.push('<meta name="mobile-web-app-capable" content="yes">')
  }
  if (!/<meta\b[^>]*\bname\s*=\s*["']apple-mobile-web-app-capable["'][^>]*>/i.test(html)) {
    additions.push('<meta name="apple-mobile-web-app-capable" content="yes">')
  }
  if (!/<meta\b[^>]*\bname\s*=\s*["']theme-color["'][^>]*>/i.test(html)) {
    additions.push('<meta name="theme-color" content="#f7f9fc">')
  }
  if (existingManifest.test(html) === false) additions.push(manifestLink)
  if (additions.length > 0) {
    const headEnd = /<\/head\s*>/i
    if (headEnd.test(html)) html = html.replace(headEnd, match => `${additions.join('')}${match}`)
    else html = `${additions.join('')}${html}`
  }
  if (!html.includes(REMOTE_WEB_REGISTRATION_PATH)) {
    const bodyEnd = /<\/body\s*>/i
    if (bodyEnd.test(html)) html = html.replace(bodyEnd, match => `${ACCOUNT_PWA_SCRIPT}${match}`)
    else html = `${html}${ACCOUNT_PWA_SCRIPT}`
  }
  return html
}

function pageHead(title: string, autoRefreshSeconds?: number): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
${ACCOUNT_PWA_HEAD}
${autoRefreshSeconds === undefined ? '' : `<meta http-equiv="refresh" content="${autoRefreshSeconds}">`}
<style>
:root { color-scheme: light dark; --bg: #f7f9fc; --fg: #1b1718; --heading: #182a54; --muted: #5d6b7e; --card: #fff; --accent: #182a54; --accent-hover: #213a6b; --button: #eaf1f6; --button-fg: #182a54; --teal: #0d7f96; --line: rgba(24, 42, 84, .12); --shadow: 0 18px 40px rgba(24, 42, 84, .1); }
@media (prefers-color-scheme: dark) { :root { --bg: #0a1526; --fg: #e4ecf6; --heading: #f3f8fc; --muted: #9fb0c5; --card: #12233d; --accent: #1b8aa3; --accent-hover: #22a0ba; --button: #1d3352; --button-fg: #e4ecf6; --teal: #67c7d8; --line: rgba(255, 255, 255, .1); --shadow: 0 18px 40px rgba(0, 0, 0, .35); } }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; background: radial-gradient(720px 420px at 14% -10%, rgba(21, 147, 171, .14), transparent 68%), var(--bg); color: var(--fg); font: 17px/1.7 "Overpass", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif; }
main { width: min(560px, 100%); padding: 40px; border: 1px solid var(--line); border-radius: 24px; background: var(--card); box-shadow: var(--shadow); }
.eyebrow { margin: 0 0 14px; color: var(--teal); font-size: 12px; font-weight: 700; line-height: 1.2; letter-spacing: .16em; text-transform: uppercase; }
.eyebrow::after { content: ""; display: block; width: 28px; height: 2px; margin-top: 10px; border-radius: 999px; background: currentColor; opacity: .5; }
h1 { margin: 0 0 12px; color: var(--heading); font-size: 24px; font-weight: 700; line-height: 1.25; letter-spacing: -.02em; }
p { margin: 0 0 10px; color: var(--muted); font-size: 15px; line-height: 1.7; }
.muted { color: var(--muted); }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 24px; }
a, button { min-height: 44px; display: inline-flex; align-items: center; justify-content: center; padding: 10px 22px; border: 0; border-radius: 999px; background: var(--button); color: var(--button-fg); font: inherit; font-size: 15px; font-weight: 600; line-height: 1.2; text-decoration: none; cursor: pointer; transition: transform .35s ease, background-color .35s ease; }
a:hover, button:hover { transform: translateY(-1px); }
a.primary { background: var(--accent); color: #fff; box-shadow: 0 6px 16px rgba(24, 42, 84, .18); }
a.primary:hover { background: var(--accent-hover); }
code { font: 13px/1.5 "SF Mono", ui-monospace, Menlo, Consolas, monospace; }
</style>
</head>
<body>
${ACCOUNT_PWA_SCRIPT}
<main>
<p class="eyebrow">Browser Workspace</p>
`
}

function pageTail(): string {
  return `</main>
</body>
</html>
`
}

export function offlineHostPage(hostName: string): string {
  return `${pageHead(`${hostName} · 离线`, 20)}
<h1>主机当前离线</h1>
<p><strong>${escapeHtml(hostName)}</strong> 没有连接到 Remote Server。当工作电脑上的 DeepSeek Harness 和 Remote 插件重新上线后，此页面会自动加载。</p>
<p class="muted">Host is offline. This page reloads automatically when DeepSeek Harness and the Remote plugin reconnect.</p>
<div class="actions"><a class="primary" href="">重新加载 / Retry</a><a href="/app/remote/">其他主机 / Hosts</a></div>
</main>
</body>
</html>
`
}

export function unavailableHostPage(hostName: string, reason: string): string {
  const detail = reason === 'host-not-supported'
    ? '请在该 Host 上升级 Remote 插件到 0.6.3 或更高版本。 / Upgrade the Remote plugin on that Host to 0.6.3 or later.'
    : '请确认该 Host 上的 DSH Web 界面已启动，并且 Remote 插件能够读取它的入口。 / Make sure the DSH Web UI is running on that Host and the Remote plugin can read its entry.'
  return `${pageHead(`${hostName} · DSH Web 不可用`)}
<h1>DSH Web 界面不可用</h1>
<p><strong>${escapeHtml(hostName)}</strong> 在线，但它的 DSH Web 工作区暂时无法打开。</p>
<p class="muted">${escapeHtml(detail)}</p>
<div class="actions"><a class="primary" href="">重试 / Retry</a><a href="/app/remote/">其他主机 / Hosts</a></div>
${pageTail()}`
}

export function remoteWebErrorPage(hostName: string, code: string): string {
  return `${pageHead(`${hostName} · Remote Web 错误`)}
<h1>无法打开 DSH Web 界面</h1>
<p><strong>${escapeHtml(hostName)}</strong> 在线，但 Remote Server 无法通过加密通道访问它的 DSH Web 工作区。</p>
<p class="muted">The Host is online, but the Server could not reach its DSH Web workspace through the encrypted channel.</p>
<p class="muted">错误代码 / Error code: <code>${escapeHtml(code)}</code></p>
<div class="actions"><a class="primary" href="">重试 / Retry</a><a href="/app/remote/">其他主机 / Hosts</a></div>
${pageTail()}`
}
