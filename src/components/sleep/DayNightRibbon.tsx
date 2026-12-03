import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { SleepEvent } from '../../types/wellness'
import { formatTimeOfDay } from '../../domain/dateUtils'
import {
  type ContinuousFlowSummary,
  type LiveSleepState,
  formatSleepDuration,
} from '../../domain/sleepAnalytics'

export type FlowWindowHours = 24 | 48

interface DayNightRibbonProps {
  allSortedEvents: SleepEvent[]
  flow: ContinuousFlowSummary
  liveState: LiveSleepState
  windowHours: FlowWindowHours
  onChangeWindowHours: (hours: FlowWindowHours) => void
  shiftHours: number // 0 = ending Now; -24 = 24h earlier, etc.
  onChangeShiftHours: (shift: number) => void
  nowMs: number
  selectedEventId: string | null
  onSelectEvent: (eventId: string) => void
}

function formatAxisTick(ts: number): { label: string; isMidnight: boolean } {
  const dt = new Date(ts)
  const h = dt.getHours()
  if (h === 0) {
    return {
      label: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      isMidnight: true,
    }
  }
  if (h === 12) return { label: '12p', isMidnight: false }
  return { label: h > 12 ? `${h - 12}p` : `${h}a`, isMidnight: false }
}

function formatBlockRange(startTs: number, endTs: number, isLive?: boolean): string {
  const start = formatTimeOfDay(startTs)
  const end = isLive ? 'Now' : formatTimeOfDay(endTs)
  return `${start} – ${end}`
}

export function DayNightRibbon({
  allSortedEvents,
  flow,
  liveState,
  windowHours,
  onChangeWindowHours,
  shiftHours,
  onChangeShiftHours,
  nowMs,
  selectedEventId,
  onSelectEvent,
}: DayNightRibbonProps) {
  const windowEndTs = nowMs + shiftHours * 3_600_000
  const windowStartTs = windowEndTs - windowHours * 3_600_000
  const spanMs = windowEndTs - windowStartTs

  // Generous vertical scale: 25px/hr for 24h (600px), 18px/hr for 48h (864px)
  const trackHeightPx = windowHours === 24 ? 600 : 864

  const toPct = (ts: number) =>
    Math.max(0, Math.min(100, ((ts - windowStartTs) / spanMs) * 100))

  const toPx = (ts: number) => (toPct(ts) / 100) * trackHeightPx

  // Compute subtle nighttime bands (7:00 PM -> 7:00 AM) that overlap [windowStartTs, windowEndTs]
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

  // Generate clean 2-hour (for 24h) or 4-hour (for 48h) axis ticks aligned to clock boundaries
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
    const { label, isMidnight } = formatAxisTick(t)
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
      const m = Math.round((ovE - ovS) / 60_000)
      sliceTotalSleepMin += m
      if (seg.isNap) sliceNapMin += m
    }
  }
  const sliceWakings = allSortedEvents.filter(
    (e) => e.type === 'woke_up' && e.timestamp >= sliceStartTs && e.timestamp <= windowEndTs,
  ).length

  const visibleSegments = flow.segments.filter(
    (seg) => seg.endTs > windowStartTs && seg.startTs < windowEndTs,
  )
  const visibleWalks = flow.walkingSegments.filter(
    (walk) => walk.endTs > windowStartTs && walk.startTs < windowEndTs,
  )
  const visibleWakeBands = flow.wakeBands.filter(
    (ww) => ww.endTs > windowStartTs && ww.startTs < windowEndTs,
  )
  const pointEvents = allSortedEvents.filter(
    (e) =>
      e.timestamp >= windowStartTs &&
      e.timestamp <= windowEndTs &&
      (e.type === 'woke_up' || e.type === 'went_to_room'),
  )

  const hasAnyVisible =
    visibleSegments.length > 0 ||
    visibleWalks.length > 0 ||
    visibleWakeBands.length > 0 ||
    pointEvents.length > 0

  const rangeSubtitle =
    shiftHours === 0
      ? `Continuous · ending now`
      : `${new Date(windowStartTs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${new Date(windowEndTs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`

  return (
    <section className="surface-card sleep-vtimeline-card" aria-label="Continuous sleep timeline">
      <div className="section-header" style={{ alignItems: 'center' }}>
        <div>
          <h2 className="section-title">Sleep Timeline</h2>
          <span className="section-subtitle">{rangeSubtitle}</span>
        </div>

        <div className="flow-header-controls">
          <button
            type="button"
            className="flow-step-btn"
            onClick={() => onChangeShiftHours(shiftHours - 24)}
            aria-label="Earlier 24 hours"
          >
            <ChevronLeft size={16} />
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
            <ChevronRight size={16} />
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
      </div>

      {/* Compact Continuous Summary Strip */}
      <div className="sleep-night-pills" style={{ marginTop: 2, marginBottom: 14 }}>
        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {sliceTotalSleepMin > 0 ? formatSleepDuration(sliceTotalSleepMin) : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">24h sleep</span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {sliceNapMin > 0 ? formatSleepDuration(sliceNapMin) : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">24h naps</span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">{sliceWakings}</span>
          <span className="sleep-mini-pill-lbl">Wakings</span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {liveState.elapsedMin !== null ? formatSleepDuration(liveState.elapsedMin) : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">
            {liveState.phase === 'asleep_night'
              ? 'Asleep'
              : liveState.phase === 'napping'
                ? 'Napping'
                : liveState.phase === 'walking'
                  ? 'Walking'
                  : liveState.phase === 'in_room'
                    ? 'In room'
                    : 'Awake WW'}
          </span>
        </div>
      </div>

      {/* Vertical Continuous Timeline */}
      <div className="sleep-vtimeline">
        {/* Left Clock Axis */}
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
          {/* Nighttime shading (7 PM – 7 AM) */}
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

          {/* Wake window bands */}
          {visibleWakeBands.map((ww, idx) => {
            const rawTop = toPx(ww.startTs)
            const rawBot = toPx(ww.endTs)
            const heightPx = rawBot - rawTop
            if (heightPx < 14) return null
            const isTall = heightPx >= 42
            return (
              <div
                key={`ww_${idx}`}
                className={`sleep-vtimeline-ww ${ww.isPreBed ? 'prebed' : ''} ${isTall ? 'tall' : 'compact'}`}
                style={{ top: `${rawTop}px`, height: `${heightPx}px` }}
                title={`Wake window: ${formatBlockRange(ww.startTs, ww.endTs, ww.isLive)} (${formatSleepDuration(ww.durationMin)})`}
              >
                <span className="sleep-vtimeline-ww-title">
                  {ww.isPreBed ? 'Pre-bed WW' : 'Awake'}
                </span>
                {heightPx >= 26 && (
                  <span className="sleep-vtimeline-ww-time mono-num">
                    {formatBlockRange(ww.startTs, ww.endTs, ww.isLive)}
                  </span>
                )}
                <span className="sleep-vtimeline-ww-dur mono-num">
                  {formatSleepDuration(ww.durationMin)}
                </span>
              </div>
            )
          })}

          {/* Continuous Walking stretches (start -> stop walking) */}
          {visibleWalks.map((walk, idx) => {
            const rawTop = toPx(walk.startTs)
            const rawBot = toPx(walk.endTs)
            const heightPx = Math.max(24, rawBot - rawTop)
            const clampedTop = Math.min(rawTop, Math.max(0, trackHeightPx - heightPx))
            const isSelected =
              selectedEventId !== null &&
              (selectedEventId === walk.startEventId || selectedEventId === walk.endEventId)
            const rangeText = formatBlockRange(walk.startTs, walk.endTs, walk.isLive)

            return (
              <button
                key={`walk_${idx}_${walk.startEventId}`}
                type="button"
                className={`sleep-vtimeline-block walking compact ${walk.isLive ? 'is-live' : ''} ${isSelected ? 'selected' : ''}`}
                style={{ top: `${clampedTop}px`, height: `${heightPx}px` }}
                onClick={() => onSelectEvent(walk.startEventId)}
                aria-label={`Walking ${rangeText}, ${formatSleepDuration(walk.durationMin)}`}
              >
                <span className="sleep-vtimeline-block-main">
                  <span className="sleep-vtimeline-block-kind">Walked</span>
                  <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                </span>
                <span className="sleep-vtimeline-block-dur mono-num">
                  {formatSleepDuration(walk.durationMin)}
                </span>
              </button>
            )
          })}

          {/* Sleep & Nap blocks (including live in-progress sleep) */}
          {visibleSegments.map((seg, idx) => {
            const rawTop = toPx(seg.startTs)
            const rawBot = toPx(seg.endTs)
            const heightPx = Math.max(28, rawBot - rawTop)
            const clampedTop = Math.min(rawTop, Math.max(0, trackHeightPx - heightPx))
            const isSelected =
              selectedEventId !== null &&
              (selectedEventId === seg.startEventId || selectedEventId === seg.endEventId)
            const toneClass = seg.isNap ? 'nap' : seg.carried ? 'carried' : 'solo'
            const isTall = heightPx >= 52
            const kindLabel = seg.isNap
              ? seg.carried
                ? 'Nap · Walked'
                : 'Nap'
              : seg.carried
                ? 'Sleep · Walked'
                : 'Sleep · Solo'
            const rangeText = formatBlockRange(seg.startTs, seg.endTs, seg.isLive)

            return (
              <button
                key={`seg_${idx}_${seg.startEventId}`}
                type="button"
                className={`sleep-vtimeline-block ${toneClass} ${isTall ? 'tall' : 'compact'} ${seg.isLive ? 'is-live' : ''} ${isSelected ? 'selected' : ''}`}
                style={{ top: `${clampedTop}px`, height: `${heightPx}px` }}
                onClick={() => onSelectEvent(seg.startEventId)}
                aria-label={`${kindLabel} ${rangeText}, ${formatSleepDuration(seg.durationMin)}`}
              >
                {isTall ? (
                  <>
                    <div className="sleep-vtimeline-block-top">
                      <span className="sleep-vtimeline-block-kind">
                        {kindLabel}
                        {seg.isLive && <span className="sleep-vtimeline-live-tag">Live</span>}
                      </span>
                      <span className="sleep-vtimeline-block-dur mono-num">
                        {formatSleepDuration(seg.durationMin)}
                      </span>
                    </div>
                    <div className="sleep-vtimeline-block-time mono-num">{rangeText}</div>
                  </>
                ) : (
                  <>
                    <span className="sleep-vtimeline-block-main">
                      <span className="sleep-vtimeline-block-kind">
                        {seg.isNap ? 'Nap' : 'Sleep'}
                      </span>
                      <span className="sleep-vtimeline-block-time mono-num">{rangeText}</span>
                    </span>
                    <span className="sleep-vtimeline-block-dur mono-num">
                      {formatSleepDuration(seg.durationMin)}
                    </span>
                  </>
                )}
              </button>
            )
          })}

          {/* Point markers for night wakings and bedtime room entry */}
          {pointEvents.map((ev) => {
            const topPx = Math.max(10, Math.min(trackHeightPx - 10, toPx(ev.timestamp)))
            const isSel = selectedEventId === ev.id
            const label = ev.type === 'woke_up' ? 'Woke' : 'In room'
            return (
              <button
                key={`pt_${ev.id}`}
                type="button"
                className={`sleep-vtimeline-pin ${ev.type} ${isSel ? 'selected' : ''}`}
                style={{ top: `${topPx}px` }}
                onClick={() => onSelectEvent(ev.id)}
                title={`${label} at ${formatTimeOfDay(ev.timestamp)}`}
                aria-label={`${label} at ${formatTimeOfDay(ev.timestamp)}`}
              >
                <span className="sleep-vtimeline-pin-line" aria-hidden="true" />
                <span className="sleep-vtimeline-pin-pill mono-num">
                  <span className="sleep-vtimeline-pin-dot" aria-hidden="true" />
                  {label} · {formatTimeOfDay(ev.timestamp)}
                </span>
              </button>
            )
          })}

          {/* Live "Now" marker anchored to the bottom of the current window */}
          {shiftHours === 0 && (
            <div className="sleep-vtimeline-now" aria-hidden="true">
              <span className="sleep-vtimeline-now-pill mono-num">
                Now · {formatTimeOfDay(nowMs)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="heatmap-legend" style={{ marginTop: 12 }}>
        <span className="legend-swatch">
          <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
          Solo sleep
        </span>
        <span className="legend-swatch">
          <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
          Walked
        </span>
        <span className="legend-swatch">
          <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} />
          Nap
        </span>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--reflect-solid)', borderRadius: '50%' }}
          />
          Waking
        </span>
      </div>
    </section>
  )
}
