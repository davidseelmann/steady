import { useEffect, useState } from 'react'
import {
  Clock,
  Footprints,
  Moon,
  Scissors,
  Trash2,
} from 'lucide-react'
import type { SleepEvent } from '../../types/wellness'
import { formatTime24h, toLocalDateKey, truncateToMinute } from '../../domain/dateUtils'
import {
  dateAndTimeToTimestamp,
  formatSleepDuration,
  timestampToTimeInput,
} from '../../domain/sleepAnalytics'
import { BottomSheet } from '../loggers/BottomSheet'

export type TimelineBlockSelection =
  | {
      kind: 'sleep' | 'nap'
      startEventId: string
      endEventId?: string
      startTs: number
      endTs: number
      carried: boolean
      isLive?: boolean
    }
  | {
      kind: 'walking'
      startEventId: string
      endEventId?: string
      startTs: number
      endTs: number
      isLive?: boolean
    }
  | {
      kind: 'night_waking'
      startEventId: string
      endEventId?: string
      startTs: number
      endTs: number
      isLive?: boolean
    }

interface SleepBlockSheetProps {
  block: TimelineBlockSelection | null
  onUpdateEvent: (
    eventId: string,
    patch: Partial<Omit<SleepEvent, 'id'>>,
    options?: { silent?: boolean },
  ) => Promise<void>
  onAddEvent: (input: Omit<SleepEvent, 'id'>) => Promise<unknown>
  onRemoveEvent: (eventId: string) => Promise<void>
  onClose: () => void
}

const NUDGE_STEPS = [-15, -5, -1, 1, 5, 15]

export function SleepBlockSheet({
  block,
  onUpdateEvent,
  onAddEvent,
  onRemoveEvent,
  onClose,
}: SleepBlockSheetProps) {
  const [startDateKey, setStartDateKey] = useState('')
  const [startTime, setStartTime] = useState('')
  const [endDateKey, setEndDateKey] = useState('')
  const [endTime, setEndTime] = useState('')
  const [carried, setCarried] = useState(false)

  const [splitOpen, setSplitOpen] = useState(false)
  const [wakeStartDateKey, setWakeStartDateKey] = useState('')
  const [wakeStartTime, setWakeStartTime] = useState('')
  const [wakeEndDateKey, setWakeEndDateKey] = useState('')
  const [wakeEndTime, setWakeEndTime] = useState('')
  const [wakeBackCarried, setWakeBackCarried] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!block) return
    const sTs = truncateToMinute(block.startTs)
    const eTs = truncateToMinute(block.endTs)
    setStartDateKey(toLocalDateKey(new Date(sTs)))
    setStartTime(timestampToTimeInput(sTs))
    setEndDateKey(toLocalDateKey(new Date(eTs)))
    setEndTime(timestampToTimeInput(eTs))
    setCarried(block.kind === 'sleep' || block.kind === 'nap' ? block.carried : false)
    setSplitOpen(false)

    // Pre-fill split midpoint (15m waking centered in the block)
    const midTs = truncateToMinute(sTs + Math.floor((eTs - sTs) / 2))
    const wakeStart = Math.max(sTs + 60_000, midTs - 7 * 60_000)
    const wakeEnd = Math.min(eTs - 60_000, wakeStart + 15 * 60_000)
    setWakeStartDateKey(toLocalDateKey(new Date(wakeStart)))
    setWakeStartTime(timestampToTimeInput(wakeStart))
    setWakeEndDateKey(toLocalDateKey(new Date(wakeEnd)))
    setWakeEndTime(timestampToTimeInput(wakeEnd))
    setWakeBackCarried(false)
  }, [block])

  if (!block) {
    return (
      <BottomSheet isOpen={false} title="" onClose={onClose}>
        <div />
      </BottomSheet>
    )
  }

  const draftStartTs =
    startDateKey && startTime ? dateAndTimeToTimestamp(startDateKey, startTime) : block.startTs
  const draftEndTs =
    !block.isLive && endDateKey && endTime
      ? dateAndTimeToTimestamp(endDateKey, endTime)
      : truncateToMinute(block.endTs)
  const draftDurationMin = Math.max(0, Math.round((draftEndTs - draftStartTs) / 60_000))

  const title =
    block.kind === 'sleep'
      ? 'Edit Night Sleep'
      : block.kind === 'nap'
        ? 'Edit Nap'
        : block.kind === 'walking'
          ? 'Edit Walking'
          : 'Edit Night Waking'

  const nudgeStart = (deltaMin: number) => {
    const nextTs = draftStartTs + deltaMin * 60_000
    setStartDateKey(toLocalDateKey(new Date(nextTs)))
    setStartTime(timestampToTimeInput(nextTs))
  }

  const nudgeEnd = (deltaMin: number) => {
    const nextTs = draftEndTs + deltaMin * 60_000
    setEndDateKey(toLocalDateKey(new Date(nextTs)))
    setEndTime(timestampToTimeInput(nextTs))
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSaving) return
    setIsSaving(true)
    try {
      const startPatch: Partial<Omit<SleepEvent, 'id'>> = { timestamp: draftStartTs }
      if (block.kind === 'sleep' || block.kind === 'nap') {
        startPatch.carried = carried
      }
      await onUpdateEvent(block.startEventId, startPatch, { silent: Boolean(block.endEventId) })

      if (block.endEventId && !block.isLive) {
        await onUpdateEvent(block.endEventId, { timestamp: draftEndTs })
      }
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const handleEndLiveNow = async () => {
    if (isSaving) return
    setIsSaving(true)
    try {
      const nowTs = truncateToMinute(Date.now())
      if (block.kind === 'nap') {
        await onAddEvent({ type: 'nap_end', timestamp: nowTs })
      } else if (block.kind === 'sleep') {
        await onAddEvent({ type: 'woke_up', timestamp: nowTs })
      } else if (block.kind === 'walking') {
        await onAddEvent({ type: 'carried_end', timestamp: nowTs })
      } else if (block.kind === 'night_waking') {
        await onAddEvent({ type: 'fell_asleep', timestamp: nowTs, carried: false })
      }
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const handleSplitWithWaking = async () => {
    if (isSaving || !wakeStartDateKey || !wakeStartTime || !wakeEndDateKey || !wakeEndTime) return
    const ws = dateAndTimeToTimestamp(wakeStartDateKey, wakeStartTime)
    const we = dateAndTimeToTimestamp(wakeEndDateKey, wakeEndTime)
    if (we <= ws) return
    setIsSaving(true)
    try {
      await onAddEvent({ type: 'woke_up', timestamp: ws })
      await onAddEvent({ type: 'fell_asleep', timestamp: we, carried: wakeBackCarried })
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const handleDeleteBlock = async () => {
    if (isSaving) return
    setIsSaving(true)
    try {
      await onRemoveEvent(block.startEventId)
      if (block.endEventId) {
        await onRemoveEvent(block.endEventId)
      }
      onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const canSplit = block.kind === 'sleep' && draftDurationMin >= 10

  return (
    <BottomSheet isOpen={true} title={title} onClose={onClose}>
      <form onSubmit={handleSave} className="sleep-sheet-form">
        {/* Live Duration Summary Banner */}
        <div className="block-sheet-summary">
          <span className="block-sheet-range mono-num">
            <Clock size={14} />
            {formatTime24h(draftStartTs)} – {block.isLive ? 'Now' : formatTime24h(draftEndTs)}
          </span>
          <span className="block-sheet-dur mono-num">
            {formatSleepDuration(draftDurationMin)}
          </span>
        </div>

        {/* Start Time Editor */}
        <div>
          <label className="field-label" htmlFor="block-start-time">
            Start time
          </label>
          <div className="sleep-time-row">
            <input
              id="block-start-time"
              type="time"
              className="text-input mono-num sleep-time-input"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
            <input
              type="date"
              className="text-input mono-num"
              style={{ maxWidth: 145 }}
              value={startDateKey}
              onChange={(e) => e.target.value && setStartDateKey(e.target.value)}
              aria-label="Start date"
            />
          </div>
          <div className="sleep-nudge-bar" style={{ marginTop: 6 }}>
            {NUDGE_STEPS.map((delta) => (
              <button
                key={`s_${delta}`}
                type="button"
                className="sleep-nudge-btn mono-num"
                onClick={() => nudgeStart(delta)}
              >
                {delta > 0 ? `+${delta}m` : `${delta}m`}
              </button>
            ))}
          </div>
        </div>

        {/* End Time Editor or End Live Action */}
        <div>
          <label className="field-label" htmlFor="block-end-time">
            End time
          </label>
          {block.isLive || !block.endEventId ? (
            <div className="block-sheet-live-row">
              <span className="section-subtitle">Currently in progress</span>
              <button
                type="button"
                className="choice-chip selected"
                onClick={handleEndLiveNow}
                disabled={isSaving}
              >
                {block.kind === 'nap'
                  ? 'Woke from Nap Now'
                  : block.kind === 'walking'
                    ? 'Stop Walking Now'
                    : block.kind === 'night_waking'
                      ? 'Back Asleep Now'
                      : 'Woke Up Now'}
              </button>
            </div>
          ) : (
            <>
              <div className="sleep-time-row">
                <input
                  id="block-end-time"
                  type="time"
                  className="text-input mono-num sleep-time-input"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  required
                />
                <input
                  type="date"
                  className="text-input mono-num"
                  style={{ maxWidth: 145 }}
                  value={endDateKey}
                  onChange={(e) => e.target.value && setEndDateKey(e.target.value)}
                  aria-label="End date"
                />
              </div>
              <div className="sleep-nudge-bar" style={{ marginTop: 6 }}>
                {NUDGE_STEPS.map((delta) => (
                  <button
                    key={`e_${delta}`}
                    type="button"
                    className="sleep-nudge-btn mono-num"
                    onClick={() => nudgeEnd(delta)}
                  >
                    {delta > 0 ? `+${delta}m` : `${delta}m`}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Solo <-> Walked Toggle for Sleep & Nap */}
        {(block.kind === 'sleep' || block.kind === 'nap') && (
          <div>
            <span className="field-label">Settling method</span>
            <div className="day-binary-control" role="group" aria-label="Solo or walked">
              <button
                type="button"
                className={`day-seg-btn ${!carried ? 'active-good' : ''}`}
                onClick={() => setCarried(false)}
              >
                <Moon size={13} style={{ marginRight: 5 }} />
                Solo
              </button>
              <button
                type="button"
                className={`day-seg-btn ${carried ? 'active-alert' : ''}`}
                onClick={() => setCarried(true)}
              >
                <Footprints size={13} style={{ marginRight: 5 }} />
                Walked
              </button>
            </div>
          </div>
        )}

        {/* Split Sleep Block with a Night Waking */}
        {canSplit && (
          <div className="block-sheet-split-box">
            <button
              type="button"
              className="block-sheet-split-toggle"
              onClick={() => setSplitOpen((v) => !v)}
              aria-expanded={splitOpen}
            >
              <Scissors size={14} />
              <span>{splitOpen ? 'Cancel split' : 'Split block with a waking'}</span>
            </button>

            {splitOpen && (
              <div className="block-sheet-split-form">
                <div className="sleep-time-row">
                  <div style={{ flex: 1 }}>
                    <label className="field-label" htmlFor="split-woke-time">
                      Woke at
                    </label>
                    <input
                      id="split-woke-time"
                      type="time"
                      className="text-input mono-num"
                      value={wakeStartTime}
                      onChange={(e) => setWakeStartTime(e.target.value)}
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label className="field-label" htmlFor="split-asleep-time">
                      Back asleep
                    </label>
                    <input
                      id="split-asleep-time"
                      type="time"
                      className="text-input mono-num"
                      value={wakeEndTime}
                      onChange={(e) => setWakeEndTime(e.target.value)}
                    />
                  </div>
                </div>
                <div className="sleep-time-row" style={{ marginTop: 8 }}>
                  <div className="day-binary-control" style={{ flex: 1, padding: 3 }}>
                    <button
                      type="button"
                      className={`day-seg-btn ${!wakeBackCarried ? 'active-good' : ''}`}
                      style={{ height: 32, fontSize: '0.75rem' }}
                      onClick={() => setWakeBackCarried(false)}
                    >
                      Solo
                    </button>
                    <button
                      type="button"
                      className={`day-seg-btn ${wakeBackCarried ? 'active-alert' : ''}`}
                      style={{ height: 32, fontSize: '0.75rem' }}
                      onClick={() => setWakeBackCarried(true)}
                    >
                      Walked
                    </button>
                  </div>
                  <button
                    type="button"
                    className="secondary-btn"
                    style={{ height: 38 }}
                    onClick={handleSplitWithWaking}
                    disabled={isSaving}
                  >
                    Insert Waking
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions: Delete & Save */}
        <div className="sleep-sheet-actions">
          <button
            type="button"
            className="secondary-btn danger-btn"
            onClick={handleDeleteBlock}
            disabled={isSaving}
          >
            <Trash2 size={15} />
            <span>{block.kind === 'night_waking' ? 'Merge Sleep' : 'Delete'}</span>
          </button>
          <button
            type="submit"
            className="primary-submit-btn"
            style={{ flex: 1 }}
            disabled={isSaving}
          >
            Save Changes
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}
