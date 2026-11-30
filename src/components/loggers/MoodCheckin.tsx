import { useState } from 'react'
import { Check } from 'lucide-react'
import type { MoodEntry, MoodScore } from '../../types/wellness'
import { MOOD_CONTEXT_TAGS } from '../../db/seedPresets'
import { DateSelectorBar } from './DateSelectorBar'

interface MoodCheckinProps {
  todayKey: string
  onLogMood: (
    entry: Omit<MoodEntry, 'id' | 'dateKey' | 'timestamp'> & { dateKey?: string },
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

export function MoodCheckin({ todayKey, onLogMood, onDone }: MoodCheckinProps) {
  const [dateKey, setDateKey] = useState(todayKey)
  const [mood, setMood] = useState<MoodScore>(4)
  const [energy, setEnergy] = useState<MoodScore>(3)
  const [tags, setTags] = useState<string[]>([])
  const [note, setNote] = useState('')

  const toggleTag = (id: string) => {
    setTags((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]))
  }

  const handleSave = async () => {
    await onLogMood({
      dateKey,
      mood,
      energy,
      tags,
      note: note.trim() || undefined,
    })
    onDone()
  }

  return (
    <>
      <DateSelectorBar
        todayKey={todayKey}
        selectedDateKey={dateKey}
        onSelectDateKey={setDateKey}
      />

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
        <span>Save Check-in</span>
      </button>
    </>
  )
}
