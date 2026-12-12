/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useT } from '@/i18n'
import { useControlSource, makeControlQueryFn } from '@/hooks/useControl'
import { isReplayId, parseReplayList, parseReplayRooms, type ReplayRoom } from '@/api/replayLayout'

function errorStatus(error: unknown): number {
  if (error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number') {
    return (error as { status: number }).status
  }
  return 0
}

const ZONE_COLOR: Record<string, string> = {
  LightContainment: '#3d7ea6',
  HeavyContainment: '#a65b3d',
  Entrance: '#7a8a3d',
  Surface: '#8a8a8a',
}

export default function ReplayLayoutPanel() {
  const t = useT()
  const { control, tokenConfigured } = useControlSource()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: ['replays', 'list'],
    enabled: !!control,
    queryFn: async (opts) => {
      const raw = await makeControlQueryFn<unknown>(control!, '/control/danger/replays/list', { limit: 30 })(opts)
      const parsed = parseReplayList(raw)
      if (!parsed) throw new Error('replay list shape')
      return parsed
    },
  })

  const chosen = selectedId
    ?? listQuery.data?.items.find((item) => item.finalized)?.id
    ?? null

  const mapQuery = useQuery({
    queryKey: ['replays', 'map', chosen],
    enabled: !!control && !!chosen && isReplayId(chosen),
    queryFn: async (opts) => {
      const raw = await makeControlQueryFn<unknown>(control!, '/control/danger/replays/map', { id: chosen })(opts)
      const rooms = parseReplayRooms(raw)
      if (!rooms) throw new Error('replay map rooms shape')
      return rooms
    },
  })

  if (!tokenConfigured || !control) {
    return <p className="font-mono text-[11px] text-ink-mute">// {t('replay.needKey')}</p>
  }
  if (listQuery.isError && errorStatus(listQuery.error) === 404) {
    return <p className="border border-dashed border-ink-border px-4 py-10 text-center font-mono text-[12px] text-ink-mute">// {t('replay.missing')}</p>
  }
  if (listQuery.isError) {
    return <p className="font-mono text-[11px] text-scp-err">{listQuery.error instanceof Error ? listQuery.error.message : String(listQuery.error)}</p>
  }
  if (!listQuery.data) {
    return <div className="flex items-center gap-2 font-mono text-[11px] text-ink-mute"><Loader2 size={12} className="animate-spin" /> {t('common.loading')}</div>
  }

  const fallback = (mapQuery.data ?? []).some((room) => room.gridFallback)

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      <ul className="max-h-[560px] space-y-1 overflow-auto border border-ink-border bg-ink-deep p-2 lg:col-span-4">
        {listQuery.data.items.length === 0 && (
          <li className="px-2 py-6 text-center font-mono text-[11px] text-ink-mute">// {t('replay.empty')}</li>
        )}
        {listQuery.data.items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={!item.finalized}
              onClick={() => setSelectedId(item.id)}
              className={`w-full border px-2 py-2 text-left font-mono text-[10px] disabled:opacity-40 ${chosen === item.id ? 'border-inverse bg-ink' : 'border-transparent hover:border-ink-border'}`}
            >
              <div className="truncate text-foreground">{item.id}</div>
              <div className="mt-1 text-ink-mute">{item.finalized ? t('replay.finalized') : t('replay.pending')}</div>
            </button>
          </li>
        ))}
      </ul>
      <section className="min-h-[360px] border border-ink-border bg-ink-deep p-3 lg:col-span-8">
        {mapQuery.isError && errorStatus(mapQuery.error) === 404 && (
          <p className="font-mono text-[11px] text-ink-mute">// {t('replay.missing')}</p>
        )}
        {mapQuery.isError && errorStatus(mapQuery.error) !== 404 && (
          <p className="font-mono text-[11px] text-scp-err">{mapQuery.error instanceof Error ? mapQuery.error.message : String(mapQuery.error)}</p>
        )}
        {mapQuery.isFetching && !mapQuery.data && (
          <div className="flex items-center gap-2 font-mono text-[11px] text-ink-mute"><Loader2 size={12} className="animate-spin" /> {t('common.loading')}</div>
        )}
        {mapQuery.data && (
          <>
            {fallback && <p className="mb-2 font-mono text-[10px] text-scp-warn">// {t('replay.fallback')}</p>}
            <RoomGrid rooms={mapQuery.data} />
          </>
        )}
      </section>
    </div>
  )
}

function RoomGrid({ rooms }: { rooms: ReplayRoom[] }) {
  const placed = rooms.filter((room): room is ReplayRoom & { gx: number; gz: number } => room.gx !== null && room.gz !== null)
  if (placed.length === 0) {
    return <p className="font-mono text-[11px] text-ink-mute">// 0</p>
  }
  const minX = Math.min(...placed.map((room) => room.gx))
  const maxX = Math.max(...placed.map((room) => room.gx))
  const minZ = Math.min(...placed.map((room) => room.gz))
  const maxZ = Math.max(...placed.map((room) => room.gz))
  const cell = 36
  const width = (maxX - minX + 1) * cell
  const height = (maxZ - minZ + 1) * cell
  return (
    <div className="overflow-auto">
      <div className="relative" style={{ width, height }}>
        {placed.map((room, index) => (
          <div
            key={`${room.name}:${room.gx}:${room.gz}:${index}`}
            title={`${room.name} (${room.gx},${room.gz})`}
            className="absolute overflow-hidden border border-ink px-0.5 font-mono text-[8px] leading-tight text-foreground"
            style={{
              left: (room.gx - minX) * cell,
              top: (maxZ - room.gz) * cell,
              width: cell - 2,
              height: cell - 2,
              background: ZONE_COLOR[room.zone] ?? '#555',
            }}
          >
            {room.name}
          </div>
        ))}
      </div>
    </div>
  )
}
