import { useState } from 'react'
import {
  BedDouble,
  CircleStop,
  Clock,
  CloudSun,
  DoorClosed,
  Footprints,
  Moon,
  Plus,
  Sun,
  Sunrise,
  X,
} from 'lucide-react'
import type { SleepEventType } from '../../types/wellness'
import type { LiveSleepState } from '../../domain/sleepAnalytics'

interface OneThumbSleepDockProps {
  liveState: LiveSleepState
  carriedMode: boolean
  onToggleCarriedMode: () => void
  onQuickLog: (type: SleepEventType, offsetMinutes: number) => Promise<void>
  onOpenCustomSheet: (type: SleepEventType) => void
}

const TIME_OFFSETS = [
  { label: 'Now', mins: 0 },
  { label: '-5m', mins: -5 },
  { label: '-10m', mins: -10 },
  { label: '-15m', mins: -15 },
  { label: '-30m', mins: -30 },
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
  carriedMode,
  onToggleCarriedMode,
  onQuickLog,
  onOpenCustomSheet,
}: OneThumbSleepDockProps) {
  const [padOpen, setPadOpen] = useState(false)
  const [offsetMin, setOffsetMin] = useState(0)

  const PrimaryIcon = iconForType(liveState.suggestedPrimary)
  const showMethodToggle =
    liveState.suggestedPrimary === 'fell_asleep' ||
    liveState.suggestedPrimary === 'nap_start' ||
    padOpen

  const handleTapEvent = async (type: SleepEventType) => {
    await onQuickLog(type, offsetMin)
    setOffsetMin(0)
    setPadOpen(false)
  }

  return (
    <div className="thumb-dock-wrap" role="region" aria-label="One-thumb sleep logger">
      {/* Expandable One-Thumb Modular Event Pad */}
      {padOpen && (
        <div className="thumb-pad-sheet">
          <div className="thumb-pad-header">
            <span className="thumb-pad-title">Stamp Any Event (auto-dated)</span>
            <button
              type="button"
              className="thumb-method-pill"
              onClick={onToggleCarriedMode}
              data-carried={carriedMode ? 'true' : 'false'}
            >
              <Footprints size={13} />
              <span>{carriedMode ? 'Walked' : 'By herself'}</span>
            </button>
          </div>

          <div className="thumb-offset-strip" role="group" aria-label="Time offset">
            {TIME_OFFSETS.map((o) => (
              <button
                key={o.mins}
                type="button"
                className={`thumb-offset-chip ${offsetMin === o.mins ? 'active' : ''}`}
                onClick={() => setOffsetMin(o.mins)}
              >
                {o.label}
              </button>
            ))}
            <button
              type="button"
              className="thumb-offset-chip"
              onClick={() => {
                setPadOpen(false)
                onOpenCustomSheet(liveState.suggestedPrimary)
              }}
            >
              <Clock size={12} />
              <span>Pick</span>
            </button>
          </div>

          <div className="thumb-pad-grid">
            <button
              id="thumb-pad-nap_start"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('nap_start')}
            >
              <CloudSun size={16} className="tone-restore" />
              <span>Nap ({carriedMode ? 'Walked' : 'Solo'})</span>
            </button>
            <button
              id="thumb-pad-nap_end"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('nap_end')}
            >
              <Sunrise size={16} className="tone-reflect" />
              <span>Nap wake</span>
            </button>
            <button
              id="thumb-pad-carried"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('carried')}
            >
              <Footprints size={16} className="tone-move" />
              <span>Start walking</span>
            </button>
            <button
              id="thumb-pad-carried_end"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('carried_end')}
            >
              <CircleStop size={16} className="tone-move" />
              <span>Stop walking</span>
            </button>
            <button
              id="thumb-pad-went_to_room"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('went_to_room')}
            >
              <DoorClosed size={16} className="tone-sleep" />
              <span>Went to room</span>
            </button>
            <button
              id="thumb-pad-fell_asleep"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('fell_asleep')}
            >
              <Moon size={16} className={carriedMode ? 'tone-move' : 'tone-sleep'} />
              <span>Asleep ({carriedMode ? 'Walked' : 'Solo'})</span>
            </button>
            <button
              id="thumb-pad-woke_up"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('woke_up')}
            >
              <BedDouble size={16} className="tone-reflect" />
              <span>Woke up</span>
            </button>
            <button
              id="thumb-pad-morning_wake"
              type="button"
              className="thumb-pad-btn"
              onClick={() => handleTapEvent('morning_wake')}
            >
              <Sun size={16} className="tone-restore" />
              <span>Up for day</span>
            </button>
          </div>
        </div>
      )}

      {/* Always-in-Reach Bottom Thumb Bar */}
      <div className="thumb-dock-bar">
        <div className="thumb-dock-status-row">
          <span className="thumb-dock-status">
            <span className={`thumb-status-dot phase-${liveState.phase}`} />
            {liveState.statusLabel}
          </span>

          {showMethodToggle && !padOpen && (
            <button
              type="button"
              className="thumb-method-pill"
              onClick={onToggleCarriedMode}
              data-carried={carriedMode ? 'true' : 'false'}
              aria-label="Toggle walked or by herself"
            >
              <Footprints size={12} />
              <span>{carriedMode ? 'Walked' : 'By herself'}</span>
            </button>
          )}
        </div>

        <div className="thumb-dock-actions">
          <button
            id="thumb-primary-action"
            type="button"
            className={`thumb-primary-btn ${
              liveState.suggestedPrimary === 'carried_end' ||
              ((liveState.suggestedPrimary === 'fell_asleep' ||
                liveState.suggestedPrimary === 'nap_start') &&
                carriedMode)
                ? 'is-carried'
                : ''
            }`}
            onClick={() => handleTapEvent(liveState.suggestedPrimary)}
          >
            <PrimaryIcon size={18} />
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
              className="thumb-secondary-btn"
              onClick={() => handleTapEvent(liveState.suggestedSecondary!)}
            >
              <span>{liveState.suggestedSecondaryLabel}</span>
            </button>
          )}

          <button
            id="thumb-expand-pad-btn"
            type="button"
            className={`thumb-more-btn ${padOpen ? 'open' : ''}`}
            onClick={() => setPadOpen((v) => !v)}
            aria-expanded={padOpen}
            aria-label={padOpen ? 'Close quick event pad' : 'More sleep events & time offsets'}
          >
            {padOpen ? <X size={19} /> : <Plus size={19} />}
          </button>
        </div>
      </div>
    </div>
  )
}
