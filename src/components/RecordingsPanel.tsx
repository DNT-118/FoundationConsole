/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, Loader2, Play } from 'lucide-react'
import { useT } from '@/i18n'
import { useControlSource, makeControlQueryFn } from '@/hooks/useControl'
import {
  RECORDING_CHUNK_BYTES,
  buildRecordingChunkBody,
  clipWavHeader,
  concatBytes,
  decodeBase64,
  isRecordingId,
  isTrackId,
  parseEchoExpressCatalog,
  parseRecordingChunk,
  parseRecordingList,
  parseSpeakersV2,
  recordingAccess,
  type RecordingFileKind,
  type RecordingItem,
  type SpeakersV2,
} from '@/api/recordings'
import { dataSourceFor } from '@/api/registry'
import { ECHOEXPRESS_CATALOG_PATH } from '@/api/sldataCapabilities'
import { isModuleNotLoadedError } from '@/api/moduleNotLoaded'
import { describeApiError } from '@/utils/apiErrorText'
import { useServersStore } from '@/store/serversStore'

function errorStatus(error: unknown): number {
  if (error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number') {
    return (error as { status: number }).status
  }
  return 0
}

const DOWNLOAD_CAP_BYTES = 48 * 1024 * 1024

export default function RecordingsPanel() {
  const t = useT()
  const { control, tokenConfigured, server } = useControlSource()
  const servers = useServersStore((s) => s.servers)
  const active = servers.find((item) => item.id === server?.id) ?? server
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [catalogMode, setCatalogMode] = useState(false)

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const listQuery = useQuery({
    queryKey: ['recordings', 'list'],
    enabled: !!control,
    refetchInterval: 15000,
    queryFn: async (opts) => {
      try {
        const raw = await makeControlQueryFn<unknown>(control!, '/control/danger/recordings/list', { limit: 50 })(opts)
        const parsed = parseRecordingList(raw)
        if (!parsed) throw new Error('recordings list shape')
        setCatalogMode(false)
        return parsed
      } catch (error) {
        const status = errorStatus(error)
        // 2.6.5：DangerZone 不再处理 recordings/*（404）；未加载 DangerZone 时为 503。
        // 回退 EchoExpress catalog。2.6.4 危险区关闭仍是 404，catalog 也会 404，继续显示旧说明。
        if (status !== 404 && !(status === 503 && isModuleNotLoadedError(error))) throw error
        const ds = active ? dataSourceFor(active) : null
        if (!ds?.fetchReadOnly) throw error
        try {
          const catalog = await ds.fetchReadOnly(ECHOEXPRESS_CATALOG_PATH, { signal: opts.signal })
          const parsed = parseEchoExpressCatalog(catalog)
          if (!parsed) throw new Error('echoexpress catalog shape')
          setCatalogMode(true)
          return parsed
        } catch (catalogError) {
          if (errorStatus(catalogError) === 404) throw error
          throw catalogError
        }
      }
    },
  })

  const selected = listQuery.data?.recordings.find((item) => item.id === selectedId) ?? null
  const access = selected ? recordingAccess(selected) : null

  const timelineQuery = useQuery({
    queryKey: ['recordings', 'timeline', selected?.id],
    enabled: !!control && !catalogMode && !!selected && access?.kind === 'player_tracks' && selected.speakersAvailable && isRecordingId(selected.id),
    queryFn: async (opts) => {
      const raw = await makeControlQueryFn<unknown>(control!, '/control/danger/recordings/timeline', { id: selected!.id })(opts)
      return parseSpeakersV2(raw)
    },
  })

  async function pull(item: RecordingItem, file: RecordingFileKind, trackId?: string, preview = false) {
    if (catalogMode) {
      setNote(t('rec.migratedActions'))
      return
    }
    if (!control || !isRecordingId(item.id)) return
    if (file === 'track' && (!trackId || !isTrackId(trackId))) return
    const key = `${file}:${trackId ?? ''}:${preview ? 'preview' : 'download'}`
    setBusy(key)
    setNote(null)
    try {
      const parts: Uint8Array[] = []
      let offset = 0
      let contentType = file === 'zip' ? 'application/zip' : 'audio/wav'
      let eof = false
      let guard = 0
      while (!eof && guard < 64) {
        guard += 1
        const result = await control('/control/danger/recordings/read_chunk', buildRecordingChunkBody({
          id: item.id,
          file,
          offset,
          trackId,
        }))
        const chunk = parseRecordingChunk(result.data)
        if (!chunk) throw new Error('read_chunk shape')
        parts.push(decodeBase64(chunk.dataBase64))
        contentType = chunk.contentType || contentType
        eof = chunk.eof
        if (preview) break
        if (chunk.nextOffset <= offset) break
        offset = chunk.nextOffset
        if (offset >= DOWNLOAD_CAP_BYTES) break
      }
      let bytes = concatBytes(parts)
      const name = file === 'mix'
        ? `${item.id}.mix.wav`
        : file === 'track'
          ? `${item.id}.player_${trackId}.wav`
          : `${item.files.zip?.file ?? `${item.id}.zip`}`
      if (preview && !eof && contentType.startsWith('audio/')) bytes = clipWavHeader(bytes)
      const copy = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(copy).set(bytes)
      const blob = new Blob([copy], { type: contentType })
      const url = URL.createObjectURL(blob)
      if (preview) {
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev)
          return url
        })
      } else {
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = name
        anchor.click()
        URL.revokeObjectURL(url)
      }
    } catch (error) {
      setNote(describeApiError(error, t))
    } finally {
      setBusy(null)
    }
  }

  if (!tokenConfigured || !control) {
    return <p className="font-mono text-[11px] text-ink-mute">// {t('rec.needKey')}</p>
  }
  if (listQuery.isError && errorStatus(listQuery.error) === 404) {
    return <p className="border border-dashed border-ink-border px-4 py-10 text-center font-mono text-[12px] text-ink-mute">// {t('rec.missing')}</p>
  }
  if (listQuery.isError) {
    return <p className="border border-scp-err/40 bg-scp-err/10 px-3 py-2 font-mono text-[11px] text-scp-err">{describeApiError(listQuery.error, t)}</p>
  }
  if (!listQuery.data) {
    return <div className="flex items-center gap-2 font-mono text-[11px] text-ink-mute"><Loader2 size={12} className="animate-spin" /> {t('common.loading')}</div>
  }
  if (listQuery.data.recordings.length === 0) {
    return <p className="border border-dashed border-ink-border px-4 py-10 text-center font-mono text-[12px] text-ink-mute">// {t('rec.empty')}</p>
  }

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      {catalogMode && (
        <p className="border border-dashed border-ink-border px-3 py-2 font-mono text-[11px] text-ink-mute lg:col-span-12">
          // {t('rec.catalogNotice')}
        </p>
      )}
      <ul className="max-h-[640px] space-y-1 overflow-auto border border-ink-border bg-ink-deep p-2 lg:col-span-4">
        {listQuery.data.recordings.map((item) => {
          const mode = recordingAccess(item)
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full border px-2 py-2 text-left font-mono text-[10px] ${selectedId === item.id ? 'border-inverse bg-ink' : 'border-transparent hover:border-ink-border'}`}
              >
                <div className="truncate text-foreground">{item.id}</div>
                <div className="mt-1 text-ink-mute">
                  {mode.kind === 'pending' ? t('rec.pending') : mode.kind === 'player_tracks' ? t('rec.layoutPlayer') : t('rec.layoutLegacy')}
                  {' · '}{item.sizeBytes} B
                </div>
              </button>
            </li>
          )
        })}
      </ul>

      <section className="border border-ink-border bg-ink-deep p-3 lg:col-span-8">
        {!selected || !access ? (
          <p className="font-mono text-[11px] text-ink-mute">// {t('rec.pick')}</p>
        ) : (
          <div className="space-y-3">
            <div className="font-mono text-[11px] text-foreground">{selected.id}</div>
            <p className="font-mono text-[10px] text-ink-mute">
              {selected.startedAt ?? '—'}
              {selected.durationMs != null ? ` · ${selected.durationMs} ms` : ''}
              {selected.sha256 ? ` · sha256 ${selected.sha256.slice(0, 12)}…` : ''}
            </p>
            {catalogMode && <p className="font-mono text-[11px] text-ink-mute">// {t('rec.migratedActions')}</p>}
            {!catalogMode && access.kind === 'pending' && <p className="font-mono text-[11px] text-ink-mute">// {t('rec.pending')}</p>}
            {!catalogMode && access.kind === 'zip' && (
              <div className="space-y-2">
                <p className="font-mono text-[11px] text-ink-mute">// {t('rec.noMix')}</p>
                <button
                  type="button"
                  disabled={busy !== null || !selected.files.zip}
                  onClick={() => void pull(selected, 'zip')}
                  className="inline-flex items-center gap-1 border border-ink-border px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-foreground disabled:opacity-40"
                >
                  <Download size={12} /> {busy === 'zip::download' ? '…' : t('rec.zip')}
                </button>
              </div>
            )}
            {!catalogMode && access.kind === 'player_tracks' && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy !== null} onClick={() => void pull(selected, 'mix', undefined, true)} className="inline-flex items-center gap-1 border border-ink-border px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-foreground disabled:opacity-40">
                    <Play size={12} /> {t('rec.previewMix')}
                  </button>
                  <button type="button" disabled={busy !== null} onClick={() => void pull(selected, 'mix')} className="inline-flex items-center gap-1 border border-ink-border px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-foreground disabled:opacity-40">
                    <Download size={12} /> {t('rec.downloadMix')}
                  </button>
                </div>
                <ul className="space-y-1">
                  {selected.tracks.map((track) => (
                    <li key={track.trackId} className="flex flex-wrap items-center gap-2 border-b border-ink-border/50 py-1 font-mono text-[10px]">
                      <span className="min-w-0 flex-1 truncate text-foreground">{track.nickname} · {track.trackId}</span>
                      <span className="text-ink-mute">{track.durationMs} ms</span>
                      <button type="button" disabled={busy !== null || !isTrackId(track.trackId)} onClick={() => void pull(selected, 'track', track.trackId, true)} className="border border-ink-border px-1.5 py-0.5 text-ink-mute hover:text-foreground disabled:opacity-40">{t('rec.preview')}</button>
                      <button type="button" disabled={busy !== null || !isTrackId(track.trackId)} onClick={() => void pull(selected, 'track', track.trackId)} className="border border-ink-border px-1.5 py-0.5 text-ink-mute hover:text-foreground disabled:opacity-40">{t('rec.download')}</button>
                    </li>
                  ))}
                </ul>
                <SpeakerTimeline speakers={timelineQuery.data ?? null} missing={timelineQuery.isError && errorStatus(timelineQuery.error) === 404} loading={timelineQuery.isFetching && !timelineQuery.data} />
              </div>
            )}
            {previewUrl && <audio controls src={previewUrl} className="w-full" />}
            {note && <p className="font-mono text-[10px] text-scp-err">{note}</p>}
            {!catalogMode && <p className="font-mono text-[9px] text-ink-mute">// read_chunk {RECORDING_CHUNK_BYTES} B · {t('rec.streamNote')}</p>}
          </div>
        )}
      </section>
    </div>
  )
}

function SpeakerTimeline({ speakers, missing, loading }: { speakers: SpeakersV2 | null; missing: boolean; loading: boolean }) {
  const t = useT()
  if (loading) return <p className="font-mono text-[10px] text-ink-mute">{t('common.loading')}</p>
  if (missing || !speakers) return <p className="font-mono text-[10px] text-ink-mute">// {t('rec.speakersMissing')}</p>
  const span = Math.max(1, speakers.durationMs)
  const byTrack = new Map<string, typeof speakers.segments>()
  for (const segment of speakers.segments) {
    const list = byTrack.get(segment.trackId) ?? []
    list.push(segment)
    byTrack.set(segment.trackId, list)
  }
  return (
    <div>
      <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-mute">{t('rec.timeline')} · v{speakers.version}</span>
      <div className="mt-2 space-y-2">
        {speakers.participants.map((person) => (
          <div key={person.trackId}>
            <div className="mb-1 flex justify-between font-mono text-[9px] text-ink-mute">
              <span className="truncate">{person.nickname}</span>
              <span>{person.speakingMs} ms</span>
            </div>
            <div className="relative h-3 bg-ink">
              {(byTrack.get(person.trackId) ?? []).map((segment, index) => (
                <span
                  key={`${segment.startMs}:${index}`}
                  title={`${segment.channelCode} ${segment.startMs}-${segment.endMs}`}
                  className="absolute top-0 h-3 bg-scp-safe/80"
                  style={{
                    left: `${(segment.startMs / span) * 100}%`,
                    width: `${Math.max(0.4, ((segment.endMs - segment.startMs) / span) * 100)}%`,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
