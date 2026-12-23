import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseModuleNotLoaded, moduleNotLoadedFrom, MODULE_NOT_LOADED } from '../src/api/moduleNotLoaded.ts'
import {
  capabilityForPath,
  canonicalCapability,
  capabilitiesFromAdaptedPlugins,
  emptyCapabilities,
  markCapability,
  readEchoExpressVoicePort,
  ECHOEXPRESS_CATALOG_PATH,
} from '../src/api/sldataCapabilities.ts'
import { parseEchoExpressCatalog, parseRecordingList } from '../src/api/recordings.ts'
import { parseHitboxStats } from '../src/api/hitbox.ts'
import { apiErrorFromPayload, ApiError } from '../src/api/request.ts'
import { dict } from '../src/i18n/dict.ts'

const MODULE_503 = {
  success: false,
  message: '模块未加载',
  code: 'module_not_loaded',
  data: { code: 'module_not_loaded', module: 'SLDataAPI.Module.Map', endpoint: '/control/map/seed' },
}

test('HTTP and WS 503 module_not_loaded extract module and endpoint', () => {
  const http = parseModuleNotLoaded(MODULE_503, 503)
  assert.equal(http?.module, 'SLDataAPI.Module.Map')
  assert.equal(http?.endpoint, '/control/map/seed')

  const ws = parseModuleNotLoaded({
    type: 'result',
    ok: false,
    status: 503,
    code: 'module_not_loaded',
    data: MODULE_503,
  }, 503)
  assert.equal(ws?.module, 'SLDataAPI.Module.Map')
  assert.equal(ws?.endpoint, '/control/map/seed')

  const hitinf = parseModuleNotLoaded({
    success: false,
    message: 'HitINF missing',
    code: MODULE_NOT_LOADED,
    data: { code: MODULE_NOT_LOADED, module: 'HitINF', endpoint: '/get_hitbox_stats' },
  }, 503)
  assert.equal(canonicalCapability(hitinf.module), 'HitINF')
})

test('plain 503 without module_not_loaded is not treated as a missing module', () => {
  assert.equal(parseModuleNotLoaded({
    success: false,
    message: 'verify_token is too weak',
    code: 'token_not_configured',
  }, 503), null)
  assert.equal(parseModuleNotLoaded({ success: false, message: 'unavailable' }, 503), null)
  const err = apiErrorFromPayload({ success: false, message: 'verify_token is too weak', code: 'token_not_configured' }, 503, 'HTTP 503')
  assert.equal(err.code, 'token_not_configured')
  assert.equal(moduleNotLoadedFrom(err), null)
})

test('ApiError keeps module_not_loaded fields for UI localization', () => {
  const err = apiErrorFromPayload(MODULE_503, 503, 'HTTP 503')
  assert.ok(err instanceof ApiError)
  assert.equal(err.status, 503)
  assert.equal(err.code, MODULE_NOT_LOADED)
  assert.equal(err.module, 'SLDataAPI.Module.Map')
  assert.match(dict['zh-CN']['err.moduleNotLoaded'], /\{module\}/)
  assert.match(dict.en['err.moduleNotLoaded'], /\{endpoint\}/)
  assert.match(dict['zh-CN']['err.companionNotLoaded'], /HitINF|伴随插件/)
  assert.equal(err.endpoint, '/control/map/seed')
})

test('capability cache helpers stay isolated per snapshot', () => {
  const a = markCapability(emptyCapabilities(), 'Map', 'missing')
  const b = emptyCapabilities()
  assert.equal(a.modules.Map, 'missing')
  assert.equal(a.generation, '2.6.5')
  assert.equal(b.modules.Map, 'unknown')
  const loaded = markCapability(a, 'Reports', 'loaded')
  assert.equal(loaded.modules.Reports, 'loaded')
  assert.equal(loaded.modules.Map, 'missing')
  const companions = capabilitiesFromAdaptedPlugins(emptyCapabilities(), [{ id: 'echoexpress' }, { id: 'hitinf' }])
  assert.equal(companions.modules.EchoExpress, 'loaded')
  assert.equal(companions.modules.HitINF, 'loaded')
})

test('path mapping covers 2.6.5 modules, companions, and core whoami', () => {
  assert.equal(capabilityForPath('/control/map/layout'), 'Map')
  assert.equal(capabilityForPath('/control/reports'), 'Reports')
  assert.equal(capabilityForPath('/control/plugins/slplayer'), 'SlPlayer')
  assert.equal(capabilityForPath('/control/admin/display'), 'DisplayKit')
  assert.equal(capabilityForPath('/control/files/list'), 'DangerZone')
  assert.equal(capabilityForPath('/control/danger/files/list'), 'DangerZone')
  assert.equal(capabilityForPath('/control/danger/replays/list'), 'Replay')
  assert.equal(capabilityForPath('/control/whoami'), null)
  assert.equal(capabilityForPath('/get_hitbox_stats?recent=1'), 'HitINF')
  assert.equal(capabilityForPath(ECHOEXPRESS_CATALOG_PATH), 'EchoExpress')
})

test('EchoExpress catalog unwraps ok/data and stays compatible with recordings/list', () => {
  const recording = {
    id: 'voice_round_3_20261205_170000',
    round_number: 3,
    started_at: '2026-12-05T17:00:00Z',
    finalized: true,
    layout: 'player_tracks',
    duration_ms: 1200,
    size_bytes: 80,
    sha256: 'abc',
    mix_available: true,
    speakers_available: true,
    participants: [],
    tracks: [],
    files: {
      zip: { file: 'voice_round_3_20261205_170000.zip', size_bytes: 80 },
      speakers: { file: 'voice_round_3_20261205_170000.speakers.json', size_bytes: 20 },
    },
  }
  const list = {
    dir_configured: true,
    recording_enabled: true,
    count: 1,
    recordings: [recording],
  }
  const parsed = parseEchoExpressCatalog({ ok: true, data: list })
  assert.equal(parsed?.count, 1)
  assert.equal(parsed?.recordings[0].id, recording.id)
  assert.deepEqual(parseRecordingList(list)?.recordings[0].id, recording.id)
  assert.equal(parseEchoExpressCatalog({ ok: false }), null)
})

test('2.6.4 hitbox 404 stays distinct from 2.6.5 HitINF 503, and disabled payloads still parse', () => {
  assert.equal(parseHitboxStats({ success: true, enabled: false, fine_capture: 'none', round_started: false, summary: null, players: [], players_truncated: false }), null)
  const missing = apiErrorFromPayload({ success: false, message: 'not found', code: 'not_found' }, 404, 'HTTP 404')
  assert.equal(missing.status, 404)
  assert.equal(moduleNotLoadedFrom(missing), null)
  const unloaded = apiErrorFromPayload({
    success: false,
    message: 'HitINF not loaded',
    code: 'module_not_loaded',
    data: { code: 'module_not_loaded', module: 'HitINF', endpoint: '/get_hitbox_stats' },
  }, 503, 'HTTP 503')
  assert.equal(moduleNotLoadedFrom(unloaded)?.module, 'HitINF')
})

test('2.6.4 recording_not_found is not rewritten as module_not_loaded', () => {
  const err = apiErrorFromPayload({
    success: false,
    message: 'recording not found',
    code: 'recording_not_found',
    data: { code: 'recording_not_found' },
  }, 404, 'HTTP 404')
  assert.equal(err.code, 'recording_not_found')
  assert.equal(moduleNotLoadedFrom(err), null)
})

test('EchoExpress status voice port and empty capability defaults stay conservative', () => {
  assert.equal(readEchoExpressVoicePort({ ok: true, voice: { port: 8099 } }), 8099)
  assert.equal(readEchoExpressVoicePort({ ok: true }), 0)
  const empty = emptyCapabilities()
  assert.equal(empty.generation, 'unknown')
  assert.equal(empty.modules.DangerZone, 'unknown')
  const marked = markCapability(empty, 'DangerZone', 'missing')
  assert.equal(marked.modules.DangerZone, 'missing')
  const companions = capabilitiesFromAdaptedPlugins(empty, [{ id: 'dntof.hitbox11' }])
  assert.equal(companions.modules.HitINF, 'loaded')
})
