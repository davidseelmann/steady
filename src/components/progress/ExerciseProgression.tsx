import { useMemo, useState } from 'react'
import type { ActivityEntry } from '../../types/wellness'
import { formatDurationShort, parseLocalDateKey } from '../../domain/dateUtils'

interface ExerciseProgressionProps {
  activities: ActivityEntry[]
}

interface TrackableSeries {
  subtype: string
  label: string
  isSeconds: boolean
  sessions: { dateKey: string; value: number }[]
}

export function ExerciseProgression({ activities }: ExerciseProgressionProps) {
  const seriesList = useMemo<TrackableSeries[]>(() => {
    // Aggregate daily volume/best hold per subtype for strength + unstructured runs
    const bySubtype = new Map<
      string,
      { label: string; isSeconds: boolean; byDate: Map<string, number> }
    >()

    for (const act of activities) {
      if (act.category !== 'strength' && act.category !== 'run') continue
      const isSeconds = Boolean(act.durationSec && !act.reps)
      const val = isSeconds
        ? act.durationSec || 0
        : (act.reps || 0) * (act.sets || 1)
      if (val <= 0) continue

      let entry = bySubtype.get(act.subtype)
      if (!entry) {
        entry = { label: act.label, isSeconds, byDate: new Map() }
        bySubtype.set(act.subtype, entry)
      }

      const prev = entry.byDate.get(act.dateKey) || 0
      // For plank/holds take best hold of the day (unless run, where total time makes sense); for reps sum daily volume
      const merged =
        isSeconds && act.category === 'strength' ? Math.max(prev, val) : prev + val
      entry.byDate.set(act.dateKey, merged)
    }

    const list: TrackableSeries[] = []
    for (const [subtype, data] of bySubtype.entries()) {
      const sessions = Array.from(data.byDate.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-7)
        .map(([dateKey, value]) => ({ dateKey, value }))

      if (sessions.length >= 1) {
        list.push({
          subtype,
          label: data.label,
          isSeconds: data.isSeconds,
          sessions,
        })
      }
    }

    list.sort((a, b) => b.sessions.length - a.sessions.length)
    return list
  }, [activities])

  const [selectedSubtype, setSelectedSubtype] = useState<string>('')

  if (seriesList.length === 0) {
    return null
  }

  const activeSeries =
    seriesList.find((s) => s.subtype === selectedSubtype) || seriesList[0]
  const maxVal = Math.max(...activeSeries.sessions.map((s) => s.value), 1)
  const latest = activeSeries.sessions[activeSeries.sessions.length - 1]
  const first = activeSeries.sessions[0]
  const diff = latest.value - first.value

  const fmtVal = (v: number) =>
    activeSeries.isSeconds ? formatDurationShort(v) : `${v}`

  const fmtCompactBarVal = (v: number) => {
    if (!activeSeries.isSeconds) return `${v}`
    if (v < 60) return `${v}s`
    const m = Math.floor(v / 60)
    const s = v % 60
    return s === 0 ? `${m}m` : `${m}:${String(s).padStart(2, '0')}`
  }

  return (
    <section className="surface-card" aria-label="Exercise progression">
      <div className="section-header">
        <h2 className="section-title">Session Progression</h2>
        <span className="section-subtitle">
          {activeSeries.sessions.length > 1 && diff !== 0
            ? `${diff > 0 ? '+' : ''}${fmtVal(diff)} vs. start`
            : `Last ${activeSeries.sessions.length} ${activeSeries.sessions.length === 1 ? 'day' : 'days'}`}
        </span>
      </div>

      {seriesList.length > 1 && (
        <div className="chip-group" style={{ marginBottom: 14 }}>
          {seriesList.map((s) => (
            <button
              key={s.subtype}
              type="button"
              className={`choice-chip ${s.subtype === activeSeries.subtype ? 'selected' : ''}`}
              onClick={() => setSelectedSubtype(s.subtype)}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}

      <div className="progression-bars-wrap">
        {activeSeries.sessions.map((pt) => {
          const heightPct = Math.max(14, Math.round((pt.value / maxVal) * 100))
          const dt = parseLocalDateKey(pt.dateKey)
          const shortDate = `${dt.getMonth() + 1}/${dt.getDate()}`
          const isBest = pt.value === maxVal && activeSeries.sessions.length > 1

          return (
            <div key={pt.dateKey} className="prog-bar-col">
              <span className="prog-bar-val mono-num">{fmtCompactBarVal(pt.value)}</span>
              <div className="prog-bar-track">
                <div
                  className={`prog-bar-fill ${isBest ? 'is-best' : ''}`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>
              <span className="prog-bar-date mono-num">{shortDate}</span>
            </div>
          )
        })}
      </div>
    </section>
  )
}
