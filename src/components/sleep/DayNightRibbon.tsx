import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Footprints } from 'lucide-react'
import type { SleepAnalyticsReport, SleepEvent } from '../../types/wellness'
import type { CanonicalSleepCycle } from '../../domain/analytics'
import { formatTime24h, truncateToMinute } from '../../domain/dateUtils'
import {
  type ContinuousFlowSummary,
  formatSleepDuration,
} from '../../domain/sleepAnalytics'
import type { TimelineBlockSelection } from './SleepBlockSheet'

export type FlowWindowHours = 24 | 48

interface DayNightRibbonProps {
  allSortedEvents: SleepEvent[]
  flow: ContinuousFlowSummary
  analytics: SleepAnalyticsReport
  cycles?: CanonicalSleepCycle[]
  windowHours: FlowWindowHours
  onChangeWindowHours: (hours: FlowWindowHours) => void
  shiftHours: number
  onChangeShiftHours: (shift: number) => void
  nowMs: number
  onSelectBlock: (block: TimelineBlockSelection) => void
  onSelectPointEvent: (ev: SleepEvent) => void
  onOpenAnalysis?: () => void
  onLoadSampleSleep?: () => Promise<void>
  dayStateSlot?: ReactNode
}

function formatAxisTick24h(ts: number): { label: string; isMidnight: boolean } {
  const dt = new Date(ts)
  const h = dt.getHours()
  if (h === 0) {
    return {
      label: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      isMidnight: true,
    }
  }
  return { label: `${String(h).padStart(2, '0')}:00`, isMidnight: false }
}

function formatBlockRange24h(startTs: number, endTs: number, isLive?: boolean): string {
  const start = formatTime24h(startTs)
  const end = isLive ? 'Now' : formatTime24h(endTs)
  return `${start}–${end}`
}

export function timestampToInvertedPct(
  ts: number,
  windowStartTs: number,
  windowEndTs: number,
): number {
  const spanMs = Math.max(1, windowEndTs - windowStartTs)
  return Math.max(0, Math.min(100, ((windowEndTs - ts) / spanMs) * 100))
}

export interface PositionedTrackItem {
  key: string
  domId: string
  kind: 'sleep' | 'nap' | 'walking' | 'night_waking'
  startTs: number
  endTs: number
  top: number
  height: number
  minHeight: number
  durationMin: number
  carried?: boolean
  walkedMin?: number
  isLive?: boolean
  selection: TimelineBlockSelection
}

export function resolveNonOverlappingBlocks(
  items: PositionedTrackItem[],
  trackHeightPx: number,
): PositionedTrackItem[] {
  const sorted = [...items].sort(
    (a, b) => a.top - b.top || b.endTs - a.endTs || b.startTs - a.startTs,
  )
  const GAP = 4

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i]
    curr.height = Math.max(curr.minHeight, curr.height)
    curr.top = Math.max(0, Math.min(curr.top, trackHeightPx - curr.height))

    if (i > 0) {
      const prev = sorted[i - 1]
      const prevBottom = prev.top + prev.height
      if (curr.top < prevBottom + GAP) {
        const overlap = prevBottom + GAP - curr.top
        const prevSpare = prev.height - prev.minHeight
        if (prevSpare > 0) {
          const trim = Math.min(overlap, prevSpare)
          prev.height -= trim
        }
        const updatedPrevBottom = prev.top + prev.height
        if (curr.top < updatedPrevBottom + GAP) {
          const origBottom = curr.top + curr.height
          curr.top = updatedPrevBottom + GAP
          const shrunkHeight = origBottom - curr.top
          curr.height = Math.max(curr.minHeight, shrunkHeight)
          if (curr.top + curr.height > trackHeightPx) {
            curr.top = Math.max(0, trackHeightPx - curr.height)
          }
        }
      }
    }
  }

  return sorted
}

export function DayNightRibbon({
  allSortedEvents,
  flow,
  analytics,
  cycles,
  windowHours,
  onChangeWindowHours,
  shiftHours,
  onChangeShiftHours,
  nowMs,
  onSelectBlock,
  onSelectPointEvent,
  onOpenAnalysis,
  onLoadSampleSleep,
  dayStateSlot,
}: DayNightRibbonProps) {
  const normNowMs = truncateToMinute(nowMs)
  const windowEndTs = normNowMs + shiftHours * 3_600_000
  const windowStartTs = windowEndTs - windowHours * 3_600_000

  const trackHeightPx = windowHours === 24 ? 520 : 840

  const toPct = (ts: number) => timestampToInvertedPct(ts, windowStartTs, windowEndTs)

  const toPx = (ts: number) => (toPct(ts) / 100) * trackHeightPx

  const nightBands: { top: number; height: number; key: string }[] = []
  const scanStart = new Date(windowStartTs)
  scanStart.setHours(0, 0, 0, 0)
  scanStart.setDate(scanStart.getDate() - 1)
  for (let d = 0; d < 5; d++) {
    const evening = new Date(scanStart)
    evening.setDate(scanStart.getDate() + d)
    evening.setHours(19, 0, 0, 0)
    const nextMorning = new Date(evening.getTime() + 12 * 3_600_000)
    const ovStart = Math.max(evening.getTime(), windowStartTs)
    const ovEnd = Math.min(nextMorning.getTime(), windowEndTs)
    if (ovEnd > ovStart) {
      const t = toPct(ovEnd)
      const b = toPct(ovStart)
      nightBands.push({ top: t, height: b - t, key: `nb_${d}` })
    }
  }

  const stepHours = windowHours === 24 ? 3 : 4
  const ticks: { ts: number; label: string; isMidnight: boolean; topPx: number }[] = []
  const firstTick = new Date(windowStartTs)
  firstTick.setMinutes(0, 0, 0)
  const rem = firstTick.getHours() % stepHours
  if (rem !== 0) {
    firstTick.setHours(firstTick.getHours() + (stepHours - rem))
  } else if (firstTick.getTime() < windowStartTs) {
    firstTick.setHours(firstTick.getHours() + stepHours)
  }
  for (let t = firstTick.getTime(); t <= windowEndTs; t += stepHours * 3_600_000) {
    const { label, isMidnight } = formatAxisTick24h(t)
    ticks.push({ ts: t, label, isMidnight, topPx: toPx(t) })
  }

  const sliceStartTs = windowEndTs - 24 * 3_600_000
  let sliceTotalSleepMin = 0
  let sliceNapMin = 0
  for (const seg of flow.segments) {
    const ovS = Math.max(seg.startTs, sliceStartTs)
    const ovE = Math.min(seg.endTs, windowEndTs)
    if (ovE > ovS) {
      const m = Math.round((truncateToMinute(ovE) - truncateToMinute(ovS)) / 60_000)
      sliceTotalSleepMin += m
      if (seg.isNap) sliceNapMin += m
    }
  }
  const sliceNightMin = Math.max(0, sliceTotalSleepMin - sliceNapMin)
  const sliceWakings = allSortedEvents.filter(
    (e) => e.type === 'woke_up' && e.timestamp >= sliceStartTs && e.timestamp <= windowEndTs,
  ).length

  const recent7 = analytics.nightMetrics.filter((m) => m.totalSleepMin > 0).slice(-7)
  const avg7dTotalMin =
    recent7.length > 0
      ? Math.round(
          recent7.reduce((acc, m) => acc + m.totalSleepMin + m.totalNapMin, 0) / recent7.length,
        )
      : null

  const scoredCycles = (cycles ?? []).filter(
    (c) => c.isCompleteNight && c.nightScore !== null && c.nightScoreTier !== null,
  )
  const windowScoreCycle =
    scoredCycles
      .slice()
      .reverse()
      .find((c) => {
        const anchorTs = c.nextMorningWakeTs ?? c.firstAsleepTs
        return anchorTs !== null && anchorTs >= sliceStartTs && anchorTs <= windowEndTs
      }) ??
    (shiftHours === 0 ? scoredCycles[scoredCycles.length - 1] ?? null : null)

  const visibleSegments = flow.segments.filter(
    (seg) => seg.endTs > windowStartTs && seg.startTs < windowEndTs,
  )
  const visibleWalks = flow.walkingSegments.filter(
    (walk) => walk.endTs > windowStartTs && walk.startTs < windowEndTs,
  )
  const visibleWakeBands = flow.wakeBands.filter(
    (ww) => ww.endTs > windowStartTs && ww.startTs < windowEndTs,
  )
  const visibleNightWakings = flow.nightWakingBands.filter(
    (nw) => nw.endTs > windowStartTs && nw.startTs < windowEndTs,
  )

  const walkInsideWakingIds = new Set<string>()
  const wakingWalkedMinutes = new Map<string, number>()

  for (const nw of visibleNightWakings) {
    let nestedWalkMin = 0
    for (const walk of visibleWalks) {
      if (walk.startTs >= nw.startTs - 120_000 && walk.endTs <= nw.endTs + 120_000) {
        walkInsideWakingIds.add(walk.startEventId)
        nestedWalkMin += walk.durationMin
      }
    }
    if (nestedWalkMin > 0) {
      wakingWalkedMinutes.set(nw.startEventId, nestedWalkMin)
    }
  }

  const standaloneWalks = visibleWalks.filter((w) => !walkInsideWakingIds.has(w.startEventId))

  const rawTrackItems: PositionedTrackItem[] = [
    ...visibleSegments.map((seg, idx): PositionedTrackItem => {
      const top = toPx(seg.endTs)
      const bot = toPx(seg.startTs)
      const kind = seg.isNap ? 'nap' : 'sleep'
      return {
        key: `seg_${idx}_${seg.startEventId}`,
        domId: `vtl-seg-${seg.startEventId}`,
        kind,
        startTs: seg.startTs,
        endTs: seg.endTs,
        top,
        height: bot - top,
        minHeight: 44,
        durationMin: seg.durationMin,
        carried: seg.carried,
        isLive: seg.isLive,
        selection: {
          kind,
          startEventId: seg.startEventId,
          endEventId: seg.endEventId,
          startTs: seg.startTs,
          endTs: seg.endTs,
          carried: seg.carried,
          isLive: seg.isLive,
        },
      }
    }),
    ...standaloneWalks.map((walk, idx): PositionedTrackItem => {
      const top = toPx(walk.endTs)
      const bot = toPx(walk.startTs)
      return {
        key: `walk_${idx}_${walk.startEventId}`,
        domId: `vtl-walk-${walk.startEventId}`,
        kind: 'walking',
        startTs: walk.startTs,
        endTs: walk.endTs,
        top,
        height: bot - top,
        minHeight: 44,
        durationMin: walk.durationMin,
        isLive: walk.isLive,
        selection: {
          kind: 'walking',
          startEventId: walk.startEventId,
          endEventId: walk.endEventId,
          startTs: walk.startTs,
          endTs: walk.endTs,
          isLive: walk.isLive,
        },
      }
    }),
    ...visibleNightWakings.map((nw, idx): PositionedTrackItem => {
      const top = toPx(nw.endTs)
      const bot = toPx(nw.startTs)
      return {
        key: `nw_${idx}_${nw.startEventId}`,
        domId: `vtl-nw-${nw.startEventId}`,
        kind: 'night_waking',
        startTs: nw.startTs,
        endTs: nw.endTs,
        top,
        height: bot - top,
        minHeight: 44,
        durationMin: nw.durationMin,
        walkedMin: wakingWalkedMinutes.get(nw.startEventId),
        isLive: nw.isLive,
        selection: {
          kind: 'night_waking',
          startEventId: nw.startEventId,
          endEventId: nw.endEventId,
          startTs: nw.startTs,
          endTs: nw.endTs,
          isLive: nw.isLive,
        },
      }
    }),
  ]

  const resolvedBlocks = resolveNonOverlappingBlocks(rawTrackItems, trackHeightPx)

  const wakingCoveredIds = new Set(visibleNightWakings.map((nw) => nw.startEventId))
  const rawPointEvents = allSortedEvents
    .filter(
      (e) =>
        e.timestamp >= windowStartTs &&
        e.timestamp <= windowEndTs &&
        (e.type === 'went_to_room' || (e.type === 'woke_up' && !wakingCoveredIds.has(e.id))),
    )
    .map((ev) => ({ ev, topPx: Math.max(24, Math.min(trackHeightPx - 24, toPx(ev.timestamp))) }))
    .filter(({ topPx }) => {
      const collides = resolvedBlocks.some(
        (b) => topPx + 24 > b.top && topPx - 24 < b.top + b.height,
      )
      return !collides
    })
    .sort((a, b) => a.topPx - b.topPx)

  const pointEvents: typeof rawPointEvents = []
  for (const pt of rawPointEvents) {
    if (!pointEvents.some((prev) => Math.abs(prev.topPx - pt.topPx) < 48)) {
      pointEvents.push(pt)
    }
  }

  const hasAnyVisible =
    resolvedBlocks.length > 0 || visibleWakeBands.length > 0 || pointEvents.length > 0

  const endDateLabel =
    shiftHours === 0
      ? 'Now'
      : new Date(windowEndTs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

  return (
    <>
      <section className="sleep-stats-band" aria-label="24-hour sleep totals">
        <div className="metric-rail no-top-rule no-bottom-rule">
          <div className="metric-cell">
            <span className="metric-val">
              {sliceTotalSleepMin > 0 ? formatSleepDuration(sliceTotalSleepMin) : '—'}
            </span>
            <span className="metric-lbl">Total 24h</span>
          </div>
          <div className="metric-cell">
            <span className="metric-val">
              {sliceNightMin > 0 ? formatSleepDuration(sliceNightMin) : '—'}
            </span>
            <span className="metric-lbl">Night</span>
          </div>
          <div className="metric-cell">
            <span className="metric-val">
              {sliceNapMin > 0 ? formatSleepDuration(sliceNapMin) : '0m'}
            </span>
            <span className="metric-lbl">Naps</span>
          </div>
          <div className="metric-cell">
            <span className="metric-val">{sliceWakings}</span>
            <span className="metric-lbl">Wakings</span>
          </div>
        </div>
      </section>

      {dayStateSlot}

      <section className="band" aria-label="Continuous sleep timeline">
        <div className="sleep-toolbar">
          <div className="sleep-window-meta">
            <span className="section-kicker">
              {windowHours}h to {endDateLabel}
              {shiftHours === 0 && avg7dTotalMin !== null
                ? ` · avg ${formatSleepDuration(avg7dTotalMin)}`
                : ''}
            </span>
            {windowScoreCycle && onOpenAnalysis && (
              <button
                type="button"
                className={`divider-score-pill tier-${windowScoreCycle.nightScoreTier}`}
                onClick={onOpenAnalysis}
                aria-label={`Night Score ${windowScoreCycle.nightScore} out of 100`}
              >
                Night {windowScoreCycle.nightScore}
              </button>
            )}
            {shiftHours < 0 && (
              <button
                type="button"
                className="inline-reset-chip"
                onClick={() => onChangeShiftHours(0)}
              >
                Now
              </button>
            )}
          </div>

          <div className="sleep-nav-cluster">
            <button
              type="button"
              className="step-square-btn"
              onClick={() => onChangeShiftHours(shiftHours - 24)}
              aria-label="Earlier 24 hours"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="step-square-btn"
              disabled={shiftHours >= 0}
              onClick={() => onChangeShiftHours(Math.min(0, shiftHours + 24))}
              aria-label="Later 24 hours"
            >
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              className="step-square-btn tnum"
              style={{ fontSize: '0.8rem', fontWeight: 600 }}
              onClick={() => onChangeWindowHours(windowHours === 24 ? 48 : 24)}
              aria-label={`Switch to ${windowHours === 24 ? 48 : 24} hour span`}
            >
              {windowHours}h
            </button>
          </div>
        </div>

        {!hasAnyVisible ? (
          <div className="sleep-vtimeline-empty-box">
            <span>No sleep events in this {windowHours}h window.</span>
            {allSortedEvents.length === 0 && onLoadSampleSleep && (
              <button
                id="load-sample-sleep-btn"
                type="button"
                className="secondary-btn"
                onClick={onLoadSampleSleep}
              >
                Load 14 Sample Days
              </button>
            )}
          </div>
        ) : (
          <>
            {shiftHours === 0 && (
              <div className="sleep-vtimeline-now-header" aria-hidden="true">
                <span className="sleep-vtimeline-now-pill mono-num">
                  Now · {formatTime24h(normNowMs)}
                </span>
              </div>
            )}

            <div className={`sleep-vtimeline ${shiftHours === 0 ? 'has-now' : ''}`}>
              <div className="sleep-vtimeline-axis" style={{ height: trackHeightPx }} aria-hidden="true">
                {ticks.map((t) => (
                  <span
                    key={t.ts}
                    className={`sleep-vtimeline-tick mono-num ${t.isMidnight ? 'is-midnight' : ''}`}
                    style={{ top: `${t.topPx}px` }}
                  >
                    {t.label}
                  </span>
                ))}
              </div>

              <div className="sleep-vtimeline-track" style={{ height: trackHeightPx }}>
                {shiftHours === 0 && (
                  <div className="sleep-vtimeline-now-line" aria-hidden="true" />
                )}

                {nightBands.map((b) => (
                  <div
                    key={b.key}
                    className="sleep-vtimeline-night-bg"
                    style={{ top: `${b.top}%`, height: `${b.height}%` }}
                  />
                ))}

                {ticks.map((t) => (
                  <div
                    key={`grid_${t.ts}`}
                    className={`sleep-vtimeline-gridline ${t.isMidnight ? 'is-midnight' : ''}`}
                    style={{ top: `${t.topPx}px` }}
                  />
                ))}

                {visibleWakeBands.map((ww, idx) => {
                  let visTop = toPx(ww.endTs)
                  let visBot = toPx(ww.startTs)
                  for (const b of resolvedBlocks) {
                    const bBot = b.top + b.height
                    if (b.top <= visTop && bBot > visTop) {
                      visTop = Math.max(visTop, bBot + 2)
                    } else if (b.top > visTop && b.top < visBot) {
                      visBot = Math.min(visBot, b.top - 2)
                    }
                  }
                  const heightPx = visBot - visTop
                  if (heightPx < 22) return null
                  return (
                    <div
                      key={`ww_${idx}`}
                      className="sleep-vtimeline-ww"
                      style={{ top: `${visTop}px`, height: `${heightPx}px` }}
                    >
                      <div className="sleep-vtimeline-ww-row">
                        <span className="sleep-vtimeline-ww-left">
                          <span className="sleep-vtimeline-ww-title">
                            {ww.isPreBed ? 'Pre-bed' : 'Awake'}
                          </span>
                          <span className="sleep-vtimeline-ww-time mono-num">
                            {formatBlockRange24h(ww.startTs, ww.endTs, ww.isLive)}
                          </span>
                        </span>
                        {!ww.isLive && (
                          <span className="sleep-vtimeline-ww-dur tnum">
                            {formatSleepDuration(ww.durationMin)}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}

                {resolvedBlocks.map((item) => {
                  const rangeText = formatBlockRange24h(item.startTs, item.endTs, item.isLive)

                  if (item.kind === 'night_waking') {
                    return (
                      <button
                        key={item.key}
                        id={item.domId}
                        type="button"
                        className="sleep-vtimeline-waking"
                        style={{ top: `${item.top}px`, height: `${item.height}px` }}
                        onClick={() => onSelectBlock(item.selection)}
                        aria-label={`Awake ${formatSleepDuration(item.durationMin)}, ${rangeText}`}
                      >
                        <span className="sleep-vtimeline-block-main">
                          <span>Awake {formatSleepDuration(item.durationMin)}</span>
                          {item.walkedMin ? (
                            <span className="tnum">· {item.walkedMin}m walk</span>
                          ) : null}
                        </span>
                        <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                      </button>
                    )
                  }

                  if (item.kind === 'walking') {
                    return (
                      <button
                        key={item.key}
                        id={item.domId}
                        type="button"
                        className={`sleep-vtimeline-block walking ${item.height >= 64 ? 'is-tall' : ''}`}
                        style={{ top: `${item.top}px`, height: `${item.height}px` }}
                        onClick={() => onSelectBlock(item.selection)}
                        aria-label={`Walking ${rangeText}, ${formatSleepDuration(item.durationMin)}`}
                      >
                        <span className="sleep-vtimeline-block-main">
                          <Footprints size={12} style={{ flexShrink: 0 }} />
                          <span>Walked</span>
                          <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                        </span>
                        <span className="sleep-vtimeline-block-dur tnum">
                          {formatSleepDuration(item.durationMin)}
                        </span>
                      </button>
                    )
                  }

                  const toneClass =
                    item.kind === 'nap'
                      ? 'nap'
                      : item.carried
                        ? 'sleep-walked'
                        : 'solo'

                  return (
                    <button
                      key={item.key}
                      id={item.domId}
                      type="button"
                      className={`sleep-vtimeline-block ${toneClass} ${item.height >= 64 ? 'is-tall' : ''}`}
                      style={{ top: `${item.top}px`, height: `${item.height}px` }}
                      onClick={() => onSelectBlock(item.selection)}
                      aria-label={`${item.kind === 'nap' ? 'Nap' : 'Sleep'} ${item.carried ? 'walked' : 'solo'} ${rangeText}, ${formatSleepDuration(item.durationMin)}`}
                    >
                      <span className="sleep-vtimeline-block-main">
                        <span>{item.kind === 'nap' ? 'Nap' : 'Sleep'}</span>
                        {item.carried && <span className="sleep-vtimeline-method-tag">Walked</span>}
                        <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                      </span>
                      <span className="sleep-vtimeline-block-dur tnum">
                        {formatSleepDuration(item.durationMin)}
                      </span>
                    </button>
                  )
                })}

                {pointEvents.map(({ ev, topPx }) => {
                  const label = ev.type === 'woke_up' ? 'Woke' : 'Room'
                  return (
                    <button
                      key={`pt_${ev.id}`}
                      type="button"
                      className="sleep-vtimeline-pin"
                      style={{ top: `${topPx}px`, height: '44px' }}
                      onClick={() => onSelectPointEvent(ev)}
                      aria-label={`${label} at ${formatTime24h(ev.timestamp)}`}
                    >
                      <span className="sleep-vtimeline-pin-line" aria-hidden="true" />
                      <span className="sleep-vtimeline-pin-pill mono-num">
                        {label} {formatTime24h(ev.timestamp)}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="heatmap-legend" style={{ marginTop: 10 }}>
              <span className="legend-swatch">
                <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
                Sleep
              </span>
              <span className="legend-swatch">
                <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} />
                Nap
              </span>
              <span className="legend-swatch">
                <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
                Walking
              </span>
              <span className="legend-swatch">
                <span className="swatch-box" style={{ background: 'var(--reflect-solid)' }} />
                Awake
              </span>
            </div>
          </>
        )}
      </section>
    </>
  )
}
