import { useState } from 'react'
import { RotateCw, Trash2 } from 'lucide-react'
import type { ActivityEntry, MoodEntry } from '../../types/wellness'
import { formatDurationShort, formatTimeOfDay } from '../../domain/dateUtils'

interface TodayTimelineProps {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  onQuickRepeat?: (act: ActivityEntry) => void
  onDeleteActivity: (id: string) => void
  onDeleteMood: (id: string) => void
}

const MOOD_WORDS: Record<number, string> = {
  1: 'Low',
  2: 'Heavy',
  3: 'Okay',
  4: 'Good',
  5: 'Great',
}

export function TodayTimeline({
  activities,
  moods,
  onQuickRepeat,
  onDeleteActivity,
  onDeleteMood,
}: TodayTimelineProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  type FeedItem =
    | { kind: 'activity'; ts: number; data: ActivityEntry }
    | { kind: 'mood'; ts: number; data: MoodEntry }

  const merged: FeedItem[] = [
    ...activities.map((data) => ({ kind: 'activity' as const, ts: data.timestamp, data })),
    ...moods.map((data) => ({ kind: 'mood' as const, ts: data.timestamp, data })),
  ].sort((a, b) => b.ts - a.ts)

  if (merged.length === 0) {
    return (
      <div className="empty-state">
        <p className="empty-state-text">
          Nothing logged yet today. Ten pushups, a short walk, or a quick mood check-in starts the rhythm.
        </p>
      </div>
    )
  }

  return (
    <div className="timeline-list">
      {merged.map((item) => {
        if (item.kind === 'activity') {
          const act = item.data
          const isMove = act.category === 'strength' || act.category === 'run'
          const isExpanded = expandedId === act.id

          const details: string[] = []
          if (act.reps) {
            details.push(
              act.sets && act.sets > 1 ? `${act.sets} × ${act.reps} reps` : `${act.reps} reps`,
            )
          }
          if (act.durationSec) {
            details.push(
              act.sets && act.sets > 1
                ? `${act.sets} × ${formatDurationShort(act.durationSec)}`
                : formatDurationShort(act.durationSec),
            )
          }
          if (act.feel) {
            details.push(act.feel)
          }

          return (
            <div key={act.id} className="timeline-row-wrap">
              <button
                type="button"
                className="timeline-row-btn"
                aria-expanded={isExpanded}
                onClick={() => setExpandedId(isExpanded ? null : act.id)}
              >
                <span className={`timeline-bar ${isMove ? 'move' : 'restore'}`} aria-hidden="true" />
                <div className="timeline-body">
                  <div className="timeline-title-line">
                    <span className="timeline-title">{act.label}</span>
                    <span className="timeline-time tnum">{formatTimeOfDay(act.timestamp)}</span>
                  </div>
                  {details.length > 0 && (
                    <span className="timeline-meta tnum">{details.join(' · ')}</span>
                  )}
                  {act.note && <span className="timeline-note">“{act.note}”</span>}
                </div>
              </button>

              {isExpanded && (
                <div className="timeline-inline-actions">
                  {onQuickRepeat && (
                    <button
                      type="button"
                      className="row-action-btn"
                      onClick={() => {
                        onQuickRepeat(act)
                        setExpandedId(null)
                      }}
                    >
                      <RotateCw size={14} />
                      <span>Repeat</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="row-action-btn danger"
                    onClick={() => {
                      onDeleteActivity(act.id)
                      setExpandedId(null)
                    }}
                    aria-label={`Delete ${act.label}`}
                  >
                    <Trash2 size={14} />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
          )
        }

        const mood = item.data
        const isExpanded = expandedId === mood.id
        const linkedAct = mood.linkedActivityId
          ? activities.find((a) => a.id === mood.linkedActivityId)
          : undefined
        const ctxLabel = linkedAct
          ? `After ${linkedAct.label}`
          : mood.exerciseContext === 'before_exercise'
            ? 'Before exercise'
            : mood.exerciseContext === 'after_exercise'
              ? 'After exercise'
              : mood.exerciseContext === 'no_exercise'
                ? 'No exercise'
                : null

        const metaParts = [
          `Energy ${mood.energy}/5`,
          ...(ctxLabel ? [ctxLabel] : []),
          ...(mood.tags.length > 0
            ? [mood.tags.map((t) => t.replace(/_/g, ' ')).join(', ')]
            : []),
        ]

        return (
          <div key={mood.id} className="timeline-row-wrap">
            <button
              type="button"
              className="timeline-row-btn"
              aria-expanded={isExpanded}
              onClick={() => setExpandedId(isExpanded ? null : mood.id)}
            >
              <span className="timeline-bar reflect" aria-hidden="true" />
              <div className="timeline-body">
                <div className="timeline-title-line">
                  <span className="timeline-title">
                    {MOOD_WORDS[mood.mood]} · <span className="tnum">{mood.mood}/5</span>
                  </span>
                  <span className="timeline-time tnum">{formatTimeOfDay(mood.timestamp)}</span>
                </div>
                <span className="timeline-meta">{metaParts.join(' · ')}</span>
                {mood.note && <span className="timeline-note">“{mood.note}”</span>}
              </div>
            </button>

            {isExpanded && (
              <div className="timeline-inline-actions">
                <button
                  type="button"
                  className="row-action-btn danger"
                  onClick={() => {
                    onDeleteMood(mood.id)
                    setExpandedId(null)
                  }}
                  aria-label="Delete mood check-in"
                >
                  <Trash2 size={14} />
                  <span>Delete</span>
                </button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
