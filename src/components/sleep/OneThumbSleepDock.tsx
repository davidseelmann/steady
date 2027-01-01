import { useState } from 'react'
import {
  BedDouble,
  Clock,
  CloudSun,
  DoorClosed,
  Footprints,
  Moon,
  Plus,
  Sun,
  Sunrise,
} from 'lucide-react'
import type { SleepEventType } from '../../types/wellness'
import { getSmartSleepActions, type LiveSleepState } from '../../domain/sleepAnalytics'
import { formatTime24h, truncateToMinute } from '../../domain/dateUtils'
import { SleepQuickSheet } from './SleepQuickSheet'

interface OneThumbSleepDockProps {
  liveState: LiveSleepState
  hasAnyEvents: boolean
  hasTodayMorningWake: boolean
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
      return BedDouble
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
  hasAnyEvents,
  hasTodayMorningWake,
  nowMs,
  carriedMode,
  onSetCarriedMode,
  onQuickLog,
  onOpenManualAdd,
}: OneThumbSleepDockProps) {
  const [padOpen, setPadOpen] = useState(false)
  const [offsetOpen, setOffsetOpen] = useState(false)
  const [offsetMin, setOffsetMin] = useState(0)

  const actions = getSmartSleepActions(liveState, hasAnyEvents, hasTodayMorningWake, nowMs)
  const PrimaryIcon = iconForType(actions.primary.type)
  const showWalkedSuffix =
    (actions.primary.type === 'fell_asleep' || actions.primary.type === 'nap_start') &&
    (carriedMode || liveState.phase === 'walking')

  const stampedPreviewTime = formatTime24h(truncateToMinute(nowMs + offsetMin * 60_000))
  const offsetChipLabel = offsetMin === 0 ? 'Now' : `${offsetMin}m`

  const handlePrimaryTap = async () => {
    await onQuickLog(actions.primary.type, offsetMin)
    setOffsetMin(0)
    setOffsetOpen(false)
  }

  return (
    <>
      <aside className="bottom-dock-bar" aria-label="Quick sleep logger">
        {offsetOpen && (
          <div className="dock-offset-popover" role="group" aria-label="Quick log time offset">
            <div className="dock-offset-popover-row">
              <div className="seg-track cols-4" style={{ flex: 1 }}>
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
        )}

        <div className="dock-pill-row">
          <button
            id="thumb-primary-action"
            type="button"
            className={`dock-primary-btn ${actions.primary.isWalkingTone ? 'is-walking' : ''}`}
            onClick={() => void handlePrimaryTap()}
          >
            <PrimaryIcon size={17} strokeWidth={2.1} aria-hidden="true" />
            <span>
              {actions.primary.label}
              {showWalkedSuffix ? ' · Walked' : ''}
            </span>
          </button>

          <button
            id="thumb-offset-toggle-btn"
            type="button"
            className={`dock-time-chip mono-num ${offsetMin !== 0 || offsetOpen ? 'is-offset' : ''}`}
            onClick={() => setOffsetOpen((v) => !v)}
            aria-expanded={offsetOpen}
            aria-label={`Time offset ${offsetChipLabel} (${stampedPreviewTime})`}
          >
            <Clock size={14} aria-hidden="true" />
            <span>{offsetChipLabel}</span>
          </button>

          <button
            id="thumb-expand-pad-btn"
            type="button"
            className="dock-plus-btn"
            onClick={() => {
              setOffsetOpen(false)
              setPadOpen(true)
            }}
            aria-expanded={padOpen}
            aria-label="More sleep actions"
          >
            <Plus size={20} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <SleepQuickSheet
        isOpen={padOpen}
        nowMs={nowMs}
        carriedMode={carriedMode}
        onSetCarriedMode={onSetCarriedMode}
        onQuickLog={onQuickLog}
        onOpenManualAdd={onOpenManualAdd}
        onClose={() => setPadOpen(false)}
      />
    </>
  )
}
