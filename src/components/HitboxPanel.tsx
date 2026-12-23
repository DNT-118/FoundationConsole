/* Foundation Console — Copyright 2026 DNT_OF / DNTOF · SPDX-License-Identifier: Apache-2.0 */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Crosshair, Loader2 } from 'lucide-react'
import { useT } from '@/i18n'
import type { TKey } from '@/i18n/dict'
import { dataSourceFor } from '@/api/registry'
import { useServersStore } from '@/store/serversStore'
import {
  FINE_ZONES,
  buildHitboxStatsPath,
  hitboxStatsView,
  parseHitboxStats,
  type CoarseZone,
  type FineZone,
  type HitboxBlock,
  type HitboxStats,
  type HitboxZoneStat,
} from '@/api/hitbox'
import { describeApiError } from '@/utils/apiErrorText'

function errorStatus(error: unknown): number {
  if (error && typeof error === 'object' && 'status' in error && typeof (error as { status: unknown }).status === 'number') {
    return (error as { status: number }).status
  }
  return 0
}

const ZONE_LABEL: Record<FineZone | CoarseZone | 'unknown', TKey> = {
  head: 'hitbox.zone.head',
  chest: 'hitbox.zone.chest',
  stomach: 'hitbox.zone.stomach',
  left_upper_arm: 'hitbox.zone.leftUpperArm',
  left_forearm: 'hitbox.zone.leftForearm',
  right_upper_arm: 'hitbox.zone.rightUpperArm',
  right_forearm: 'hitbox.zone.rightForearm',
  left_thigh: 'hitbox.zone.leftThigh',
  left_calf: 'hitbox.zone.leftCalf',
  right_thigh: 'hitbox.zone.rightThigh',
  right_calf: 'hitbox.zone.rightCalf',
  body: 'hitbox.zone.body',
  limb: 'hitbox.zone.limb',
  unknown: 'hitbox.zone.unknown',
}

type FigurePart = {
  zone: FineZone
  kind: 'ellipse' | 'rect'
  x: number
  y: number
  w: number
  h: number
}

/** 正面剪影：x/y 为椭圆中心或矩形左上角。 */
const FIGURE: FigurePart[] = [
  { zone: 'head', kind: 'ellipse', x: 100, y: 34, w: 52, h: 56 },
  { zone: 'chest', kind: 'rect', x: 72, y: 68, w: 56, h: 62 },
  { zone: 'stomach', kind: 'rect', x: 76, y: 132, w: 48, h: 46 },
  { zone: 'left_upper_arm', kind: 'rect', x: 30, y: 72, w: 36, h: 58 },
  { zone: 'right_upper_arm', kind: 'rect', x: 134, y: 72, w: 36, h: 58 },
  { zone: 'left_forearm', kind: 'rect', x: 24, y: 134, w: 32, h: 54 },
  { zone: 'right_forearm', kind: 'rect', x: 144, y: 134, w: 32, h: 54 },
  { zone: 'left_thigh', kind: 'rect', x: 70, y: 182, w: 28, h: 78 },
  { zone: 'right_thigh', kind: 'rect', x: 102, y: 182, w: 28, h: 78 },
  { zone: 'left_calf', kind: 'rect', x: 68, y: 264, w: 26, h: 72 },
  { zone: 'right_calf', kind: 'rect', x: 106, y: 264, w: 26, h: 72 },
]

function heat(percent: number): string {
  const t = Math.max(0, Math.min(100, percent)) / 100
  return `rgba(214, 72, 72, ${(0.12 + t * 0.88).toFixed(3)})`
}

function zoneStat(block: HitboxBlock, zone: FineZone): HitboxZoneStat {
  return block.fine[zone]
}

export default function HitboxPanel() {
  const t = useT()
  const servers = useServersStore((s) => s.servers)
  const activeId = useServersStore((s) => s.activeId)
  const server = servers.find((s) => s.id === activeId) ?? null
  const [focus, setFocus] = useState<FineZone | null>(null)
  const [side, setSide] = useState<'dealt' | 'taken'>('dealt')
  const [playerId, setPlayerId] = useState<number | null>(null)
  const [userId, setUserId] = useState('')
  const [appliedUserId, setAppliedUserId] = useState('')

  const query = useQuery({
    queryKey: ['hitbox', server?.id, playerId, appliedUserId],
    enabled: !!server,
    refetchInterval: 8000,
    queryFn: async ({ signal }) => {
      const ds = dataSourceFor(server!)
      if (!ds.fetchReadOnly) throw new Error('read-only path unavailable')
      try {
        const raw = await ds.fetchReadOnly(buildHitboxStatsPath({
          playerId: playerId ?? undefined,
          userId: appliedUserId || undefined,
          recent: true,
        }), { signal })
        const parsed = parseHitboxStats(raw)
        if (!parsed) throw new Error('hitbox stats shape')
        return parsed
      } catch (error) {
        // 2.6.4 及更早：没有该路由时 404。2.6.5 未装 HitINF 时 503 module_not_loaded。
        if (errorStatus(error) === 404) return null
        throw error
      }
    },
  })

  const stats = query.data
  const view = query.isSuccess ? hitboxStatsView(stats ?? null) : null
  const selected = stats?.players.find((p) => p.playerId === playerId) ?? null
  const block: HitboxBlock | null = selected
    ? selected[side]
    : stats?.summary ?? null

  const maxFine = useMemo(() => {
    if (!block) return 1
    return Math.max(1, ...FINE_ZONES.map((zone) => zoneStat(block, zone).hits))
  }, [block])

  if (!server) {
    return <p className="border border-dashed border-ink-border px-4 py-10 text-center font-mono text-[12px] text-ink-mute">// {t('dash.noServer')}</p>
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Crosshair size={14} className="text-scp-err" />
        <span className="font-mono text-[11px] uppercase tracking-wider text-ink-mute">{t('hitbox.title')}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => { setPlayerId(null); setAppliedUserId(''); setUserId('') }}
            className={`border px-2 py-1 font-mono text-[9px] uppercase tracking-wider ${playerId === null && !appliedUserId ? 'border-inverse bg-inverse text-ink' : 'border-ink-border text-ink-mute'}`}
          >
            {t('hitbox.allPlayers')}
          </button>
          {(['dealt', 'taken'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSide(key)}
              className={`border px-2 py-1 font-mono text-[9px] uppercase tracking-wider ${side === key ? 'border-inverse bg-inverse text-ink' : 'border-ink-border text-ink-mute'}`}
            >
              {t(key === 'dealt' ? 'hitbox.dealt' : 'hitbox.taken')}
            </button>
          ))}
        </div>
      </div>

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          setPlayerId(null)
          setAppliedUserId(userId.trim())
        }}
      >
        <input
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
          placeholder={t('hitbox.filterUser')}
          className="min-w-0 flex-1 border border-ink-border bg-ink px-2 py-1 font-mono text-[11px] text-foreground placeholder:text-ink-mute focus:outline-none focus:border-inverse"
        />
        <button type="submit" className="border border-ink-border px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-ink-mute hover:border-inverse hover:text-foreground">
          {t('hitbox.applyFilter')}
        </button>
      </form>

      {query.isFetching && !stats && (
        <div className="flex items-center gap-2 font-mono text-[11px] text-ink-mute">
          <Loader2 size={12} className="animate-spin" /> {t('hitbox.loading')}
        </div>
      )}
      {query.isError && (
        <p className="border border-scp-err/40 bg-scp-err/10 px-3 py-2 font-mono text-[11px] text-scp-err">
          {describeApiError(query.error, t)}
        </p>
      )}
      {view === 'missing' && (
        <p className="border border-dashed border-ink-border px-4 py-10 text-center font-mono text-[12px] text-ink-mute">// {t('hitbox.missing')}</p>
      )}
      {view === 'disabled' && stats && (
        <p className="border border-dashed border-ink-border px-4 py-10 text-center font-mono text-[12px] text-ink-mute">// {t('hitbox.disabled')}</p>
      )}
      {stats && (view === 'empty' || view === 'ready') && block && (
        <HitboxBody
          stats={stats}
          block={block}
          side={side}
          focus={focus}
          maxFine={maxFine}
          onFocus={setFocus}
          onPickPlayer={(id) => { setAppliedUserId(''); setUserId(''); setPlayerId(id) }}
          t={t}
        />
      )}
    </div>
  )
}

function HitboxBody({
  stats, block, side, focus, maxFine, onFocus, onPickPlayer, t,
}: {
  stats: HitboxStats
  block: HitboxBlock
  side: 'dealt' | 'taken'
  focus: FineZone | null
  maxFine: number
  onFocus: (zone: FineZone | null) => void
  onPickPlayer: (playerId: number) => void
  t: (key: TKey) => string
}) {
  const unknown = block.fine.unknown
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
      <section className="border border-ink-border bg-ink-deep p-3 lg:col-span-5">
        <div className="mb-2 flex items-baseline justify-between gap-2 font-mono text-[10px] text-ink-mute">
          <span>{t('hitbox.fine')}</span>
          <span>{stats.summary.totalHits} {t('hitbox.hits')} · {stats.summary.headshotRate.toFixed(1)}% HS</span>
        </div>
        {stats.summary.totalHits === 0 && (
          <p className="mb-2 font-mono text-[10px] text-ink-mute">// {t('hitbox.empty')}</p>
        )}
        <svg viewBox="0 0 200 350" className="mx-auto h-auto w-full max-w-[280px]" role="img" aria-label={t('hitbox.title')}>
          {FIGURE.map((part) => {
            const stat = zoneStat(block, part.zone)
            const active = focus === part.zone
            const fill = heat(maxFine > 0 ? (stat.hits / maxFine) * 100 : 0)
            const common = {
              fill,
              stroke: active ? 'currentColor' : 'rgba(180,180,180,0.45)',
              strokeWidth: active ? 2 : 1,
              className: 'cursor-pointer text-foreground',
              onClick: () => onFocus(active ? null : part.zone),
            }
            return part.kind === 'ellipse' ? (
              <ellipse key={part.zone} cx={part.x} cy={part.y} rx={part.w / 2} ry={part.h / 2} {...common} />
            ) : (
              <rect key={part.zone} x={part.x} y={part.y} width={part.w} height={part.h} {...common} />
            )
          })}
        </svg>
        <p className="mt-2 text-center font-mono text-[10px] text-ink-mute">
          {focus ? `${t(ZONE_LABEL[focus])} · ${zoneStat(block, focus).hits} (${zoneStat(block, focus).hitPercent.toFixed(1)}%)` : t('hitbox.pickZone')}
        </p>
        {unknown && unknown.hits > 0 && (
          <p className="mt-1 text-center font-mono text-[10px] text-ink-mute">
            {t('hitbox.zone.unknown')} {unknown.hits} ({unknown.hitPercent.toFixed(1)}%)
          </p>
        )}
        <p className="mt-1 text-center font-mono text-[9px] uppercase tracking-wider text-ink-mute">
          {t('hitbox.granularity')}: {block.granularity} · {t('hitbox.fineCapture')}: {stats.fineCapture}
        </p>
      </section>

      <div className="space-y-3 lg:col-span-7">
        <section className="border border-ink-border bg-ink-deep p-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-mute">{t('hitbox.coarse')}</span>
          <div className="mt-2 space-y-1.5">
            {(['head', 'body', 'limb'] as const).map((zone) => {
              const stat = block.coarse[zone]
              return (
                <div key={zone} className="grid grid-cols-[88px_1fr_auto] items-center gap-2 font-mono text-[10px]">
                  <span className="text-ink-mute">{t(ZONE_LABEL[zone])}</span>
                  <span className="h-1.5 bg-ink">
                    <span className="block h-1.5 bg-scp-err" style={{ width: `${Math.min(100, stat.hitPercent)}%` }} />
                  </span>
                  <span className="text-foreground">{stat.hits} · {stat.hitPercent.toFixed(1)}%{stat.damage !== undefined ? ` · ${stat.damage}` : ''}</span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="border border-ink-border bg-ink-deep p-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-mute">{t('hitbox.weapons')}</span>
          {stats.weapons.length === 0 ? (
            <p className="mt-2 font-mono text-[10px] text-ink-mute">// {t('hitbox.empty')}</p>
          ) : (
            <div className="mt-2 overflow-auto">
              <table className="w-full font-mono text-[10px]">
                <thead className="text-left text-ink-mute">
                  <tr>
                    <th className="py-1 pr-2 font-normal">{t('hitbox.weapon')}</th>
                    <th className="py-1 pr-2 font-normal">{t('hitbox.hits')}</th>
                    <th className="py-1 pr-2 font-normal">{t('hitbox.damage')}</th>
                    <th className="py-1 font-normal">HS</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.weapons.map((weapon) => (
                    <tr key={weapon.weapon} className="border-t border-ink-border/60 text-foreground">
                      <td className="py-1 pr-2">{weapon.weapon}</td>
                      <td className="py-1 pr-2">{weapon.hits}</td>
                      <td className="py-1 pr-2">{weapon.damage}</td>
                      <td className="py-1">{weapon.headshots} · {weapon.headshotRate.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="border border-ink-border bg-ink-deep p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-mute">{t('hitbox.players')}</span>
            <span className="font-mono text-[9px] text-ink-mute">{t(side === 'dealt' ? 'hitbox.dealt' : 'hitbox.taken')}</span>
          </div>
          {stats.playersTruncated && (
            <p className="mt-1 font-mono text-[9px] text-scp-warn">{t('hitbox.truncated')}</p>
          )}
          {stats.players.length === 0 ? (
            <p className="mt-2 font-mono text-[10px] text-ink-mute">// {t('hitbox.empty')}</p>
          ) : (
            <ul className="mt-2 max-h-48 space-y-1 overflow-auto">
              {stats.players.map((player) => {
                const row = player[side]
                return (
                  <li key={`${player.playerId}:${player.userId}`}>
                    <button
                      type="button"
                      onClick={() => onPickPlayer(player.playerId)}
                      className="flex w-full items-center gap-2 border border-transparent px-1 py-1 text-left font-mono text-[10px] hover:border-ink-border"
                    >
                      <span className="min-w-0 flex-1 truncate text-foreground">{player.nickname || player.userId || `#${player.playerId}`}</span>
                      <span className="shrink-0 text-ink-mute">{row.totalHits} · {row.headshotRate.toFixed(1)}%</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {stats.recent && stats.recent.length > 0 && (
          <section className="border border-ink-border bg-ink-deep p-3">
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-mute">{t('hitbox.recent')}</span>
            <ul className="mt-2 max-h-36 space-y-1 overflow-auto font-mono text-[10px] text-ink-mute">
              {stats.recent.map((hit, index) => (
                <li key={`${hit.timeUtc}:${index}`} className="truncate">
                  {hit.weapon} · {hit.coarse}{hit.fine ? `/${hit.fine}` : ''} · {hit.damage} · #{hit.attackerPlayerId}→#{hit.victimPlayerId}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
