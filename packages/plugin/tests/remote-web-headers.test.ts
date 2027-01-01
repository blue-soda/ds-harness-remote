import { describe, expect, it } from 'vitest'
import { requestHeaders } from '../src/remote-web-host.js'

const target = { protocol: 'http:' as const, authority: '127.0.0.1:3000' }

function headersFor(compress: boolean): Array<[string, string]> {
  return requestHeaders([
    ['accept-encoding', 'gzip, br'],
    ['accept', '*/*'],
    ['cookie', 'browser-cookie'],
  ], target, 'host-session', compress)
}

describe('remote Web request headers', () => {
  it('keeps the browser encodings for static asset paths', () => {
    const headers = headersFor(true)
    expect(headers).toContainEqual(['accept-encoding', 'gzip, br'])
    expect(headers).not.toContainEqual(['accept-encoding', 'identity'])
    expect(headers).toContainEqual(['cookie', 'host-session'])
    expect(headers).not.toContainEqual(['cookie', 'browser-cookie'])
  })

  it('forces identity for documents and API responses', () => {
    const headers = headersFor(false)
    expect(headers).toContainEqual(['accept-encoding', 'identity'])
    expect(headers).not.toContainEqual(['accept-encoding', 'gzip, br'])
  })

  it('falls back to identity when the browser sent no encodings', () => {
    const headers = requestHeaders([], target, 'host-session', true)
    expect(headers).toContainEqual(['accept-encoding', 'identity'])
  })
})
