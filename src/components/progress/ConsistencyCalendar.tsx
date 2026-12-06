import { useState } from 'react'
import { Shield } from 'lucide-react'
import type { ActivityEntry, MoodEntry, StreakSummary } from '../../types/wellness'
import {
  addDays,
  formatFriendlyDate,
  parseLocalDateKey,
  toLocalDateKey,
} from '../../domain/dateUtils'
import { BottomSheet } from '../loggers/BottomSheet'
import { TodayTimeline } from '../home/TodayTimeline'

interface ConsistencyCalendarProps {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  streak: StreakSummary
  manualFreezeDates: string[]
  todayKey?: string
  onToggleRestDate: (dateKey: string) => void
  onDeleteActivity: (id: string) => void
  onDeleteMood: (id: string) => void
}

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

export function ConsistencyCalendar({
  activities,
  moods,
  streak,
  manualFreezeDates,
  todayKey = toLocalDateKey(),
  onToggleRestDate,
  onDeleteActivity,
  onDeleteMood,
}: ConsistencyCalendarProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const todayDate = parseLocalDateKey(todayKey)
  const jsDay = todayDate.getDay()
  const mondayIndex = (jsDay + 6) % 7
  const endOfWeekKey = addDays(todayKey, 6 - mondayIndex)
  const startKey = addDays(endOfWeekKey, -27)

  const countByDate = new Map<string, number>()
  for (const act of activities) {
    countByDate.set(act.dateKey, (countByDate.get(act.dateKey) || 0) + 1)
  }
  const frozenSet = new Set([...streak.frozenDateKeys, ...manualFreezeDates])
  const manualSet = new Set(manualFreezeDates)

  const cells: {
    dateKey: string
    dayNum: number
    count: number
    isFrozen: boolean
    isToday: boolean
    isFuture: boolean
  }[] = []

  for (let i = 0; i < 28; i++) {
    const dk = addDays(startKey, i)
    const dt = parseLocalDateKey(dk)
    cells.push({
      dateKey: dk,
      dayNum: dt.getDate(),
      count: countByDate.get(dk) || 0,
      isFrozen: frozenSet.has(dk),
      isToday: dk === todayKey,
      isFuture: dk > todayKey,
    })
  }

  const inspectedActs = selectedKey
    ? activities.filter((a) => a.dateKey === selectedKey)
    : []
  const inspectedMoods = selectedKey
    ? moods.filter((m) => m.dateKey === selectedKey)
    : []
  const isSelectedManualRest = selectedKey ? manualSet.has(selectedKey) : false
  const isSelectedAutoFrozen = selectedKey
    ? streak.frozenDateKeys.includes(selectedKey) && !isSelectedManualRest
    : false

  return (
    <section className="band" aria-label="28-day consistency calendar">
      <div className="section-header">
        <h2 className="section-kicker">28-Day Rhythm</h2>
        <span className="section-meta mono-num">Best {streak.longestStreak}d</span>
      </div>

      <div className="heatmap-grid">
        {WEEKDAYS.map((w, idx) => (
          <div key={idx} className="heatmap-weekday">
            {w}
          </div>
        ))}

        {cells.map((c) => {
          const levelClass = c.isFuture
            ? ''
            : c.count >= 2
              ? 'level-2'
              : c.count === 1
                ? 'level-1'
                : c.isFrozen
                  ? 'is-frozen'
                  : ''

          const isSelected = selectedKey === c.dateKey

          return (
            <button
              key={c.dateKey}
              type="button"
              disabled={c.isFuture}
              onClick={() =>
                setSelectedKey((prev) => (prev === c.dateKey ? null : c.dateKey))
              }
              className={`heatmap-cell ${levelClass} ${c.isToday ? 'is-today' : ''} ${
                isSelected ? 'is-selected' : ''
              }`}
              style={c.isFuture ? { opacity: 0.3 } : undefined}
              aria-label={`${c.dateKey}: ${c.count} sessions`}
              aria-pressed={isSelected}
            >
              <span>{c.dayNum}</span>
            </button>
          )
        })}
      </div>

      <div className="heatmap-legend">
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--restore-soft)', border: '1px solid var(--restore-track)' }}
          />{' '}
          1
        </span>
        <span className="legend-swatch">
          <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} /> 2+
        </span>
        <span className="legend-swatch">
          <span
            className="swatch-box"
            style={{ background: 'var(--freeze-soft)', border: '1.5px solid var(--freeze-solid)' }}
          />{' '}
          Shield
        </span>
      </div>

      <BottomSheet
        isOpen={selectedKey !== null}
        title={selectedKey ? formatFriendlyDate(selectedKey, todayKey) : ''}
        onClose={() => setSelectedKey(null)}
        footer={
          <button
            type="button"
            className="primary-submit-btn"
            onClick={() => setSelectedKey(null)}
          >
            Done
          </button>
        }
      >
        {selectedKey && (
          <>
            {inspectedActs.length === 0 && (
              <div className="sets-inline-row">
                <span className="section-meta">
                  {isSelectedAutoFrozen
                    ? 'Protected by an earned Freeze Shield.'
                    : 'No sessions logged on this day.'}
                </span>
                <button
                  id="calendar-toggle-rest-btn"
                  type="button"
                  className={`choice-chip ${isSelectedManualRest ? 'selected' : ''}`}
                  onClick={() => onToggleRestDate(selectedKey)}
                >
                  <Shield size={14} />
                  <span>{isSelectedManualRest ? 'Planned Rest' : 'Mark Rest'}</span>
                </button>
              </div>
            )}

            {inspectedActs.length > 0 || inspectedMoods.length > 0 ? (
              <TodayTimeline
                activities={inspectedActs}
                moods={inspectedMoods}
                onDeleteActivity={onDeleteActivity}
                onDeleteMood={onDeleteMood}
              />
            ) : (
              <p className="empty-state-text">
                Use Today to log a session, or mark this day as Planned Rest to keep your streak intact.
              </p>
            )}
          </>
        )}
      </BottomSheet>
    </section>
  )
}
