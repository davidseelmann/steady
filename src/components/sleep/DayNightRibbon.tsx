import { useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Footprints } from 'lucide-react'
import type { SleepAnalyticsReport, SleepEvent } from '../../types/wellness'
import { formatTime24h, truncateToMinute } from '../../domain/dateUtils'
import {
  type ContinuousFlowSummary,
  formatSleepDuration,
} from '../../domain/sleepAnalytics'
import type { TimelineBlockSelection } from './SleepBlockSheet'

export type FlowWindowHours = 24 | 48
export type FlowDisplayMode = 'timeline' | 'log'

interface DayNightRibbonProps {
  allSortedEvents: SleepEvent[]
  flow: ContinuousFlowSummary
  analytics: SleepAnalyticsReport
  displayMode: FlowDisplayMode
  onChangeDisplayMode: (mode: FlowDisplayMode) => void
  windowHours: FlowWindowHours
  onChangeWindowHours: (hours: FlowWindowHours) => void
  shiftHours: number // 0 = ending Now; -24 = 24h earlier, etc.
  onChangeShiftHours: (shift: number) => void
  nowMs: number
  onSelectBlock: (block: TimelineBlockSelection) => void
  onSelectPointEvent: (ev: SleepEvent) => void
  onLoadSampleSleep?: () => Promise<void>
  logContent?: ReactNode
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

interface PositionedTrackItem {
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

/**
 * Resolves visual overlaps between short adjacent blocks (e.g., 10m night waking + next sleep block)
 * so every block remains legible with a crisp 2px separation and zero text collisions.
 */
function resolveNonOverlappingBlocks(
  items: PositionedTrackItem[],
  trackHeightPx: number,
): PositionedTrackItem[] {
  const sorted = [...items].sort((a, b) => a.startTs - b.startTs || a.endTs - b.endTs)
  const GAP = 2

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i]
    curr.height = Math.max(curr.minHeight, curr.height)
    curr.top = Math.max(0, Math.min(curr.top, trackHeightPx - curr.height))

    if (i > 0) {
      const prev = sorted[i - 1]
      const prevBottom = prev.top + prev.height
      if (curr.top < prevBottom + GAP) {
        // First try trimming prev's bottom if prev has spare height above its minimum
        const overlap = prevBottom + GAP - curr.top
        const prevSpare = prev.height - prev.minHeight
        if (prevSpare > 0) {
          const trim = Math.min(overlap, prevSpare)
          prev.height -= trim
        }
        // If still overlapping, push curr down and trim curr's height if it has spare height
        const updatedPrevBottom = prev.top + prev.height
        if (curr.top < updatedPrevBottom + GAP) {
          const shift = updatedPrevBottom + GAP - curr.top
          const origBottom = curr.top + curr.height
          curr.top = updatedPrevBottom + GAP
          const shrunkHeight = origBottom - curr.top
          curr.height = Math.max(curr.minHeight, shrunkHeight)
          if (curr.top + curr.height > trackHeightPx) {
            curr.top = Math.max(0, trackHeightPx - curr.height)
          }
          // Avoid shifting past the track bottom if not needed
          void shift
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
  displayMode,
  onChangeDisplayMode,
  windowHours,
  onChangeWindowHours,
  shiftHours,
  onChangeShiftHours,
  nowMs,
  onSelectBlock,
  onSelectPointEvent,
  onLoadSampleSleep,
  logContent,
}: DayNightRibbonProps) {
  const [highlightedId, setHighlightedId] = useState<string | null>(null)

  const normNowMs = truncateToMinute(nowMs)
  const windowEndTs = normNowMs + shiftHours * 3_600_000
  const windowStartTs = windowEndTs - windowHours * 3_600_000
  const spanMs = windowEndTs - windowStartTs

  // Tight single-screen vertical scale: 15px/hr for 24h (360px fits 1 mobile viewport!), 13.5px/hr for 48h (648px)
  const trackHeightPx = windowHours === 24 ? 360 : 648

  const toPct = (ts: number) =>
    Math.max(0, Math.min(100, ((ts - windowStartTs) / spanMs) * 100))

  const toPx = (ts: number) => (toPct(ts) / 100) * trackHeightPx

  // Compute subtle nighttime bands (19:00 -> 07:00) that overlap [windowStartTs, windowEndTs]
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
      const t = toPct(ovStart)
      const b = toPct(ovEnd)
      nightBands.push({ top: t, height: b - t, key: `nb_${d}` })
    }
  }

  // Generate clean 3-hour (for 24h) or 4-hour (for 48h) 24h axis ticks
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

  // Compute totals for the currently visible 24h slice (ending at windowEndTs)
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

  // Compute 7-day average total sleep (night + naps) for the 4th KPI slot
  const recent7 = analytics.nightMetrics
    .filter((m) => m.totalSleepMin > 0)
    .slice(-7)
  const avg7dTotalMin =
    recent7.length > 0
      ? Math.round(
          recent7.reduce((acc, m) => acc + m.totalSleepMin + m.totalNapMin, 0) / recent7.length,
        )
      : null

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

  // Fold walking stretches that happen INSIDE a night waking into that waking band (zero overlapping blocks!)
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

  // Build unified non-overlapping track items
  const rawTrackItems: PositionedTrackItem[] = [
    ...visibleSegments.map((seg, idx): PositionedTrackItem => {
      const top = toPx(seg.startTs)
      const bot = toPx(seg.endTs)
      const kind = seg.isNap ? 'nap' : 'sleep'
      return {
        key: `seg_${idx}_${seg.startEventId}`,
        domId: `vtl-seg-${seg.startEventId}`,
        kind,
        startTs: seg.startTs,
        endTs: seg.endTs,
        top,
        height: bot - top,
        minHeight: 20,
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
      const top = toPx(walk.startTs)
      const bot = toPx(walk.endTs)
      return {
        key: `walk_${idx}_${walk.startEventId}`,
        domId: `vtl-walk-${walk.startEventId}`,
        kind: 'walking',
        startTs: walk.startTs,
        endTs: walk.endTs,
        top,
        height: bot - top,
        minHeight: 19,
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
      const top = toPx(nw.startTs)
      const bot = toPx(nw.endTs)
      return {
        key: `nw_${idx}_${nw.startEventId}`,
        domId: `vtl-nw-${nw.startEventId}`,
        kind: 'night_waking',
        startTs: nw.startTs,
        endTs: nw.endTs,
        top,
        height: bot - top,
        minHeight: 18,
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

  // Only show room-entry pins if they don't collide with any rendered block!
  const wakingCoveredIds = new Set(visibleNightWakings.map((nw) => nw.startEventId))
  const pointEvents = allSortedEvents
    .filter(
      (e) =>
        e.timestamp >= windowStartTs &&
        e.timestamp <= windowEndTs &&
        (e.type === 'went_to_room' || (e.type === 'woke_up' && !wakingCoveredIds.has(e.id))),
    )
    .map((ev) => ({ ev, topPx: Math.max(9, Math.min(trackHeightPx - 9, toPx(ev.timestamp))) }))
    .filter(({ topPx }) => {
      // Skip rendering a floating pin directly on top of a block (blocks are directly tappable!)
      const collides = resolvedBlocks.some(
        (b) => topPx + 9 > b.top && topPx - 9 < b.top + b.height,
      )
      return !collides
    })

  const hasAnyVisible =
    resolvedBlocks.length > 0 || visibleWakeBands.length > 0 || pointEvents.length > 0

  const jumpToBlock = (domId: string) => {
    setHighlightedId(domId)
    const el = document.getElementById(domId)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    window.setTimeout(() => {
      setHighlightedId((prev) => (prev === domId ? null : prev))
    }, 1200)
  }

  return (
    <section className="surface-card sleep-vtimeline-card" aria-label="Continuous sleep overview">
      {/* Unified Compact Header: [ Timeline | Log ] + Window Controls (never overflows 390px!) */}
      <div className="sleep-ribbon-header">
        <div className="sleep-chart-toggle compact-toggle" role="tablist" aria-label="Sleep display mode">
          <button
            id="sleep-mode-timeline"
            type="button"
            role="tab"
            aria-selected={displayMode === 'timeline'}
            className={`sleep-toggle-btn ${displayMode === 'timeline' ? 'active' : ''}`}
            onClick={() => onChangeDisplayMode('timeline')}
          >
            Timeline
          </button>
          <button
            id="sleep-mode-log"
            type="button"
            role="tab"
            aria-selected={displayMode === 'log'}
            className={`sleep-toggle-btn ${displayMode === 'log' ? 'active' : ''}`}
            onClick={() => onChangeDisplayMode('log')}
          >
            Log
          </button>
        </div>

        {displayMode === 'timeline' && (
          <div className="flow-header-controls compact-controls">
            <button
              type="button"
              className="flow-step-btn compact-step"
              onClick={() => onChangeShiftHours(shiftHours - 24)}
              aria-label="Earlier 24 hours"
            >
              <ChevronLeft size={14} />
            </button>
            {shiftHours < 0 && (
              <button
                type="button"
                className="flow-live-btn compact-live"
                onClick={() => onChangeShiftHours(0)}
              >
                Now
              </button>
            )}
            <button
              type="button"
              className="flow-step-btn compact-step"
              disabled={shiftHours >= 0}
              onClick={() => onChangeShiftHours(Math.min(0, shiftHours + 24))}
              aria-label="Later 24 hours"
            >
              <ChevronRight size={14} />
            </button>
            <div className="sleep-chart-toggle compact-toggle" role="tablist" aria-label="Window span">
              {([24, 48] as FlowWindowHours[]).map((hrs) => (
                <button
                  key={hrs}
                  type="button"
                  role="tab"
                  aria-selected={windowHours === hrs}
                  className={`sleep-toggle-btn ${windowHours === hrs ? 'active' : ''}`}
                  onClick={() => onChangeWindowHours(hrs)}
                >
                  {hrs}h
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Clarified 4 KPI Tiles: Total | Night + Nap | Wakings | 7d avg */}
      <div className="sleep-night-pills sleep-kpi-compact">
        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {sliceTotalSleepMin > 0 ? formatSleepDuration(sliceTotalSleepMin) : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">Total 24h</span>
        </div>

        <div className="sleep-mini-pill">
          {sliceNightMin > 0 || sliceNapMin > 0 ? (
            <span className="sleep-kpi-stacked mono-num">
              <strong>{sliceNightMin > 0 ? formatSleepDuration(sliceNightMin) : '0m'}</strong>
              <small>+{sliceNapMin > 0 ? formatSleepDuration(sliceNapMin) : '0m'} nap</small>
            </span>
          ) : (
            <span className="sleep-mini-pill-val mono-num">—</span>
          )}
          <span className="sleep-mini-pill-lbl">Night / Nap</span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">{sliceWakings}</span>
          <span className="sleep-mini-pill-lbl">Wakings</span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {avg7dTotalMin !== null ? formatSleepDuration(avg7dTotalMin) : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">7d avg</span>
        </div>
      </div>

      {displayMode === 'timeline' ? (
        <>
          {/* Slim 24h / 48h Horizontal Overview Strip (Tap to jump to block) */}
          <div className="sleep-hstrip-wrap" aria-label={`${windowHours}h overview strip`}>
            <div className="sleep-hstrip-bar">
              {visibleSegments.map((seg, idx) => {
                const left = toPct(seg.startTs)
                const right = toPct(seg.endTs)
                const width = Math.max(1.2, right - left)
                const domId = `vtl-seg-${seg.startEventId}`
                return (
                  <button
                    key={`hs_seg_${idx}_${seg.startEventId}`}
                    type="button"
                    className={`sleep-hstrip-seg ${seg.isNap ? 'nap' : seg.carried ? 'sleep-walked' : 'solo'}`}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    onClick={() => jumpToBlock(domId)}
                    aria-label={`Jump to ${seg.isNap ? 'nap' : 'sleep'} ${formatBlockRange24h(seg.startTs, seg.endTs, seg.isLive)}`}
                  />
                )
              })}
              {standaloneWalks.map((walk, idx) => {
                const left = toPct(walk.startTs)
                const right = toPct(walk.endTs)
                const width = Math.max(1.2, right - left)
                const domId = `vtl-walk-${walk.startEventId}`
                return (
                  <button
                    key={`hs_walk_${idx}_${walk.startEventId}`}
                    type="button"
                    className="sleep-hstrip-seg walking"
                    style={{ left: `${left}%`, width: `${width}%` }}
                    onClick={() => jumpToBlock(domId)}
                    aria-label={`Jump to walking ${formatBlockRange24h(walk.startTs, walk.endTs, walk.isLive)}`}
                  />
                )
              })}
              {visibleNightWakings.map((nw, idx) => {
                const left = toPct(nw.startTs)
                const right = toPct(nw.endTs)
                const width = Math.max(1.2, right - left)
                const domId = `vtl-nw-${nw.startEventId}`
                return (
                  <button
                    key={`hs_nw_${idx}_${nw.startEventId}`}
                    type="button"
                    className="sleep-hstrip-seg waking"
                    style={{ left: `${left}%`, width: `${width}%` }}
                    onClick={() => jumpToBlock(domId)}
                    aria-label={`Jump to waking ${formatBlockRange24h(nw.startTs, nw.endTs, nw.isLive)}`}
                  />
                )
              })}
            </div>
            <div className="sleep-hstrip-labels mono-num">
              <span>{formatTime24h(windowStartTs)}</span>
              <span>{formatTime24h(windowStartTs + spanMs / 2)}</span>
              <span>{shiftHours === 0 ? 'Now' : formatTime24h(windowEndTs)}</span>
            </div>
          </div>

          {/* Compressed Single-Screen Vertical Continuous Timeline */}
          <div className="sleep-vtimeline">
            {/* Left 24-Hour Clock Axis */}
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

            {/* Right Vertical Track */}
            <div className="sleep-vtimeline-track" style={{ height: trackHeightPx }}>
              {/* Nighttime shading (19:00 – 07:00) */}
              {nightBands.map((b) => (
                <div
                  key={b.key}
                  className="sleep-vtimeline-night-bg"
                  style={{ top: `${b.top}%`, height: `${b.height}%` }}
                />
              ))}

              {/* Horizontal hour gridlines */}
              {ticks.map((t) => (
                <div
                  key={`grid_${t.ts}`}
                  className={`sleep-vtimeline-gridline ${t.isMidnight ? 'is-midnight' : ''}`}
                  style={{ top: `${t.topPx}px` }}
                />
              ))}

              {/* Empty state overlay inside track (with sample data CTA when 0 events exist) */}
              {!hasAnyVisible && (
                <div className="sleep-vtimeline-empty">
                  <span>No sleep events in this {windowHours}h window</span>
                  {allSortedEvents.length === 0 && onLoadSampleSleep && (
                    <button
                      id="load-sample-sleep-btn"
                      type="button"
                      className="secondary-btn"
                      style={{ marginTop: 10, pointerEvents: 'auto' }}
                      onClick={onLoadSampleSleep}
                    >
                      Load 14 Sample Days
                    </button>
                  )}
                </div>
              )}

              {/* Daytime Wake Window Bands (clean minimal label, no duplicate live WW counter) */}
              {visibleWakeBands.map((ww, idx) => {
                const rawTop = toPx(ww.startTs)
                const rawBot = toPx(ww.endTs)
                const heightPx = rawBot - rawTop
                if (heightPx < 14) return null
                return (
                  <div
                    key={`ww_${idx}`}
                    className={`sleep-vtimeline-ww compact ${ww.isPreBed ? 'prebed' : ''}`}
                    style={{ top: `${rawTop}px`, height: `${heightPx}px` }}
                    title={`Awake: ${formatBlockRange24h(ww.startTs, ww.endTs, ww.isLive)} (${formatSleepDuration(ww.durationMin)})`}
                  >
                    <span className="sleep-vtimeline-ww-left">
                      <span className="sleep-vtimeline-ww-title">
                        {ww.isPreBed ? 'Pre-bed' : 'Awake'}
                      </span>
                      <span className="sleep-vtimeline-ww-time mono-num">
                        {formatBlockRange24h(ww.startTs, ww.endTs, ww.isLive)}
                      </span>
                    </span>
                    {!ww.isLive && (
                      <span className="sleep-vtimeline-ww-dur mono-num">
                        {formatSleepDuration(ww.durationMin)}
                      </span>
                    )}
                  </div>
                )
              })}

              {/* Non-overlapping Sleep, Nap, Walking, and Inline Night Waking Blocks */}
              {resolvedBlocks.map((item) => {
                const rangeText = formatBlockRange24h(item.startTs, item.endTs, item.isLive)
                const isSelected = highlightedId === item.domId

                if (item.kind === 'night_waking') {
                  return (
                    <button
                      key={item.key}
                      id={item.domId}
                      type="button"
                      className={`sleep-vtimeline-waking ${item.isLive ? 'is-live' : ''} ${isSelected ? 'selected' : ''}`}
                      style={{ top: `${item.top}px`, height: `${item.height}px` }}
                      onClick={() => onSelectBlock(item.selection)}
                      aria-label={`Awake ${formatSleepDuration(item.durationMin)}, ${rangeText}`}
                    >
                      <span className="sleep-vtimeline-block-main">
                        <span className="sleep-vtimeline-waking-dot" aria-hidden="true" />
                        <span className="sleep-vtimeline-block-kind">
                          Awake {formatSleepDuration(item.durationMin)}
                        </span>
                        {item.walkedMin ? (
                          <span className="sleep-vtimeline-waking-walk">
                            <Footprints size={9} />
                            {item.walkedMin}m
                          </span>
                        ) : null}
                        <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                      </span>
                    </button>
                  )
                }

                if (item.kind === 'walking') {
                  return (
                    <button
                      key={item.key}
                      id={item.domId}
                      type="button"
                      className={`sleep-vtimeline-block walking compact ${item.isLive ? 'is-live' : ''} ${isSelected ? 'selected' : ''}`}
                      style={{ top: `${item.top}px`, height: `${item.height}px` }}
                      onClick={() => onSelectBlock(item.selection)}
                      aria-label={`Walking ${rangeText}, ${formatSleepDuration(item.durationMin)}`}
                    >
                      <span className="sleep-vtimeline-block-main">
                        <Footprints size={11} style={{ flexShrink: 0 }} />
                        <span className="sleep-vtimeline-block-kind">Walked</span>
                        <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                      </span>
                      <span className="sleep-vtimeline-block-dur mono-num">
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
                    className={`sleep-vtimeline-block ${toneClass} compact ${item.isLive ? 'is-live' : ''} ${isSelected ? 'selected' : ''}`}
                    style={{ top: `${item.top}px`, height: `${item.height}px` }}
                    onClick={() => onSelectBlock(item.selection)}
                    aria-label={`${item.kind === 'nap' ? 'Nap' : 'Sleep'} ${item.carried ? 'walked' : 'solo'} ${rangeText}, ${formatSleepDuration(item.durationMin)}`}
                  >
                    <span className="sleep-vtimeline-block-main">
                      <span className="sleep-vtimeline-block-kind">
                        {item.kind === 'nap' ? 'Nap' : 'Sleep'}
                      </span>
                      {item.carried && (
                        <span className="sleep-vtimeline-method-tag" title="Settled by walking">
                          <Footprints size={9} />
                          <span>Walked</span>
                        </span>
                      )}
                      <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                    </span>
                    <span className="sleep-vtimeline-block-dur mono-num">
                      {formatSleepDuration(item.durationMin)}
                    </span>
                  </button>
                )
              })}

              {/* Non-colliding room entry pins */}
              {pointEvents.map(({ ev, topPx }) => {
                const label = ev.type === 'woke_up' ? 'Woke' : 'Room'
                return (
                  <button
                    key={`pt_${ev.id}`}
                    type="button"
                    className={`sleep-vtimeline-pin ${ev.type}`}
                    style={{ top: `${topPx}px` }}
                    onClick={() => onSelectPointEvent(ev)}
                    title={`${label} at ${formatTime24h(ev.timestamp)}`}
                    aria-label={`${label} at ${formatTime24h(ev.timestamp)}`}
                  >
                    <span className="sleep-vtimeline-pin-line" aria-hidden="true" />
                    <span className="sleep-vtimeline-pin-pill mono-num">
                      <span className="sleep-vtimeline-pin-dot" aria-hidden="true" />
                      {label} {formatTime24h(ev.timestamp)}
                    </span>
                  </button>
                )
              })}

              {/* Crisp White/Ink "Now" Time Cursor */}
              {shiftHours === 0 && (
                <div className="sleep-vtimeline-now" aria-hidden="true">
                  <span className="sleep-vtimeline-now-pill mono-num">
                    Now · {formatTime24h(normNowMs)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Clean Legend */}
          <div className="heatmap-legend" style={{ marginTop: 6 }}>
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
      ) : (
        <div className="sleep-unified-log-body">{logContent}</div>
      )}
    </section>
  )
}
