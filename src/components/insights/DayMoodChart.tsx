import { useMemo, useState } from 'react'
import type { ActivityEntry, MoodEntry } from '../../types/wellness'
import { formatTimeOfDay } from '../../domain/dateUtils'
import { resolveMoodExerciseContext } from '../../domain/correlations'

interface DayMoodChartProps {
  moods: MoodEntry[]
  activities: ActivityEntry[]
  compact?: boolean
}

const CONTEXT_SHORT: Record<'before_exercise' | 'after_exercise' | 'no_exercise', string> = {
  before_exercise: 'Before exercise',
  after_exercise: 'After exercise',
  no_exercise: 'No exercise',
}

function minutesOfDay(ts: number): number {
  const dt = new Date(ts)
  return dt.getHours() * 60 + dt.getMinutes()
}

function formatHourTick(mins: number): string {
  const h = Math.floor(mins / 60) % 24
  if (h === 0) return '12a'
  if (h === 12) return '12p'
  return h > 12 ? `${h - 12}p` : `${h}a`
}

export function DayMoodChart({ moods, activities, compact = false }: DayMoodChartProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const sortedMoods = useMemo(
    () => [...moods].sort((a, b) => a.timestamp - b.timestamp),
    [moods],
  )
  const sortedActs = useMemo(
    () => [...activities].sort((a, b) => a.timestamp - b.timestamp),
    [activities],
  )

  const actMap = useMemo(() => {
    const map = new Map<string, ActivityEntry>()
    for (const a of sortedActs) map.set(a.id, a)
    return map
  }, [sortedActs])

  if (sortedMoods.length === 0) {
    return null
  }

  const allMins = [
    ...sortedMoods.map((m) => minutesOfDay(m.timestamp)),
    ...sortedActs.map((a) => minutesOfDay(a.timestamp)),
  ]
  const rawMin = Math.min(...allMins)
  const rawMax = Math.max(...allMins)

  // Fit cleanly around the day's events with comfortable visual breathing room
  const startMin = Math.max(0, Math.min(360, Math.floor((rawMin - 45) / 60) * 60))
  const endMin = Math.min(1440, Math.max(1260, Math.ceil((rawMax + 45) / 60) * 60))
  const spanMin = Math.max(180, endMin - startMin)

  const width = 360
  const height = compact ? 132 : 148
  const padLeft = 24
  const padRight = 14
  const padTop = 14
  const padBottom = 34
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const toX = (ts: number) => {
    const m = minutesOfDay(ts)
    const ratio = Math.max(0, Math.min(1, (m - startMin) / spanMin))
    return padLeft + ratio * plotW
  }
  const toY = (score: number) => padTop + ((5 - score) / 4) * plotH

  const moodPts = sortedMoods.map((m) => ({
    entry: m,
    x: toX(m.timestamp),
    yMood: toY(m.mood),
    yEnergy: toY(m.energy),
  }))

  const moodLine = moodPts.map((p) => `${p.x.toFixed(1)},${p.yMood.toFixed(1)}`).join(' ')
  const energyLine = moodPts.map((p) => `${p.x.toFixed(1)},${p.yEnergy.toFixed(1)}`).join(' ')

  // 4 clean hour ticks along the bottom
  const tickCount = 4
  const ticks: { x: number; label: string }[] = []
  for (let i = 0; i < tickCount; i++) {
    const mins = startMin + (spanMin * i) / (tickCount - 1)
    const roundedHour = Math.round(mins / 60) * 60
    const ratio = Math.max(0, Math.min(1, (roundedHour - startMin) / spanMin))
    ticks.push({
      x: padLeft + ratio * plotW,
      label: formatHourTick(roundedHour),
    })
  }

  const activeMood = selectedId
    ? sortedMoods.find((m) => m.id === selectedId) ?? null
    : null

  return (
    <div className="intraday-chart-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
        role="img"
        aria-label="Mood and energy along the day"
      >
        {[5, 3, 1].map((score) => {
          const y = toY(score)
          return (
            <g key={score}>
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
                fontSize="9.5"
                fill="var(--ink-muted)"
                fontFamily="var(--font-mono)"
              >
                {score}
              </text>
            </g>
          )
        })}

        {/* Vertical exercise / restore markers */}
        {sortedActs.map((act) => {
          const x = toX(act.timestamp)
          const isMove = act.category === 'run' || act.category === 'strength'
          const color = isMove ? 'var(--move-solid)' : 'var(--restore-solid)'
          return (
            <g key={act.id}>
              <line
                x1={x}
                y1={padTop - 2}
                x2={x}
                y2={height - padBottom + 6}
                stroke={color}
                strokeWidth="1.2"
                strokeDasharray="2 2"
                opacity="0.55"
              />
              <circle cx={x} cy={height - padBottom + 9} r="3.2" fill={color} />
            </g>
          )
        })}

        {/* Energy dashed line */}
        {moodPts.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--restore-solid)"
            strokeWidth="1.8"
            strokeDasharray="4 3"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.72"
            points={energyLine}
          />
        )}

        {/* Mood solid line */}
        {moodPts.length >= 2 && (
          <polyline
            fill="none"
            stroke="var(--reflect-solid)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={moodLine}
          />
        )}

        {/* Mood points */}
        {moodPts.map((p) => {
          const isSel = p.entry.id === selectedId
          return (
            <g
              key={p.entry.id}
              style={{ cursor: 'pointer' }}
              onClick={() =>
                setSelectedId((prev) => (prev === p.entry.id ? null : p.entry.id))
              }
            >
              <circle cx={p.x} cy={p.yMood} r="12" fill="transparent" />
              <circle
                cx={p.x}
                cy={p.yMood}
                r={isSel ? '5.2' : '3.8'}
                fill={isSel ? 'var(--reflect-solid)' : 'var(--bg-surface)'}
                stroke="var(--reflect-solid)"
                strokeWidth="2.2"
              />
            </g>
          )
        })}

        {/* Hour ticks */}
        {ticks.map((t, idx) => (
          <text
            key={`${t.label}_${idx}`}
            x={t.x}
            y={height - 4}
            textAnchor={idx === 0 ? 'start' : idx === ticks.length - 1 ? 'end' : 'middle'}
            fontSize="9"
            fill="var(--ink-muted)"
            fontFamily="var(--font-mono)"
          >
            {t.label}
          </text>
        ))}
      </svg>

      <div className="heatmap-legend" style={{ marginTop: 6 }}>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--reflect-solid)', borderRadius: '50%' }}
          />{' '}
          Mood
        </span>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--restore-solid)', opacity: 0.7 }}
          />{' '}
          Energy
        </span>
        {sortedActs.some((a) => a.category === 'run' || a.category === 'strength') && (
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{ background: 'var(--move-solid)', borderRadius: '50%' }}
            />{' '}
            Exercise
          </span>
        )}
      </div>

      {activeMood && (
        <div className="instant-repeat-bar" style={{ marginTop: 8 }}>
          <div className="timeline-body">
            <span className="timeline-title">
              {formatTimeOfDay(activeMood.timestamp)} · Mood {activeMood.mood}/5 · Energy{' '}
              {activeMood.energy}/5
            </span>
            <span className="timeline-meta">
              {activeMood.linkedActivityId && actMap.get(activeMood.linkedActivityId)
                ? `After ${actMap.get(activeMood.linkedActivityId)!.label}`
                : CONTEXT_SHORT[resolveMoodExerciseContext(activeMood, sortedActs)]}
              {activeMood.note ? ` · “${activeMood.note}”` : ''}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
