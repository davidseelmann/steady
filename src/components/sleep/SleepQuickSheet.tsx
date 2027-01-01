import { useState } from 'react'
import { CalendarClock } from 'lucide-react'
import type { SleepEventType } from '../../types/wellness'
import { formatTime24h, truncateToMinute } from '../../domain/dateUtils'
import { BottomSheet } from '../loggers/BottomSheet'

const QUICK_OFFSETS = [
  { label: 'Now', mins: 0 },
  { label: '-5m', mins: -5 },
  { label: '-10m', mins: -10 },
  { label: '-15m', mins: -15 },
]

const QUICK_EVENTS: { type: SleepEventType; label: string; dotClass: string; showMethod?: boolean }[] = [
  { type: 'morning_wake', label: 'Up for the Day', dotClass: 'morning' },
  { type: 'nap_start', label: 'Start Nap', dotClass: 'nap', showMethod: true },
  { type: 'nap_end', label: 'End Nap', dotClass: 'nap' },
  { type: 'went_to_room', label: 'In Room', dotClass: 'sleep' },
  { type: 'carried', label: 'Walking', dotClass: 'walk' },
  { type: 'carried_end', label: 'Put Down Awake', dotClass: 'walk' },
  { type: 'fell_asleep', label: 'Fell Asleep', dotClass: 'sleep', showMethod: true },
  { type: 'woke_up', label: 'Woke Up', dotClass: 'wake' },
]

interface SleepQuickSheetProps {
  isOpen: boolean
  nowMs: number
  carriedMode: boolean
  onSetCarriedMode: (carried: boolean) => void
  onQuickLog: (type: SleepEventType, offsetMinutes: number) => Promise<void>
  onOpenManualAdd: () => void
  onClose: () => void
}

export function SleepQuickSheet({
  isOpen,
  nowMs,
  carriedMode,
  onSetCarriedMode,
  onQuickLog,
  onOpenManualAdd,
  onClose,
}: SleepQuickSheetProps) {
  const [offsetMin, setOffsetMin] = useState(0)
  const stampedPreviewTime = formatTime24h(truncateToMinute(nowMs + offsetMin * 60_000))

  const handleTapEvent = async (type: SleepEventType) => {
    await onQuickLog(type, offsetMin)
    setOffsetMin(0)
    onClose()
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      title="Log Sleep Event"
      onClose={onClose}
      footer={
        <button
          id="sleep-custom-time-btn"
          type="button"
          className="secondary-btn"
          style={{ width: '100%' }}
          onClick={() => {
            onClose()
            onOpenManualAdd()
          }}
        >
          <CalendarClock size={16} />
          <span>Custom time &amp; note…</span>
        </button>
      }
    >
      <div>
        <span className="field-label">Time Offset</span>
        <div className="dock-offset-row">
          <div className="seg-track cols-4" style={{ flex: 1 }} role="group" aria-label="Log time offset">
            {QUICK_OFFSETS.map((o) => (
              <button
                key={o.mins}
                type="button"
                className={`seg-btn mono-num ${offsetMin === o.mins ? 'active' : ''}`}
                onClick={() => setOffsetMin(o.mins)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="dock-time-preview mono-num" aria-live="polite">
            {stampedPreviewTime}
          </span>
        </div>
      </div>

      <div className="pref-row">
        <span className="pref-row-label">Settling</span>
        <div className="seg-track cols-2 inline-compact" style={{ width: 168 }} role="group" aria-label="Solo or walked">
          <button
            type="button"
            className={`seg-btn ${!carriedMode ? 'active-good' : ''}`}
            onClick={() => onSetCarriedMode(false)}
          >
            Solo
          </button>
          <button
            type="button"
            className={`seg-btn ${carriedMode ? 'active-alert' : ''}`}
            onClick={() => onSetCarriedMode(true)}
          >
            Walked
          </button>
        </div>
      </div>

      <div>
        <span className="field-label">Choose Event</span>
        <div className="thumb-pad-grid">
          {QUICK_EVENTS.map((ev) => (
            <button
              key={ev.type}
              id={`thumb-pad-${ev.type}`}
              type="button"
              className="thumb-pad-btn"
              onClick={() => void handleTapEvent(ev.type)}
            >
              <span className={`event-tone-dot ${ev.dotClass}`} aria-hidden="true" />
              <span>
                {ev.label}
                {ev.showMethod && carriedMode ? ' · Walked' : ''}
              </span>
            </button>
          ))}
        </div>
      </div>
    </BottomSheet>
  )
}
