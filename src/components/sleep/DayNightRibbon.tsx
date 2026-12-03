import { useState } from 'react'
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
}: DayNightRibbonProps) {
  const [highlightedId, setHighlightedId] = useState<string | null>(null)

  const normNowMs = truncateToMinute(nowMs)
  const windowEndTs = normNowMs + shiftHours * 3_600_000
  const windowStartTs = windowEndTs - windowHours * 3_600_000
  const spanMs = windowEndTs - windowStartTs

  // Compact vertical scale: 19px/hr for 24h (456px fits 1 screen!), 14px/hr for 48h (672px)
  const trackHeightPx = windowHours === 24 ? 456 : 672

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

  // Generate clean 2-hour (for 24h) or 4-hour (for 48h) 24h axis ticks
  const stepHours = windowHours === 24 ? 2 : 4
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
    .slice(0, 7)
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

  // Only show subtle point pins for went_to_room (woke_up is now rendered inline via nightWakingBands!)
  const wakingCoveredIds = new Set(visibleNightWakings.map((nw) => nw.startEventId))
  const pointEvents = allSortedEvents.filter(
    (e) =>
      e.timestamp >= windowStartTs &&
      e.timestamp <= windowEndTs &&
      (e.type === 'went_to_room' || (e.type === 'woke_up' && !wakingCoveredIds.has(e.id))),
  )

  const hasAnyVisible =
    visibleSegments.length > 0 ||
    visibleWalks.length > 0 ||
    visibleWakeBands.length > 0 ||
    visibleNightWakings.length > 0 ||
    pointEvents.length > 0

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
      {/* Unified Header: [ Timeline | Log ] + Window Controls */}
      <div className="sleep-ribbon-header">
        <div className="sleep-chart-toggle" role="tablist" aria-label="Sleep display mode">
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
          <div className="flow-header-controls">
            <button
              type="button"
              className="flow-step-btn"
              onClick={() => onChangeShiftHours(shiftHours - 24)}
              aria-label="Earlier 24 hours"
            >
              <ChevronLeft size={15} />
            </button>
            {shiftHours < 0 && (
              <button
                type="button"
                className="flow-live-btn"
                onClick={() => onChangeShiftHours(0)}
              >
                Now
              </button>
            )}
            <button
              type="button"
              className="flow-step-btn"
              disabled={shiftHours >= 0}
              onClick={() => onChangeShiftHours(Math.min(0, shiftHours + 24))}
              aria-label="Later 24 hours"
            >
              <ChevronRight size={15} />
            </button>
            <div className="sleep-chart-toggle" role="tablist" aria-label="Window span">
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

      {/* Clarified 4 KPI Tiles: Total | Night / Nap | Wakings | 7d avg */}
      <div className="sleep-night-pills sleep-kpi-compact">
        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {sliceTotalSleepMin > 0 ? formatSleepDuration(sliceTotalSleepMin) : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">Total 24h</span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num sleep-kpi-split-val">
            {sliceNightMin > 0 || sliceNapMin > 0
              ? `${sliceNightMin > 0 ? formatSleepDuration(sliceNightMin) : '0m'} / ${sliceNapMin > 0 ? formatSleepDuration(sliceNapMin) : '0m'}`
              : '—'}
          </span>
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

      {displayMode === 'timeline' && (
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
              {visibleWalks.map((walk, idx) => {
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

          {/* Compressed Vertical Continuous Timeline */}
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

              {/* Empty state overlay inside track */}
              {!hasAnyVisible && (
                <div className="sleep-vtimeline-empty">
                  <span>No sleep events in this {windowHours}h window</span>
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

              {/* Inline Night Waking Gaps (replaces colliding floating Woke pills!) */}
              {visibleNightWakings.map((nw, idx) => {
                const rawTop = toPx(nw.startTs)
                const rawBot = toPx(nw.endTs)
                const heightPx = Math.max(19, rawBot - rawTop)
                const clampedTop = Math.min(rawTop, Math.max(0, trackHeightPx - heightPx))
                const domId = `vtl-nw-${nw.startEventId}`
                const rangeText = formatBlockRange24h(nw.startTs, nw.endTs, nw.isLive)

                return (
                  <button
                    key={`nw_${idx}_${nw.startEventId}`}
                    id={domId}
                    type="button"
                    className={`sleep-vtimeline-waking ${nw.isLive ? 'is-live' : ''} ${highlightedId === domId ? 'selected' : ''}`}
                    style={{ top: `${clampedTop}px`, height: `${heightPx}px` }}
                    onClick={() =>
                      onSelectBlock({
                        kind: 'night_waking',
                        startEventId: nw.startEventId,
                        endEventId: nw.endEventId,
                        startTs: nw.startTs,
                        endTs: nw.endTs,
                        isLive: nw.isLive,
                      })
                    }
                    aria-label={`Awake ${formatSleepDuration(nw.durationMin)}, ${rangeText}`}
                  >
                    <span className="sleep-vtimeline-block-main">
                      <span className="sleep-vtimeline-waking-dot" aria-hidden="true" />
                      <span className="sleep-vtimeline-block-kind">
                        Awake {formatSleepDuration(nw.durationMin)}
                      </span>
                      <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                    </span>
                  </button>
                )
              })}

              {/* Continuous Walking stretches (Coral reserved strictly for active walking/settling) */}
              {visibleWalks.map((walk, idx) => {
                const rawTop = toPx(walk.startTs)
                const rawBot = toPx(walk.endTs)
                const heightPx = Math.max(20, rawBot - rawTop)
                const clampedTop = Math.min(rawTop, Math.max(0, trackHeightPx - heightPx))
                const domId = `vtl-walk-${walk.startEventId}`
                const rangeText = formatBlockRange24h(walk.startTs, walk.endTs, walk.isLive)

                return (
                  <button
                    key={`walk_${idx}_${walk.startEventId}`}
                    id={domId}
                    type="button"
                    className={`sleep-vtimeline-block walking compact ${walk.isLive ? 'is-live' : ''} ${highlightedId === domId ? 'selected' : ''}`}
                    style={{ top: `${clampedTop}px`, height: `${heightPx}px` }}
                    onClick={() =>
                      onSelectBlock({
                        kind: 'walking',
                        startEventId: walk.startEventId,
                        endEventId: walk.endEventId,
                        startTs: walk.startTs,
                        endTs: walk.endTs,
                        isLive: walk.isLive,
                      })
                    }
                    aria-label={`Walking ${rangeText}, ${formatSleepDuration(walk.durationMin)}`}
                  >
                    <span className="sleep-vtimeline-block-main">
                      <Footprints size={12} style={{ flexShrink: 0 }} />
                      <span className="sleep-vtimeline-block-kind">Walked</span>
                      <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                    </span>
                    <span className="sleep-vtimeline-block-dur mono-num">
                      {formatSleepDuration(walk.durationMin)}
                    </span>
                  </button>
                )
              })}

              {/* Sleep & Nap blocks (Single compact line, calm slate/indigo for all night sleep) */}
              {visibleSegments.map((seg, idx) => {
                const rawTop = toPx(seg.startTs)
                const rawBot = toPx(seg.endTs)
                const heightPx = Math.max(22, rawBot - rawTop)
                const clampedTop = Math.min(rawTop, Math.max(0, trackHeightPx - heightPx))
                const domId = `vtl-seg-${seg.startEventId}`
                const toneClass = seg.isNap
                  ? 'nap'
                  : seg.carried
                    ? 'sleep-walked'
                    : 'solo'
                const rangeText = formatBlockRange24h(seg.startTs, seg.endTs, seg.isLive)

                return (
                  <button
                    key={`seg_${idx}_${seg.startEventId}`}
                    id={domId}
                    type="button"
                    className={`sleep-vtimeline-block ${toneClass} compact ${seg.isLive ? 'is-live' : ''} ${highlightedId === domId ? 'selected' : ''}`}
                    style={{ top: `${clampedTop}px`, height: `${heightPx}px` }}
                    onClick={() =>
                      onSelectBlock({
                        kind: seg.isNap ? 'nap' : 'sleep',
                        startEventId: seg.startEventId,
                        endEventId: seg.endEventId,
                        startTs: seg.startTs,
                        endTs: seg.endTs,
                        carried: seg.carried,
                        isLive: seg.isLive,
                      })
                    }
                    aria-label={`${seg.isNap ? 'Nap' : 'Sleep'} ${seg.carried ? 'walked' : 'solo'} ${rangeText}, ${formatSleepDuration(seg.durationMin)}`}
                  >
                    <span className="sleep-vtimeline-block-main">
                      <span className="sleep-vtimeline-block-kind">
                        {seg.isNap ? 'Nap' : 'Sleep'}
                      </span>
                      {seg.carried && (
                        <span className="sleep-vtimeline-method-tag" title="Settled by walking">
                          <Footprints size={10} />
                          <span>Walked</span>
                        </span>
                      )}
                      <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                    </span>
                    <span className="sleep-vtimeline-block-dur mono-num">
                      {formatSleepDuration(seg.durationMin)}
                    </span>
                  </button>
                )
              })}

              {/* Subtle markers for room entry (and any standalone 0m waking) */}
              {pointEvents.map((ev) => {
                const topPx = Math.max(8, Math.min(trackHeightPx - 8, toPx(ev.timestamp)))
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
  )
}
