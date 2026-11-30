import { useMemo, useState } from 'react'
import { Check, Pause, Play, RotateCcw } from 'lucide-react'
import type { ActivityEntry, ExercisePreset } from '../../types/wellness'
import { formatClockTimer, formatDurationShort } from '../../domain/dateUtils'
import { useStopwatch } from '../../hooks/useStopwatch'
import { DateSelectorBar } from './DateSelectorBar'

interface StrengthLoggerProps {
  todayKey: string
  presets: ExercisePreset[]
  recentActivities: ActivityEntry[]
  onLog: (
    entry: Omit<ActivityEntry, 'id' | 'dateKey' | 'timestamp'> & { dateKey?: string },
  ) => Promise<unknown>
  onDone: () => void
}

export function StrengthLogger({
  todayKey,
  presets,
  recentActivities,
  onLog,
  onDone,
}: StrengthLoggerProps) {
  const lastAmounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const act of recentActivities) {
      if (act.category !== 'strength' || map.has(act.subtype)) continue
      const val = act.reps || act.durationSec
      if (val) map.set(act.subtype, val)
    }
    return map
  }, [recentActivities])

  const initialPreset = presets[0]
  const [dateKey, setDateKey] = useState(todayKey)
  const [selectedId, setSelectedId] = useState(initialPreset.id)
  const selectedPreset = presets.find((p) => p.id === selectedId) || initialPreset

  const [amount, setAmount] = useState<number>(
    lastAmounts.get(initialPreset.id) ?? initialPreset.defaultAmount,
  )
  const [sets, setSets] = useState<number>(1)
  const [useLiveTimer, setUseLiveTimer] = useState(false)

  const stopwatch = useStopwatch({
    targetSeconds: selectedPreset.unit === 'seconds' ? amount : undefined,
  })

  const handleSelectPreset = (preset: ExercisePreset) => {
    stopwatch.reset()
    setSelectedId(preset.id)
    setAmount(lastAmounts.get(preset.id) ?? preset.defaultAmount)
    setSets(1)
    setUseLiveTimer(false)
  }

  const handleSave = async () => {
    const liveSec = stopwatch.getLiveElapsedSec()
    const finalAmount =
      selectedPreset.unit === 'seconds' && useLiveTimer && liveSec > 0 ? liveSec : amount

    await onLog({
      dateKey,
      category: 'strength',
      subtype: selectedPreset.id,
      label: selectedPreset.name,
      reps: selectedPreset.unit === 'reps' ? finalAmount : undefined,
      durationSec: selectedPreset.unit === 'seconds' ? finalAmount : undefined,
      sets,
    })
    stopwatch.reset()
    onDone()
  }

  return (
    <>
      <DateSelectorBar
        todayKey={todayKey}
        selectedDateKey={dateKey}
        onSelectDateKey={setDateKey}
      />

      <div>
        <span className="field-label">Exercise (no equipment)</span>
        <div className="chip-group">
          {presets.map((p) => (
            <button
              key={p.id}
              id={`preset-chip-${p.id}`}
              type="button"
              className={`choice-chip ${p.id === selectedPreset.id ? 'selected' : ''}`}
              onClick={() => handleSelectPreset(p)}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {selectedPreset.unit === 'seconds' && (
        <div className="sets-inline-row">
          <span className="section-subtitle">Time your hold live?</span>
          <button
            id="toggle-hold-stopwatch-btn"
            type="button"
            className={`choice-chip ${useLiveTimer ? 'selected' : ''}`}
            onClick={() => {
              stopwatch.reset()
              setUseLiveTimer((v) => !v)
            }}
          >
            {useLiveTimer ? 'Using Stopwatch' : 'Open Stopwatch'}
          </button>
        </div>
      )}

      {selectedPreset.unit === 'seconds' && useLiveTimer ? (
        <div className="timer-stage">
          <span className="section-subtitle">
            {stopwatch.targetCompleted
              ? `Goal (${formatDurationShort(amount)}) reached — keep holding for a PR!`
              : `Goal: ${formatDurationShort(amount)}`}
          </span>
          <div className="timer-readout">{formatClockTimer(stopwatch.elapsedSec)}</div>
          <div className="timer-controls">
            <button
              id="stopwatch-play-pause-btn"
              type="button"
              className="pill-action-btn"
              onClick={stopwatch.isRunning ? stopwatch.pause : stopwatch.start}
            >
              {stopwatch.isRunning ? <Pause size={16} /> : <Play size={16} />}
              <span>{stopwatch.isRunning ? 'Pause' : 'Start Hold'}</span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={stopwatch.reset}
              aria-label="Reset stopwatch"
            >
              <RotateCcw size={16} />
            </button>
          </div>
        </div>
      ) : (
        <div>
          <span className="field-label">
            {selectedPreset.unit === 'reps' ? 'Reps per set' : 'Hold duration'}
          </span>
          <div className="stepper-box">
            <button
              id="strength-minus-btn"
              type="button"
              className="stepper-btn"
              onClick={() => setAmount((v) => Math.max(selectedPreset.step, v - selectedPreset.step))}
              aria-label="Decrease amount"
            >
              −{selectedPreset.step}
            </button>
            <div className="stepper-value-wrap">
              <span className="stepper-value">
                {selectedPreset.unit === 'seconds' ? formatDurationShort(amount) : amount}
              </span>
              <span className="stepper-unit">
                {selectedPreset.unit === 'reps' ? 'repetitions' : 'hold time'}
              </span>
            </div>
            <button
              id="strength-plus-btn"
              type="button"
              className="stepper-btn"
              onClick={() => setAmount((v) => v + selectedPreset.step)}
              aria-label="Increase amount"
            >
              +{selectedPreset.step}
            </button>
          </div>
        </div>
      )}

      <div>
        <span className="field-label">Sets completed</span>
        <div className="sets-grid-row">
          {[1, 2, 3, 4, 5].map((s) => (
            <button
              key={s}
              type="button"
              className={`choice-chip mono-num sets-grid-chip ${sets === s ? 'selected' : ''}`}
              onClick={() => setSets(s)}
            >
              {s}×
            </button>
          ))}
        </div>
      </div>

      <button id="save-strength-btn" type="button" className="primary-submit-btn" onClick={handleSave}>
        <Check size={18} strokeWidth={2.4} />
        <span>
          Log {sets > 1 ? `${sets} × ` : ''}
          {selectedPreset.unit === 'seconds'
            ? formatDurationShort(
                useLiveTimer && stopwatch.elapsedSec > 0 ? stopwatch.elapsedSec : amount,
              )
            : `${amount}`}{' '}
          {selectedPreset.name}
        </span>
      </button>
    </>
  )
}
