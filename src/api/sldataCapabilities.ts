/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
/**
 * SLDataAPI 2.6.5 仓内模块与伴随插件能力。
 *
 * 没有公开的 /api/modules 管理口，因此按端点探测：
 *   成功 → 已加载；503 module_not_loaded → 未加载。
 * 2.6.4 单体核心不会返回该错误码，缓存保持未知，界面继续走旧 404 文案。
 */

export const CORE_MODULES = [
  'DangerZone',
  'Replay',
  'Map',
  'DisplayKit',
  'Reports',
  'SlPlayer',
  'WebDav',
] as const

export const COMPANION_PLUGINS = ['EchoExpress', 'HitINF'] as const

export type CapabilityId = (typeof CORE_MODULES)[number] | (typeof COMPANION_PLUGINS)[number]
export type CapabilityState = 'unknown' | 'loaded' | 'missing'

export const HITINF_BRIDGE_IDS = ['hitinf', 'dntof.hitinf', 'dntof.hitbox11'] as const
export const ECHOEXPRESS_BRIDGE_ID = 'echoexpress'
export const ECHOEXPRESS_CATALOG_PATH = '/plugins/echoexpress/catalog'
export const ECHOEXPRESS_STATUS_PATH = '/plugins/echoexpress/status'
export const HITINF_STATUS_PATH = '/plugins/hitinf/status'
export const DEFAULT_VOICE_PORT = 8082

const MODULE_ALIASES: Record<string, CapabilityId> = {
  dangerzone: 'DangerZone',
  'sldataapi.module.dangerzone': 'DangerZone',
  replay: 'Replay',
  'sldataapi.module.replay': 'Replay',
  map: 'Map',
  'sldataapi.module.map': 'Map',
  displaykit: 'DisplayKit',
  'sldataapi.module.displaykit': 'DisplayKit',
  reports: 'Reports',
  'sldataapi.module.reports': 'Reports',
  slplayer: 'SlPlayer',
  'sldataapi.module.slplayer': 'SlPlayer',
  webdav: 'WebDav',
  'sldataapi.module.webdav': 'WebDav',
  echoexpress: 'EchoExpress',
  hitinf: 'HitINF',
  'dntof.hitinf': 'HitINF',
  'dntof.hitbox11': 'HitINF',
}

export function canonicalCapability(raw: string): CapabilityId | null {
  const key = raw.trim().toLowerCase()
  return MODULE_ALIASES[key] ?? null
}

/** 控制 / 数据路径 → 2.6.5 负责该路径的模块或伴随插件。未知路径返回 null。 */
export function capabilityForPath(path: string): CapabilityId | null {
  const bare = path.split('?')[0] ?? path
  if (bare === '/get_hitbox_stats' || bare.startsWith('/plugins/hitinf/') || bare.startsWith('/plugins/dntof.hitinf/') || bare.startsWith('/plugins/dntof.hitbox11/')) {
    return 'HitINF'
  }
  if (bare.startsWith('/plugins/echoexpress/')) return 'EchoExpress'
  if (bare.startsWith('/control/map/')) return 'Map'
  if (bare === '/control/reports' || bare.startsWith('/control/reports/')) return 'Reports'
  if (bare === '/control/plugins/slplayer') return 'SlPlayer'
  if (bare === '/control/admin/display') return 'DisplayKit'
  if (bare.startsWith('/control/files/')) return 'DangerZone'
  if (bare.startsWith('/control/danger/replays/')) return 'Replay'
  if (bare === '/control/whoami') return null
  if (bare.startsWith('/control/danger/')) return 'DangerZone'
  return null
}

export function isCompanion(id: CapabilityId): boolean {
  return id === 'EchoExpress' || id === 'HitINF'
}

export interface ServerCapabilities {
  generation: 'unknown' | '2.6.4' | '2.6.5'
  modules: Record<CapabilityId, CapabilityState>
}

export function emptyCapabilities(): ServerCapabilities {
  const modules = {} as Record<CapabilityId, CapabilityState>
  for (const id of [...CORE_MODULES, ...COMPANION_PLUGINS]) modules[id] = 'unknown'
  return { generation: 'unknown', modules }
}

export function markCapability(
  current: ServerCapabilities,
  id: CapabilityId,
  state: CapabilityState,
  generation?: ServerCapabilities['generation'],
): ServerCapabilities {
  return {
    generation: generation ?? (state === 'missing' ? '2.6.5' : current.generation),
    modules: { ...current.modules, [id]: state },
  }
}

export function capabilitiesFromAdaptedPlugins(
  current: ServerCapabilities,
  plugins: readonly { id?: string }[] | null | undefined,
): ServerCapabilities {
  let next = current
  const ids = new Set((plugins ?? []).map((item) => String(item.id || '').toLowerCase()))
  if (ids.has(ECHOEXPRESS_BRIDGE_ID)) {
    next = markCapability(next, 'EchoExpress', 'loaded', next.generation === 'unknown' ? '2.6.5' : next.generation)
  }
  if (HITINF_BRIDGE_IDS.some((id) => ids.has(id))) {
    next = markCapability(next, 'HitINF', 'loaded', next.generation === 'unknown' ? '2.6.5' : next.generation)
  }
  return next
}

/** 从 EchoExpress status 路由读取语音端口；形状不符返回 0。 */
export function readEchoExpressVoicePort(raw: unknown): number {
  if (!raw || typeof raw !== 'object') return 0
  const record = raw as { voice?: unknown; port?: unknown }
  const voice = record.voice && typeof record.voice === 'object' ? record.voice as { port?: unknown } : null
  const port = typeof voice?.port === 'number' ? voice.port : typeof record.port === 'number' ? record.port : 0
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : 0
}
