export interface Account { account: string }
export interface Device {
  deviceId: string; name: string; platform: string;
  clientVersion?: string; harnessVersion?: string; online: boolean; lastSeenAt?: number;
  /** False when the Host has its control switch off. */
  hostControl?: boolean;
}
export interface DeviceList { items: Device[]; serverUrl: string; transport: string }
export class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

async function request<T>(path: string, method: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    throw new RequestError('无法连接 Server，请稍后重试。', 0)
  }
  const data = await response.json().catch(() => undefined)
  if (!response.ok) {
    const code = typeof data === 'object' && data !== null && 'error' in data
      ? String((data as { error?: { code?: unknown } }).error?.code ?? '')
      : ''
    const messages: Record<string, string> = {
      AUTH_INVALID: '此链接已失效。',
      ACCOUNT_AUTH_REQUIRED: '需要 Host 链接。',
      DEVICE_NOT_FOUND: 'Host 不存在。',
      BROWSER_ACCESS_CONFLICT: '此链接无法注册。',
      RATE_LIMITED: '请求频繁，请稍后重试。',
    }
    throw new RequestError(messages[code] ?? '请求失败，请稍后重试。', response.status)
  }
  return data as T
}

export function api<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, body === undefined ? 'GET' : 'POST', body)
}

export function apiDelete<T>(path: string): Promise<T> {
  return request<T>(path, 'DELETE')
}
