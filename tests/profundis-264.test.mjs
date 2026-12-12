import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readHelloCapabilities, hasFeature, FEATURE_FILE_CHUNKS } from '../src/api/sldataFeatures.ts'
import {
  buildHitboxStatsPath,
  hitboxStatsView,
  parseHitboxStats,
  parseHitboxSummary,
  FINE_ZONES,
} from '../src/api/hitbox.ts'
import { normalizeServerData } from '../src/api/normalize.ts'
import {
  parseRecordingChunk,
  parseRecordingList,
  parseSpeakersV2,
  recordingAccess,
} from '../src/api/recordings.ts'
import {
  fallbackGrid,
  parseReplayList,
  parseReplayRooms,
  replayGridNeedsFallback,
  roundHalfAwayFromZero,
} from '../src/api/replayLayout.ts'

test('hello.features wins over beta, including an empty features array', () => {
  const fromFeatures = readHelloCapabilities({
    features: ['adapted_plugin_actions', 'file_root_ws', 'round_replay', 'not_a_feature'],
    beta: ['adapted_actions'],
  })
  assert.deepEqual(fromFeatures, ['adapted_actions', 'file_chunks', 'round_replay'])
  assert.equal(hasFeature(fromFeatures, FEATURE_FILE_CHUNKS), true)
  assert.equal(hasFeature(fromFeatures, 'file_root_ws'), true)

  const empty = readHelloCapabilities({ features: [], beta: ['file_chunks'] })
  assert.deepEqual(empty, [])

  const legacy = readHelloCapabilities({ beta: ['file_chunks', 'adapted_actions'] })
  assert.deepEqual(legacy, ['file_chunks', 'adapted_actions'])

  const absentKey = readHelloCapabilities({ featuresPresent: false, features: [], beta: ['round_replay'] })
  assert.deepEqual(absentKey, ['round_replay'])
})

function zone(hits, damage = hits) {
  const pct = hits === 0 ? 0 : Math.round((hits / Math.max(hits, 1)) * 1000) / 10
  return { hits, damage, hit_percent: hits ? 100 : 0, damage_percent: damage ? pct : 0 }
}

function coarse(head, body, limb, withDamage) {
  const entry = (hits) => withDamage ? zone(hits) : { hits, hit_percent: hits ? 50 : 0 }
  return { head: entry(head), body: entry(body), limb: entry(limb) }
}

function fineBlock() {
  const fine = {}
  for (const name of [...FINE_ZONES, 'unknown']) fine[name] = zone(name === 'head' ? 2 : 0)
  return fine
}

function block(total) {
  return {
    total_hits: total,
    total_damage: total,
    headshot_rate: total ? 50 : 0,
    granularity: total ? 'fine' : 'none',
    fine_hits: total,
    coarse_only_hits: 0,
    coarse: coarse(total ? 1 : 0, 0, 0, true),
    fine: fineBlock(),
  }
}

test('hitbox_summary and get_hitbox_stats parse disabled, empty, and 11-zone payloads', () => {
  assert.equal(parseHitboxSummary(undefined), null)
  assert.equal(parseHitboxSummary(null), null)

  const disabled = parseHitboxSummary({
    enabled: false,
    total_hits: 0,
    headshot_rate: 0,
    granularity: 'none',
    coarse: coarse(0, 0, 0, false),
  })
  assert.equal(disabled.enabled, false)
  assert.equal(disabled.coarse.head.damage, undefined)

  const stats = parseHitboxStats({
    success: true,
    enabled: true,
    fine_capture: 'active',
    round_started: true,
    summary: { ...block(4), by_weapon: [{ weapon: 'GunCOM18', hits: 4, damage: 40, headshots: 1, headshot_rate: 25 }] },
    players: [{
      player_id: 7,
      user_id: '76561198000000007@steam',
      nickname: 'Alice',
      dealt: block(4),
      taken: block(1),
    }],
    players_truncated: false,
    recent: [{
      time_utc: '2026-12-05T09:00:00.0000000Z',
      weapon: 'GunCOM18',
      coarse: 'head',
      fine: 'head',
      damage: 20,
      attacker_player_id: 7,
      attacker_user_id: '76561198000000007@steam',
      victim_player_id: 3,
      victim_user_id: '76561198000000003@steam',
    }],
  })
  assert.equal(hitboxStatsView(stats), 'ready')
  assert.equal(stats.weapons[0].weapon, 'GunCOM18')
  assert.equal(stats.players[0].dealt.fine.head.hits, 2)
  assert.equal(stats.players[0].taken.totalHits, 1)
  assert.equal(FINE_ZONES.length, 11)
  for (const name of FINE_ZONES) assert.ok(stats.summary.fine[name])
  assert.equal(stats.recent[0].fine, 'head')

  const empty = parseHitboxStats({
    success: true,
    enabled: true,
    fine_capture: 'unavailable',
    round_started: false,
    summary: { ...block(0), by_weapon: [] },
    players: [],
    players_truncated: false,
  })
  assert.equal(hitboxStatsView(empty), 'empty')
  assert.equal(empty.recent, null)

  const off = parseHitboxStats({
    success: true,
    enabled: false,
    fine_capture: 'disabled',
    round_started: false,
    summary: { ...block(0), by_weapon: [] },
    players: [],
    players_truncated: false,
  })
  assert.equal(hitboxStatsView(off), 'disabled')
  assert.equal(hitboxStatsView(null), 'missing')

  assert.equal(
    buildHitboxStatsPath({ playerId: 7, userId: '76561198000000007@steam', recent: true }),
    '/get_hitbox_stats?player_id=7&userid=76561198000000007%40steam&recent=1',
  )
  assert.equal(buildHitboxStatsPath({}), '/get_hitbox_stats')
  assert.throws(() => buildHitboxStatsPath({ playerId: 1.5 }))
})

test('normalize keeps an optional hitbox_summary and ignores a missing one', () => {
  const base = {
    success: true, server_name: 's', online: true, players_count: 0, max_players: 20,
    round_started: false, round_duration: 0, current_phase: '等待', nuke_status: '未激活', nuke_countdown: 0,
    d_count: 0, foundation_count: 0, scp_count: 0, spectator_count: 0, ping: 0, players: [],
  }
  assert.equal(normalizeServerData(base).hitbox, null)
  const withSummary = normalizeServerData({
    ...base,
    hitbox_summary: {
      enabled: true, total_hits: 3, headshot_rate: 33.3, granularity: 'coarse',
      coarse: coarse(1, 2, 0, false),
    },
  })
  assert.equal(withSummary.hitbox.enabled, true)
  assert.equal(withSummary.hitbox.totalHits, 3)
  assert.equal(withSummary.hitbox.coarse.body.hits, 2)
})

function recording(overrides) {
  return {
    id: 'voice_round_3_20261205_170000',
    round_number: 3,
    started_at: '2026-12-05T09:00:00.0000000Z',
    finalized: true,
    layout: 'player_tracks',
    duration_ms: 185420,
    size_bytes: 100,
    sha256: 'abc',
    mix_available: true,
    speakers_available: true,
    participants: [{ player_id: 7, userid: '76561198000000007-steam', nickname: 'Alice', track_id: 'p7', segments: 1, speaking_ms: 1200 }],
    tracks: [{ track_id: 'p7', player_id: 7, nickname: 'Alice', samples: 10, duration_ms: 1200, size_bytes: 64, sha256: 'def' }],
    files: {
      zip: { file: 'voice_round_3_20261205_170000.zip', size_bytes: 80 },
      speakers: { file: 'voice_round_3_20261205_170000.speakers.json', size_bytes: 20 },
    },
    ...overrides,
  }
}

test('recordings choose mix/tracks or the legacy zip and parse speakers.json v2', () => {
  const list = parseRecordingList({
    dir_configured: true,
    recording_enabled: true,
    count: 3,
    recordings: [
      recording({}),
      recording({
        id: 'voice_round_2_20261205_160000',
        layout: 'legacy_channels',
        mix_available: false,
        speakers_available: false,
        participants: [],
        tracks: [],
        files: { zip: { file: 'voice_round_2_20261205_160000.zip', size_bytes: 10 }, speakers: null },
      }),
      recording({
        id: 'voice_round_4_20261205_180000',
        finalized: false,
        layout: null,
        duration_ms: null,
        sha256: null,
        mix_available: false,
        speakers_available: false,
        participants: [],
        tracks: [],
        files: { zip: null, speakers: null },
      }),
    ],
  })
  assert.equal(recordingAccess(list.recordings[0]).kind, 'player_tracks')
  assert.equal(recordingAccess(list.recordings[1]).kind, 'zip')
  assert.equal(list.recordings[1].layout, 'legacy_channels')
  assert.equal(list.recordings[1].mixAvailable, false)
  assert.equal(recordingAccess(list.recordings[2]).kind, 'pending')

  const unavailableMix = parseRecordingList({
    dir_configured: true,
    recording_enabled: false,
    count: 1,
    recordings: [recording({ mix_available: false, layout: 'player_tracks' })],
  })
  assert.equal(recordingAccess(unavailableMix.recordings[0]).kind, 'zip')

  const speakers = parseSpeakersV2({
    version: 2,
    layout: 'player_tracks',
    round_number: 3,
    started_at: '2026-12-05T09:00:00.0000000Z',
    timebase: 'round_wall_ms',
    duration_ms: 185420,
    tracks: [{
      track_id: 'p7', player_id: 7, userid: '76561198000000007-steam', nickname: 'Alice',
      file: 'voice_round_3_20261205_170000.player_p7.wav', samples: 10, duration_ms: 1200, size_bytes: 64, sha256: 'def',
    }],
    segments: [{
      start_ms: 1000, end_ms: 2200, player_id: 7, nickname: 'Alice', userid: '76561198000000007-steam',
      track_id: 'p7', channel_code: 'Proximity', parts: [{ start_ms: 1000, sample_offset: 0, sample_count: 10 }],
    }],
    participants: [{ player_id: 7, userid: '76561198000000007-steam', nickname: 'Alice', track_id: 'p7', segments: 1, speaking_ms: 1200 }],
  })
  assert.equal(speakers.version, 2)
  assert.equal(speakers.segments[0].parts[0].sampleCount, 10)
  assert.equal(parseSpeakersV2({ ...speakers, version: 1, layout: 'player_tracks' }), null)
  assert.equal(parseSpeakersV2({ version: 2, layout: 'legacy_channels' }), null)

  const chunk = parseRecordingChunk({
    id: 'voice_round_3_20261205_170000', file: 'mix', offset: 0, length: 4, next_offset: 4,
    total_bytes: 4, eof: true, data_base64: 'UklG', content_type: 'audio/wav', unknown_ids: [],
  })
  assert.equal(chunk.file, 'mix')
  assert.equal(chunk.contentType, 'audio/wav')
})

test('replay list ignores a leftover beta field and repairs degenerate room grids', () => {
  const list = parseReplayList({
    dir_configured: true,
    recording_enabled: true,
    count: 1,
    items: [{
      id: 'replay_round_3_20261205_170000',
      round_number: 3,
      started_at: '2026-12-05T09:00:00.0000000Z',
      finalized: true,
      duration_ms: 1000,
      size_bytes: 20,
      sha256: 'abc',
      frame_count: 4,
      player_count: 1,
      truncated: false,
      beta: true,
    }],
  })
  assert.equal(list.items[0].id, 'replay_round_3_20261205_170000')
  assert.equal('beta' in list.items[0], false)

  const zeroed = parseReplayRooms({
    rooms: [
      { name: 'A', zone: 'LightContainment', shape: 'Endroom', gx: 0, gz: 0, x: 30, z: -22.5, y: 0, rot_y: 0 },
      { name: 'B', zone: 'HeavyContainment', shape: 'Straight', gx: 0, gz: 0, x: 0, z: 15, y: 1, rot_y: 90 },
    ],
  })
  assert.equal(zeroed[0].gridFallback, true)
  assert.deepEqual({ gx: zeroed[0].gx, gz: zeroed[0].gz }, { gx: 2, gz: -2 })
  assert.deepEqual({ gx: zeroed[1].gx, gz: zeroed[1].gz }, { gx: 0, gz: 1 })

  const collided = parseReplayRooms([
    { name: 'A', zone: 'Entrance', gx: 2, gz: 2, x: 10, z: 10 },
    { name: 'B', zone: 'Entrance', gx: 2, gz: 2, x: 40, z: -10 },
  ])
  assert.equal(collided.every((room) => room.gridFallback), true)
  assert.deepEqual(fallbackGrid(40, -10), { gx: 3, gz: -1 })
  assert.equal(roundHalfAwayFromZero(-1.5), -2)
  assert.equal(roundHalfAwayFromZero(1.5), 2)

  const stable = parseReplayRooms({
    rooms: [
      { name: 'A', zone: 'LightContainment', gx: 1, gz: 0, x: 999, z: 999 },
      { name: 'Outside', zone: 'Surface', gx: null, gz: null, x: 5, z: 5 },
    ],
  })
  assert.equal(replayGridNeedsFallback(stable), false)
  assert.equal(stable[0].gx, 1)
  assert.equal(stable[0].gridFallback, false)
  assert.equal(stable[1].gx, null)
})
