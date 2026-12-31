/** Account-level PWA entry and the long-lived Host link the plugin shows. */
export const REMOTE_WEB_ACCOUNT_PATH = '/app/remote/'

/** The bearer key lives in the URL fragment, never in a request URL or server log. */
export function remoteWebLoginUrl(serverUrl: string, key: string): string {
  const url = new URL(REMOTE_WEB_ACCOUNT_PATH, serverUrl)
  url.hash = new URLSearchParams({ key }).toString()
  return url.href
}

/** Render a browser-scannable SVG data URI on the Host, where the QR dependency already lives. */
export async function renderRemoteWebQr(url: string): Promise<string> {
  const { default: QRCode } = await import('qrcode')
  const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 })
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
