/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
/**
 * SLDataAPI 2.6.4 Profundis 枪械命中部位统计。
 *
 * 契约（HitboxStatsService）：
 *   GET /get_hitbox_stats?player_id=&userid=&recent=1
 *   兼容查询键 user_id（本客户端按文档发送 userid）
 *   /get_sl_data.hitbox_summary 为可选精简对象
 *
 * 细分区 11 个解剖区 + unknown 兜底桶。粗分区 head / body / limb。
 * 关闭时 HTTP 200 且 enabled:false；更早的服务器没有该路由时为 404。
 */

export const COARSE_ZONES = ['head', 'body', 'limb'] as const
export type CoarseZone = (typeof COARSE_ZONES)[number]

/** 11 个解剖分区，顺序与 HitboxStatsPolicy.AllFineZones 前 11 项一致。 */
export const FINE_ZONES = [
  'head',
  'chest',
  'stomach',
  'left_upper_arm',
  'left_forearm',
  'right_upper_arm',
  'right_forearm',
  'left_thigh',
  'left_calf',
  'right_thigh',
  'right_calf',
] as const
export type FineZone = (typeof FINE_ZONES)[number]

export const FINE_ZONE_UNKNOWN = 'unknown'

export interface HitboxZoneStat {
  hits: number
  hitPercent: number
  damage?: number
  damagePercent?: number
}

export interface HitboxCoarse {
  head: HitboxZoneStat
  body: HitboxZoneStat
  limb: HitboxZoneStat
}

export type HitboxFine = Record<FineZone, HitboxZoneStat> & { unknown?: HitboxZoneStat }

/** /get_sl_data.hitbox_summary */
export interface HitboxSummary {
  enabled: boolean
  totalHits: number
  headshotRate: number
  granularity: string
  coarse: HitboxCoarse
}

export interface HitboxBlock {
  totalHits: number
  totalDamage: number
  headshotRate: number
  granularity: string
  fineHits: number
  coarseOnlyHits: number
  coarse: HitboxCoarse
  fine: HitboxFine
}

export interface HitboxWeaponStat {
  weapon: string
  hits: number
  damage: number
  headshots: number
  headshotRate: number
}

export interface HitboxPlayerStats {
  playerId: number
  userId: string
  nickname: string
  dealt: HitboxBlock
  taken: HitboxBlock
}

export interface HitboxRecentHit {
  timeUtc: string
  weapon: string
  coarse: string
  fine: string | null
  damage: number
  attackerPlayerId: number
  attackerUserId: string
  victimPlayerId: number
  victimUserId: string
}

/** GET /get_hitbox_stats 成功体。 */
export interface HitboxStats {
  enabled: boolean
  fineCapture: string
  roundStarted: boolean
  summary: HitboxBlock
  weapons: HitboxWeaponStat[]
  players: HitboxPlayerStats[]
  playersTruncated: boolean
  recent: HitboxRecentHit[] | null
}

export interface HitboxStatsQuery {
  playerId?: number
  userId?: string
  recent?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readZone(raw: unknown, withDamage: boolean): HitboxZoneStat | null {
  if (!isRecord(raw)) return null
  const hits = finiteNumber(raw.hits)
  const hitPercent = finiteNumber(raw.hit_percent)
  if (hits === null || hitPercent === null) return null
  const zone: HitboxZoneStat = { hits, hitPercent }
  if (withDamage) {
    const damage = finiteNumber(raw.damage)
    const damagePercent = finiteNumber(raw.damage_percent)
    if (damage === null || damagePercent === null) return null
    zone.damage = damage
    zone.damagePercent = damagePercent
  }
  return zone
}

function readCoarse(raw: unknown, withDamage: boolean): HitboxCoarse | null {
  if (!isRecord(raw)) return null
  const head = readZone(raw.head, withDamage)
  const body = readZone(raw.body, withDamage)
  const limb = readZone(raw.limb, withDamage)
  if (!head || !body || !limb) return null
  return { head, body, limb }
}

function readFine(raw: unknown): HitboxFine | null {
  if (!isRecord(raw)) return null
  const fine = {} as HitboxFine
  for (const zone of FINE_ZONES) {
    const stat = readZone(raw[zone], true)
    if (!stat) return null
    fine[zone] = stat
  }
  if (Object.prototype.hasOwnProperty.call(raw, FINE_ZONE_UNKNOWN)) {
    const unknown = readZone(raw[FINE_ZONE_UNKNOWN], true)
    if (!unknown) return null
    fine.unknown = unknown
  }
  return fine
}

function readBlock(raw: unknown): HitboxBlock | null {
  if (!isRecord(raw)) return null
  const totalHits = finiteNumber(raw.total_hits)
  const totalDamage = finiteNumber(raw.total_damage)
  const headshotRate = finiteNumber(raw.headshot_rate)
  const fineHits = finiteNumber(raw.fine_hits)
  const coarseOnlyHits = finiteNumber(raw.coarse_only_hits)
  const granularity = typeof raw.granularity === 'string' ? raw.granularity : null
  const coarse = readCoarse(raw.coarse, true)
  const fine = readFine(raw.fine)
  if (
    totalHits === null || totalDamage === null || headshotRate === null
    || fineHits === null || coarseOnlyHits === null || granularity === null
    || !coarse || !fine
  ) return null
  return { totalHits, totalDamage, headshotRate, granularity, fineHits, coarseOnlyHits, coarse, fine }
}

/** 可选字段。缺失、null 或形状不符时返回 null，不把缺字段填成猜测值。 */
export function parseHitboxSummary(raw: unknown): HitboxSummary | null {
  if (raw == null) return null
  if (!isRecord(raw) || typeof raw.enabled !== 'boolean') return null
  const totalHits = finiteNumber(raw.total_hits)
  const headshotRate = finiteNumber(raw.headshot_rate)
  const granularity = typeof raw.granularity === 'string' ? raw.granularity : null
  const coarse = readCoarse(raw.coarse, false)
  if (totalHits === null || headshotRate === null || granularity === null || !coarse) return null
  return { enabled: raw.enabled, totalHits, headshotRate, granularity, coarse }
}

function readWeapon(raw: unknown): HitboxWeaponStat | null {
  if (!isRecord(raw)) return null
  const weapon = typeof raw.weapon === 'string' ? raw.weapon : null
  const hits = finiteNumber(raw.hits)
  const damage = finiteNumber(raw.damage)
  const headshots = finiteNumber(raw.headshots)
  const headshotRate = finiteNumber(raw.headshot_rate)
  if (weapon === null || hits === null || damage === null || headshots === null || headshotRate === null) return null
  return { weapon, hits, damage, headshots, headshotRate }
}

function readPlayer(raw: unknown): HitboxPlayerStats | null {
  if (!isRecord(raw)) return null
  const playerId = finiteNumber(raw.player_id)
  const userId = typeof raw.user_id === 'string' ? raw.user_id : null
  const nickname = typeof raw.nickname === 'string' ? raw.nickname : null
  const dealt = readBlock(raw.dealt)
  const taken = readBlock(raw.taken)
  if (playerId === null || userId === null || nickname === null || !dealt || !taken) return null
  return { playerId, userId, nickname, dealt, taken }
}

function readRecent(raw: unknown): HitboxRecentHit | null {
  if (!isRecord(raw)) return null
  const timeUtc = typeof raw.time_utc === 'string' ? raw.time_utc : null
  const weapon = typeof raw.weapon === 'string' ? raw.weapon : null
  const coarse = typeof raw.coarse === 'string' ? raw.coarse : null
  const fine = raw.fine === null ? null : typeof raw.fine === 'string' ? raw.fine : undefined
  const damage = finiteNumber(raw.damage)
  const attackerPlayerId = finiteNumber(raw.attacker_player_id)
  const attackerUserId = typeof raw.attacker_user_id === 'string' ? raw.attacker_user_id : null
  const victimPlayerId = finiteNumber(raw.victim_player_id)
  const victimUserId = typeof raw.victim_user_id === 'string' ? raw.victim_user_id : null
  if (
    timeUtc === null || weapon === null || coarse === null || fine === undefined
    || damage === null || attackerPlayerId === null || attackerUserId === null
    || victimPlayerId === null || victimUserId === null
  ) return null
  return {
    timeUtc, weapon, coarse, fine, damage,
    attackerPlayerId, attackerUserId, victimPlayerId, victimUserId,
  }
}

/** 解析 GET /get_hitbox_stats 的 JSON 体。形状不符返回 null。 */
export function parseHitboxStats(raw: unknown): HitboxStats | null {
  if (!isRecord(raw) || raw.success !== true || typeof raw.enabled !== 'boolean') return null
  const fineCapture = typeof raw.fine_capture === 'string' ? raw.fine_capture : null
  if (typeof raw.round_started !== 'boolean' || fineCapture === null) return null
  const summary = readBlock(raw.summary)
  if (!summary) return null
  const weaponSource = isRecord(raw.summary) ? raw.summary.by_weapon : undefined
  if (!Array.isArray(weaponSource)) return null
  const weapons: HitboxWeaponStat[] = []
  for (const item of weaponSource) {
    const weapon = readWeapon(item)
    if (!weapon) return null
    weapons.push(weapon)
  }
  if (!Array.isArray(raw.players) || typeof raw.players_truncated !== 'boolean') return null
  const players: HitboxPlayerStats[] = []
  for (const item of raw.players) {
    const player = readPlayer(item)
    if (!player) return null
    players.push(player)
  }
  let recent: HitboxRecentHit[] | null = null
  if (Object.prototype.hasOwnProperty.call(raw, 'recent')) {
    if (!Array.isArray(raw.recent)) return null
    recent = []
    for (const item of raw.recent) {
      const hit = readRecent(item)
      if (!hit) return null
      recent.push(hit)
    }
  }
  return {
    enabled: raw.enabled,
    fineCapture,
    roundStarted: raw.round_started,
    summary,
    weapons,
    players,
    playersTruncated: raw.players_truncated,
    recent,
  }
}

/**
 * 只读数据口路径。只附加契约里的 player_id / userid / recent=1。
 * recent 为真时固定写成 "1"（服务端同时接受 "true"，客户端只用文档示例）。
 */
export function buildHitboxStatsPath(query: HitboxStatsQuery = {}): string {
  const params = new URLSearchParams()
  if (query.playerId !== undefined) {
    if (!Number.isInteger(query.playerId)) throw new Error('player_id must be an integer')
    params.set('player_id', String(query.playerId))
  }
  if (query.userId !== undefined && query.userId !== '') params.set('userid', query.userId)
  if (query.recent) params.set('recent', '1')
  const qs = params.toString()
  return qs ? `/get_hitbox_stats?${qs}` : '/get_hitbox_stats'
}

export function hitboxStatsView(stats: HitboxStats | null): 'missing' | 'disabled' | 'empty' | 'ready' {
  if (!stats) return 'missing'
  if (!stats.enabled) return 'disabled'
  if (stats.summary.totalHits <= 0) return 'empty'
  return 'ready'
}
