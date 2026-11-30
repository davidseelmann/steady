import { useEffect, useState } from 'react'
import { Baby, BedDouble, CloudSun, DoorClosed, Moon, Sun, Sunrise, Trash2 } from 'lucide-react'
import type { SleepEvent, SleepEventType } from '../../types/wellness'
import { SLEEP_EVENT_META } from '../../db/seedPresets'
import {
  timeInputToEventTimestamp,
  timestampToTimeInput,
} from '../../domain/sleepAnalytics'
import { BottomSheet } from '../loggers/BottomSheet'

interface SleepEventSheetProps {
  isOpen: boolean
  nightDateKey: string
  editingEvent: SleepEvent | null
  defaultType?: SleepEventType
  defaultCarried?: boolean
  onSave: (data: Omit<SleepEvent, 'id'>, existingId?: string) => Promise<void>
  onDelete?: (eventId: string) => Promise<void>
  onClose: () => void
}

const EVENT_TYPES: { id: SleepEventType; icon: typeof Moon }[] = [
  { id: 'nap_start', icon: CloudSun },
  { id: 'nap_end', icon: Sunrise },
  { id: 'went_to_room', icon: DoorClosed },
  { id: 'carried', icon: Baby },
  { id: 'fell_asleep', icon: Moon },
  { id: 'woke_up', icon: BedDouble },
  { id: 'morning_wake', icon: Sun },
]

function nudgeHhmm(hhmm: string, deltaMin: number): string {
  const [h, m] = hhmm.split(':').map(Number)
  const total = (((h || 0) * 60 + (m || 0) + deltaMin) % 1440 + 1440) % 1440
  const nh = Math.floor(total / 60)
  const nm = total % 60
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`
}

export function SleepEventSheet({
  isOpen,
  nightDateKey,
  editingEvent,
  defaultType = 'fell_asleep',
  defaultCarried = false,
  onSave,
  onDelete,
  onClose,
}: SleepEventSheetProps) {
  const [type, setType] = useState<SleepEventType>(defaultType)
  const [timeStr, setTimeStr] = useState(() => timestampToTimeInput(Date.now()))
  const [carried, setCarried] = useState<boolean>(defaultCarried)
  const [note, setNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    if (editingEvent) {
      setType(editingEvent.type)
      setTimeStr(timestampToTimeInput(editingEvent.timestamp))
      setCarried(editingEvent.carried ?? editingEvent.type === 'carried')
      setNote(editingEvent.note || '')
    } else {
      setType(defaultType)
      setTimeStr(timestampToTimeInput(Date.now()))
      setCarried(defaultCarried)
      setNote('')
    }
  }, [isOpen, editingEvent, defaultType, defaultCarried])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSaving) return
    setIsSaving(true)
    try {
      const timestamp = timeInputToEventTimestamp(nightDateKey, timeStr, type)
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

  const isNapType = type === 'nap_start' || type === 'nap_end'

  return (
    <BottomSheet
      isOpen={isOpen}
      title={editingEvent ? 'Edit Sleep Event' : 'Log Sleep Event'}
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
          <label className="field-label" htmlFor="sleep-event-time">
            {isNapType
              ? 'Daytime nap clock time'
              : 'Time (evening 12p–11:59p · overnight 12a–11:59a)'}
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
              onClick={() => setTimeStr(timestampToTimeInput(Date.now()))}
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
                onClick={() => setTimeStr((prev) => nudgeHhmm(prev, delta))}
              >
                {delta > 0 ? `+${delta}m` : `${delta}m`}
              </button>
            ))}
          </div>
        </div>

        {(type === 'fell_asleep' || type === 'nap_start') && (
          <div>
            <span className="field-label">How did she fall asleep?</span>
            <div className="chip-group">
              <button
                type="button"
                className={`choice-chip ${carried ? 'selected' : ''}`}
                onClick={() => setCarried(true)}
              >
                Carried / rocked
              </button>
              <button
                type="button"
                className={`choice-chip ${!carried ? 'selected' : ''}`}
                onClick={() => setCarried(false)}
              >
                Not carried (independent)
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
