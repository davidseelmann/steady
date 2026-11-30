import type { SleepEvent, SleepNightMetrics } from '../../types/wellness'
import { formatTimeOfDay } from '../../domain/dateUtils'
import {
  formatSleepDuration,
  timestampToDayClockMinutes,
} from '../../domain/sleepAnalytics'

export type RibbonScope = 'all' | 'day' | 'night'

interface DayNightRibbonProps {
  nightDateKey: string
  metrics: SleepNightMetrics | null
  sortedEvents: SleepEvent[]
  scope: RibbonScope
  onChangeScope: (scope: RibbonScope) => void
  optimalWindow?: { minMinutes: number; maxMinutes: number; label: string } | null
  selectedEventId: string | null
  onSelectEvent: (eventId: string) => void
}

export function DayNightRibbon({
  nightDateKey,
  metrics,
  sortedEvents,
  scope,
  onChangeScope,
  optimalWindow,
  selectedEventId,
  onSelectEvent,
}: DayNightRibbonProps) {
  // Coordinate bounds in minutes since nightDateKey 00:00:
  // 'all'   = 6:00 AM (360) -> next day 8:00 AM (1920) [26h span]
  // 'day'   = 6:00 AM (360) -> 8:00 PM (1200)          [14h span]
  // 'night' = 6:00 PM (1080) -> next day 8:00 AM (1920)[14h span]
  const startMin = scope === 'night' ? 1080 : 360
  const endMin = scope === 'day' ? 1200 : 1920
  const span = endMin - startMin

  const toPct = (clockMin: number) =>
    Math.max(0, Math.min(100, ((clockMin - startMin) / span) * 100))

  const tickHours =
    scope === 'all'
      ? [
          { min: 360, lbl: '6a' },
          { min: 720, lbl: '12p' },
          { min: 1080, lbl: '6p' },
          { min: 1440, lbl: '12a' },
          { min: 1800, lbl: '6a' },
        ]
      : scope === 'day'
        ? [
            { min: 360, lbl: '6a' },
            { min: 540, lbl: '9a' },
            { min: 720, lbl: '12p' },
            { min: 900, lbl: '3p' },
            { min: 1080, lbl: '6p' },
          ]
        : [
            { min: 1080, lbl: '6p' },
            { min: 1260, lbl: '9p' },
            { min: 1440, lbl: '12a' },
            { min: 1620, lbl: '3a' },
            { min: 1800, lbl: '6a' },
          ]

  const allSegments = [
    ...(metrics?.napSegments || []),
    ...(metrics?.sleepSegments || []),
  ]

  const wakingEvents = sortedEvents.filter(
    (e) => e.type === 'woke_up' || e.type === 'went_to_room' || e.type === 'carried',
  )

  const preBedInSweetSpot =
    optimalWindow &&
    metrics?.preBedWakeWindowMin !== null &&
    metrics?.preBedWakeWindowMin !== undefined &&
    metrics.preBedWakeWindowMin >= optimalWindow.minMinutes &&
    metrics.preBedWakeWindowMin <= optimalWindow.maxMinutes

  return (
    <section className="surface-card" aria-label="Visual day and night sleep overview">
      <div className="section-header" style={{ alignItems: 'center' }}>
        <div>
          <h2 className="section-title">Day & Night Overview</h2>
          <span className="section-subtitle">Tap any block to adjust time</span>
        </div>
        <div className="sleep-chart-toggle" role="tablist" aria-label="Overview range">
          {(['all', 'day', 'night'] as RibbonScope[]).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={scope === s}
              className={`sleep-toggle-btn ${scope === s ? 'active' : ''}`}
              onClick={() => onChangeScope(s)}
            >
              {s === 'all' ? '24h' : s === 'day' ? 'Day' : 'Night'}
            </button>
          ))}
        </div>
      </div>

      {/* 24h / Day / Night Visual Ribbon */}
      <div className="sleep-ribbon-wrap">
        <div className="sleep-ribbon-track">
          {/* Subtle night background shading from 7:00 PM (1140) to 7:00 AM (1860) */}
          {scope !== 'day' && (
            <div
              className="sleep-ribbon-night-bg"
              style={{
                left: `${toPct(1140)}%`,
                width: `${Math.max(0, toPct(1860) - toPct(1140))}%`,
              }}
            />
          )}

          {/* Wake window subtle bands */}
          {metrics?.wakeWindows.map((ww) => {
            const sMin = timestampToDayClockMinutes(nightDateKey, ww.startTs)
            const eMin = timestampToDayClockMinutes(nightDateKey, ww.endTs)
            if (eMin <= startMin || sMin >= endMin) return null
            const left = toPct(sMin)
            const right = toPct(eMin)
            const w = right - left
            if (w < 2) return null
            return (
              <div
                key={`ww_${ww.index}`}
                className={`sleep-ribbon-ww ${ww.isPreBed ? 'prebed' : ''}`}
                style={{ left: `${left}%`, width: `${w}%` }}
                title={`${ww.label}: ${formatSleepDuration(ww.durationMin)}`}
              >
                {w >= 13 && (
                  <span className="sleep-ribbon-ww-lbl mono-num">
                    {formatSleepDuration(ww.durationMin)}
                  </span>
                )}
              </div>
            )
          })}

          {/* Sleep & Nap blocks (interactive tap to jump to inline time editor) */}
          {allSegments.map((seg, idx) => {
            const sMin = timestampToDayClockMinutes(nightDateKey, seg.startTs)
            const eMin = timestampToDayClockMinutes(nightDateKey, seg.endTs)
            if (eMin <= startMin || sMin >= endMin) return null
            const left = toPct(sMin)
            const right = toPct(eMin)
            const widthPct = Math.max(2.2, right - left)
            const isSelected =
              selectedEventId !== null &&
              (selectedEventId === seg.startEventId || selectedEventId === seg.endEventId)
            const toneClass = seg.isNap ? 'nap' : seg.carried ? 'carried' : 'solo'

            return (
              <button
                key={`seg_${idx}`}
                type="button"
                className={`sleep-ribbon-block ${toneClass} ${isSelected ? 'selected' : ''}`}
                style={{ left: `${left}%`, width: `${widthPct}%` }}
                onClick={() => seg.startEventId && onSelectEvent(seg.startEventId)}
                aria-label={`${seg.isNap ? 'Nap' : 'Night sleep'} ${formatTimeOfDay(seg.startTs)} to ${formatTimeOfDay(seg.endTs)}, ${formatSleepDuration(seg.durationMin)}`}
              >
                {widthPct >= 14 && (
                  <span className="sleep-ribbon-block-lbl mono-num">
                    {formatSleepDuration(seg.durationMin)}
                  </span>
                )}
              </button>
            )
          })}

          {/* Point event markers (night wakings, went to room) */}
          {wakingEvents.map((ev) => {
            const cMin = timestampToDayClockMinutes(nightDateKey, ev.timestamp)
            if (cMin < startMin || cMin > endMin) return null
            const left = toPct(cMin)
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

        {/* Hour tick ruler */}
        <div className="sleep-ribbon-ruler">
          {tickHours.map((t) => (
            <span
              key={t.min}
              className="sleep-ribbon-tick mono-num"
              style={{ left: `${toPct(t.min)}%` }}
            >
              {t.lbl}
            </span>
          ))}
        </div>
      </div>

      {/* Compact Day & Night Summary Strip */}
      <div className="sleep-night-pills" style={{ marginTop: 12, marginBottom: 0 }}>
        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {metrics && metrics.totalNapMin > 0
              ? formatSleepDuration(metrics.totalNapMin)
              : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">
            {metrics && metrics.napCount > 0
              ? `${metrics.napCount} ${metrics.napCount === 1 ? 'nap' : 'naps'}`
              : 'Day naps'}
          </span>
        </div>

        <div className={`sleep-mini-pill ${preBedInSweetSpot ? 'is-sweet-spot' : ''}`}>
          <span className="sleep-mini-pill-val mono-num">
            {metrics?.preBedWakeWindowMin !== null && metrics?.preBedWakeWindowMin !== undefined
              ? formatSleepDuration(metrics.preBedWakeWindowMin)
              : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">
            {preBedInSweetSpot ? 'Pre-bed ✓' : 'Pre-bed WW'}
          </span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {metrics && metrics.totalSleepMin > 0
              ? formatSleepDuration(metrics.totalSleepMin)
              : '—'}
          </span>
          <span className="sleep-mini-pill-lbl">Night sleep</span>
        </div>

        <div className="sleep-mini-pill">
          <span className="sleep-mini-pill-val mono-num">
            {metrics ? metrics.nightWakings : 0}
          </span>
          <span className="sleep-mini-pill-lbl">Wakings</span>
        </div>
      </div>

      {/* Wake window & day state chips when available */}
      {metrics &&
        (metrics.wakeWindows.length > 0 ||
          metrics.isSick !== undefined ||
          metrics.dinnerIntake !== undefined ||
          metrics.isTeething === true) && (
          <div className="sleep-ww-strip">
            {metrics.wakeWindows.map((ww) => (
              <span
                key={ww.index}
                className={`sleep-ww-chip ${ww.isPreBed ? 'prebed' : ''}`}
              >
                <span className="sleep-ww-chip-name">{ww.label}</span>
                <strong className="mono-num">{formatSleepDuration(ww.durationMin)}</strong>
              </span>
            ))}
            {metrics.isSick === true && (
              <span className="sleep-ww-chip state-alert">
                <strong>Sick</strong>
              </span>
            )}
            {metrics.dinnerIntake && (
              <span
                className={`sleep-ww-chip ${
                  metrics.dinnerIntake === 'well'
                    ? 'state-good'
                    : metrics.dinnerIntake === 'little'
                      ? 'state-alert'
                      : ''
                }`}
              >
                <span className="sleep-ww-chip-name">Dinner</span>
                <strong>
                  {metrics.dinnerIntake === 'well'
                    ? 'Ate well'
                    : metrics.dinnerIntake === 'little'
                      ? 'Little'
                      : 'Normal'}
                </strong>
              </span>
            )}
            {metrics.isTeething === true && (
              <span className="sleep-ww-chip state-alert">
                <strong>Teething</strong>
              </span>
            )}
          </div>
        )}
    </section>
  )
}
