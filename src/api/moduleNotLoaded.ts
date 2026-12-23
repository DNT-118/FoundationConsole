/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
/**
 * SLDataAPI 2.6.5：未加载模块 / 伴随插件时的 503 module_not_loaded。
 *
 * HTTP 体：
 *   { success:false, message, code:"module_not_loaded",
 *     data:{ code:"module_not_loaded", module, endpoint } }
 * WS call 失败信封同样带 status:503 与 code:"module_not_loaded"。
 *
 * 弱 verify_token 的 fail-closed 也返回 503，但 code 不是 module_not_loaded，
 * 因此只有 code === "module_not_loaded" 才按模块缺失处理。
 */

export const MODULE_NOT_LOADED = 'module_not_loaded'

export interface ModuleNotLoadedInfo {
  module: string
  endpoint: string
  message: string
  status: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function readCode(payload: Record<string, unknown>): string {
  if (typeof payload.code === 'string' && payload.code) return payload.code
  const data = isRecord(payload.data) ? payload.data : null
  if (data && typeof data.code === 'string') return data.code
  return ''
}

function readModule(payload: Record<string, unknown>): string {
  const data = isRecord(payload.data) ? payload.data : payload
  if (typeof data.module === 'string') return data.module
  if (typeof payload.module === 'string') return payload.module
  return ''
}

function readEndpoint(payload: Record<string, unknown>): string {
  const data = isRecord(payload.data) ? payload.data : payload
  if (typeof data.endpoint === 'string') return data.endpoint
  if (typeof payload.endpoint === 'string') return payload.endpoint
  return ''
}

/**
 * 从 HTTP JSON、平台透传体或 WS result 信封解析 module_not_loaded。
 * 不是该错误时返回 null（含其它原因的 503）。
 */
export function parseModuleNotLoaded(
  payload: unknown,
  status = 0,
): ModuleNotLoadedInfo | null {
  if (!isRecord(payload)) return null
  const nested = isRecord(payload.data) && (payload.data.success === false || typeof payload.data.code === 'string' || isRecord(payload.data.data))
    ? payload.data
    : payload
  const source = isRecord(nested) ? nested : payload
  const code = readCode(source) || readCode(payload)
  if (code !== MODULE_NOT_LOADED) return null
  const httpStatus = status || (typeof payload.status === 'number' ? payload.status : 0)
  if (httpStatus && httpStatus !== 503) return null
  return {
    module: readModule(source) || readModule(payload),
    endpoint: readEndpoint(source) || readEndpoint(payload),
    message: typeof source.message === 'string'
      ? source.message
      : typeof payload.message === 'string' ? payload.message : '',
    status: httpStatus || 503,
  }
}

/** 从已抛出的错误对象读取解析结果（ApiError / ControlError 均可）。 */
export function moduleNotLoadedFrom(error: unknown): ModuleNotLoadedInfo | null {
  if (!error || typeof error !== 'object') return null
  const record = error as { status?: unknown; code?: unknown; data?: unknown; message?: unknown; module?: unknown; endpoint?: unknown }
  const status = typeof record.status === 'number' ? record.status : 0
  if (record.code === MODULE_NOT_LOADED) {
    const data = isRecord(record.data) ? record.data : {}
    const nested = isRecord(data.data) ? data.data : data
    return {
      module: typeof record.module === 'string' && record.module
        ? record.module
        : typeof nested.module === 'string' ? nested.module : '',
      endpoint: typeof record.endpoint === 'string' && record.endpoint
        ? record.endpoint
        : typeof nested.endpoint === 'string' ? nested.endpoint : '',
      message: typeof record.message === 'string' ? record.message : '',
      status: status || 503,
    }
  }
  return parseModuleNotLoaded(
    {
      code: record.code,
      data: record.data,
      message: record.message,
      status,
    },
    status,
  ) ?? parseModuleNotLoaded(record.data, status)
}

export function isModuleNotLoadedError(error: unknown): boolean {
  return moduleNotLoadedFrom(error) !== null
}
