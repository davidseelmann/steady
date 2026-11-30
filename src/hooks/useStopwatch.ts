import { useCallback, useEffect, useRef, useState } from 'react'

let sharedAudioCtx: AudioContext | null = null

function getSharedAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx()
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {})
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

export function triggerSubtleHaptic(ms: number = 14): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(ms)
    }
  } catch {
    // Ignore on devices without vibration API
  }
}

/**
 * Plays a warm, soft singing-bowl harmonic bell using a shared Web Audio API context
 * so iOS Safari never hits concurrent AudioContext limits.
 */
export function playGentleBell(): void {
  try {
    const ctx = getSharedAudioContext()
    if (!ctx) return
    const now = ctx.currentTime

    const partials = [
      { freq: 528, gain: 0.15, duration: 2.8 },
      { freq: 1056, gain: 0.055, duration: 1.9 },
      { freq: 792, gain: 0.04, duration: 2.2 },
    ]

    for (const p of partials) {
      const osc = ctx.createOscillator()
      const gainNode = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(p.freq, now)

      gainNode.gain.setValueAtTime(0.0001, now)
      gainNode.gain.exponentialRampToValueAtTime(p.gain, now + 0.03)
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + p.duration)

      osc.connect(gainNode)
      gainNode.connect(ctx.destination)

      osc.start(now)
      osc.stop(now + p.duration + 0.05)
    }
  } catch {
    // Ignore if audio playback is blocked by browser policy
  }
}

interface UseStopwatchOptions {
  targetSeconds?: number
  onTargetReached?: () => void
}

export function useStopwatch(options: UseStopwatchOptions = {}) {
  const { targetSeconds, onTargetReached } = options
  const [elapsedMs, setElapsedMs] = useState(0)
  const [isRunning, setIsRunning] = useState(false)

  const accumulatedMsRef = useRef(0)
  const startedAtMsRef = useRef<number | null>(null)
  const chimedRef = useRef(false)
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null)

  const acquireWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock) {
        wakeLockRef.current = await navigator.wakeLock.request('screen')
      }
    } catch {
      // Wake lock optional on unsupported browsers
    }
  }, [])

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {})
      wakeLockRef.current = null
    }
  }, [])

  const readCurrentMs = useCallback(() => {
    if (startedAtMsRef.current === null) return accumulatedMsRef.current
    return accumulatedMsRef.current + (Date.now() - startedAtMsRef.current)
  }, [])

  useEffect(() => {
    if (!isRunning) return

    const interval = window.setInterval(() => {
      const totalMs = readCurrentMs()
      setElapsedMs(totalMs)
      const secs = Math.floor(totalMs / 1000)

      if (targetSeconds && targetSeconds > 0 && secs >= targetSeconds && !chimedRef.current) {
        chimedRef.current = true
        playGentleBell()
        triggerSubtleHaptic(40)
        onTargetReached?.()
      }
    }, 100)

    return () => window.clearInterval(interval)
  }, [isRunning, targetSeconds, onTargetReached, readCurrentMs])

  useEffect(() => {
    return () => releaseWakeLock()
  }, [releaseWakeLock])

  const start = useCallback(() => {
    if (isRunning) return
    // Unlock shared audio context on user tap
    getSharedAudioContext()
    startedAtMsRef.current = Date.now()
    setIsRunning(true)
    acquireWakeLock()
  }, [isRunning, acquireWakeLock])

  const pause = useCallback(() => {
    if (!isRunning) return
    if (startedAtMsRef.current !== null) {
      accumulatedMsRef.current += Date.now() - startedAtMsRef.current
      startedAtMsRef.current = null
    }
    setElapsedMs(accumulatedMsRef.current)
    setIsRunning(false)
    releaseWakeLock()
  }, [isRunning, releaseWakeLock])

  const reset = useCallback(() => {
    startedAtMsRef.current = null
    accumulatedMsRef.current = 0
    chimedRef.current = false
    setIsRunning(false)
    setElapsedMs(0)
    releaseWakeLock()
  }, [releaseWakeLock])

  const getLiveElapsedSec = useCallback(() => {
    return Math.floor(readCurrentMs() / 1000)
  }, [readCurrentMs])

  const elapsedSec = Math.floor(elapsedMs / 1000)
  const remainingSec =
    targetSeconds && targetSeconds > 0 ? Math.max(0, targetSeconds - elapsedSec) : 0
  const targetCompleted = Boolean(targetSeconds && targetSeconds > 0 && elapsedSec >= targetSeconds)

  return {
    elapsedMs,
    elapsedSec,
    remainingSec,
    targetCompleted,
    isRunning,
    start,
    pause,
    reset,
    getLiveElapsedSec,
  }
}
