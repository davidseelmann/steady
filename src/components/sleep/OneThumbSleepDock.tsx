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
  Sparkles,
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
  liveTargetChip,
  onOpenPlaybook,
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
    <section className="surface-card sleep-live-card" aria-label="Live sleep status and quick actions">
      {/* Top Row: Live Status (shown ONCE prominently) + Method Toggle + More Pad Toggle */}
      <div className="sleep-live-top">
        <div className="sleep-live-status-group">
          <span className={`thumb-status-dot phase-${liveState.phase}`} />
          <span className="sleep-live-status-text">{liveState.statusLabel}</span>
        </div>

        <div className="sleep-live-top-right">
          {liveTargetChip && onOpenPlaybook && !showMethodToggle && (
            <button
              type="button"
              className="sleep-live-target-chip mono-num"
              onClick={onOpenPlaybook}
              title="Open Tonight's Playbook"
            >
              <Sparkles size={11} />
              <span>{liveTargetChip}</span>
            </button>
          )}
          {showMethodToggle && (
            <button
              type="button"
              className="thumb-method-pill"
              onClick={onToggleCarriedMode}
              data-carried={carriedMode ? 'true' : 'false'}
              aria-label="Toggle walked or solo"
            >
              <Footprints size={12} />
              <span>{carriedMode ? 'Walked' : 'Solo'}</span>
            </button>
          )}
          <button
            id="thumb-expand-pad-btn"
            type="button"
            className={`sleep-live-more-btn ${padOpen ? 'open' : ''}`}
            onClick={() => setPadOpen((v) => !v)}
            aria-expanded={padOpen}
            aria-label={padOpen ? 'Hide all sleep actions' : 'Show all sleep actions'}
          >
            <span>All</span>
            {padOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      {/* Quick Time-Offset Strip: Now, -5m, -10m, -15m */}
      <div className="sleep-live-offsets" role="group" aria-label="Log time offset">
        {QUICK_OFFSETS.map((o) => (
          <button
            key={o.mins}
            type="button"
            className={`sleep-offset-pill mono-num ${offsetMin === o.mins ? 'active' : ''}`}
            onClick={() => setOffsetMin(o.mins)}
          >
            {o.label}
          </button>
        ))}
        <span className="sleep-offset-preview mono-num" aria-live="polite">
          @ {stampedPreviewTime}
        </span>
      </div>

      {/* Contextual Primary & Secondary Action Row */}
      <div className="sleep-live-actions">
        <button
          id="thumb-primary-action"
          type="button"
          className={`sleep-live-primary-btn ${
            liveState.suggestedPrimary === 'carried_end' ||
            liveState.suggestedPrimary === 'carried'
              ? 'is-walking'
              : ''
          }`}
          onClick={() => handleTapEvent(liveState.suggestedPrimary)}
        >
          <PrimaryIcon size={16} />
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
            className="sleep-live-secondary-btn"
            onClick={() => handleTapEvent(liveState.suggestedSecondary!)}
          >
            <span>{liveState.suggestedSecondaryLabel}</span>
          </button>
        )}
      </div>

      {/* Inline Expandable Full Event Pad */}
      {padOpen && (
        <div className="thumb-pad-grid" style={{ marginTop: 8 }}>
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
      )}
    </section>
  )
}
