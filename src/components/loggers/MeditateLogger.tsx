import { useState } from 'react'
import { Check, Pause, Play, RotateCcw, Volume2 } from 'lucide-react'
import type { ActivityEntry, ExercisePreset } from '../../types/wellness'
import { formatClockTimer } from '../../domain/dateUtils'
import { playGentleBell, useStopwatch } from '../../hooks/useStopwatch'
import { DateSelectorBar } from './DateSelectorBar'

interface MeditateLoggerProps {
  todayKey: string
  presets: ExercisePreset[]
  onLog: (
    entry: Omit<ActivityEntry, 'id' | 'dateKey' | 'timestamp'> & { dateKey?: string },
  ) => Promise<unknown>
  onDone: () => void
}

const MEDITATE_MINS = [3, 5, 10, 15, 20]

interface BreathState {
  phase: string
  secondsLeft: number
  scale: number
  cadenceLabel: string
}

/**
 * Computes exact, pause-resilient breathwork phase and smooth orb scale from elapsed milliseconds.
 */
function computeBreathState(
  presetId: string,
  elapsedMs: number,
  isRunning: boolean,
): BreathState {
  const cadenceLabel =
    presetId === 'box_breathing'
      ? '4-4-4-4 Box Breath'
      : presetId === 'evening_winddown'
        ? '4-7-8 Unwind Breath'
        : '5s Coherent Breath'

  if (!isRunning && elapsedMs === 0) {
    return { phase: 'Ready', secondsLeft: 0, scale: 0.84, cadenceLabel }
  }

  if (presetId === 'box_breathing') {
    // 16s cycle: 4s inhale -> 4s hold full -> 4s exhale -> 4s hold empty
    const cycleMs = elapsedMs % 16000
    if (cycleMs < 4000) {
      const t = cycleMs / 4000
      return {
        phase: 'Inhale',
        secondsLeft: 4 - Math.floor(cycleMs / 1000),
        scale: 0.74 + 0.34 * t,
        cadenceLabel,
      }
    }
    if (cycleMs < 8000) {
      return {
        phase: 'Hold',
        secondsLeft: 4 - Math.floor((cycleMs - 4000) / 1000),
        scale: 1.08,
        cadenceLabel,
      }
    }
    if (cycleMs < 12000) {
      const t = (cycleMs - 8000) / 4000
      return {
        phase: 'Exhale',
        secondsLeft: 4 - Math.floor((cycleMs - 8000) / 1000),
        scale: 1.08 - 0.34 * t,
        cadenceLabel,
      }
    }
    return {
      phase: 'Rest',
      secondsLeft: 4 - Math.floor((cycleMs - 12000) / 1000),
      scale: 0.74,
      cadenceLabel,
    }
  }

  if (presetId === 'evening_winddown') {
    // 19s cycle: 4s inhale -> 7s hold -> 8s slow exhale
    const cycleMs = elapsedMs % 19000
    if (cycleMs < 4000) {
      const t = cycleMs / 4000
      return {
        phase: 'Inhale',
        secondsLeft: 4 - Math.floor(cycleMs / 1000),
        scale: 0.74 + 0.34 * t,
        cadenceLabel,
      }
    }
    if (cycleMs < 11000) {
      return {
        phase: 'Hold',
        secondsLeft: 7 - Math.floor((cycleMs - 4000) / 1000),
        scale: 1.08,
        cadenceLabel,
      }
    }
    const t = (cycleMs - 11000) / 8000
    return {
      phase: 'Exhale',
      secondsLeft: 8 - Math.floor((cycleMs - 11000) / 1000),
      scale: 1.08 - 0.34 * t,
      cadenceLabel,
    }
  }

  // Default 10s coherent breathing: 5s inhale -> 5s exhale
  const cycleMs = elapsedMs % 10000
  if (cycleMs < 5000) {
    const t = cycleMs / 5000
    return {
      phase: 'Inhale',
      secondsLeft: 5 - Math.floor(cycleMs / 1000),
      scale: 0.75 + 0.32 * t,
      cadenceLabel,
    }
  }
  const t = (cycleMs - 5000) / 5000
  return {
    phase: 'Exhale',
    secondsLeft: 5 - Math.floor((cycleMs - 5000) / 1000),
    scale: 1.07 - 0.32 * t,
    cadenceLabel,
  }
}

export function MeditateLogger({ todayKey, presets, onLog, onDone }: MeditateLoggerProps) {
  const [dateKey, setDateKey] = useState(todayKey)
  const [selectedId, setSelectedId] = useState(presets[0].id)
  const selected = presets.find((p) => p.id === selectedId) || presets[0]
  const [minutes, setMinutes] = useState(Math.max(3, Math.round(selected.defaultAmount / 60)))
  const [showBreathingOrb, setShowBreathingOrb] = useState(true)

  const stopwatch = useStopwatch({ targetSeconds: minutes * 60 })

  const handleSelect = (p: ExercisePreset) => {
    stopwatch.reset()
    setSelectedId(p.id)
    setMinutes(Math.max(3, Math.round(p.defaultAmount / 60)))
  }

  const handleSave = async () => {
    const liveSec = stopwatch.getLiveElapsedSec()
    const durationSec = liveSec >= 30 ? liveSec : minutes * 60
    await onLog({
      dateKey,
      category: 'meditation',
      subtype: selected.id,
      label: selected.name,
      durationSec,
    })
    stopwatch.reset()
    onDone()
  }

  const breath = computeBreathState(selected.id, stopwatch.elapsedMs, stopwatch.isRunning)

  return (
    <>
      <DateSelectorBar
        todayKey={todayKey}
        selectedDateKey={dateKey}
        onSelectDateKey={setDateKey}
      />

      <div>
        <span className="field-label">Practice</span>
        <div className="chip-group">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`choice-chip ${p.id === selected.id ? 'selected' : ''}`}
              onClick={() => handleSelect(p)}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="field-label">Duration</span>
        <div className="chip-group">
          {MEDITATE_MINS.map((m) => (
            <button
              key={m}
              type="button"
              className={`choice-chip mono-num ${minutes === m ? 'selected' : ''}`}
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

      <div className="timer-stage">
        <span className="section-subtitle">
          {stopwatch.targetCompleted ? 'Session complete — gently return' : breath.cadenceLabel}
        </span>

        {showBreathingOrb && (
          <div className="breathing-orb-wrap">
            <div
              className="breathing-orb"
              style={{
                transform: `scale(${breath.scale.toFixed(3)})`,
                transition: 'transform 120ms linear',
              }}
            >
              <span>{breath.phase}</span>
              {breath.secondsLeft > 0 && stopwatch.isRunning && (
                <span className="orb-sec mono-num">{breath.secondsLeft}s</span>
              )}
            </div>
          </div>
        )}

        <div className="timer-readout">
          {stopwatch.targetCompleted
            ? formatClockTimer(stopwatch.elapsedSec)
            : formatClockTimer(stopwatch.remainingSec)}
        </div>

        <div className="timer-controls">
          <button
            id="meditate-play-pause-btn"
            type="button"
            className="pill-action-btn"
            onClick={() => {
              if (!stopwatch.isRunning && stopwatch.elapsedSec === 0) {
                playGentleBell()
              }
              if (stopwatch.isRunning) {
                stopwatch.pause()
              } else {
                stopwatch.start()
              }
            }}
          >
            {stopwatch.isRunning ? <Pause size={16} /> : <Play size={16} />}
            <span>{stopwatch.isRunning ? 'Pause' : 'Sit & Breathe'}</span>
          </button>

          <button
            type="button"
            className="secondary-btn"
            onClick={() => setShowBreathingOrb((v) => !v)}
          >
            {showBreathingOrb ? 'Hide Pacer' : 'Show Pacer'}
          </button>

          {stopwatch.elapsedSec > 0 ? (
            <button
              type="button"
              className="secondary-btn"
              onClick={stopwatch.reset}
              aria-label="Reset timer"
            >
              <RotateCcw size={16} />
            </button>
          ) : (
            <button
              type="button"
              className="secondary-btn"
              onClick={playGentleBell}
              aria-label="Preview bell sound"
              title="Preview soft bell"
            >
              <Volume2 size={16} />
            </button>
          )}
        </div>
      </div>

      <button id="save-meditate-btn" type="button" className="primary-submit-btn" onClick={handleSave}>
        <Check size={18} strokeWidth={2.4} />
        <span>
          {stopwatch.elapsedSec >= 30
            ? `Finish & Log ${Math.max(1, Math.round(stopwatch.elapsedSec / 60))}m`
            : `Quick-Log ${minutes}m ${selected.name}`}
        </span>
      </button>
    </>
  )
}
