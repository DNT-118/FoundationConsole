/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
/**
 * SLDataAPI 2.6.4 Profundis 语音录音。
 *
 * POST /control/danger/recordings/list | timeline | read_chunk
 * file = "mix" | "track" | "zip" | "speakers"
 *
 * mix_available 为真且 layout == "player_tracks" 时才请求服务端混音与单人 WAV。
 * layout == "legacy_channels" 或 mix_available == false 时只走 .zip。
 * speakers.json v2：version === 2 且 layout === "player_tracks"。
 *
 * GET/HEAD /control/danger/recordings/stream 只接受原生 TLS 字节流，
 * 控制通道 POST 会 405，因此预览与下载走 read_chunk。
 */

export const RECORDING_ID_RE = /^voice_round_[0-9]{1,9}_[0-9]{8}_[0-9]{6}$/
export const TRACK_ID_RE = /^(?:p[0-9]{1,9}|n[0-9]{1,10})$/

/** 平台上游 JSON 上限 4MiB；base64 膨胀 4/3，单块原始字节取 1MiB。 */
export const RECORDING_CHUNK_BYTES = 1024 * 1024

export const LAYOUT_PLAYER_TRACKS = 'player_tracks'
export const LAYOUT_LEGACY_CHANNELS = 'legacy_channels'

export interface RecordingFileRef {
  file: string
  sizeBytes: number
}

export interface RecordingParticipant {
  playerId: number
  userId: string
  nickname: string
  trackId: string
  segments: number
  speakingMs: number
}

export interface RecordingTrack {
  trackId: string
  playerId: number
  nickname: string
  samples: number
  durationMs: number
  sizeBytes: number
  sha256: string
}

export interface RecordingItem {
  id: string
  roundNumber: number | null
  startedAt: string | null
  finalized: boolean
  layout: string | null
  durationMs: number | null
  sizeBytes: number
  sha256: string | null
  mixAvailable: boolean
  speakersAvailable: boolean
  participants: RecordingParticipant[]
  tracks: RecordingTrack[]
  files: {
    zip: RecordingFileRef | null
    speakers: RecordingFileRef | null
  }
}

export interface RecordingList {
  dirConfigured: boolean
  recordingEnabled: boolean
  count: number
  recordings: RecordingItem[]
}

export type RecordingAccess =
  | { kind: 'pending' }
  | { kind: 'player_tracks' }
  | { kind: 'zip' }

export interface SpeakerPart {
  startMs: number
  sampleOffset: number
  sampleCount: number
}

export interface SpeakerSegment {
  startMs: number
  endMs: number
  playerId: number
  nickname: string
  userId: string
  trackId: string
  channelCode: string
  parts: SpeakerPart[]
}

export interface SpeakersV2 {
  version: 2
  layout: 'player_tracks'
  roundNumber: number
  startedAt: string | null
  timebase: string
  durationMs: number
  tracks: RecordingTrack[]
  segments: SpeakerSegment[]
  participants: RecordingParticipant[]
}

export interface RecordingChunk {
  id: string
  file: string
  offset: number
  length: number
  nextOffset: number
  totalBytes: number
  eof: boolean
  dataBase64: string
  contentType: string
  trackId: string | null
  unknownIds: string[]
}

export type RecordingFileKind = 'mix' | 'track' | 'zip' | 'speakers'

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nullableNumber(value: unknown): number | null | undefined {
  if (value === null) return null
  const n = num(value)
  return n === null ? undefined : n
}

function nullableString(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function readFileRef(raw: unknown): RecordingFileRef | null | undefined {
  if (raw === null) return null
  if (!isRecord(raw)) return undefined
  const file = typeof raw.file === 'string' ? raw.file : null
  const sizeBytes = num(raw.size_bytes)
  if (file === null || sizeBytes === null) return undefined
  return { file, sizeBytes }
}

function readParticipant(raw: unknown): RecordingParticipant | null {
  if (!isRecord(raw)) return null
  const playerId = num(raw.player_id)
  const userId = typeof raw.userid === 'string' ? raw.userid : null
  const nickname = typeof raw.nickname === 'string' ? raw.nickname : null
  const trackId = typeof raw.track_id === 'string' ? raw.track_id : null
  const segments = num(raw.segments)
  const speakingMs = num(raw.speaking_ms)
  if (playerId === null || userId === null || nickname === null || trackId === null || segments === null || speakingMs === null) {
    return null
  }
  return { playerId, userId, nickname, trackId, segments, speakingMs }
}

function readTrack(raw: unknown, requireFile: boolean): RecordingTrack | null {
  if (!isRecord(raw)) return null
  const trackId = typeof raw.track_id === 'string' ? raw.track_id : null
  const playerId = num(raw.player_id)
  const nickname = typeof raw.nickname === 'string' ? raw.nickname : null
  const samples = num(raw.samples)
  const durationMs = num(raw.duration_ms)
  const sizeBytes = num(raw.size_bytes)
  const sha256 = typeof raw.sha256 === 'string' ? raw.sha256 : null
  if (
    trackId === null || playerId === null || nickname === null
    || samples === null || durationMs === null || sizeBytes === null || sha256 === null
  ) return null
  if (requireFile && typeof raw.file !== 'string') return null
  return { trackId, playerId, nickname, samples, durationMs, sizeBytes, sha256 }
}

function readRecording(raw: unknown): RecordingItem | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id : null
  const finalized = typeof raw.finalized === 'boolean' ? raw.finalized : null
  const sizeBytes = num(raw.size_bytes)
  const mixAvailable = typeof raw.mix_available === 'boolean' ? raw.mix_available : null
  const speakersAvailable = typeof raw.speakers_available === 'boolean' ? raw.speakers_available : null
  const layout = nullableString(raw.layout)
  const roundNumber = nullableNumber(raw.round_number)
  const startedAt = nullableString(raw.started_at)
  const durationMs = nullableNumber(raw.duration_ms)
  const sha256 = nullableString(raw.sha256)
  if (
    id === null || finalized === null || sizeBytes === null
    || mixAvailable === null || speakersAvailable === null
    || layout === undefined || roundNumber === undefined || startedAt === undefined
    || durationMs === undefined || sha256 === undefined
    || !isRecord(raw.files)
    || !Array.isArray(raw.participants) || !Array.isArray(raw.tracks)
  ) return null
  const zip = readFileRef(raw.files.zip)
  const speakers = readFileRef(raw.files.speakers)
  if (zip === undefined || speakers === undefined) return null
  const participants: RecordingParticipant[] = []
  for (const item of raw.participants) {
    const row = readParticipant(item)
    if (!row) return null
    participants.push(row)
  }
  const tracks: RecordingTrack[] = []
  for (const item of raw.tracks) {
    const row = readTrack(item, false)
    if (!row) return null
    tracks.push(row)
  }
  return {
    id, roundNumber, startedAt, finalized, layout, durationMs, sizeBytes, sha256,
    mixAvailable, speakersAvailable, participants, tracks,
    files: { zip, speakers },
  }
}

/**
 * EchoExpress GET /plugins/echoexpress/catalog：
 *   { ok, data: { dir_configured, recording_enabled, count, recordings } }
 * 列表形状与旧 recordings/list 兼容。
 */
export function parseEchoExpressCatalog(raw: unknown): RecordingList | null {
  if (!isRecord(raw)) return null
  if (raw.ok === true && isRecord(raw.data)) return parseRecordingList(raw.data)
  return parseRecordingList(raw)
}

/** 解析 list 响应的 data 对象（控制信封已解包）。 */
export function parseRecordingList(raw: unknown): RecordingList | null {
  if (!isRecord(raw)) return null
  if (typeof raw.dir_configured !== 'boolean' || typeof raw.recording_enabled !== 'boolean') return null
  const count = num(raw.count)
  if (count === null || !Array.isArray(raw.recordings)) return null
  const recordings: RecordingItem[] = []
  for (const item of raw.recordings) {
    const row = readRecording(item)
    if (!row) return null
    recordings.push(row)
  }
  return { dirConfigured: raw.dir_configured, recordingEnabled: raw.recording_enabled, count, recordings }
}

/**
 * 已定稿且 mix_available 且 layout 为 player_tracks → 混音 / 单人轨。
 * 其余已定稿（legacy_channels、mix_available false、layout 缺失）→ zip。
 * 未定稿不提供下载。
 */
export function recordingAccess(item: RecordingItem): RecordingAccess {
  if (!item.finalized) return { kind: 'pending' }
  if (item.mixAvailable && item.layout === LAYOUT_PLAYER_TRACKS) return { kind: 'player_tracks' }
  return { kind: 'zip' }
}

export function isRecordingId(id: string): boolean {
  return RECORDING_ID_RE.test(id)
}

export function isTrackId(id: string): boolean {
  return TRACK_ID_RE.test(id)
}

function readPart(raw: unknown): SpeakerPart | null {
  if (!isRecord(raw)) return null
  const startMs = num(raw.start_ms)
  const sampleOffset = num(raw.sample_offset)
  const sampleCount = num(raw.sample_count)
  if (startMs === null || sampleOffset === null || sampleCount === null) return null
  return { startMs, sampleOffset, sampleCount }
}

function readSegment(raw: unknown): SpeakerSegment | null {
  if (!isRecord(raw)) return null
  const startMs = num(raw.start_ms)
  const endMs = num(raw.end_ms)
  const playerId = num(raw.player_id)
  const nickname = typeof raw.nickname === 'string' ? raw.nickname : null
  const userId = typeof raw.userid === 'string' ? raw.userid : null
  const trackId = typeof raw.track_id === 'string' ? raw.track_id : null
  const channelCode = typeof raw.channel_code === 'string' ? raw.channel_code : null
  if (
    startMs === null || endMs === null || playerId === null || nickname === null
    || userId === null || trackId === null || channelCode === null
    || !Array.isArray(raw.parts)
  ) return null
  const parts: SpeakerPart[] = []
  for (const item of raw.parts) {
    const part = readPart(item)
    if (!part) return null
    parts.push(part)
  }
  return { startMs, endMs, playerId, nickname, userId, trackId, channelCode, parts }
}

/** speakers.json v2。version 或 layout 不符时返回 null（含旧版 sidecar）。 */
export function parseSpeakersV2(raw: unknown): SpeakersV2 | null {
  if (!isRecord(raw)) return null
  if (raw.version !== 2 || raw.layout !== LAYOUT_PLAYER_TRACKS) return null
  const roundNumber = num(raw.round_number)
  const durationMs = num(raw.duration_ms)
  const timebase = typeof raw.timebase === 'string' ? raw.timebase : null
  const startedAt = nullableString(raw.started_at)
  if (roundNumber === null || durationMs === null || timebase === null || startedAt === undefined) return null
  if (!Array.isArray(raw.tracks) || !Array.isArray(raw.segments) || !Array.isArray(raw.participants)) return null
  const tracks: RecordingTrack[] = []
  for (const item of raw.tracks) {
    const row = readTrack(item, true)
    if (!row) return null
    tracks.push(row)
  }
  const segments: SpeakerSegment[] = []
  for (const item of raw.segments) {
    const row = readSegment(item)
    if (!row) return null
    segments.push(row)
  }
  const participants: RecordingParticipant[] = []
  for (const item of raw.participants) {
    const row = readParticipant(item)
    if (!row) return null
    participants.push(row)
  }
  return {
    version: 2,
    layout: 'player_tracks',
    roundNumber,
    startedAt,
    timebase,
    durationMs,
    tracks,
    segments,
    participants,
  }
}

export function parseRecordingChunk(raw: unknown): RecordingChunk | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id : null
  const file = typeof raw.file === 'string' ? raw.file : null
  const offset = num(raw.offset)
  const length = num(raw.length)
  const nextOffset = num(raw.next_offset)
  const totalBytes = num(raw.total_bytes)
  const eof = typeof raw.eof === 'boolean' ? raw.eof : null
  const dataBase64 = typeof raw.data_base64 === 'string' ? raw.data_base64 : null
  const contentType = typeof raw.content_type === 'string' ? raw.content_type : null
  if (
    id === null || file === null || offset === null || length === null || nextOffset === null
    || totalBytes === null || eof === null || dataBase64 === null || contentType === null
  ) return null
  const trackId = raw.track_id === undefined
    ? null
    : typeof raw.track_id === 'string' ? raw.track_id : null
  if (raw.track_id !== undefined && trackId === null) return null
  const unknownIds: string[] = []
  if (raw.unknown_ids !== undefined) {
    if (!Array.isArray(raw.unknown_ids)) return null
    for (const item of raw.unknown_ids) {
      if (typeof item !== 'string') return null
      unknownIds.push(item)
    }
  }
  return { id, file, offset, length, nextOffset, totalBytes, eof, dataBase64, contentType, trackId, unknownIds }
}

export function buildRecordingChunkBody(input: {
  id: string
  file: RecordingFileKind
  offset: number
  trackId?: string
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    id: input.id,
    file: input.file,
    offset: input.offset,
    length: RECORDING_CHUNK_BYTES,
  }
  if (input.file === 'track') body.track_id = input.trackId ?? ''
  return body
}

export function decodeBase64(data: string): Uint8Array {
  const bin = atob(data)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0
  for (const part of parts) total += part.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/**
 * 预览只取到第一块时，把 WAV 头里的长度改成实际字节数，浏览器才能播放截断的前缀。
 * 完整下载（eof）不改服务端写出的头。
 */
export function clipWavHeader(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 44) return bytes
  const out = new Uint8Array(bytes)
  const view = new DataView(out.buffer)
  view.setUint32(4, out.length - 8, true)
  view.setUint32(40, out.length - 44, true)
  return out
}
