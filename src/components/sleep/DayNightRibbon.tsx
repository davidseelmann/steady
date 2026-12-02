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

function formatAxisTick(ts: number): string {
  const dt = new Date(ts)
  const h = dt.getHours()
  if (h === 0) return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  if (h === 12) return '12p'
  return h > 12 ? `${h - 12}p` : `${h}a`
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

  const toPct = (ts: number) =>
    Math.max(0, Math.min(100, ((ts - windowStartTs) / spanMs) * 100))

  // Compute subtle nighttime bands (7:00 PM -> 7:00 AM) that overlap [windowStartTs, windowEndTs]
  const nightBands: { left: number; width: number; key: string }[] = []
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
      const l = toPct(ovStart)
      const r = toPct(ovEnd)
      nightBands.push({ left: l, width: r - l, key: `nb_${d}` })
    }
  }

  // Generate clean 6-hour (for 24h) or 12-hour (for 48h) axis ticks aligned to clock boundaries
  const stepHours = windowHours === 24 ? 6 : 12
  const ticks: { ts: number; label: string }[] = []
  const firstTick = new Date(windowStartTs)
  firstTick.setMinutes(0, 0, 0)
  const rem = firstTick.getHours() % stepHours
  if (rem !== 0) {
    firstTick.setHours(firstTick.getHours() + (stepHours - rem))
  } else if (firstTick.getTime() < windowStartTs) {
    firstTick.setHours(firstTick.getHours() + stepHours)
  }
  for (let t = firstTick.getTime(); t <= windowEndTs; t += stepHours * 3_600_000) {
    ticks.push({ ts: t, label: formatAxisTick(t) })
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

  const pointEvents = allSortedEvents.filter(
    (e) =>
      e.timestamp >= windowStartTs &&
      e.timestamp <= windowEndTs &&
      (e.type === 'woke_up' || e.type === 'went_to_room'),
  )

  const rangeSubtitle =
    shiftHours === 0
      ? `Continuous · ending now`
      : `${new Date(windowStartTs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${new Date(windowEndTs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`

  return (
    <section className="surface-card" aria-label="Continuous sleep flow overview">
      <div className="section-header" style={{ alignItems: 'center' }}>
        <div>
          <h2 className="section-title">Sleep Flow</h2>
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

      {/* Continuous Rolling Ribbon */}
      <div className="sleep-ribbon-wrap">
        <div className="sleep-ribbon-track">
          {/* Nighttime shading (7 PM – 7 AM) */}
          {nightBands.map((b) => (
            <div
              key={b.key}
              className="sleep-ribbon-night-bg"
              style={{ left: `${b.left}%`, width: `${b.width}%` }}
            />
          ))}

          {/* Wake window bands */}
          {flow.wakeBands.map((ww, idx) => {
            if (ww.endTs <= windowStartTs || ww.startTs >= windowEndTs) return null
            const l = toPct(ww.startTs)
            const r = toPct(ww.endTs)
            const w = r - l
            if (w < 2) return null
            return (
              <div
                key={`ww_${idx}`}
                className={`sleep-ribbon-ww ${ww.isPreBed ? 'prebed' : ''}`}
                style={{ left: `${l}%`, width: `${w}%` }}
                title={`Wake window: ${formatSleepDuration(ww.durationMin)}`}
              >
                {w >= 14 && (
                  <span className="sleep-ribbon-ww-lbl mono-num">
                    WW {formatSleepDuration(ww.durationMin)}
                  </span>
                )}
              </div>
            )
          })}

          {/* Continuous Walking stretches (start -> stop walking) */}
          {flow.walkingSegments.map((walk, idx) => {
            if (walk.endTs <= windowStartTs || walk.startTs >= windowEndTs) return null
            const l = toPct(walk.startTs)
            const r = toPct(walk.endTs)
            const w = Math.max(1.8, r - l)
            const isSelected =
              selectedEventId !== null &&
              (selectedEventId === walk.startEventId || selectedEventId === walk.endEventId)
            return (
              <button
                key={`walk_${idx}_${walk.startEventId}`}
                type="button"
                className={`sleep-ribbon-block walking ${walk.isLive ? 'is-live' : ''} ${isSelected ? 'selected' : ''}`}
                style={{ left: `${l}%`, width: `${w}%` }}
                onClick={() => onSelectEvent(walk.startEventId)}
                aria-label={`Walking ${formatTimeOfDay(walk.startTs)}${walk.isLive ? ' (in progress)' : ` to ${formatTimeOfDay(walk.endTs)}`}, ${formatSleepDuration(walk.durationMin)}`}
              >
                {w >= 10 && (
                  <span className="sleep-ribbon-block-lbl mono-num">
                    {formatSleepDuration(walk.durationMin)}
                  </span>
                )}
              </button>
            )
          })}

          {/* Sleep & Nap blocks (including live in-progress sleep) */}
          {flow.segments.map((seg, idx) => {
            if (seg.endTs <= windowStartTs || seg.startTs >= windowEndTs) return null
            const l = toPct(seg.startTs)
            const r = toPct(seg.endTs)
            const w = Math.max(2.2, r - l)
            const isSelected =
              selectedEventId !== null &&
              (selectedEventId === seg.startEventId || selectedEventId === seg.endEventId)
            const toneClass = seg.isNap ? 'nap' : seg.carried ? 'carried' : 'solo'

            return (
              <button
                key={`seg_${idx}_${seg.startEventId}`}
                type="button"
                className={`sleep-ribbon-block ${toneClass} ${seg.isLive ? 'is-live' : ''} ${isSelected ? 'selected' : ''}`}
                style={{ left: `${l}%`, width: `${w}%` }}
                onClick={() => onSelectEvent(seg.startEventId)}
                aria-label={`${seg.isNap ? 'Nap' : 'Sleep'} ${formatTimeOfDay(seg.startTs)}${seg.isLive ? ' (in progress)' : ` to ${formatTimeOfDay(seg.endTs)}`}, ${formatSleepDuration(seg.durationMin)}`}
              >
                {w >= 13 && (
                  <span className="sleep-ribbon-block-lbl mono-num">
                    {formatSleepDuration(seg.durationMin)}
                  </span>
                )}
              </button>
            )
          })}

          {/* Point pins for night wakings and bedtime room entry */}
          {pointEvents.map((ev) => {
            const left = toPct(ev.timestamp)
            const isSel = selectedEventId === ev.id
            return (
              <button
                key={`pt_${ev.id}`}
                type="button"
                className={`sleep-ribbon-pin ${ev.type} ${isSel ? 'selected' : ''}`}
                style={{ left: `${left}%` }}
                onClick={() => onSelectEvent(ev.id)}
                title={`${ev.type} at ${formatTimeOfDay(ev.timestamp)}`}
                aria-label={`Select event at ${formatTimeOfDay(ev.timestamp)}`}
              />
            )
          })}
        </div>

        {/* Clock Axis Ruler */}
        <div className="sleep-ribbon-ruler">
          {ticks.map((t) => (
            <span
              key={t.ts}
              className="sleep-ribbon-tick mono-num"
              style={{ left: `${toPct(t.ts)}%` }}
            >
              {t.label}
            </span>
          ))}
        </div>
      </div>

      {/* Compact Continuous Summary Strip */}
      <div className="sleep-night-pills" style={{ marginTop: 12, marginBottom: 0 }}>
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

      {/* Ribbon Legend */}
      <div className="heatmap-legend" style={{ marginTop: 10 }}>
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
