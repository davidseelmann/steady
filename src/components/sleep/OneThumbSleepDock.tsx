import { useState } from 'react'
import {
  BedDouble,
  ChevronDown,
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

interface OneThumbSleepDockProps {
  liveState: LiveSleepState
  nowMs: number
  carriedMode: boolean
  onToggleCarriedMode: () => void
  onQuickLog: (type: SleepEventType, offsetMinutes: number) => Promise<void>
  liveTargetChip?: string | null
  onOpenPlaybook?: () => void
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
  onToggleCarriedMode,
  onQuickLog,
}: OneThumbSleepDockProps) {
  const [padOpen, setPadOpen] = useState(false)
  const [offsetMin, setOffsetMin] = useState(0)

  const PrimaryIcon = iconForType(liveState.suggestedPrimary)
  const showMethodToggle =
    liveState.suggestedPrimary === 'fell_asleep' ||
    liveState.suggestedPrimary === 'nap_start' ||
    padOpen

  const stampedPreviewTime = formatTime24h(truncateToMinute(nowMs + offsetMin * 60_000))

  const handleTapEvent = async (type: SleepEventType) => {
    await onQuickLog(type, offsetMin)
    setOffsetMin(0)
    setPadOpen(false)
  }

  return (
    <aside className="sleep-bottom-dock" aria-label="One-thumb sleep logger">
      {/* Expandable Tray (Opens upward in thumb reach) */}
      {padOpen && (
        <div className="dock-tray">
          <div className="dock-offset-row" role="group" aria-label="Log time offset">
            {QUICK_OFFSETS.map((o) => (
              <button
                key={o.mins}
                type="button"
                className={`dock-offset-btn mono-num ${offsetMin === o.mins ? 'active' : ''}`}
                onClick={() => setOffsetMin(o.mins)}
              >
                {o.label}
              </button>
            ))}
            <span className="dock-time-preview mono-num" aria-live="polite">
              {stampedPreviewTime}
            </span>
          </div>

          <div className="thumb-pad-grid">
            <button
              id="thumb-pad-nap_start"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('nap_start')}
            >
              <CloudSun size={15} className="tone-restore" />
              <span>Nap ({carriedMode ? 'Walked' : 'Solo'})</span>
            </button>
            <button
              id="thumb-pad-nap_end"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('nap_end')}
            >
              <Sunrise size={15} className="tone-reflect" />
              <span>Nap wake</span>
            </button>
            <button
              id="thumb-pad-carried"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('carried')}
            >
              <Footprints size={15} className="tone-move" />
              <span>Start walking</span>
            </button>
            <button
              id="thumb-pad-carried_end"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('carried_end')}
            >
              <CircleStop size={15} className="tone-move" />
              <span>Stop walking</span>
            </button>
            <button
              id="thumb-pad-went_to_room"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('went_to_room')}
            >
              <DoorClosed size={15} className="tone-sleep" />
              <span>Went to room</span>
            </button>
            <button
              id="thumb-pad-fell_asleep"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('fell_asleep')}
            >
              <Moon size={15} className="tone-sleep" />
              <span>Asleep ({carriedMode ? 'Walked' : 'Solo'})</span>
            </button>
            <button
              id="thumb-pad-woke_up"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('woke_up')}
            >
              <BedDouble size={15} className="tone-reflect" />
              <span>Woke up</span>
            </button>
            <button
              id="thumb-pad-morning_wake"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('morning_wake')}
            >
              <Sun size={15} className="tone-restore" />
              <span>Up for day</span>
            </button>
          </div>
        </div>
      )}

      {/* Status + Compact Controls Row */}
      <div className="dock-status-row">
        <div className="dock-status-left">
          <span className={`thumb-status-dot phase-${liveState.phase}`} />
          <span className="dock-status-text">{liveState.statusLabel}</span>
          {offsetMin !== 0 && (
            <span className="dock-time-preview mono-num">{stampedPreviewTime}</span>
          )}
        </div>

        <div className="dock-controls-right">
          {showMethodToggle && (
            <button
              type="button"
              className={`dock-chip-btn ${carriedMode ? 'is-carried' : ''}`}
              onClick={onToggleCarriedMode}
              data-carried={carriedMode ? 'true' : 'false'}
              aria-label="Toggle walked or solo"
            >
              <Footprints size={13} />
              <span>{carriedMode ? 'Walked' : 'Solo'}</span>
            </button>
          )}
          <button
            id="thumb-expand-pad-btn"
            type="button"
            className={`dock-chip-btn ${padOpen ? 'is-open' : ''}`}
            onClick={() => setPadOpen((v) => !v)}
            aria-expanded={padOpen}
            aria-label={padOpen ? 'Hide all sleep actions' : 'Show all sleep actions'}
          >
            <span>All</span>
            {padOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </div>
      </div>

      {/* Primary & Secondary Thumb Buttons */}
      <div className="dock-actions-row">
        <button
          id="thumb-primary-action"
          type="button"
          className={`dock-primary-btn ${
            liveState.suggestedPrimary === 'carried_end' ||
            liveState.suggestedPrimary === 'carried'
              ? 'is-walking'
              : ''
          }`}
          onClick={() => handleTapEvent(liveState.suggestedPrimary)}
        >
          <PrimaryIcon size={17} />
          <span>
            {liveState.suggestedPrimaryLabel}
            {liveState.suggestedPrimary === 'fell_asleep' ||
            liveState.suggestedPrimary === 'nap_start'
              ? carriedMode
                ? ' · Walked'
                : ' · Solo'
              : ''}
          </span>
        </button>

        {liveState.suggestedSecondary && (
          <button
            id="thumb-secondary-action"
            type="button"
            className="dock-secondary-btn"
            onClick={() => handleTapEvent(liveState.suggestedSecondary!)}
          >
            <span>{liveState.suggestedSecondaryLabel}</span>
          </button>
        )}
      </div>
    </aside>
  )
}
