import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ActivityEntry,
  ExercisePreset,
  MoodEntry,
  UserSettings,
  WellnessBackupV1,
} from '../types/wellness'
import {
  DEFAULT_USER_SETTINGS,
  deleteActivityById,
  deleteMoodById,
  loadAllWellnessData,
  putActivity,
  putMood,
  replaceAllWellnessData,
  requestPersistentPhoneStorage,
  saveUserSettings,
  syncMirrorFromState,
  type LocalStorageHealth,
} from '../db/database'
import {
  DEFAULT_MEDITATION_PRESETS,
  DEFAULT_STRENGTH_PRESETS,
  DEFAULT_STRETCH_PRESETS,
  generateSampleDataset,
} from '../db/seedPresets'
import { formatFriendlyDate, parseLocalDateKey, toLocalDateKey } from '../domain/dateUtils'
import { computeStreakSummary } from '../domain/streaks'
import {
  computeLevelSummary,
  computeMilestoneBadges,
  getDailyRingsStatus,
} from '../domain/gamification'
import { computePersonalBests, computeWeeklyOverview } from '../domain/progress'
import { computeCorrelationReport } from '../domain/correlations'
import { triggerSubtleHaptic } from './useStopwatch'

function createUuid(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}_${crypto.randomUUID()}`
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

export interface ToastState {
  message: string
  undoLabel?: string
  onUndo?: () => void
}

export function useWellnessData() {
  const [isLoading, setIsLoading] = useState(true)
  const [todayKey, setTodayKey] = useState(() => toLocalDateKey())
  const [activities, setActivities] = useState<ActivityEntry[]>([])
  const [moods, setMoods] = useState<MoodEntry[]>([])
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [storageHealth, setStorageHealth] = useState<LocalStorageHealth>({
    engine: 'indexeddb+mirror',
    persistedGranted: false,
    lastSavedAt: null,
  })

  const settingsRef = useRef<UserSettings>(DEFAULT_USER_SETTINGS)

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  const showToast = useCallback((message: string, undo?: { label: string; fn: () => void }) => {
    setToast({
      message,
      undoLabel: undo?.label,
      onUndo: undo?.fn,
    })
  }, [])

  const dismissToast = useCallback(() => setToast(null), [])

  useEffect(() => {
    if (!toast) return
    const duration = toast.onUndo ? 4500 : 2600
    const timer = window.setTimeout(() => setToast(null), duration)
    return () => window.clearTimeout(timer)
  }, [toast])

  // Refresh todayKey across midnight or when returning to installed phone PWA
  useEffect(() => {
    const syncDate = () => {
      const current = toLocalDateKey()
      setTodayKey((prev) => (prev === current ? prev : current))
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') syncDate()
    }
    window.addEventListener('focus', syncDate)
    document.addEventListener('visibilitychange', handleVisibility)
    const interval = window.setInterval(syncDate, 60_000)
    return () => {
      window.removeEventListener('focus', syncDate)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    let mounted = true
    Promise.all([loadAllWellnessData(), requestPersistentPhoneStorage()])
      .then(([data, persistedGranted]) => {
        if (!mounted) return
        setActivities(data.activities)
        setMoods(data.moods)
        setSettings(data.settings)
        settingsRef.current = data.settings
        setStorageHealth({
          engine: data.storageEngine,
          persistedGranted,
          lastSavedAt: Date.now(),
        })
      })
      .finally(() => {
        if (mounted) setIsLoading(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  useEffect(() => {
    if (isLoading) return
    syncMirrorFromState({ activities, moods, settings }).then((savedAt) => {
      setStorageHealth((prev) => ({ ...prev, lastSavedAt: savedAt }))
    })
  }, [activities, moods, settings, isLoading])

  useEffect(() => {
    const root = document.documentElement
    if (settings.theme === 'dark') {
      root.setAttribute('data-theme', 'dark')
    } else if (settings.theme === 'light') {
      root.setAttribute('data-theme', 'light')
    } else {
      const mq = window.matchMedia('(prefers-color-scheme: dark)')
      const apply = () => root.setAttribute('data-theme', mq.matches ? 'dark' : 'light')
      apply()
      mq.addEventListener('change', apply)
      return () => mq.removeEventListener('change', apply)
    }
  }, [settings.theme])

  const strengthPresets = useMemo<ExercisePreset[]>(
    () => [
      ...DEFAULT_STRENGTH_PRESETS,
      ...settings.customPresets.filter((p) => p.category === 'strength'),
    ],
    [settings.customPresets],
  )

  const stretchPresets = useMemo<ExercisePreset[]>(
    () => [
      ...DEFAULT_STRETCH_PRESETS,
      ...settings.customPresets.filter((p) => p.category === 'stretch'),
    ],
    [settings.customPresets],
  )

  const meditationPresets = useMemo<ExercisePreset[]>(
    () => [
      ...DEFAULT_MEDITATION_PRESETS,
      ...settings.customPresets.filter((p) => p.category === 'meditation'),
    ],
    [settings.customPresets],
  )

  const streak = useMemo(
    () => computeStreakSummary(activities, todayKey, settings.manualFreezeDates),
    [activities, todayKey, settings.manualFreezeDates],
  )

  const todayRings = useMemo(
    () => getDailyRingsStatus(activities, moods, todayKey),
    [activities, moods, todayKey],
  )

  const level = useMemo(() => computeLevelSummary(activities, moods), [activities, moods])

  const badges = useMemo(
    () => computeMilestoneBadges(activities, moods, streak),
    [activities, moods, streak],
  )

  const personalBests = useMemo(() => computePersonalBests(activities), [activities])

  const weeklyOverview = useMemo(
    () => computeWeeklyOverview(activities, todayKey),
    [activities, todayKey],
  )

  const correlations = useMemo(
    () => computeCorrelationReport(activities, moods),
    [activities, moods],
  )

  const logActivity = useCallback(
    async (input: Omit<ActivityEntry, 'id' | 'dateKey' | 'timestamp'> & { dateKey?: string }) => {
      const now = Date.now()
      const targetDateKey = input.dateKey || toLocalDateKey(new Date(now))
      // If logging for a past date (e.g. Yesterday), anchor timestamp to evening of that date for clean chronology
      const entryTs =
        targetDateKey === toLocalDateKey(new Date(now))
          ? now
          : parseLocalDateKey(targetDateKey).setHours(20, 0, 0, 0)

      const entry: ActivityEntry = {
        ...input,
        id: createUuid('act'),
        dateKey: targetDateKey,
        timestamp: entryTs,
      }
      await putActivity(entry)
      setActivities((prev) =>
        [entry, ...prev].sort((a, b) => b.timestamp - a.timestamp),
      )
      triggerSubtleHaptic(14)
      showToast(
        targetDateKey === todayKey
          ? `Saved ${entry.label}`
          : `Saved ${entry.label} (${formatFriendlyDate(targetDateKey, todayKey)})`,
      )
      return entry
    },
    [showToast, todayKey],
  )

  const removeActivity = useCallback(
    async (id: string) => {
      let deletedItem: ActivityEntry | undefined
      setActivities((prev) => {
        deletedItem = prev.find((a) => a.id === id)
        return prev.filter((a) => a.id !== id)
      })
      await deleteActivityById(id)

      if (deletedItem) {
        const snapshot = deletedItem
        showToast(`Removed ${snapshot.label}`, {
          label: 'Undo',
          fn: () => {
            putActivity(snapshot).then(() => {
              setActivities((curr) =>
                [snapshot, ...curr].sort((a, b) => b.timestamp - a.timestamp),
              )
            })
          },
        })
      }
    },
    [showToast],
  )

  const logMood = useCallback(
    async (input: Omit<MoodEntry, 'id' | 'dateKey' | 'timestamp'> & { dateKey?: string }) => {
      const now = Date.now()
      const targetDateKey = input.dateKey || toLocalDateKey(new Date(now))
      const entryTs =
        targetDateKey === toLocalDateKey(new Date(now))
          ? now
          : parseLocalDateKey(targetDateKey).setHours(20, 30, 0, 0)

      const entry: MoodEntry = {
        ...input,
        id: createUuid('mood'),
        dateKey: targetDateKey,
        timestamp: entryTs,
      }
      await putMood(entry)
      setMoods((prev) => [entry, ...prev].sort((a, b) => b.timestamp - a.timestamp))
      triggerSubtleHaptic(14)
      showToast('Mood check-in saved')
      return entry
    },
    [showToast],
  )

  const removeMood = useCallback(
    async (id: string) => {
      let deletedMood: MoodEntry | undefined
      setMoods((prev) => {
        deletedMood = prev.find((m) => m.id === id)
        return prev.filter((m) => m.id !== id)
      })
      await deleteMoodById(id)

      if (deletedMood) {
        const snapshot = deletedMood
        showToast('Removed mood check-in', {
          label: 'Undo',
          fn: () => {
            putMood(snapshot).then(() => {
              setMoods((curr) =>
                [snapshot, ...curr].sort((a, b) => b.timestamp - a.timestamp),
              )
            })
          },
        })
      }
    },
    [showToast],
  )

  const updateSettings = useCallback(async (patch: Partial<UserSettings>) => {
    const next: UserSettings = { ...settingsRef.current, ...patch, id: 'singleton' }
    settingsRef.current = next
    setSettings(next)
    await saveUserSettings(next)
  }, [])

  const togglePlannedRestDate = useCallback(
    async (dateKey: string) => {
      const current = settingsRef.current.manualFreezeDates
      const exists = current.includes(dateKey)
      const nextDates = exists
        ? current.filter((d) => d !== dateKey)
        : [...current, dateKey].sort()
      await updateSettings({ manualFreezeDates: nextDates })
      showToast(
        exists
          ? 'Removed rest-day shield'
          : `Marked ${formatFriendlyDate(dateKey, todayKey)} as planned rest`,
      )
    },
    [updateSettings, showToast, todayKey],
  )

  const addCustomPreset = useCallback(
    async (preset: Omit<ExercisePreset, 'id' | 'isCustom'>) => {
      const newPreset: ExercisePreset = {
        ...preset,
        id: createUuid('custom'),
        isCustom: true,
      }
      const next: UserSettings = {
        ...settingsRef.current,
        customPresets: [...settingsRef.current.customPresets, newPreset],
      }
      settingsRef.current = next
      setSettings(next)
      await saveUserSettings(next)
      showToast(`Added "${newPreset.name}"`)
      return newPreset
    },
    [showToast],
  )

  const removeCustomPreset = useCallback(
    async (presetId: string) => {
      const next: UserSettings = {
        ...settingsRef.current,
        customPresets: settingsRef.current.customPresets.filter((p) => p.id !== presetId),
      }
      settingsRef.current = next
      setSettings(next)
      await saveUserSettings(next)
      showToast('Removed custom preset')
    },
    [showToast],
  )

  const loadDemoData = useCallback(async () => {
    const sample = generateSampleDataset(todayKey)
    const nextSettings: UserSettings = { ...settingsRef.current, demoSeeded: true }
    settingsRef.current = nextSettings
    await replaceAllWellnessData({
      activities: sample.activities,
      moods: sample.moods,
      settings: nextSettings,
    })
    setActivities(sample.activities.sort((a, b) => b.timestamp - a.timestamp))
    setMoods(sample.moods.sort((a, b) => b.timestamp - a.timestamp))
    setSettings(nextSettings)
    showToast('Loaded 24-day sample history')
  }, [todayKey, showToast])

  const clearAllData = useCallback(async () => {
    const freshSettings: UserSettings = {
      ...DEFAULT_USER_SETTINGS,
      userName: settingsRef.current.userName,
      theme: settingsRef.current.theme,
      demoSeeded: false,
    }
    settingsRef.current = freshSettings
    await replaceAllWellnessData({
      activities: [],
      moods: [],
      settings: freshSettings,
    })
    setActivities([])
    setMoods([])
    setSettings(freshSettings)
    showToast('Cleared all history')
  }, [showToast])

  const importBackup = useCallback(
    async (backup: WellnessBackupV1) => {
      settingsRef.current = backup.settings
      await replaceAllWellnessData({
        activities: backup.activities,
        moods: backup.moods,
        settings: backup.settings,
      })
      setActivities([...backup.activities].sort((a, b) => b.timestamp - a.timestamp))
      setMoods([...backup.moods].sort((a, b) => b.timestamp - a.timestamp))
      setSettings(backup.settings)
      showToast('Backup restored locally')
    },
    [showToast],
  )

  return {
    isLoading,
    todayKey,
    activities,
    moods,
    settings,
    storageHealth,
    strengthPresets,
    stretchPresets,
    meditationPresets,
    streak,
    todayRings,
    level,
    badges,
    personalBests,
    weeklyOverview,
    correlations,
    toast,
    dismissToast,
    showToast,
    logActivity,
    removeActivity,
    logMood,
    removeMood,
    updateSettings,
    togglePlannedRestDate,
    addCustomPreset,
    removeCustomPreset,
    loadDemoData,
    clearAllData,
    importBackup,
  }
}
