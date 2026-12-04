import { useState } from 'react'
import type { SleepAnalyticsReport, SleepNightMetrics } from '../../types/wellness'
import {
  formatFriendlyDate,
  getRecentDateKeys,
  parseLocalDateKey,
  toLocalDateKey,
} from '../../domain/dateUtils'
import {
  formatNightMinutes24h,
  formatSleepDuration,
} from '../../domain/sleepAnalytics'
import { DAUGHTER_MOOD_OPTIONS } from '../../db/seedPresets'

interface SleepChartsProps {
  analytics: SleepAnalyticsReport
  todayKey?: string
  onSelectNight?: (nightDateKey: string) => void
}

type ChartMode = 'score' | 'schedule' | 'duration'

function moodLabel(score?: number): string {
  if (!score) return '—'
  return DAUGHTER_MOOD_OPTIONS.find((m) => m.score === score)?.label ?? `${score}/5`
}

function scoreColor(score: number): string {
  if (score >= 80) return 'var(--restore-solid)'
  if (score >= 65) return 'var(--sleep-solid)'
  if (score >= 45) return 'var(--reflect-solid)'
  return 'var(--move-solid)'
}

export function SleepCharts({
  analytics,
  todayKey = toLocalDateKey(),
  onSelectNight,
}: SleepChartsProps) {
  const [mode, setMode] = useState<ChartMode>('score')
  const [selectedNightKey, setSelectedNightKey] = useState<string | null>(null)

  const keys = getRecentDateKeys(todayKey, 14)
  const metricsMap = new Map<string, SleepNightMetrics>()
  for (const m of analytics.nightMetrics) {
    metricsMap.set(m.nightDateKey, m)
  }

  const activeMetric = selectedNightKey ? metricsMap.get(selectedNightKey) : null

  // Schedule chart bounds in minutes from noon: default 18:30 (390) to 08:00 (1200)
  let minScheduleY = 390
  let maxScheduleY = 1200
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
  minScheduleY = Math.floor(minScheduleY / 60) * 60
  maxScheduleY = Math.ceil(maxScheduleY / 60) * 60
  const scheduleSpan = Math.max(120, maxScheduleY - minScheduleY)

  const width = 360
  const height = 182
  const padLeft = 40
  const padRight = 10
  const padTop = 14
  const padBottom = 24
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom
  const colStep = plotW / keys.length

  const yForScheduleMin = (min: number) =>
    padTop + ((min - minScheduleY) / scheduleSpan) * plotH

  const scheduleTicks: number[] = []
  for (let t = minScheduleY; t <= maxScheduleY; t += 180) {
    scheduleTicks.push(t)
  }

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
      <div className="section-header" style={{ alignItems: 'center', gap: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="section-title">14-Day Pattern</h2>
          <span className="section-subtitle">
            {analytics.nightsWithSleep > 0 ? 'Tap bar for details' : 'Log nights to see trends'}
          </span>
        </div>
        <div className="sleep-chart-toggle compact-toggle" role="tablist" aria-label="Chart view" style={{ flexShrink: 0 }}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'score'}
            className={`sleep-toggle-btn ${mode === 'score' ? 'active' : ''}`}
            onClick={() => setMode('score')}
          >
            Score
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'schedule'}
            className={`sleep-toggle-btn ${mode === 'schedule' ? 'active' : ''}`}
            onClick={() => setMode('schedule')}
          >
            Sched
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

      {mode === 'score' ? (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
        >
          {[40, 70, 100].map((val) => {
            const y = padTop + ((100 - val) / 100) * plotH
            return (
              <g key={val}>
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
                  fontSize="8.5"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {val}
                </text>
              </g>
            )
          })}

          {keys.map((dk, idx) => {
            const m = metricsMap.get(dk)
            const cx = padLeft + idx * colStep + colStep / 2
            const barW = Math.max(8, colStep * 0.56)
            const score = m?.nightScore ?? null
            const barH = score !== null ? (score / 100) * plotH : 0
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
                {score !== null && (
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(4, barH)}
                    rx="3.5"
                    fill={scoreColor(score)}
                    opacity={isSel ? 1 : 0.85}
                  />
                )}
                {showDayLbl && (
                  <text
                    x={cx}
                    y={height - 5}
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

          {analytics.factorModel.avgScore !== null && (
            <line
              x1={padLeft}
              y1={padTop + ((100 - analytics.factorModel.avgScore) / 100) * plotH}
              x2={width - padRight}
              y2={padTop + ((100 - analytics.factorModel.avgScore) / 100) * plotH}
              stroke="var(--ink-primary)"
              strokeWidth="1.3"
              strokeDasharray="4 3"
              opacity="0.65"
            />
          )}
        </svg>
      ) : mode === 'schedule' ? (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
        >
          {/* Horizontal 24-hour gridlines */}
          {scheduleTicks.map((tickMin) => {
            const y = yForScheduleMin(tickMin)
            const label = formatNightMinutes24h(tickMin)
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
                  x={2}
                  y={y + 3.5}
                  fontSize="8.5"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {label}
                </text>
              </g>
            )
          })}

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
                <rect
                  x={padLeft + idx * colStep}
                  y={padTop}
                  width={colStep}
                  height={plotH}
                  fill={isSel ? 'var(--sleep-soft)' : 'transparent'}
                  rx="4"
                />

                {m && m.wentToRoomMin !== null && (
                  <circle
                    cx={cx}
                    cy={yForScheduleMin(m.wentToRoomMin)}
                    r="2.4"
                    fill="var(--ink-muted)"
                  />
                )}

                {m?.sleepSegments.map((seg, sIdx) => {
                  const y1 = yForScheduleMin(seg.startMinFromNoon)
                  const y2 = yForScheduleMin(seg.endMinFromNoon)
                  const segH = Math.max(3, y2 - y1)
                  return (
                    <g key={`${dk}_${sIdx}`}>
                      <rect
                        x={cx - barW / 2}
                        y={y1}
                        width={barW}
                        height={segH}
                        rx="3"
                        fill={seg.carried ? 'hsl(214, 34%, 46%)' : 'var(--sleep-solid)'}
                        opacity={isSel ? 1 : 0.88}
                      />
                      {seg.carried && (
                        <rect
                          x={cx - barW / 2}
                          y={y1}
                          width={barW}
                          height={Math.min(3, segH)}
                          rx="1.5"
                          fill="var(--move-solid)"
                        />
                      )}
                    </g>
                  )
                })}

                {showDayLbl && (
                  <text
                    x={cx}
                    y={height - 5}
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
                    y={height - 5}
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
        {mode === 'score' ? (
          <>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} />
              Great (80+)
            </span>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
              Good (65+)
            </span>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--reflect-solid)' }} />
              Fair
            </span>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
              Rough
            </span>
          </>
        ) : mode === 'schedule' ? (
          <>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
              Solo sleep
            </span>
            <span className="legend-swatch">
              <span
                className="swatch-box"
                style={{
                  background: 'hsl(214, 34%, 46%)',
                  borderTop: '2.5px solid var(--move-solid)',
                }}
              />
              Walked onset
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
              Night sleep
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
                --- Med {formatSleepDuration(analytics.medianTotalSleepMin)}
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
              {activeMetric.nightScore !== null ? `Score ${activeMetric.nightScore}/100 · ` : ''}
              {activeMetric.totalSleepMin > 0
                ? formatSleepDuration(activeMetric.totalSleepMin)
                : 'In progress'}
            </span>
            <span className="timeline-meta mono-num">
              {activeMetric.firstAsleepMin !== null
                ? `${formatNightMinutes24h(activeMetric.firstAsleepMin)}`
                : 'No start'}
              {activeMetric.finalWakeMin !== null
                ? `–${formatNightMinutes24h(activeMetric.finalWakeMin)}`
                : ''}
              {' · '}
              {activeMetric.nightWakings} {activeMetric.nightWakings === 1 ? 'waking' : 'wakings'}
              {activeMetric.totalAwakeNightMin > 0
                ? ` (${formatSleepDuration(activeMetric.totalAwakeNightMin)} awake)`
                : ''}
              {activeMetric.totalWalkingMin > 0
                ? ` · ${formatSleepDuration(activeMetric.totalWalkingMin)} walked`
                : activeMetric.anyCarried
                  ? ' · Walked'
                  : ' · Solo'}
              {activeMetric.morningMood ? ` · AM ${moodLabel(activeMetric.morningMood)}` : ''}
            </span>
            {activeMetric.nightScoreBreakdown && (
              <span className="timeline-meta mono-num" style={{ opacity: 0.85, fontSize: '0.67rem' }}>
                Walk {Math.round(activeMetric.nightScoreBreakdown.walkingPts)}/28 · Awake{' '}
                {Math.round(activeMetric.nightScoreBreakdown.awakePts)}/25 · Sleep{' '}
                {Math.round(activeMetric.nightScoreBreakdown.sleepPts)}/25 · Wakes{' '}
                {Math.round(activeMetric.nightScoreBreakdown.wakingPts)}/12
              </span>
            )}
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
