import { describe, expect, it } from 'vitest'
import {
  injectRemoteWebHtml,
  remoteWebManifest,
  REMOTE_WEB_MANIFEST_PATH,
  REMOTE_WEB_REGISTRATION_PATH,
  REMOTE_WEB_SERVICE_WORKER,
} from '../src/remote-web-pages.js'

describe('account-level Remote Web PWA', () => {
  it('describes one standalone app that opens the account Host picker', () => {
    const manifest = JSON.parse(remoteWebManifest()) as {
      start_url: string; scope: string; display: string; icons: Array<{ sizes: string; src: string; purpose: string }>
    }
    expect(manifest.start_url).toBe('/app/remote/')
    expect(manifest.scope).toBe('/app/remote/')
    expect(manifest.display).toBe('standalone')
    expect(manifest.icons.map(icon => icon.sizes)).toEqual(['192x192', '512x512'])
    expect(manifest.icons.map(icon => icon.src)).toEqual(['/icon-192.png?v=20261231-3', '/icon-512.png?v=20261231-3'])
    expect(manifest.icons.every(icon => icon.purpose === 'any')).toBe(true)
  })

  it('serves a transparent safe-zone icon set to Android without the maskable pipeline', () => {
    const manifest = JSON.parse(remoteWebManifest({ mobile: true })) as {
      start_url: string; scope: string; icons: Array<{ sizes: string; src: string; purpose: string }>
    }
    expect(manifest.start_url).toBe('/app/remote/')
    expect(manifest.scope).toBe('/app/remote/')
    expect(manifest.icons.map(icon => icon.src)).toEqual(['/icon-192-safe.png?v=20261231-5', '/icon-512-safe.png?v=20261231-5'])
    expect(manifest.icons.map(icon => icon.sizes)).toEqual(['192x192', '512x512'])
    expect(manifest.icons.every(icon => icon.purpose === 'any')).toBe(true)
  })

  it('injects the account manifest and worker without replacing the DSH page', () => {
    const page = '<!doctype html><html><head><link rel="manifest" href="./manifest.webmanifest"><title>DSH</title></head><body><div id="root"></div></body></html>'
    const injected = injectRemoteWebHtml(page)
    expect(injected).toContain(`rel="manifest" href="${REMOTE_WEB_MANIFEST_PATH}"`)
    expect(injected).toContain('name="apple-mobile-web-app-capable"')
    expect(injected).toContain(`<script src="${REMOTE_WEB_REGISTRATION_PATH}" defer></script>`)
    expect(injected).toContain('<div id="root"></div>')
    expect(injected.match(/rel="manifest"/g)).toHaveLength(1)
  })

  it('stamps the Host identity into the proxied DSH page', () => {
    const page = '<!doctype html><html><head><title>DSH</title></head><body><div id="root"></div></body></html>'
    const injected = injectRemoteWebHtml(page, { hostId: 'host-1', hostName: 'Work & Desk' })
    expect(injected).toContain('<meta name="dsh-remote-host-id" content="host-1">')
    expect(injected).toContain('<meta name="dsh-remote-host-name" content="Work &amp; Desk">')
    expect(injected).toContain('<div id="root"></div>')
  })

  it('uses a pass-through worker so authenticated workspace data is never cached', () => {
    expect(REMOTE_WEB_SERVICE_WORKER).toContain("event.respondWith(fetch(event.request))")
    expect(REMOTE_WEB_SERVICE_WORKER).not.toContain('caches')
  })
})
