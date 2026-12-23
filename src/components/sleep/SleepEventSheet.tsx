import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { SleepEvent, SleepEventType, WakingReason } from '../../types/wellness'
import { SLEEP_EVENT_META, WAKING_REASON_OPTIONS } from '../../db/seedPresets'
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

const EVENT_TYPES: SleepEventType[] = [
  'nap_start',
  'nap_end',
  'went_to_room',
  'carried',
  'carried_end',
  'fell_asleep',
  'woke_up',
  'morning_wake',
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
  const [wakingReason, setWakingReason] = useState<WakingReason | undefined>(undefined)
  const [putDownAwake, setPutDownAwake] = useState<boolean>(false)
  const [note, setNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    if (editingEvent) {
      setType(editingEvent.type)
      setDateKey(toLocalDateKey(new Date(editingEvent.timestamp)))
      setTimeStr(timestampToTimeInput(editingEvent.timestamp))
      setCarried(editingEvent.carried ?? editingEvent.type === 'carried')
      setWakingReason(editingEvent.wakingReason)
      setPutDownAwake(Boolean(editingEvent.putDownAwake))
      setNote(editingEvent.note || '')
    } else {
      const ts = defaultTimestamp ?? Date.now()
      setType(defaultType)
      setDateKey(toLocalDateKey(new Date(ts)))
      setTimeStr(timestampToTimeInput(ts))
      setCarried(defaultCarried)
      setWakingReason(undefined)
      setPutDownAwake(false)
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

  const handleSubmit = async () => {
    if (isSaving) return
    setIsSaving(true)
    try {
      const timestamp = dateAndTimeToTimestamp(dateKey, timeStr)
      const supportsCarried = type === 'fell_asleep' || type === 'nap_start'
      const payload: Omit<SleepEvent, 'id'> = {
        type,
        timestamp,
        carried: supportsCarried ? carried : type === 'carried' ? true : undefined,
        wakingReason: type === 'woke_up' ? wakingReason : undefined,
        putDownAwake: type === 'carried_end' ? putDownAwake : undefined,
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
      footer={
        <>
          {editingEvent && onDelete && (
            <button
              type="button"
              className="secondary-btn danger-btn"
              onClick={async () => {
                await onDelete(editingEvent.id)
                onClose()
              }}
            >
              <Trash2 size={16} />
              <span>Delete</span>
            </button>
          )}
          <button
            id="save-sleep-event-btn"
            type="button"
            className="primary-submit-btn"
            style={{ flex: 1 }}
            disabled={isSaving}
            onClick={handleSubmit}
          >
            {editingEvent ? 'Save Changes' : 'Add Event'}
          </button>
        </>
      }
    >
      <div>
        <span className="field-label">Event</span>
        <div className="sleep-type-grid">
          {EVENT_TYPES.map((id) => {
            const selected = type === id
            return (
              <button
                key={id}
                type="button"
                className={`sleep-type-option ${selected ? 'selected' : ''}`}
                onClick={() => setType(id)}
              >
                <span>{SLEEP_EVENT_META[id].shortLabel}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div>
        <div className="sets-inline-row" style={{ marginBottom: 7 }}>
          <label className="field-label" htmlFor="sleep-event-time" style={{ marginBottom: 0 }}>
            Time &amp; Date
          </label>
          <button type="button" className="tonal-chip" onClick={handleSetNow}>
            Now
          </button>
        </div>
        <div className="sleep-inline-inputs">
          <input
            id="sleep-event-time"
            type="time"
            lang="en-GB"
            className="text-input mono-num"
            value={timeStr}
            onChange={(e) => setTimeStr(e.target.value)}
            required
          />
          <input
            id="sleep-event-date"
            type="date"
            className="text-input mono-num"
            value={dateKey}
            max={today}
            onChange={(e) => e.target.value && setDateKey(e.target.value)}
            aria-label="Date"
            required
          />
        </div>
        <div className="nudge-rail" style={{ marginTop: 6 }}>
          {[-15, -5, -1, 1, 5, 15].map((delta) => (
            <button
              key={delta}
              type="button"
              className="nudge-btn mono-num"
              onClick={() => nudgeMinutes(delta)}
            >
              {delta > 0 ? `+${delta}m` : `${delta}m`}
            </button>
          ))}
        </div>
        <div className="seg-track cols-2" style={{ marginTop: 6 }}>
          <button
            type="button"
            className={`seg-btn ${dateKey === yesterday ? 'active-accent' : ''}`}
            onClick={() => setDateKey(yesterday)}
          >
            Yesterday
          </button>
          <button
            type="button"
            className={`seg-btn ${dateKey === today ? 'active-accent' : ''}`}
            onClick={() => setDateKey(today)}
          >
            Today
          </button>
        </div>
      </div>

      {(type === 'fell_asleep' || type === 'nap_start') && (
        <div className="pref-row">
          <span className="pref-row-label">Settling</span>
          <div className="seg-track cols-2 inline-compact" style={{ width: 176 }} role="group" aria-label="Settling method">
            <button
              type="button"
              className={`seg-btn ${!carried ? 'active-good' : ''}`}
              onClick={() => setCarried(false)}
            >
              Solo
            </button>
            <button
              type="button"
              className={`seg-btn ${carried ? 'active-alert' : ''}`}
              onClick={() => setCarried(true)}
            >
              Walked
            </button>
          </div>
        </div>
      )}

      {type === 'woke_up' && (
        <div>
          <span className="field-label">Waking reason (optional)</span>
          <div className="chip-group">
            {WAKING_REASON_OPTIONS.map((opt) => {
              const selected = wakingReason === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`tonal-chip ${selected ? 'selected' : ''}`}
                  onClick={() => setWakingReason(selected ? undefined : opt.id)}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {type === 'carried_end' && (
        <div className="pref-row">
          <span className="pref-row-label">Put down awake?</span>
          <div className="seg-track cols-2 inline-compact" style={{ width: 176 }} role="group" aria-label="Put down drowsy-but-awake">
            <button
              type="button"
              className={`seg-btn ${!putDownAwake ? 'active-accent' : ''}`}
              onClick={() => setPutDownAwake(false)}
            >
              Asleep
            </button>
            <button
              type="button"
              className={`seg-btn ${putDownAwake ? 'active-good' : ''}`}
              onClick={() => setPutDownAwake(true)}
            >
              Drowsy awake
            </button>
          </div>
        </div>
      )}

      <div>
        <label className="field-label" htmlFor="sleep-event-note">
          Note
        </label>
        <input
          id="sleep-event-note"
          type="text"
          className="text-input"
          placeholder="Optional note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={80}
        />
      </div>
    </BottomSheet>
  )
}
