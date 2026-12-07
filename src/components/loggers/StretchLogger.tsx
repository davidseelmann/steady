import { useState } from 'react'
import { Check, Pause, Play, RotateCcw } from 'lucide-react'
import type { ActivityEntry, ExercisePreset } from '../../types/wellness'
import { formatClockTimer } from '../../domain/dateUtils'
import { useStopwatch } from '../../hooks/useStopwatch'
import { DateSelectorBar } from './DateSelectorBar'

interface StretchLoggerProps {
  todayKey: string
  presets: ExercisePreset[]
  onLog: (
    entry: Omit<ActivityEntry, 'id' | 'dateKey' | 'timestamp'> & { dateKey?: string },
  ) => Promise<unknown>
  onDone: () => void
}

const STRETCH_MIN_PILLS = [5, 7, 10, 15, 20]

export function StretchLogger({ todayKey, presets, onLog, onDone }: StretchLoggerProps) {
  const [dateKey, setDateKey] = useState(todayKey)
  const [selectedId, setSelectedId] = useState(presets[0].id)
  const selected = presets.find((p) => p.id === selectedId) || presets[0]
  const [minutes, setMinutes] = useState(Math.round(selected.defaultAmount / 60))
  const [showTimer, setShowTimer] = useState(false)

  const stopwatch = useStopwatch({ targetSeconds: minutes * 60 })

  const handleSelect = (p: ExercisePreset) => {
    stopwatch.reset()
    setSelectedId(p.id)
    setMinutes(Math.max(1, Math.round(p.defaultAmount / 60)))
  }

  const handleSave = async () => {
    const liveSec = stopwatch.getLiveElapsedSec()
    const durationSec = showTimer && liveSec >= 30 ? liveSec : minutes * 60
    await onLog({
      dateKey,
      category: 'stretch',
      subtype: selected.id,
      label: selected.name,
      durationSec,
    })
    stopwatch.reset()
    onDone()
  }

  const displayMins =
    showTimer && stopwatch.elapsedSec >= 30
      ? Math.max(1, Math.round(stopwatch.elapsedSec / 60))
      : minutes

  return (
    <>
      <div className="sheet-body">
        <div>
          <span className="field-label">Focus</span>
          <div className="chip-group">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`tonal-chip ${p.id === selected.id ? 'selected' : ''}`}
                onClick={() => handleSelect(p)}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="sets-inline-row" style={{ marginBottom: 7 }}>
            <span className="field-label" style={{ marginBottom: 0 }}>
              Duration
            </span>
            <button
              type="button"
              className={`tonal-chip ${showTimer ? 'selected' : ''}`}
              onClick={() => {
                stopwatch.reset()
                setShowTimer((v) => !v)
              }}
            >
              {showTimer ? 'Hide Timer' : 'Live Timer'}
            </button>
          </div>

          <div className="seg-track cols-5">
            {STRETCH_MIN_PILLS.map((m) => (
              <button
                key={m}
                type="button"
                className={`seg-btn tnum ${minutes === m ? 'active-accent' : ''}`}
                onClick={() => {
                  stopwatch.reset()
                  setMinutes(m)
                }}
              >
                {m}m
              </button>
            ))}
          </div>
        </div>

        {showTimer && (
          <div className="timer-stage-open">
            <span className="section-meta tnum">
              {stopwatch.targetCompleted ? 'Complete' : `Chime at ${minutes}:00`}
            </span>
            <div className="timer-readout">
              {stopwatch.targetCompleted
                ? formatClockTimer(stopwatch.elapsedSec)
                : formatClockTimer(stopwatch.remainingSec)}
            </div>
            <div className="timer-controls">
              <button
                type="button"
                className="pill-action-btn"
                onClick={stopwatch.isRunning ? stopwatch.pause : stopwatch.start}
              >
                {stopwatch.isRunning ? <Pause size={16} /> : <Play size={16} />}
                <span>{stopwatch.isRunning ? 'Pause' : 'Start'}</span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={stopwatch.reset}
                aria-label="Reset stretch timer"
              >
                <RotateCcw size={16} />
              </button>
            </div>
          </div>
        )}

        <DateSelectorBar
          todayKey={todayKey}
          selectedDateKey={dateKey}
          onSelectDateKey={setDateKey}
        />
      </div>

      <div className="sheet-footer">
        <button id="save-stretch-btn" type="button" className="primary-submit-btn" onClick={handleSave}>
          <Check size={18} strokeWidth={2.4} />
          <span>
            Log {displayMins}m {selected.name}
          </span>
        </button>
      </div>
    </>
  )
}
