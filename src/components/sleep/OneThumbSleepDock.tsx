import { useState } from 'react'
import {
  BedDouble,
  CalendarClock,
  ChevronUp,
  CircleStop,
  CloudSun,
  DoorClosed,
  Footprints,
  Moon,
  Sun,
  Sunrise,
} from 'lucide-react'
import type { SleepEventType } from '../../types/wellness'
import type { LiveSleepState } from '../../domain/sleepAnalytics'
import { formatTime24h, truncateToMinute } from '../../domain/dateUtils'
import { BottomSheet } from '../loggers/BottomSheet'

interface OneThumbSleepDockProps {
  liveState: LiveSleepState
  nowMs: number
  carriedMode: boolean
  onSetCarriedMode: (carried: boolean) => void
  onQuickLog: (type: SleepEventType, offsetMinutes: number) => Promise<void>
  onOpenManualAdd: () => void
}

const QUICK_OFFSETS = [
  { label: 'Now', mins: 0 },
  { label: '-5m', mins: -5 },
  { label: '-10m', mins: -10 },
  { label: '-15m', mins: -15 },
]

function iconForType(type: SleepEventType) {
  switch (type) {
    case 'nap_start':
      return CloudSun
    case 'nap_end':
      return Sunrise
    case 'went_to_room':
      return DoorClosed
    case 'carried':
      return Footprints
    case 'carried_end':
      return CircleStop
    case 'fell_asleep':
      return Moon
    case 'woke_up':
      return BedDouble
    case 'morning_wake':
      return Sun
  }
}

export function OneThumbSleepDock({
  liveState,
  nowMs,
  carriedMode,
  onSetCarriedMode,
  onQuickLog,
  onOpenManualAdd,
}: OneThumbSleepDockProps) {
  const [padOpen, setPadOpen] = useState(false)
  const [offsetMin, setOffsetMin] = useState(0)

  // In real usage, carrying almost always transitions directly to falling asleep rather than carried_end
  const swapWalkingOrder =
    liveState.phase === 'walking' &&
    liveState.suggestedPrimary === 'carried_end' &&
    liveState.suggestedSecondary === 'fell_asleep'
  const primaryType = swapWalkingOrder ? 'fell_asleep' : liveState.suggestedPrimary
  const primaryLabel = swapWalkingOrder
    ? liveState.suggestedSecondaryLabel || 'Fell Asleep'
    : liveState.suggestedPrimary === 'carried_end'
      ? 'Put Down Awake'
      : liveState.suggestedPrimaryLabel
  const secondaryType = swapWalkingOrder ? 'carried_end' : liveState.suggestedSecondary
  const secondaryLabel = swapWalkingOrder ? 'Put Down Awake' : liveState.suggestedSecondaryLabel

  const PrimaryIcon = iconForType(primaryType)
  const stampedPreviewTime = formatTime24h(truncateToMinute(nowMs + offsetMin * 60_000))

  const handleTapEvent = async (type: SleepEventType) => {
    await onQuickLog(type, offsetMin)
    setOffsetMin(0)
    setPadOpen(false)
  }

  return (
    <>
      <aside className="bottom-dock-bar" aria-label="One-thumb sleep logger">
        <button
          id="thumb-primary-action"
          type="button"
          className={`dock-primary-btn ${
            primaryType === 'carried_end' || primaryType === 'carried' ? 'is-walking' : ''
          }`}
          onClick={() => handleTapEvent(primaryType)}
        >
          <PrimaryIcon size={16} />
          <span>
            {primaryLabel}
            {!swapWalkingOrder &&
            (primaryType === 'fell_asleep' || primaryType === 'nap_start')
              ? carriedMode
                ? ' · Walked'
                : ' · Solo'
              : swapWalkingOrder
                ? ' · Walked'
                : ''}
          </span>
        </button>

        {secondaryType && (
          <button
            id="thumb-secondary-action"
            type="button"
            className="dock-secondary-btn"
            onClick={() => handleTapEvent(secondaryType)}
          >
            <span>{secondaryLabel}</span>
          </button>
        )}

        <button
          id="thumb-expand-pad-btn"
          type="button"
          className="dock-all-btn"
          onClick={() => setPadOpen(true)}
          aria-expanded={padOpen}
          aria-label="Open all sleep actions"
        >
          <span>All</span>
          <ChevronUp size={15} />
        </button>
      </aside>

      <BottomSheet
        isOpen={padOpen}
        title="Log Sleep Event"
        onClose={() => setPadOpen(false)}
        footer={
          <button
            id="sleep-custom-time-btn"
            type="button"
            className="secondary-btn"
            style={{ width: '100%' }}
            onClick={() => {
              setPadOpen(false)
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
            <div className="seg-track cols-4" role="group" aria-label="Log time offset">
              {QUICK_OFFSETS.map((o) => (
                <button
                  key={o.mins}
                  type="button"
                  className={`seg-btn mono-num ${offsetMin === o.mins ? 'active-accent' : ''}`}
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
          <div className="seg-track cols-2 inline-compact" style={{ width: 176 }} role="group" aria-label="Solo or walked">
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
            <button
              id="thumb-pad-nap_start"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('nap_start')}
            >
              <span className="event-tone-dot nap" aria-hidden="true" />
              <span>Nap ({carriedMode ? 'Walked' : 'Solo'})</span>
            </button>
            <button
              id="thumb-pad-nap_end"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('nap_end')}
            >
              <span className="event-tone-dot wake" aria-hidden="true" />
              <span>Nap wake</span>
            </button>
            <button
              id="thumb-pad-carried"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('carried')}
            >
              <span className="event-tone-dot walk" aria-hidden="true" />
              <span>Start walking</span>
            </button>
            <button
              id="thumb-pad-carried_end"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('carried_end')}
            >
              <span className="event-tone-dot walk" aria-hidden="true" />
              <span>Put down awake</span>
            </button>
            <button
              id="thumb-pad-went_to_room"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('went_to_room')}
            >
              <span className="event-tone-dot sleep" aria-hidden="true" />
              <span>Went to room</span>
            </button>
            <button
              id="thumb-pad-fell_asleep"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('fell_asleep')}
            >
              <span className="event-tone-dot sleep" aria-hidden="true" />
              <span>Asleep ({carriedMode ? 'Walked' : 'Solo'})</span>
            </button>
            <button
              id="thumb-pad-woke_up"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('woke_up')}
            >
              <span className="event-tone-dot wake" aria-hidden="true" />
              <span>Woke up</span>
            </button>
            <button
              id="thumb-pad-morning_wake"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('morning_wake')}
            >
              <span className="event-tone-dot nap" aria-hidden="true" />
              <span>Up for day</span>
            </button>
          </div>
        </div>
      </BottomSheet>
    </>
  )
}
