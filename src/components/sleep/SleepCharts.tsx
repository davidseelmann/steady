import { useState } from 'react'
import type { SleepAnalyticsReport, SleepNightMetrics } from '../../types/wellness'
import {
  formatFriendlyDate,
  getRecentDateKeys,
  parseLocalDateKey,
  toLocalDateKey,
} from '../../domain/dateUtils'
import {
  formatNightMinutes,
  formatSleepDuration,
} from '../../domain/sleepAnalytics'
import { DAUGHTER_MOOD_OPTIONS } from '../../db/seedPresets'

interface SleepChartsProps {
  analytics: SleepAnalyticsReport
  todayKey?: string
  onSelectNight?: (nightDateKey: string) => void
}

type ChartMode = 'schedule' | 'duration'

function moodLabel(score?: number): string {
  if (!score) return '—'
  return DAUGHTER_MOOD_OPTIONS.find((m) => m.score === score)?.label ?? `${score}/5`
}

export function SleepCharts({
  analytics,
  todayKey = toLocalDateKey(),
  onSelectNight,
}: SleepChartsProps) {
  const [mode, setMode] = useState<ChartMode>('schedule')
  const [selectedNightKey, setSelectedNightKey] = useState<string | null>(null)

  const keys = getRecentDateKeys(todayKey, 14)
  const metricsMap = new Map<string, SleepNightMetrics>()
  for (const m of analytics.nightMetrics) {
    metricsMap.set(m.nightDateKey, m)
  }

  const activeMetric = selectedNightKey ? metricsMap.get(selectedNightKey) : null

  // Schedule chart bounds in minutes from noon: default 6:00 PM (360) to 9:00 AM (1260)
  let minScheduleY = 390 // 6:30 PM
  let maxScheduleY = 1200 // 8:00 AM
  for (const dk of keys) {
    const m = metricsMap.get(dk)
    if (!m) continue
    if (m.wentToRoomMin !== null) minScheduleY = Math.min(minScheduleY, m.wentToRoomMin - 30)
    if (m.firstAsleepMin !== null) minScheduleY = Math.min(minScheduleY, m.firstAsleepMin - 30)
    if (m.finalWakeMin !== null) maxScheduleY = Math.max(maxScheduleY, m.finalWakeMin + 30)
    for (const seg of m.sleepSegments) {
      minScheduleY = Math.min(minScheduleY, seg.startMinFromNoon - 30)
      maxScheduleY = Math.max(maxScheduleY, seg.endMinFromNoon + 30)
    }
  }
  // Round to clean hour boundaries
  minScheduleY = Math.floor(minScheduleY / 60) * 60
  maxScheduleY = Math.ceil(maxScheduleY / 60) * 60
  const scheduleSpan = Math.max(120, maxScheduleY - minScheduleY)

  const width = 360
  const height = 186
  const padLeft = 36
  const padRight = 12
  const padTop = 14
  const padBottom = 26
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const colStep = plotW / keys.length

  const yForScheduleMin = (min: number) =>
    padTop + ((min - minScheduleY) / scheduleSpan) * plotH

  // Grid hour ticks for schedule chart (every 3 hours)
  const scheduleTicks: number[] = []
  for (let t = minScheduleY; t <= maxScheduleY; t += 180) {
    scheduleTicks.push(t)
  }

  // Duration chart bounds: 0 to max(13h, maxSleep + 1h)
  const maxSleepHours = Math.max(
    12,
    Math.ceil(
      Math.max(...keys.map((dk) => (metricsMap.get(dk)?.totalSleepMin ?? 0) / 60), 0) + 1,
    ),
  )

  const moodPoints: { x: number; y: number; dateKey: string; mood: number }[] = []
  keys.forEach((dk, idx) => {
    const m = metricsMap.get(dk)
    if (m?.morningMood !== undefined) {
      const x = padLeft + idx * colStep + colStep / 2
      const y = padTop + ((5 - m.morningMood) / 4) * plotH
      moodPoints.push({ x, y, dateKey: dk, mood: m.morningMood })
    }
  })
  const moodPolyline = moodPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

  return (
    <section className="surface-card" aria-label="14-day sleep graphs">
      <div className="section-header" style={{ alignItems: 'center' }}>
        <div>
          <h2 className="section-title">14-Day Sleep Pattern</h2>
          <span className="section-subtitle">
            {analytics.nightsWithSleep > 0 ? 'Tap any night for details' : 'Log nights to see trends'}
          </span>
        </div>
        <div className="sleep-chart-toggle" role="tablist" aria-label="Chart view">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'schedule'}
            className={`sleep-toggle-btn ${mode === 'schedule' ? 'active' : ''}`}
            onClick={() => setMode('schedule')}
          >
            Schedule
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'duration'}
            className={`sleep-toggle-btn ${mode === 'duration' ? 'active' : ''}`}
            onClick={() => setMode('duration')}
          >
            Hours
          </button>
        </div>
      </div>

      {mode === 'schedule' ? (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
        >
          {/* Horizontal hour gridlines */}
          {scheduleTicks.map((tickMin) => {
            const y = yForScheduleMin(tickMin)
            const totalDayMin = (((12 * 60 + tickMin) % 1440) + 1440) % 1440
            const h24 = Math.floor(totalDayMin / 60)
            const label =
              h24 === 0 ? '12a' : h24 === 12 ? '12p' : h24 > 12 ? `${h24 - 12}p` : `${h24}a`
            return (
              <g key={tickMin}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--hairline-strong)"
                  strokeDasharray="3 3"
                />
                <text
                  x={4}
                  y={y + 3.5}
                  fontSize="9"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {label}
                </text>
              </g>
            )
          })}

          {/* Median fell-asleep & median wake-up reference lines */}
          {analytics.medianFellAsleepMin !== null && (
            <line
              x1={padLeft}
              y1={yForScheduleMin(analytics.medianFellAsleepMin)}
              x2={width - padRight}
              y2={yForScheduleMin(analytics.medianFellAsleepMin)}
              stroke="var(--sleep-solid)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
              opacity="0.7"
            />
          )}
          {analytics.medianWakeTimeMin !== null && (
            <line
              x1={padLeft}
              y1={yForScheduleMin(analytics.medianWakeTimeMin)}
              x2={width - padRight}
              y2={yForScheduleMin(analytics.medianWakeTimeMin)}
              stroke="var(--reflect-solid)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
              opacity="0.7"
            />
          )}

          {/* Night columns */}
          {keys.map((dk, idx) => {
            const m = metricsMap.get(dk)
            const cx = padLeft + idx * colStep + colStep / 2
            const barW = Math.max(8, colStep * 0.56)
            const isSel = dk === selectedNightKey
            const dt = parseLocalDateKey(dk)
            const showDayLbl = idx === 0 || idx === 6 || idx === 13

            return (
              <g
                key={dk}
                style={{ cursor: m?.hasSleepData ? 'pointer' : 'default' }}
                onClick={() => {
                  if (!m?.hasSleepData) return
                  setSelectedNightKey((prev) => (prev === dk ? null : dk))
                }}
              >
                {/* Invisible generous tap target */}
                <rect
                  x={padLeft + idx * colStep}
                  y={padTop}
                  width={colStep}
                  height={plotH}
                  fill={isSel ? 'var(--sleep-soft)' : 'transparent'}
                  rx="4"
                />

                {/* Went-to-room marker dot */}
                {m && m.wentToRoomMin !== null && (
                  <circle
                    cx={cx}
                    cy={yForScheduleMin(m.wentToRoomMin)}
                    r="2.4"
                    fill="var(--ink-muted)"
                  />
                )}

                {/* Asleep segment bars */}
                {m?.sleepSegments.map((seg, sIdx) => {
                  const y1 = yForScheduleMin(seg.startMinFromNoon)
                  const y2 = yForScheduleMin(seg.endMinFromNoon)
                  const segH = Math.max(3, y2 - y1)
                  return (
                    <rect
                      key={`${dk}_${sIdx}`}
                      x={cx - barW / 2}
                      y={y1}
                      width={barW}
                      height={segH}
                      rx="3.5"
                      fill={seg.carried ? 'var(--move-solid)' : 'var(--sleep-solid)'}
                      opacity={isSel ? 1 : 0.86}
                    />
                  )
                })}

                {/* Sparse date labels */}
                {showDayLbl && (
                  <text
                    x={cx}
                    y={height - 6}
                    textAnchor={idx === 0 ? 'start' : idx === 13 ? 'end' : 'middle'}
                    fontSize="9"
                    fill="var(--ink-muted)"
                  >
                    {dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
        >
          {/* Horizontal hour lines (4h, 8h, 12h) */}
          {[4, 8, 12].map((hr) => {
            if (hr > maxSleepHours) return null
            const y = padTop + ((maxSleepHours - hr) / maxSleepHours) * plotH
            return (
              <g key={hr}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--hairline-strong)"
                  strokeDasharray="3 3"
                />
                <text
                  x={6}
                  y={y + 3.5}
                  fontSize="9"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {hr}h
                </text>
              </g>
            )
          })}

          {/* Total sleep bars */}
          {keys.map((dk, idx) => {
            const m = metricsMap.get(dk)
            const cx = padLeft + idx * colStep + colStep / 2
            const barW = Math.max(8, colStep * 0.56)
            const hours = (m?.totalSleepMin ?? 0) / 60
            const barH = (hours / maxSleepHours) * plotH
            const y = padTop + plotH - barH
            const isSel = dk === selectedNightKey
            const dt = parseLocalDateKey(dk)
            const showDayLbl = idx === 0 || idx === 6 || idx === 13

            return (
              <g
                key={dk}
                style={{ cursor: m?.hasSleepData ? 'pointer' : 'default' }}
                onClick={() => {
                  if (!m?.hasSleepData) return
                  setSelectedNightKey((prev) => (prev === dk ? null : dk))
                }}
              >
                <rect
                  x={padLeft + idx * colStep}
                  y={padTop}
                  width={colStep}
                  height={plotH}
                  fill={isSel ? 'var(--sleep-soft)' : 'transparent'}
                  rx="4"
                />
                {hours > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(3, barH)}
                    rx="3.5"
                    fill="var(--sleep-solid)"
                    opacity={isSel ? 1 : 0.78}
                  />
                )}
                {showDayLbl && (
                  <text
                    x={cx}
                    y={height - 6}
                    textAnchor={idx === 0 ? 'start' : idx === 13 ? 'end' : 'middle'}
                    fontSize="9"
                    fill="var(--ink-muted)"
                  >
                    {dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </text>
                )}
              </g>
            )
          })}

          {/* Median total sleep dashed line */}
          {analytics.medianTotalSleepMin !== null && (
            <line
              x1={padLeft}
              y1={
                padTop +
                ((maxSleepHours - analytics.medianTotalSleepMin / 60) / maxSleepHours) * plotH
              }
              x2={width - padRight}
              y2={
                padTop +
                ((maxSleepHours - analytics.medianTotalSleepMin / 60) / maxSleepHours) * plotH
              }
              stroke="var(--ink-primary)"
              strokeWidth="1.4"
              strokeDasharray="4 3"
              opacity="0.65"
            />
          )}

          {/* Morning mood overlay line & dots */}
          {moodPoints.length >= 2 && (
            <polyline
              fill="none"
              stroke="var(--reflect-solid)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={moodPolyline}
            />
          )}
          {moodPoints.map((p) => (
            <circle
              key={p.dateKey}
              cx={p.x}
              cy={p.y}
              r="3"
              fill="var(--bg-surface)"
              stroke="var(--reflect-solid)"
              strokeWidth="2"
            />
          ))}
        </svg>
      )}

      {/* Legend */}
      <div className="heatmap-legend" style={{ marginTop: 8 }}>
        {mode === 'schedule' ? (
          <>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
              Not carried
            </span>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
              Carried
            </span>
            <span className="legend-swatch">
              <span
                className="swatch-box"
                style={{ background: 'var(--ink-muted)', borderRadius: '50%' }}
              />
              In room
            </span>
          </>
        ) : (
          <>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
              Total sleep
            </span>
            <span className="legend-swatch">
              <span
                className="swatch-box"
                style={{ background: 'var(--reflect-solid)', borderRadius: '50%' }}
              />
              Morning mood
            </span>
            {analytics.medianTotalSleepMin !== null && (
              <span className="legend-swatch mono-num">
                --- Median {formatSleepDuration(analytics.medianTotalSleepMin)}
              </span>
            )}
          </>
        )}
      </div>

      {/* Tap-to-inspect detail strip */}
      {activeMetric && (
        <div className="instant-repeat-bar" style={{ marginTop: 12 }}>
          <div className="timeline-body">
            <span className="timeline-title">
              {formatFriendlyDate(activeMetric.nightDateKey, todayKey)} ·{' '}
              {activeMetric.totalSleepMin > 0
                ? formatSleepDuration(activeMetric.totalSleepMin)
                : 'In progress'}
            </span>
            <span className="timeline-meta">
              {activeMetric.firstAsleepMin !== null
                ? `Asleep ${formatNightMinutes(activeMetric.firstAsleepMin)}`
                : 'No sleep start'}
              {activeMetric.finalWakeMin !== null
                ? ` → Up ${formatNightMinutes(activeMetric.finalWakeMin)}`
                : ''}
              {' · '}
              {activeMetric.nightWakings} {activeMetric.nightWakings === 1 ? 'waking' : 'wakings'}
              {' · '}
              {activeMetric.anyCarried ? 'Carried' : 'Not carried'}
              {activeMetric.morningMood ? ` · AM ${moodLabel(activeMetric.morningMood)}` : ''}
            </span>
          </div>
          {onSelectNight && (
            <button
              type="button"
              className="pill-action-btn"
              onClick={() => onSelectNight(activeMetric.nightDateKey)}
            >
              Open
            </button>
          )}
        </div>
      )}
    </section>
  )
}
