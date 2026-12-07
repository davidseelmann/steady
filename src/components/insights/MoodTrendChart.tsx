import { useState } from 'react'
import type { ActivityEntry, MoodEntry } from '../../types/wellness'
import {
  formatFriendlyDate,
  formatTimeOfDay,
  getRecentDateKeys,
  parseLocalDateKey,
  toLocalDateKey,
} from '../../domain/dateUtils'

interface MoodTrendChartProps {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  todayKey?: string
  embedded?: boolean
}

export function MoodTrendChart({
  activities,
  moods,
  todayKey = toLocalDateKey(),
  embedded = false,
}: MoodTrendChartProps) {
  const keys = getRecentDateKeys(todayKey, 14)
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null)

  const moodSumByDate = new Map<string, number>()
  const energySumByDate = new Map<string, number>()
  const countsByDate = new Map<string, number>()
  const minMoodByDate = new Map<string, number>()
  const maxMoodByDate = new Map<string, number>()

  for (const m of moods) {
    moodSumByDate.set(m.dateKey, (moodSumByDate.get(m.dateKey) || 0) + m.mood)
    energySumByDate.set(m.dateKey, (energySumByDate.get(m.dateKey) || 0) + m.energy)
    countsByDate.set(m.dateKey, (countsByDate.get(m.dateKey) || 0) + 1)
    const prevMin = minMoodByDate.get(m.dateKey)
    const prevMax = maxMoodByDate.get(m.dateKey)
    minMoodByDate.set(m.dateKey, prevMin === undefined ? m.mood : Math.min(prevMin, m.mood))
    maxMoodByDate.set(m.dateKey, prevMax === undefined ? m.mood : Math.max(prevMax, m.mood))
  }

  const moveDates = new Set<string>()
  const restoreDates = new Set<string>()
  for (const a of activities) {
    if (a.category === 'run' || a.category === 'strength') moveDates.add(a.dateKey)
    if (a.category === 'stretch' || a.category === 'meditation') restoreDates.add(a.dateKey)
  }

  const width = 360
  const height = 156
  const padLeft = 24
  const padRight = 10
  const padTop = 14
  const padBottom = 40
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const moodPoints: {
    x: number
    y: number
    yMin: number
    yMax: number
    val: number
    energyVal: number
    count: number
    dateKey: string
  }[] = []
  const energyPoints: { x: number; y: number; dateKey: string }[] = []

  keys.forEach((dk, idx) => {
    const x = padLeft + (idx / (keys.length - 1)) * plotW
    const c = countsByDate.get(dk) || 0
    if (c > 0) {
      const avgM = (moodSumByDate.get(dk) || 0) / c
      const avgE = (energySumByDate.get(dk) || 0) / c
      const minM = minMoodByDate.get(dk) ?? avgM
      const maxM = maxMoodByDate.get(dk) ?? avgM
      const yM = padTop + ((5 - avgM) / 4) * plotH
      const yE = padTop + ((5 - avgE) / 4) * plotH
      const yMin = padTop + ((5 - minM) / 4) * plotH
      const yMax = padTop + ((5 - maxM) / 4) * plotH
      moodPoints.push({ x, y: yM, yMin, yMax, val: avgM, energyVal: avgE, count: c, dateKey: dk })
      energyPoints.push({ x, y: yE, dateKey: dk })
    }
  })

  const moodPolyline = moodPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
  const energyPolyline = energyPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')

  const activePoint = selectedDayKey
    ? moodPoints.find((p) => p.dateKey === selectedDayKey)
    : null
  const activeDayActs = selectedDayKey
    ? activities.filter((a) => a.dateKey === selectedDayKey)
    : []
  const activeDayMoods = selectedDayKey
    ? moods
        .filter((m) => m.dateKey === selectedDayKey)
        .sort((a, b) => a.timestamp - b.timestamp)
    : []

  const content = (
    <>
      {!embedded && (
        <div className="section-header">
          <h2 className="section-kicker">14-Day Mood & Energy</h2>
          <span className="section-meta">{moodPoints.length > 0 ? 'Tap point' : '1–5'}</span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
      >
        {[5, 3, 1].map((score) => {
          const y = padTop + ((5 - score) / 4) * plotH
          return (
            <g key={score}>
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
                fontSize="10"
                fill="var(--ink-muted)"
                fontFamily="var(--font-mono)"
              >
                {score}
              </text>
            </g>
          )
        })}

        {energyPoints.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--restore-solid)"
            strokeWidth="1.7"
            strokeDasharray="4 3"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.72"
            points={energyPolyline}
          />
        )}

        {moodPoints.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--reflect-solid)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={moodPolyline}
          />
        )}

        {activePoint && (
          <line
            x1={activePoint.x}
            y1={padTop - 4}
            x2={activePoint.x}
            y2={height - 28}
            stroke="var(--ink-muted)"
            strokeWidth="1"
            strokeDasharray="2 2"
          />
        )}

        {moodPoints.map((p) => {
          const isSel = p.dateKey === selectedDayKey
          return (
            <g
              key={p.dateKey}
              style={{ cursor: 'pointer' }}
              onClick={() =>
                setSelectedDayKey((prev) => (prev === p.dateKey ? null : p.dateKey))
              }
            >
              {p.count > 1 && p.yMin !== p.yMax && (
                <line
                  x1={p.x}
                  y1={p.yMax}
                  x2={p.x}
                  y2={p.yMin}
                  stroke="var(--reflect-solid)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  opacity="0.32"
                />
              )}
              <circle cx={p.x} cy={p.y} r="14" fill="transparent" />
              <circle
                cx={p.x}
                cy={p.y}
                r={isSel ? '5' : '3.6'}
                fill={isSel ? 'var(--reflect-solid)' : 'var(--bg-canvas)'}
                stroke="var(--reflect-solid)"
                strokeWidth="2.2"
              />
            </g>
          )
        })}

        {keys.map((dk, idx) => {
          const x = padLeft + (idx / (keys.length - 1)) * plotW
          const hasMove = moveDates.has(dk)
          const hasRestore = restoreDates.has(dk)
          const dt = parseLocalDateKey(dk)
          const showDayLbl = idx === 0 || idx === 6 || idx === 13

          return (
            <g key={dk}>
              {hasMove && <circle cx={x} cy={height - 25} r="2.7" fill="var(--move-solid)" />}
              {hasRestore && (
                <circle cx={x} cy={height - 17} r="2.7" fill="var(--restore-solid)" />
              )}
              {showDayLbl && (
                <text
                  x={x}
                  y={height - 3}
                  textAnchor={idx === 0 ? 'start' : idx === 13 ? 'end' : 'middle'}
                  fontSize="10"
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

      <div className="heatmap-legend" style={{ marginTop: 6 }}>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--reflect-solid)', borderRadius: '50%' }}
          />
          Mood
        </span>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--restore-solid)', opacity: 0.7 }}
          />
          Energy
        </span>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--move-solid)', borderRadius: '50%' }}
          />
          Move
        </span>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--restore-solid)', borderRadius: '50%' }}
          />
          Restore
        </span>
      </div>

      {activePoint && (
        <div className="inline-callout banner-surface">
          <div className="timeline-body" style={{ width: '100%' }}>
            <span className="timeline-title">
              {formatFriendlyDate(activePoint.dateKey, todayKey)} · Mood{' '}
              <span className="tnum">{activePoint.val.toFixed(1)}</span> · Energy{' '}
              <span className="tnum">{activePoint.energyVal.toFixed(1)}</span>
            </span>
            {activeDayMoods.length > 1 && (
              <span className="timeline-meta tnum">
                {activeDayMoods
                  .map((m) => `${formatTimeOfDay(m.timestamp)}: ${m.mood}/5`)
                  .join(' → ')}
              </span>
            )}
            <span className="timeline-meta">
              {activeDayActs.length > 0
                ? activeDayActs.map((a) => a.label).join(', ')
                : 'Rest day'}
            </span>
          </div>
        </div>
      )}
    </>
  )

  if (embedded) return content

  return (
    <section className="band" aria-label="14-day mood and energy timeline">
      {content}
    </section>
  )
}
