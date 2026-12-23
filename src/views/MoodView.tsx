import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import type {
  ActivityEntry,
  MoodEntry,
  MoodExerciseContext,
  MoodScore,
} from '../types/wellness'
import { MOOD_CONTEXT_TAGS, MOOD_EXERCISE_CONTEXT_OPTIONS } from '../db/seedPresets'
import {
  combineDateKeyAndTime,
  formatFriendlyDate,
  formatTimeOfDay,
  toTimeInputValue,
} from '../domain/dateUtils'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { DateSelectorBar } from '../components/loggers/DateSelectorBar'
import { DayMoodChart } from '../components/insights/DayMoodChart'
import type { MoodCheckinPreset } from '../components/loggers/MoodCheckin'

interface MoodViewProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  preset?: MoodCheckinPreset | null
  onClearPreset?: () => void
  onLogMood: (
    entry: Omit<MoodEntry, 'id' | 'dateKey' | 'timestamp'> & {
      dateKey?: string
      timestamp?: number
    },
  ) => Promise<unknown>
  onDeleteMood: (id: string) => void
  onOpenMoodInsights: () => void
  onBack: () => void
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

export function MoodView({
  todayKey,
  activities,
  moods,
  preset,
  onClearPreset,
  onLogMood,
  onDeleteMood,
  onOpenMoodInsights,
  onBack,
}: MoodViewProps) {
  const [dateKey, setDateKey] = useState(todayKey)
  const [timeValue, setTimeValue] = useState(() => toTimeInputValue(Date.now()))
  const [timeTouched, setTimeTouched] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [mood, setMood] = useState<MoodScore | null>(null)
  const [energy, setEnergy] = useState<MoodScore | null>(null)
  const [exerciseContext, setExerciseContext] = useState<MoodExerciseContext | undefined>(
    preset?.exerciseContext,
  )
  const [linkedActivityId, setLinkedActivityId] = useState<string | undefined>(
    preset?.linkedActivityId,
  )
  const [tags, setTags] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [expandedMoodId, setExpandedMoodId] = useState<string | null>(null)

  useEffect(() => {
    if (!preset) return
    setExerciseContext(preset.exerciseContext)
    setLinkedActivityId(preset.linkedActivityId)
    onClearPreset?.()
  }, [preset, onClearPreset])

  const dayActivities = useMemo(
    () => activities.filter((a) => a.dateKey === dateKey),
    [activities, dateKey],
  )
  const todayMoods = useMemo(
    () => moods.filter((m) => m.dateKey === todayKey),
    [moods, todayKey],
  )
  const todayActivities = useMemo(
    () => activities.filter((a) => a.dateKey === todayKey),
    [activities, todayKey],
  )
  const recentMoods = useMemo(() => moods.slice(0, 12), [moods])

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

    setMood(null)
    setEnergy(null)
    setTags([])
    setNote('')
    setExerciseContext(undefined)
    setLinkedActivityId(undefined)
    setTimeTouched(false)
    setTimeValue(toTimeInputValue(Date.now()))
    setDateKey(todayKey)
    setDetailsOpen(false)
  }

  return (
    <>
      <HeaderStreak
        title="Mood"
        onBack={onBack}
        rightSlot={
          <button
            id="mood-insights-shortcut-btn"
            type="button"
            className="header-text-btn"
            onClick={onOpenMoodInsights}
          >
            Patterns
          </button>
        }
      />

      <main className="view-container animate-view">
        {/* Inline Tactile Check-in Studio */}
        <section className="mood-studio" aria-label="Log mood and energy">
          <div className="mood-studio-head">
            <span className="section-kicker">How are you right now?</span>
            <span className="section-meta tnum">{todayMoods.length} today</span>
          </div>

          <div className="mood-scale-group">
            <span className="field-label">Mood</span>
            <div className="mood-pill-bar">
              {MOOD_LEVELS.map((item) => {
                const active = mood === item.val
                return (
                  <button
                    key={item.val}
                    id={`mood-score-${item.val}`}
                    type="button"
                    className={`mood-step-btn lvl-${item.val} ${active ? 'selected' : ''}`}
                    onClick={() => setMood(item.val)}
                    aria-pressed={active}
                  >
                    <span className="mood-step-num tnum">{item.val}</span>
                    <span className="mood-step-word">{item.word}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="mood-scale-group">
            <span className="field-label">Energy</span>
            <div className="mood-pill-bar">
              {ENERGY_LEVELS.map((item) => {
                const active = energy === item.val
                return (
                  <button
                    key={item.val}
                    id={`energy-score-${item.val}`}
                    type="button"
                    className={`mood-step-btn energy lvl-${item.val} ${active ? 'selected' : ''}`}
                    onClick={() => setEnergy(item.val)}
                    aria-pressed={active}
                  >
                    <span className="mood-step-num tnum">{item.val}</span>
                    <span className="mood-step-word">{item.word}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="mood-scale-group">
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

          {exerciseContext !== undefined && !detailsOpen && (
            <div className="mood-scale-group">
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
                <div className="chip-group" style={{ marginTop: 10 }}>
                  {dayActivities.slice(0, 5).map((act) => {
                    const selected = linkedActivityId === act.id
                    return (
                      <button
                        key={act.id}
                        type="button"
                        className={`tonal-chip ${selected ? 'selected' : ''}`}
                        onClick={() => setLinkedActivityId(selected ? undefined : act.id)}
                      >
                        {act.label} · {formatTimeOfDay(act.timestamp)}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="mood-details-toggle"
            onClick={() => setDetailsOpen((o) => !o)}
            aria-expanded={detailsOpen}
          >
            <span>
              {note.trim()
                ? `Note: ${note.trim()}`
                : exerciseContext !== undefined
                  ? 'Add note or adjust time'
                  : 'Around exercise, note & time'}
            </span>
            {detailsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {detailsOpen && (
            <div className="mood-details-panel">
              <div className="mood-scale-group">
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
                  <div className="chip-group" style={{ marginTop: 10 }}>
                    {dayActivities.slice(0, 5).map((act) => {
                      const selected = linkedActivityId === act.id
                      return (
                        <button
                          key={act.id}
                          type="button"
                          className={`tonal-chip ${selected ? 'selected' : ''}`}
                          onClick={() => setLinkedActivityId(selected ? undefined : act.id)}
                        >
                          {act.label} · {formatTimeOfDay(act.timestamp)}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
              <input
                id="mood-note-input"
                type="text"
                className="text-input"
                placeholder="One line (optional)"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={120}
              />
              <DateSelectorBar
                todayKey={todayKey}
                selectedDateKey={dateKey}
                onSelectDateKey={(dk) => {
                  setDateKey(dk)
                  setLinkedActivityId(undefined)
                }}
              />
              <div className="mood-meta-row">
                <label className="field-label" htmlFor="mood-time-input" style={{ marginBottom: 0 }}>
                  Time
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
          )}

          <button
            id="save-mood-btn"
            type="button"
            className="primary-submit-btn"
            disabled={!canSave}
            onClick={handleSave}
          >
            <Check size={17} strokeWidth={2.4} />
            <span>
              {!canSave
                ? 'Select mood & energy'
                : todayMoods.length > 0 && dateKey === todayKey
                  ? `Save Check-in #${todayMoods.length + 1}`
                  : 'Save Check-in'}
            </span>
          </button>
        </section>

        {/* Today's Intraday Mood Arc */}
        {todayMoods.length > 0 && (
          <section className="band" aria-label="Today's mood arc">
            <div className="section-header">
              <h2 className="section-kicker">Today’s Arc</h2>
              <span className="section-meta tnum">
                {todayMoods.length} {todayMoods.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>
            <DayMoodChart moods={todayMoods} activities={todayActivities} />
          </section>
        )}

        {/* Recent Check-ins Feed */}
        <section className="band" aria-label="Recent mood check-ins">
          <div className="section-header">
            <h2 className="section-kicker">Recent Check-ins</h2>
            <span className="section-meta tnum">{moods.length} total</span>
          </div>

          {recentMoods.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state-text">
                Tap a mood and energy rating above to start tracking your rhythm.
              </p>
            </div>
          ) : (
            <div className="timeline-list">
              {recentMoods.map((entry) => {
                const isExpanded = expandedMoodId === entry.id
                const metaParts = [
                  `Energy ${entry.energy}/5`,
                  ...(entry.tags.length > 0
                    ? [entry.tags.map((t) => t.replace(/_/g, ' ')).join(', ')]
                    : []),
                ]
                return (
                  <div key={entry.id} className="timeline-row-wrap">
                    <button
                      type="button"
                      className="timeline-row-btn"
                      onClick={() => setExpandedMoodId(isExpanded ? null : entry.id)}
                      aria-expanded={isExpanded}
                    >
                      <span
                        className={`timeline-bar ${entry.mood >= 4 ? 'restore' : entry.mood === 3 ? 'reflect' : 'move'}`}
                        aria-hidden="true"
                      />
                      <div className="timeline-body">
                        <div className="timeline-title-line">
                          <span className="timeline-title">
                            {MOOD_LEVELS[entry.mood - 1].word} ·{' '}
                            <span className="tnum">{entry.mood}/5</span>
                          </span>
                          <span className="timeline-time tnum">
                            {entry.dateKey === todayKey
                              ? formatTimeOfDay(entry.timestamp)
                              : `${formatFriendlyDate(entry.dateKey, todayKey)} · ${formatTimeOfDay(entry.timestamp)}`}
                          </span>
                        </div>
                        <span className="timeline-meta">{metaParts.join(' · ')}</span>
                        {entry.note && <span className="timeline-note">“{entry.note}”</span>}
                      </div>
                    </button>
                    {isExpanded && (
                      <div className="timeline-inline-actions">
                        <button
                          type="button"
                          className="row-action-btn danger"
                          onClick={() => {
                            onDeleteMood(entry.id)
                            setExpandedMoodId(null)
                          }}
                        >
                          <Trash2 size={13} />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </main>
    </>
  )
}
