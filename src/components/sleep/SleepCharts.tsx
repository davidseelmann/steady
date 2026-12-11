import { useState } from 'react'
import type { SleepAnalyticsReport, SleepNightMetrics } from '../../types/wellness'
import type { CanonicalSleepCycle } from '../../domain/analytics'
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
  cycles?: CanonicalSleepCycle[]
  todayKey?: string
  onSelectNight?: (nightDateKey: string) => void
}

type ChartMode = 'score' | 'schedule' | 'duration' | 'stretch'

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
  cycles,
  todayKey = toLocalDateKey(),
  onSelectNight,
}: SleepChartsProps) {
  const hasRigorousCycles = Boolean(cycles)
  const [mode, setMode] = useState<ChartMode>(hasRigorousCycles ? 'schedule' : 'score')
  const [selectedNightKey, setSelectedNightKey] = useState<string | null>(null)

  const keys = getRecentDateKeys(todayKey, 14)
  const metricsMap = new Map<string, SleepNightMetrics>()
  for (const m of analytics.nightMetrics) {
    metricsMap.set(m.nightDateKey, m)
  }
  const cycleMap = new Map<string, CanonicalSleepCycle>()
  if (cycles) {
    for (const c of cycles) cycleMap.set(c.dateKey, c)
  }

  const activeMetric = selectedNightKey ? metricsMap.get(selectedNightKey) : null
  const activeCycle = selectedNightKey ? cycleMap.get(selectedNightKey) : null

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
  const height = 180
  const padLeft = 40
  const padRight = 8
  const padTop = 12
  const padBottom = 26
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

  const maxStretchHours = Math.max(
    8,
    Math.ceil(
      Math.max(
        ...keys.map((dk) => {
          const c = cycleMap.get(dk)
          const m = metricsMap.get(dk)
          const best = hasRigorousCycles ? (c?.longestStretchMin ?? 0) : (m?.longestStretchMin ?? 0)
          return best / 60
        }),
        0,
      ) + 1,
    ),
  )

  const moodPoints: { x: number; y: number; dateKey: string; mood: number }[] = []
  keys.forEach((dk, idx) => {
    const m = metricsMap.get(dk)
    const c = cycleMap.get(dk)
    const amMood = hasRigorousCycles ? c?.nextMorningMood : m?.morningMood
    if (amMood !== undefined) {
      const x = padLeft + idx * colStep + colStep / 2
      const y = padTop + ((5 - amMood) / 4) * plotH
      moodPoints.push({ x, y, dateKey: dk, mood: amMood })
    }
  })
  const moodPolyline = moodPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

  return (
    <section className="band" aria-label="14-day sleep graphs">
      <div className="section-header">
        <h2 className="section-kicker">14-Day Pattern</h2>
        <span className="section-meta">
          {analytics.nightsWithSleep > 0 ? 'Tap bar' : 'No nights yet'}
        </span>
      </div>

      <div
        className={`seg-track ${hasRigorousCycles ? 'cols-3' : 'cols-4'}`}
        role="tablist"
        aria-label="Chart view"
        style={{ marginBottom: 14 }}
      >
        {!hasRigorousCycles && (
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'score'}
            className={`seg-btn ${mode === 'score' ? 'active' : ''}`}
            onClick={() => setMode('score')}
          >
            Score
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'schedule'}
          className={`seg-btn ${mode === 'schedule' ? 'active' : ''}`}
          onClick={() => setMode('schedule')}
        >
          Schedule
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'duration'}
          className={`seg-btn ${mode === 'duration' ? 'active' : ''}`}
          onClick={() => setMode('duration')}
        >
          Hours
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'stretch'}
          className={`seg-btn ${mode === 'stretch' ? 'active' : ''}`}
          onClick={() => setMode('stretch')}
        >
          Stretch
        </button>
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
                  stroke="var(--rule-strong)"
                  strokeDasharray="3 3"
                />
                <text
                  x={4}
                  y={y + 3.5}
                  fontSize="9.5"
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
                    rx="3"
                    fill={scoreColor(score)}
                    opacity={isSel ? 1 : 0.88}
                  />
                )}
                {showDayLbl && (
                  <text
                    x={cx}
                    y={height - 5}
                    textAnchor={idx === 0 ? 'start' : idx === 13 ? 'end' : 'middle'}
                    fontSize="9"
                    fill="var(--ink-muted)"
                    fontFamily="var(--font-mono)"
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
              strokeWidth="1.2"
              strokeDasharray="4 3"
              opacity="0.6"
            />
          )}
        </svg>
      ) : mode === 'schedule' ? (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
        >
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
                  stroke="var(--rule-strong)"
                  strokeDasharray="3 3"
                />
                <text
                  x={2}
                  y={y + 3.5}
                  fontSize="9.5"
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
                  <circle cx={cx} cy={yForScheduleMin(m.wentToRoomMin)} r="2.4" fill="var(--ink-muted)" />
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
                        fill="var(--sleep-solid)"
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
                    fontFamily="var(--font-mono)"
                  >
                    {dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      ) : mode === 'duration' ? (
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
                  stroke="var(--rule-strong)"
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
                    rx="3"
                    fill="var(--sleep-solid)"
                    opacity={isSel ? 1 : 0.8}
                  />
                )}
                {showDayLbl && (
                  <text
                    x={cx}
                    y={height - 5}
                    textAnchor={idx === 0 ? 'start' : idx === 13 ? 'end' : 'middle'}
                    fontSize="9"
                    fill="var(--ink-muted)"
                    fontFamily="var(--font-mono)"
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
              strokeWidth="1.3"
              strokeDasharray="4 3"
              opacity="0.6"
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
              fill="var(--bg-canvas)"
              stroke="var(--reflect-solid)"
              strokeWidth="2"
            />
          ))}
        </svg>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
          role="img"
          aria-label="14-day longest uninterrupted sleep stretch and first stretch"
        >
          {[3, 6, 9, 12].map((hr) => {
            if (hr > maxStretchHours) return null
            const y = padTop + ((maxStretchHours - hr) / maxStretchHours) * plotH
            return (
              <g key={hr}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--rule-strong)"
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
            const c = cycleMap.get(dk)
            const cx = padLeft + idx * colStep + colStep / 2
            const barW = Math.max(8, colStep * 0.56)
            const longestMin = hasRigorousCycles
              ? (c?.longestStretchMin ?? 0)
              : (m?.longestStretchMin ?? 0)
            const firstMin = hasRigorousCycles ? (c?.firstStretchMin ?? 0) : longestMin
            const longestH = longestMin / 60
            const firstH = firstMin / 60
            const barH = (longestH / maxStretchHours) * plotH
            const y = padTop + plotH - barH
            const firstY = padTop + plotH - (firstH / maxStretchHours) * plotH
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
                {longestH > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(3, barH)}
                    rx="3"
                    fill={longestH >= 6 ? 'var(--restore-solid)' : 'var(--sleep-solid)'}
                    opacity={isSel ? 1 : 0.85}
                  />
                )}
                {firstH > 0 && (
                  <circle
                    cx={cx}
                    cy={firstY}
                    r="2.8"
                    fill="var(--bg-canvas)"
                    stroke="var(--reflect-solid)"
                    strokeWidth="1.8"
                  />
                )}
                {showDayLbl && (
                  <text
                    x={cx}
                    y={height - 5}
                    textAnchor={idx === 0 ? 'start' : idx === 13 ? 'end' : 'middle'}
                    fontSize="9"
                    fill="var(--ink-muted)"
                    fontFamily="var(--font-mono)"
                  >
                    {dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </text>
                )}
              </g>
            )
          })}

          {analytics.medianLongestStretchMin !== null && (
            <line
              x1={padLeft}
              y1={
                padTop +
                ((maxStretchHours - analytics.medianLongestStretchMin / 60) / maxStretchHours) *
                  plotH
              }
              x2={width - padRight}
              y2={
                padTop +
                ((maxStretchHours - analytics.medianLongestStretchMin / 60) / maxStretchHours) *
                  plotH
              }
              stroke="var(--ink-primary)"
              strokeWidth="1.3"
              strokeDasharray="4 3"
              opacity="0.6"
            />
          )}
        </svg>
      )}

      <div className="heatmap-legend" style={{ marginTop: 8 }}>
        {mode === 'score' ? (
          <>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} />
              80+
            </span>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
              65+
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
              Solo
            </span>
            <span className="legend-swatch">
              <span
                className="swatch-box"
                style={{
                  background: 'var(--sleep-solid)',
                  borderTop: '2.5px solid var(--move-solid)',
                }}
              />
              Walked
            </span>
            <span className="legend-swatch">
              <span
                className="swatch-box"
                style={{ background: 'var(--ink-muted)', borderRadius: '50%' }}
              />
              Room
            </span>
          </>
        ) : mode === 'duration' ? (
          <>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
              Night
            </span>
            <span className="legend-swatch">
              <span
                className="swatch-box"
                style={{ background: 'var(--reflect-solid)', borderRadius: '50%' }}
              />
              AM mood
            </span>
          </>
        ) : (
          <>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} />
              6h+ stretch
            </span>
            <span className="legend-swatch">
              <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
              &lt;6h stretch
            </span>
            <span className="legend-swatch">
              <span
                className="swatch-box"
                style={{
                  background: 'var(--bg-canvas)',
                  border: '1.8px solid var(--reflect-solid)',
                  borderRadius: '50%',
                }}
              />
              1st stretch
            </span>
          </>
        )}
      </div>

      {activeMetric && (
        <div className="inline-callout banner-surface">
          <div className="timeline-body">
            <span className="timeline-title">
              {formatFriendlyDate(activeMetric.nightDateKey, todayKey)} ·{' '}
              {!hasRigorousCycles && activeMetric.nightScore !== null
                ? `${activeMetric.nightScore}/100 · `
                : ''}
              {hasRigorousCycles && activeCycle
                ? activeCycle.isCompleteNight && activeCycle.nightSleepMin !== null
                  ? formatSleepDuration(activeCycle.nightSleepMin)
                  : 'In progress'
                : activeMetric.totalSleepMin > 0
                  ? formatSleepDuration(activeMetric.totalSleepMin)
                  : 'In progress'}
            </span>
            <span className="timeline-meta tnum">
              {activeMetric.firstAsleepMin !== null
                ? formatNightMinutes24h(activeMetric.firstAsleepMin)
                : '—'}
              {activeMetric.finalWakeMin !== null
                ? `–${formatNightMinutes24h(activeMetric.finalWakeMin)}`
                : ''}
              {' · '}
              {hasRigorousCycles && activeCycle
                ? `${activeCycle.wakingCount ?? 0} ${(activeCycle.wakingCount ?? 0) === 1 ? 'waking' : 'wakings'}${activeCycle.wasoMin ? ` (${activeCycle.wasoMin}m awake)` : ''}${activeCycle.longestStretchMin ? ` · best ${formatSleepDuration(activeCycle.longestStretchMin)}` : ''}`
                : `${activeMetric.nightWakings} ${activeMetric.nightWakings === 1 ? 'waking' : 'wakings'}`}
              {activeMetric.totalWalkingMin > 0
                ? ` · ${formatSleepDuration(activeMetric.totalWalkingMin)} walk`
                : activeMetric.anyCarried
                  ? ' · Walked'
                  : ' · Solo'}
              {hasRigorousCycles
                ? activeCycle?.nextMorningMood
                  ? ` · Next AM ${moodLabel(activeCycle.nextMorningMood)}`
                  : ''
                : activeMetric.morningMood
                  ? ` · ${moodLabel(activeMetric.morningMood)}`
                  : ''}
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
