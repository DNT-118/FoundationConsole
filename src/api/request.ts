import { parseModuleNotLoaded } from './moduleNotLoaded.ts'

/** HTTP status survives transport translation, so denied requests are never retried. */
export class ApiError extends Error {
  status: number
  /** 上游机器可读错误码（顶层 code 或 data.code）。 */
  code: string
  /** 上游 data 字段（module_not_loaded 时含 module / endpoint）。 */
  data?: unknown
  module: string
  endpoint: string
  constructor(message: string, status = 0, code = '', data?: unknown, module = '', endpoint = '') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.data = data
    this.module = module
    this.endpoint = endpoint
  }
}

export function apiErrorFromPayload(payload: unknown, status: number, fallback: string): ApiError {
  const record = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
  const nested = record.data && typeof record.data === 'object' ? record.data as Record<string, unknown> : undefined
  const code = typeof record.code === 'string' && record.code
    ? record.code
    : typeof nested?.code === 'string' ? nested.code : ''
  const missing = parseModuleNotLoaded(payload, status)
  const message = (typeof record.message === 'string' && record.message)
    || (typeof record.error === 'string' && record.error)
    || fallback
  return new ApiError(
    message,
    status,
    missing ? 'module_not_loaded' : code,
    record.data ?? payload,
    missing?.module ?? '',
    missing?.endpoint ?? '',
  )
}

export async function requestJson<T>(url: string, init: RequestInit = {}, timeoutMs = 45000): Promise<T> {
  const controller = new AbortController()
  const abort = () => controller.abort(init.signal?.reason)
  if (init.signal?.aborted) abort()
  else init.signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: controller.signal })
    // The deadline includes reading the body, not just receiving response headers.
    const text = await res.text()
    let data: { success?: boolean; message?: string; error?: string }
    try { data = JSON.parse(text) } catch {
      throw new ApiError(`服务端响应不是有效 JSON (HTTP ${res.status})`, res.status)
    }
    if (!data || typeof data !== 'object') throw new ApiError('服务端响应格式异常', res.status)
    if (!res.ok || data.success === false) {
      throw apiErrorFromPayload(data, res.status, data.message || data.error || `HTTP ${res.status}`)
    }
    return data as T
  } catch (error) {
    if (init.signal?.aborted) throw init.signal.reason ?? new DOMException('已取消', 'AbortError')
    if (controller.signal.aborted) throw new ApiError('请求超时；控制操作的结果可能尚未返回，请核实后再试')
    if (error instanceof TypeError) throw new ApiError('无法连接平台；控制操作请核实结果后再试')
    throw error
  } finally {
    clearTimeout(timer)
    init.signal?.removeEventListener('abort', abort)
  }
}
