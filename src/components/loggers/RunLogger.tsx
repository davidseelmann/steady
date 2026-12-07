import { useState } from 'react'
import { Check, Pause, Play, RotateCcw } from 'lucide-react'
import type { ActivityEntry, RunFeel } from '../../types/wellness'
import { RUN_FEEL_OPTIONS } from '../../db/seedPresets'
import { formatClockTimer } from '../../domain/dateUtils'
import { useStopwatch } from '../../hooks/useStopwatch'
import { DateSelectorBar } from './DateSelectorBar'

interface RunLoggerProps {
  todayKey: string
  onLog: (
    entry: Omit<ActivityEntry, 'id' | 'dateKey' | 'timestamp'> & { dateKey?: string },
  ) => Promise<unknown>
  onDone: () => void
}

const DURATION_PRESET_MINS = [15, 20, 30, 45]

export function RunLogger({ todayKey, onLog, onDone }: RunLoggerProps) {
  const [dateKey, setDateKey] = useState(todayKey)
  const [minutes, setMinutes] = useState(25)
  const [feel, setFeel] = useState<RunFeel | undefined>(undefined)
  const [note, setNote] = useState('')
  const [useTimer, setUseTimer] = useState(false)

  const stopwatch = useStopwatch()

  const handleSave = async () => {
    const liveSec = stopwatch.getLiveElapsedSec()
    const durationSec = useTimer && liveSec >= 30 ? liveSec : minutes * 60

    await onLog({
      dateKey,
      category: 'run',
      subtype: 'unstructured_run',
      label: 'Unstructured Run',
      durationSec,
      feel,
      note: note.trim() || undefined,
    })
    stopwatch.reset()
    onDone()
  }

  return (
    <>
      <div className="sheet-body">
        <div className="sets-inline-row">
          <span className="field-label" style={{ marginBottom: 0 }}>
            Duration
          </span>
          <div className="seg-track cols-2 inline-compact" style={{ width: 176 }}>
            <button
              type="button"
              className={`seg-btn ${!useTimer ? 'active' : ''}`}
              onClick={() => {
                stopwatch.reset()
                setUseTimer(false)
              }}
            >
              Manual
            </button>
            <button
              id="toggle-run-timer-btn"
              type="button"
              className={`seg-btn ${useTimer ? 'active' : ''}`}
              onClick={() => {
                stopwatch.reset()
                setUseTimer(true)
              }}
            >
              Timer
            </button>
          </div>
        </div>

        {useTimer ? (
          <div className="timer-stage-open">
            <div className="timer-readout">{formatClockTimer(stopwatch.elapsedSec)}</div>
            <div className="timer-controls">
              <button
                type="button"
                className="pill-action-btn"
                onClick={stopwatch.isRunning ? stopwatch.pause : stopwatch.start}
              >
                {stopwatch.isRunning ? <Pause size={16} /> : <Play size={16} />}
                <span>{stopwatch.isRunning ? 'Pause' : 'Start Run'}</span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={stopwatch.reset}
                aria-label="Reset run timer"
              >
                <RotateCcw size={16} />
              </button>
            </div>
          </div>
        ) : (
          <div className="sheet-section-ruled">
            <div className="seg-track cols-4" style={{ marginBottom: 10 }}>
              {DURATION_PRESET_MINS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`seg-btn tnum ${minutes === m ? 'active-accent' : ''}`}
                  onClick={() => setMinutes(m)}
                >
                  {m}m
                </button>
              ))}
            </div>
            <div className="stepper-row">
              <button
                type="button"
                className="stepper-btn mono-num"
                onClick={() => setMinutes((m) => Math.max(5, m - 5))}
                aria-label="Subtract 5 minutes"
              >
                −5
              </button>
              <div className="stepper-value-wrap">
                <span className="stepper-value">{minutes}m</span>
                <span className="stepper-unit">minutes</span>
              </div>
              <button
                type="button"
                className="stepper-btn mono-num"
                onClick={() => setMinutes((m) => m + 5)}
                aria-label="Add 5 minutes"
              >
                +5
              </button>
            </div>
          </div>
        )}

        <div>
          <span className="field-label">Effort feel</span>
          <div className="feel-grid">
            {RUN_FEEL_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                id={`run-feel-${opt.id}`}
                type="button"
                className={`feel-option ${feel === opt.id ? 'selected' : ''}`}
                aria-pressed={feel === opt.id}
                onClick={() => setFeel((prev) => (prev === opt.id ? undefined : opt.id))}
              >
                <span className="feel-option-title">{opt.label}</span>
                <span className="feel-option-hint">{opt.hint}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="run-note-input">
            Note
          </label>
          <input
            id="run-note-input"
            type="text"
            className="text-input"
            placeholder="Route or weather (optional)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={100}
          />
        </div>

        <DateSelectorBar
          todayKey={todayKey}
          selectedDateKey={dateKey}
          onSelectDateKey={setDateKey}
        />
      </div>

      <div className="sheet-footer">
        <button id="save-run-btn" type="button" className="primary-submit-btn" onClick={handleSave}>
          <Check size={18} strokeWidth={2.4} />
          <span>
            Log{' '}
            {useTimer && stopwatch.elapsedSec >= 30
              ? `${Math.max(1, Math.round(stopwatch.elapsedSec / 60))}m`
              : `${minutes}m`}{' '}
            Run
          </span>
        </button>
      </div>
    </>
  )
}
