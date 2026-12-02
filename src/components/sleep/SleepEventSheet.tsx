import { useEffect, useState } from 'react'
import {
  BedDouble,
  CircleStop,
  CloudSun,
  DoorClosed,
  Footprints,
  Moon,
  Sun,
  Sunrise,
  Trash2,
} from 'lucide-react'
import type { SleepEvent, SleepEventType } from '../../types/wellness'
import { SLEEP_EVENT_META } from '../../db/seedPresets'
import { addDays, toLocalDateKey } from '../../domain/dateUtils'
import {
  dateAndTimeToTimestamp,
  timestampToTimeInput,
} from '../../domain/sleepAnalytics'
import { BottomSheet } from '../loggers/BottomSheet'

interface SleepEventSheetProps {
  isOpen: boolean
  editingEvent: SleepEvent | null
  defaultType?: SleepEventType
  defaultCarried?: boolean
  defaultTimestamp?: number
  onSave: (data: Omit<SleepEvent, 'id'>, existingId?: string) => Promise<void>
  onDelete?: (eventId: string) => Promise<void>
  onClose: () => void
}

const EVENT_TYPES: { id: SleepEventType; icon: typeof Moon }[] = [
  { id: 'nap_start', icon: CloudSun },
  { id: 'nap_end', icon: Sunrise },
  { id: 'went_to_room', icon: DoorClosed },
  { id: 'carried', icon: Footprints },
  { id: 'carried_end', icon: CircleStop },
  { id: 'fell_asleep', icon: Moon },
  { id: 'woke_up', icon: BedDouble },
  { id: 'morning_wake', icon: Sun },
]

export function SleepEventSheet({
  isOpen,
  editingEvent,
  defaultType = 'fell_asleep',
  defaultCarried = false,
  defaultTimestamp,
  onSave,
  onDelete,
  onClose,
}: SleepEventSheetProps) {
  const [type, setType] = useState<SleepEventType>(defaultType)
  const [dateKey, setDateKey] = useState(() => toLocalDateKey())
  const [timeStr, setTimeStr] = useState(() => timestampToTimeInput(Date.now()))
  const [carried, setCarried] = useState<boolean>(defaultCarried)
  const [note, setNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    if (editingEvent) {
      setType(editingEvent.type)
      setDateKey(toLocalDateKey(new Date(editingEvent.timestamp)))
      setTimeStr(timestampToTimeInput(editingEvent.timestamp))
      setCarried(editingEvent.carried ?? editingEvent.type === 'carried')
      setNote(editingEvent.note || '')
    } else {
      const ts = defaultTimestamp ?? Date.now()
      setType(defaultType)
      setDateKey(toLocalDateKey(new Date(ts)))
      setTimeStr(timestampToTimeInput(ts))
      setCarried(defaultCarried)
      setNote('')
    }
  }, [isOpen, editingEvent, defaultType, defaultCarried, defaultTimestamp])

  const nudgeMinutes = (deltaMin: number) => {
    const currTs = dateAndTimeToTimestamp(dateKey, timeStr)
    const nextTs = currTs + deltaMin * 60_000
    setDateKey(toLocalDateKey(new Date(nextTs)))
    setTimeStr(timestampToTimeInput(nextTs))
  }

  const handleSetNow = () => {
    const now = Date.now()
    setDateKey(toLocalDateKey(new Date(now)))
    setTimeStr(timestampToTimeInput(now))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSaving) return
    setIsSaving(true)
    try {
      const timestamp = dateAndTimeToTimestamp(dateKey, timeStr)
      const supportsCarried = type === 'fell_asleep' || type === 'nap_start'
      const payload: Omit<SleepEvent, 'id'> = {
        type,
        timestamp,
        carried: supportsCarried ? carried : type === 'carried' ? true : undefined,
        note: note.trim() || undefined,
      }
      await onSave(payload, editingEvent?.id)
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const today = toLocalDateKey()
  const yesterday = addDays(today, -1)

  return (
    <BottomSheet
      isOpen={isOpen}
      title={editingEvent ? 'Edit Sleep Event' : 'Add Sleep Event'}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="sleep-sheet-form">
        <div>
          <span className="field-label">Event type</span>
          <div className="sleep-type-grid">
            {EVENT_TYPES.map(({ id, icon: Icon }) => {
              const selected = type === id
              return (
                <button
                  key={id}
                  type="button"
                  className={`sleep-type-option ${selected ? 'selected' : ''}`}
                  onClick={() => setType(id)}
                >
                  <Icon size={16} />
                  <span>{SLEEP_EVENT_META[id].shortLabel}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="sleep-event-date">
            Date (auto-filled · change anytime)
          </label>
          <div className="sleep-time-row">
            <input
              id="sleep-event-date"
              type="date"
              className="text-input mono-num sleep-time-input"
              value={dateKey}
              max={today}
              onChange={(e) => e.target.value && setDateKey(e.target.value)}
              required
            />
            <button
              type="button"
              className={`choice-chip ${dateKey === yesterday ? 'selected' : ''}`}
              onClick={() => setDateKey(yesterday)}
            >
              Yesterday
            </button>
            <button
              type="button"
              className={`choice-chip ${dateKey === today ? 'selected' : ''}`}
              onClick={() => setDateKey(today)}
            >
              Today
            </button>
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="sleep-event-time">
            Clock time
          </label>
          <div className="sleep-time-row">
            <input
              id="sleep-event-time"
              type="time"
              className="text-input mono-num sleep-time-input"
              value={timeStr}
              onChange={(e) => setTimeStr(e.target.value)}
              required
            />
            <button
              type="button"
              className="choice-chip"
              onClick={handleSetNow}
            >
              Now
            </button>
          </div>
          <div className="sleep-nudge-bar" style={{ marginTop: 8 }}>
            {[-15, -5, -1, 1, 5, 15].map((delta) => (
              <button
                key={delta}
                type="button"
                className="sleep-nudge-btn mono-num"
                onClick={() => nudgeMinutes(delta)}
              >
                {delta > 0 ? `+${delta}m` : `${delta}m`}
              </button>
            ))}
          </div>
        </div>

        {(type === 'fell_asleep' || type === 'nap_start') && (
          <div>
            <span className="field-label">
              {type === 'nap_start'
                ? 'How did she fall asleep for this nap?'
                : 'How did she fall asleep?'}
            </span>
            <div className="chip-group">
              <button
                type="button"
                className={`choice-chip ${!carried ? 'selected' : ''}`}
                onClick={() => setCarried(false)}
              >
                By herself (solo)
              </button>
              <button
                type="button"
                className={`choice-chip ${carried ? 'selected' : ''}`}
                onClick={() => setCarried(true)}
              >
                Walked / carried
              </button>
            </div>
          </div>
        )}

        <div>
          <label className="field-label" htmlFor="sleep-event-note">
            Note (optional)
          </label>
          <input
            id="sleep-event-note"
            type="text"
            className="text-input"
            placeholder="e.g., drank water, calm patting, stroller nap"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={80}
          />
        </div>

        <div className="sleep-sheet-actions">
          {editingEvent && onDelete && (
            <button
              type="button"
              className="secondary-btn danger-btn"
              onClick={async () => {
                await onDelete(editingEvent.id)
                onClose()
              }}
            >
              <Trash2 size={15} />
              <span>Delete</span>
            </button>
          )}
          <button
            type="submit"
            className="primary-submit-btn"
            style={{ flex: 1 }}
            disabled={isSaving}
          >
            {editingEvent ? 'Save Changes' : 'Add Event'}
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}
