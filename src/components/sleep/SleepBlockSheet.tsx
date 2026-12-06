import { useEffect, useState } from 'react'
import { Scissors, Trash2 } from 'lucide-react'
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
    return null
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

  const handleSave = async () => {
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
    <BottomSheet
      isOpen={true}
      title={title}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="secondary-btn danger-btn"
            onClick={handleDeleteBlock}
            disabled={isSaving}
          >
            <Trash2 size={15} />
            <span>{block.kind === 'night_waking' ? 'Merge' : 'Delete'}</span>
          </button>
          <button
            type="button"
            className="primary-submit-btn"
            style={{ flex: 1 }}
            disabled={isSaving}
            onClick={handleSave}
          >
            Save Changes
          </button>
        </>
      }
    >
      <div className="block-sheet-summary">
        <span className="block-sheet-range mono-num">
          {formatTime24h(draftStartTs)} – {block.isLive ? 'Now' : formatTime24h(draftEndTs)}
        </span>
        <span className="block-sheet-dur mono-num">{formatSleepDuration(draftDurationMin)}</span>
      </div>

      <div>
        <label className="field-label" htmlFor="block-start-time">
          Start · <span className="mono-num">{formatTime24h(draftStartTs)}</span>
        </label>
        <div className="sleep-inline-inputs">
          <input
            id="block-start-time"
            type="time"
            lang="en-GB"
            className="text-input mono-num"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            required
          />
          <input
            type="date"
            className="text-input mono-num"
            value={startDateKey}
            onChange={(e) => e.target.value && setStartDateKey(e.target.value)}
            aria-label="Start date"
          />
        </div>
        <div className="sleep-nudge-bar" style={{ marginTop: 8 }}>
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

      <div>
        <label className="field-label" htmlFor="block-end-time">
          End{!block.isLive ? ` · ${formatTime24h(draftEndTs)}` : ''}
        </label>
        {block.isLive || !block.endEventId ? (
          <div className="sets-inline-row">
            <span className="section-meta">In progress</span>
            <button
              type="button"
              className="pill-action-btn"
              onClick={handleEndLiveNow}
              disabled={isSaving}
            >
              {block.kind === 'nap'
                ? 'End Nap Now'
                : block.kind === 'walking'
                  ? 'Stop Walking'
                  : block.kind === 'night_waking'
                    ? 'Back Asleep'
                    : 'Woke Up Now'}
            </button>
          </div>
        ) : (
          <>
            <div className="sleep-inline-inputs">
              <input
                id="block-end-time"
                type="time"
                lang="en-GB"
                className="text-input mono-num"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                required
              />
              <input
                type="date"
                className="text-input mono-num"
                value={endDateKey}
                onChange={(e) => e.target.value && setEndDateKey(e.target.value)}
                aria-label="End date"
              />
            </div>
            <div className="sleep-nudge-bar" style={{ marginTop: 8 }}>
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

      {(block.kind === 'sleep' || block.kind === 'nap') && (
        <div className="pref-row">
          <span className="pref-row-label">Settling</span>
          <div className="inline-pill-pair" role="group" aria-label="Solo or walked">
            <button
              type="button"
              className={`inline-pill-btn ${!carried ? 'active-good' : ''}`}
              onClick={() => setCarried(false)}
            >
              Solo
            </button>
            <button
              type="button"
              className={`inline-pill-btn ${carried ? 'active-alert' : ''}`}
              onClick={() => setCarried(true)}
            >
              Walked
            </button>
          </div>
        </div>
      )}

      {canSplit && (
        <div style={{ paddingTop: 10, borderTop: '1px solid var(--hairline)' }}>
          <button
            type="button"
            className="secondary-btn"
            style={{ width: '100%' }}
            onClick={() => setSplitOpen((v) => !v)}
            aria-expanded={splitOpen}
          >
            <Scissors size={14} />
            <span>{splitOpen ? 'Cancel split' : 'Split with night waking'}</span>
          </button>

          {splitOpen && (
            <div className="settings-stack" style={{ marginTop: 12 }}>
              <div className="sleep-inline-inputs">
                <div>
                  <label className="field-label" htmlFor="split-woke-time">
                    Woke at
                  </label>
                  <input
                    id="split-woke-time"
                    type="time"
                    lang="en-GB"
                    className="text-input mono-num"
                    value={wakeStartTime}
                    onChange={(e) => setWakeStartTime(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="split-asleep-time">
                    Back asleep
                  </label>
                  <input
                    id="split-asleep-time"
                    type="time"
                    lang="en-GB"
                    className="text-input mono-num"
                    value={wakeEndTime}
                    onChange={(e) => setWakeEndTime(e.target.value)}
                  />
                </div>
              </div>
              <div className="pref-row">
                <span className="pref-row-label">Settled back</span>
                <div className="inline-pill-pair">
                  <button
                    type="button"
                    className={`inline-pill-btn ${!wakeBackCarried ? 'active-good' : ''}`}
                    onClick={() => setWakeBackCarried(false)}
                  >
                    Solo
                  </button>
                  <button
                    type="button"
                    className={`inline-pill-btn ${wakeBackCarried ? 'active-alert' : ''}`}
                    onClick={() => setWakeBackCarried(true)}
                  >
                    Walked
                  </button>
                </div>
              </div>
              <button
                type="button"
                className="secondary-btn"
                style={{ width: '100%' }}
                onClick={handleSplitWithWaking}
                disabled={isSaving}
              >
                Insert Waking
              </button>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  )
}
