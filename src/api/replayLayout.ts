/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
/**
 * SLDataAPI 2.6.4 回放。
 *
 * POST /control/danger/replays/list 的条目没有 beta 字段（2.6.4 已移除）。
 * 若响应里仍带 beta，解析时丢弃，不据此显示内测标记。
 *
 * map.json 的 rooms[]（文档里的房间布局，不是独立的 rooms.json 文件）
 * 在「全部房间 gx=0 且 gz=0」或「有限网格坐标发生槽位碰撞」时，
 * 用 round(x / 15)、round(z / 15) 重算网格。地表房间的 gx/gz 为 null，不参与碰撞。
 */

export const REPLAY_ID_RE = /^replay_round_[0-9]{1,9}_[0-9]{8}_[0-9]{6}$/
export const ROOM_CELL_METERS = 15

export interface ReplayListItem {
  id: string
  roundNumber: number | null
  startedAt: string | null
  finalized: boolean
  durationMs: number | null
  sizeBytes: number | null
  sha256: string | null
  frameCount: number | null
  playerCount: number | null
  truncated: boolean | null
}

export interface ReplayList {
  dirConfigured: boolean
  recordingEnabled: boolean
  count: number
  items: ReplayListItem[]
}

export interface ReplayRoom {
  name: string
  zone: string
  shape: string
  gx: number | null
  gz: number | null
  x: number | null
  z: number | null
  y: number | null
  rotY: number | null
  gridFallback: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nullableNumber(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return value === null ? null : undefined
  return num(value)
}

function nullableString(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return value === null ? null : undefined
  return typeof value === 'string' ? value : undefined
}

/** 四舍五入，半数远离 0，与常见 round(x/15) 一致（避免 JS Math.round 对负数半数向 +∞）。 */
export function roundHalfAwayFromZero(value: number): number {
  if (!Number.isFinite(value)) return 0
  const sign = value < 0 ? -1 : 1
  return sign * Math.round(Math.abs(value))
}

function readReplayItem(raw: unknown): ReplayListItem | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id : null
  const finalized = typeof raw.finalized === 'boolean' ? raw.finalized : null
  if (id === null || finalized === null) return null
  const roundNumber = nullableNumber(raw.round_number)
  const startedAt = nullableString(raw.started_at)
  const sizeBytes = nullableNumber(raw.size_bytes)
  if (roundNumber === undefined || startedAt === undefined || sizeBytes === undefined) return null
  const durationMs = Object.prototype.hasOwnProperty.call(raw, 'duration_ms') ? nullableNumber(raw.duration_ms) : null
  const sha256 = Object.prototype.hasOwnProperty.call(raw, 'sha256') ? nullableString(raw.sha256) : null
  const frameCount = Object.prototype.hasOwnProperty.call(raw, 'frame_count') ? nullableNumber(raw.frame_count) : null
  const playerCount = Object.prototype.hasOwnProperty.call(raw, 'player_count') ? nullableNumber(raw.player_count) : null
  const truncated = Object.prototype.hasOwnProperty.call(raw, 'truncated')
    ? (typeof raw.truncated === 'boolean' ? raw.truncated : undefined)
    : null
  if (durationMs === undefined || sha256 === undefined || frameCount === undefined || playerCount === undefined || truncated === undefined) {
    return null
  }
  return {
    id,
    roundNumber,
    startedAt,
    finalized,
    durationMs,
    sizeBytes,
    sha256,
    frameCount,
    playerCount,
    truncated,
  }
}

export function parseReplayList(raw: unknown): ReplayList | null {
  if (!isRecord(raw)) return null
  if (typeof raw.dir_configured !== 'boolean' || typeof raw.recording_enabled !== 'boolean') return null
  const count = num(raw.count)
  if (count === null || !Array.isArray(raw.items)) return null
  const items: ReplayListItem[] = []
  for (const item of raw.items) {
    const row = readReplayItem(item)
    if (!row) return null
    items.push(row)
  }
  return { dirConfigured: raw.dir_configured, recordingEnabled: raw.recording_enabled, count, items }
}

export function isReplayId(id: string): boolean {
  return REPLAY_ID_RE.test(id)
}

interface RoomDraft {
  name: string
  zone: string
  shape: string
  gx: number | null
  gz: number | null
  x: number | null
  z: number | null
  y: number | null
  rotY: number | null
}

function readRoom(raw: unknown): RoomDraft | null {
  if (!isRecord(raw)) return null
  const name = typeof raw.name === 'string' ? raw.name : null
  const zone = typeof raw.zone === 'string' ? raw.zone : ''
  const shape = typeof raw.shape === 'string' ? raw.shape : ''
  if (name === null) return null
  const gx = raw.gx === null || raw.gx === undefined ? null : num(raw.gx)
  const gz = raw.gz === null || raw.gz === undefined ? null : num(raw.gz)
  if ((raw.gx != null && gx === null) || (raw.gz != null && gz === null)) return null
  const x = raw.x === null || raw.x === undefined ? null : num(raw.x)
  const z = raw.z === null || raw.z === undefined ? null : num(raw.z)
  const y = raw.y === null || raw.y === undefined ? null : num(raw.y)
  const rotY = raw.rot_y === null || raw.rot_y === undefined ? null : num(raw.rot_y)
  if ((raw.x != null && x === null) || (raw.z != null && z === null) || (raw.y != null && y === null) || (raw.rot_y != null && rotY === null)) {
    return null
  }
  return { name, zone, shape, gx, gz, x, z, y, rotY }
}

function gridKey(gx: number, gz: number): string {
  return `${gx},${gz}`
}

/** 全部有限网格都是 (0,0)，或有限网格出现重复槽位。 */
export function replayGridNeedsFallback(rooms: readonly { gx: number | null; gz: number | null }[]): boolean {
  const gridded = rooms.filter((room): room is { gx: number; gz: number } => room.gx !== null && room.gz !== null)
  if (gridded.length === 0) return false
  if (gridded.every((room) => room.gx === 0 && room.gz === 0)) return true
  const seen = new Set<string>()
  for (const room of gridded) {
    const key = gridKey(room.gx, room.gz)
    if (seen.has(key)) return true
    seen.add(key)
  }
  return false
}

export function fallbackGrid(x: number, z: number): { gx: number; gz: number } {
  return {
    gx: roundHalfAwayFromZero(x / ROOM_CELL_METERS),
    gz: roundHalfAwayFromZero(z / ROOM_CELL_METERS),
  }
}

/**
 * 从 map.json（或只含 rooms 数组的对象）取出房间并在网格退化时回退。
 * 接受 { rooms: [...] }；map.json 的 layout.rooms 不替代顶层 rooms。
 */
export function parseReplayRooms(raw: unknown): ReplayRoom[] | null {
  const source = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.rooms)
      ? raw.rooms
      : null
  if (!source) return null
  const drafts: RoomDraft[] = []
  for (const item of source) {
    const room = readRoom(item)
    if (!room) return null
    drafts.push(room)
  }
  const fallback = replayGridNeedsFallback(drafts)
  return drafts.map((room) => {
    if (fallback && room.x !== null && room.z !== null) {
      const grid = fallbackGrid(room.x, room.z)
      return { ...room, gx: grid.gx, gz: grid.gz, gridFallback: true }
    }
    return { ...room, gridFallback: false }
  })
}
