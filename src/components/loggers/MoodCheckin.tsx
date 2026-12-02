import { useMemo, useState } from 'react'
import { Check, Clock } from 'lucide-react'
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

function detectSmartDefault(
  todayKey: string,
  activities: ActivityEntry[],
  moods: MoodEntry[],
  preset?: MoodCheckinPreset | null,
): { context: MoodExerciseContext; linkedId: string | undefined } {
  if (preset?.exerciseContext) {
    return { context: preset.exerciseContext, linkedId: preset.linkedActivityId }
  }
  const now = Date.now()
  const recentWindowMs = 90 * 60 * 1000
  const todayActs = activities.filter((a) => a.dateKey === todayKey)
  const latestAct = todayActs[0]
  const latestMood = moods.find((m) => m.dateKey === todayKey)

  if (
    latestAct &&
    now - latestAct.timestamp <= recentWindowMs &&
    (!latestMood || latestAct.timestamp > latestMood.timestamp)
  ) {
    return { context: 'after_exercise', linkedId: latestAct.id }
  }
  return { context: 'general', linkedId: undefined }
}

export function MoodCheckin({
  todayKey,
  activities,
  moods,
  preset,
  onLogMood,
  onDone,
}: MoodCheckinProps) {
  const smart = useMemo(
    () => detectSmartDefault(todayKey, activities, moods, preset),
    [todayKey, activities, moods, preset],
  )

  const [dateKey, setDateKey] = useState(todayKey)
  const [timeValue, setTimeValue] = useState(() => toTimeInputValue(Date.now()))
  const [timeTouched, setTimeTouched] = useState(false)
  const [exerciseContext, setExerciseContext] = useState<MoodExerciseContext>(smart.context)
  const [linkedActivityId, setLinkedActivityId] = useState<string | undefined>(smart.linkedId)
  const [mood, setMood] = useState<MoodScore>(4)
  const [energy, setEnergy] = useState<MoodScore>(3)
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
    // Clear linked activity if switching dates so we don't link across days
    setLinkedActivityId(undefined)
  }

  const handleSelectContext = (nextCtx: MoodExerciseContext) => {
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

  const handleSave = async () => {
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
      <DateSelectorBar
        todayKey={todayKey}
        selectedDateKey={dateKey}
        onSelectDateKey={handleSelectDateKey}
      />

      {/* Time-of-day selector + intraday check-in counter */}
      <div className="mood-time-strip">
        <label className="mood-time-label" htmlFor="mood-time-input">
          <Clock size={14} strokeWidth={2.2} />
          <span>Time</span>
          {existingDayCheckins > 0 && (
            <span className="mood-checkin-count-pill mono-num">
              Check-in #{existingDayCheckins + 1}
            </span>
          )}
        </label>
        <input
          id="mood-time-input"
          type="time"
          className="mood-time-input mono-num"
          value={timeValue}
          onChange={(e) => {
            setTimeValue(e.target.value)
            setTimeTouched(true)
          }}
        />
      </div>

      {/* Exercise timing context */}
      <div>
        <span className="field-label">Around exercise</span>
        <div className="chip-group">
          {MOOD_EXERCISE_CONTEXT_OPTIONS.map((opt) => {
            const active = exerciseContext === opt.id
            return (
              <button
                key={opt.id}
                id={`mood-ctx-${opt.id}`}
                type="button"
                className={`choice-chip ${active ? 'selected' : ''}`}
                onClick={() => handleSelectContext(opt.id)}
                aria-pressed={active}
              >
                {opt.label}
              </button>
            )
          })}
        </div>

        {exerciseContext === 'after_exercise' && dayActivities.length > 0 && (
          <div className="linked-activity-row">
            <span className="linked-activity-hint">Link session (optional):</span>
            <div className="chip-group">
              {dayActivities.slice(0, 5).map((act) => {
                const selected = linkedActivityId === act.id
                return (
                  <button
                    key={act.id}
                    type="button"
                    className={`choice-chip compact ${selected ? 'selected' : ''}`}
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
        <span className="field-label">How is your mood?</span>
        <div className="scale-row">
          {MOOD_LEVELS.map((m) => (
            <button
              key={m.val}
              id={`mood-score-${m.val}`}
              type="button"
              className={`scale-btn ${mood === m.val ? 'selected' : ''}`}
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
        <span className="field-label">Body energy</span>
        <div className="scale-row">
          {ENERGY_LEVELS.map((e) => (
            <button
              key={e.val}
              id={`energy-score-${e.val}`}
              type="button"
              className={`scale-btn ${energy === e.val ? 'selected' : ''}`}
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
        <span className="field-label">Context tags (optional, helps correlations)</span>
        <div className="chip-group">
          {MOOD_CONTEXT_TAGS.map((tag) => {
            const active = tags.includes(tag.id)
            return (
              <button
                key={tag.id}
                type="button"
                className={`choice-chip ${active ? 'selected' : ''}`}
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
          One-line reflection (optional)
        </label>
        <input
          id="mood-note-input"
          type="text"
          className="text-input"
          placeholder="What stands out?"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={120}
        />
      </div>

      <button id="save-mood-btn" type="button" className="primary-submit-btn" onClick={handleSave}>
        <Check size={18} strokeWidth={2.4} />
        <span>
          {existingDayCheckins > 0
            ? `Save Check-in #${existingDayCheckins + 1}`
            : 'Save Check-in'}
        </span>
      </button>
    </>
  )
}
