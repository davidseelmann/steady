import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import type {
  ActivityEntry,
  MoodEntry,
  MoodExerciseContext,
  MoodScore,
} from '../../types/wellness'
import { MOOD_CONTEXT_TAGS, MOOD_EXERCISE_CONTEXT_OPTIONS } from '../../db/seedPresets'
import {
  combineDateKeyAndTime,
  formatTimeOfDay,
  toTimeInputValue,
} from '../../domain/dateUtils'
import { DateSelectorBar } from './DateSelectorBar'

export interface MoodCheckinPreset {
  exerciseContext?: MoodExerciseContext
  linkedActivityId?: string
}

interface MoodCheckinProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  preset?: MoodCheckinPreset | null
  onLogMood: (
    entry: Omit<MoodEntry, 'id' | 'dateKey' | 'timestamp'> & {
      dateKey?: string
      timestamp?: number
    },
  ) => Promise<unknown>
  onDone: () => void
}

const MOOD_LEVELS: { val: MoodScore; word: string }[] = [
  { val: 1, word: 'Low' },
  { val: 2, word: 'Heavy' },
  { val: 3, word: 'Okay' },
  { val: 4, word: 'Good' },
  { val: 5, word: 'Great' },
]

const ENERGY_LEVELS: { val: MoodScore; word: string }[] = [
  { val: 1, word: 'Drained' },
  { val: 2, word: 'Tired' },
  { val: 3, word: 'Steady' },
  { val: 4, word: 'Fresh' },
  { val: 5, word: 'Vibrant' },
]

const SHORT_CTX_LABELS: Record<MoodExerciseContext, string> = {
  general: 'General',
  before_exercise: 'Before',
  after_exercise: 'After',
  no_exercise: 'Rest day',
}

export function MoodCheckin({
  todayKey,
  activities,
  moods,
  preset,
  onLogMood,
  onDone,
}: MoodCheckinProps) {
  const [dateKey, setDateKey] = useState(todayKey)
  const [timeValue, setTimeValue] = useState(() => toTimeInputValue(Date.now()))
  const [timeTouched, setTimeTouched] = useState(false)
  const [exerciseContext, setExerciseContext] = useState<MoodExerciseContext | undefined>(
    preset?.exerciseContext,
  )
  const [linkedActivityId, setLinkedActivityId] = useState<string | undefined>(
    preset?.linkedActivityId,
  )
  const [mood, setMood] = useState<MoodScore | null>(null)
  const [energy, setEnergy] = useState<MoodScore | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [note, setNote] = useState('')

  const dayActivities = useMemo(
    () => activities.filter((a) => a.dateKey === dateKey),
    [activities, dateKey],
  )

  const existingDayCheckins = useMemo(
    () => moods.filter((m) => m.dateKey === dateKey).length,
    [moods, dateKey],
  )

  const handleSelectDateKey = (nextDateKey: string) => {
    setDateKey(nextDateKey)
    setLinkedActivityId(undefined)
  }

  const handleSelectContext = (nextCtx: MoodExerciseContext) => {
    if (exerciseContext === nextCtx) {
      setExerciseContext(undefined)
      setLinkedActivityId(undefined)
      return
    }
    setExerciseContext(nextCtx)
    if (nextCtx === 'after_exercise') {
      if (!linkedActivityId && dayActivities.length > 0) {
        setLinkedActivityId(dayActivities[0].id)
      }
    } else {
      setLinkedActivityId(undefined)
    }
  }

  const toggleTag = (id: string) => {
    setTags((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]))
  }

  const canSave = mood !== null && energy !== null

  const handleSave = async () => {
    if (mood === null || energy === null) return

    const timestamp =
      dateKey === todayKey && !timeTouched
        ? Date.now()
        : combineDateKeyAndTime(dateKey, timeValue)

    await onLogMood({
      dateKey,
      timestamp,
      mood,
      energy,
      tags,
      exerciseContext,
      linkedActivityId: exerciseContext === 'after_exercise' ? linkedActivityId : undefined,
      note: note.trim() || undefined,
    })
    onDone()
  }

  return (
    <>
      <div className="sheet-body">
        <div>
          <span className="field-label">Mood</span>
          <div className="seg-track cols-5">
            {MOOD_LEVELS.map((m) => (
              <button
                key={m.val}
                id={`mood-score-${m.val}`}
                type="button"
                className={`seg-btn scale-seg ${mood === m.val ? 'active-accent' : ''}`}
                onClick={() => setMood(m.val)}
                aria-pressed={mood === m.val}
              >
                <span className="scale-num">{m.val}</span>
                <span className="scale-word">{m.word}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="field-label">Energy</span>
          <div className="seg-track cols-5">
            {ENERGY_LEVELS.map((e) => (
              <button
                key={e.val}
                id={`energy-score-${e.val}`}
                type="button"
                className={`seg-btn scale-seg ${energy === e.val ? 'active-accent' : ''}`}
                onClick={() => setEnergy(e.val)}
                aria-pressed={energy === e.val}
              >
                <span className="scale-num">{e.val}</span>
                <span className="scale-word">{e.word}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="field-label">Around exercise</span>
          <div className="seg-track cols-4">
            {MOOD_EXERCISE_CONTEXT_OPTIONS.map((opt) => {
              const active = exerciseContext === opt.id
              return (
                <button
                  key={opt.id}
                  id={`mood-ctx-${opt.id}`}
                  type="button"
                  className={`seg-btn ${active ? 'active-accent' : ''}`}
                  onClick={() => handleSelectContext(opt.id)}
                  aria-pressed={active}
                >
                  {SHORT_CTX_LABELS[opt.id]}
                </button>
              )
            })}
          </div>

          {exerciseContext === 'after_exercise' && dayActivities.length > 0 && (
            <div className="linked-activity-row">
              <span className="linked-activity-hint">Link session:</span>
              <div className="chip-group">
                {dayActivities.slice(0, 5).map((act) => {
                  const selected = linkedActivityId === act.id
                  return (
                    <button
                      key={act.id}
                      type="button"
                      className={`tonal-chip ${selected ? 'selected' : ''}`}
                      onClick={() => setLinkedActivityId(selected ? undefined : act.id)}
                      aria-pressed={selected}
                    >
                      {act.label} · {formatTimeOfDay(act.timestamp)}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div>
          <span className="field-label">Context</span>
          <div className="chip-group">
            {MOOD_CONTEXT_TAGS.map((tag) => {
              const active = tags.includes(tag.id)
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`tonal-chip ${active ? 'selected' : ''}`}
                  onClick={() => toggleTag(tag.id)}
                  aria-pressed={active}
                >
                  {tag.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="mood-note-input">
            Note
          </label>
          <input
            id="mood-note-input"
            type="text"
            className="text-input"
            placeholder="One line (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={120}
          />
        </div>

        <div className="sheet-meta-footer">
          <DateSelectorBar
            todayKey={todayKey}
            selectedDateKey={dateKey}
            onSelectDateKey={handleSelectDateKey}
          />
          <div className="mood-meta-row">
            <label className="inline-date-label" htmlFor="mood-time-input">
              Time{existingDayCheckins > 0 ? ` · #${existingDayCheckins + 1} today` : ''}
            </label>
            <input
              id="mood-time-input"
              type="time"
              lang="en-GB"
              className="mood-time-input mono-num"
              value={timeValue}
              onChange={(e) => {
                setTimeValue(e.target.value)
                setTimeTouched(true)
              }}
            />
          </div>
        </div>
      </div>

      <div className="sheet-footer">
        <button
          id="save-mood-btn"
          type="button"
          className="primary-submit-btn"
          disabled={!canSave}
          onClick={handleSave}
        >
          <Check size={18} strokeWidth={2.4} />
          <span>
            {!canSave
              ? 'Select mood & energy'
              : existingDayCheckins > 0
                ? `Save Check-in #${existingDayCheckins + 1}`
                : 'Save Check-in'}
          </span>
        </button>
      </div>
    </>
  )
}
