import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  ActivityEntry,
  ExercisePreset,
  MoodEntry,
  SleepEvent,
  SleepNightLog,
  UserSettings,
  WellnessBackupV1,
} from '../types/wellness'
import {
  DEFAULT_USER_SETTINGS,
  deleteActivityById,
  deleteMoodById,
  deleteSleepNightById,
  loadAllWellnessData,
  putActivity,
  putMood,
  putSleepNight,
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
  SLEEP_EVENT_META,
  generateSampleDataset,
  generateSampleSleepNights,
} from '../db/seedPresets'
import {
  formatFriendlyDate,
  formatTime24h,
  parseLocalDateKey,
  toLocalDateKey,
} from '../domain/dateUtils'
import { computeStreakSummary } from '../domain/streaks'
import {
  computeLevelSummary,
  computeMilestoneBadges,
  getDailyRingsStatus,
} from '../domain/gamification'
import { computePersonalBests, computeWeeklyOverview } from '../domain/progress'
import { computeCorrelationReport } from '../domain/correlations'
import { computeSleepAnalytics, sortSleepEvents, truncateToMinute } from '../domain/sleepAnalytics'
import { runAnalyticsEngine } from '../domain/analytics'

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
  const [sleepNights, setSleepNights] = useState<SleepNightLog[]>([])
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [storageHealth, setStorageHealth] = useState<LocalStorageHealth>({
    engine: 'indexeddb+mirror',
    persistedGranted: false,
    lastSavedAt: null,
  })

  const settingsRef = useRef<UserSettings>(DEFAULT_USER_SETTINGS)
  const sleepNightsRef = useRef<SleepNightLog[]>([])

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    sleepNightsRef.current = sleepNights
  }, [sleepNights])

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
        setSleepNights(data.sleepNights)
        sleepNightsRef.current = data.sleepNights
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
    syncMirrorFromState({ activities, moods, sleepNights, settings }).then((savedAt) => {
      setStorageHealth((prev) => ({ ...prev, lastSavedAt: savedAt }))
    })
  }, [activities, moods, sleepNights, settings, isLoading])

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
    async (
      input: Omit<MoodEntry, 'id' | 'dateKey' | 'timestamp'> & {
        dateKey?: string
        timestamp?: number
      },
    ) => {
      const now = Date.now()
      const targetDateKey = input.dateKey || toLocalDateKey(new Date(now))
      const entryTs =
        typeof input.timestamp === 'number'
          ? input.timestamp
          : targetDateKey === toLocalDateKey(new Date(now))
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
      showToast(
        targetDateKey === todayKey
          ? 'Mood check-in saved'
          : `Mood check-in saved (${formatFriendlyDate(targetDateKey, todayKey)})`,
      )
      return entry
    },
    [showToast, todayKey],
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

  const sleepAnalytics = useMemo(() => computeSleepAnalytics(sleepNights), [sleepNights])

  const rigorousAnalytics = useMemo(
    () => runAnalyticsEngine({ sleepNights, moods, activities }),
    [sleepNights, moods, activities],
  )

  const upsertSleepNight = useCallback(async (updatedNight: SleepNightLog) => {
    const normalized: SleepNightLog = {
      ...updatedNight,
      events: sortSleepEvents(updatedNight.events),
      updatedAt: Date.now(),
    }
    const isEmpty =
      normalized.events.length === 0 &&
      normalized.bedtimeMood === undefined &&
      normalized.morningMood === undefined &&
      normalized.isSick === undefined &&
      normalized.daySetting === undefined &&
      normalized.dinnerIntake === undefined &&
      normalized.bathTime === undefined &&
      normalized.bathBeforeBed === undefined &&
      normalized.activeDay === undefined &&
      normalized.screenBeforeBed === undefined &&
      normalized.bedtimeSnack === undefined &&
      normalized.napLocation === undefined &&
      normalized.windDownStyle === undefined &&
      normalized.moodTags.length === 0 &&
      !normalized.note?.trim()

    if (isEmpty) {
      const next = sleepNightsRef.current.filter((n) => n.nightDateKey !== normalized.nightDateKey)
      sleepNightsRef.current = next
      setSleepNights(next)
      await deleteSleepNightById(normalized.id)
      return
    }

    const exists = sleepNightsRef.current.some((n) => n.nightDateKey === normalized.nightDateKey)
    const next = exists
      ? sleepNightsRef.current.map((n) =>
          n.nightDateKey === normalized.nightDateKey ? normalized : n,
        )
      : [normalized, ...sleepNightsRef.current]
    next.sort((a, b) => b.nightDateKey.localeCompare(a.nightDateKey))
    sleepNightsRef.current = next
    setSleepNights(next)
    await putSleepNight(normalized)
  }, [])

  const getOrCreateNight = useCallback((nightDateKey: string): SleepNightLog => {
    const existing = sleepNightsRef.current.find((n) => n.nightDateKey === nightDateKey)
    if (existing) return existing
    return {
      id: nightDateKey,
      nightDateKey,
      events: [],
      moodTags: [],
      updatedAt: Date.now(),
    }
  }, [])

  const addSleepEvent = useCallback(
    async (input: Omit<SleepEvent, 'id'>) => {
      const normalizedTs = truncateToMinute(input.timestamp)
      const targetDateKey = toLocalDateKey(new Date(normalizedTs))
      const night = getOrCreateNight(targetDateKey)
      const newEvent: SleepEvent = {
        ...input,
        timestamp: normalizedTs,
        id: createUuid('slp_ev'),
      }
      await upsertSleepNight({
        ...night,
        events: [...night.events, newEvent],
      })
      const label = SLEEP_EVENT_META[input.type].label
      const carriedSuffix =
        (input.type === 'fell_asleep' || input.type === 'nap_start') && input.carried !== undefined
          ? input.carried
            ? ' (Walked)'
            : ' (By herself)'
          : ''
      const timeSuffix = formatTime24h(normalizedTs)
      const createdId = newEvent.id
      const createdKey = targetDateKey
      showToast(`Logged ${label}${carriedSuffix} · ${timeSuffix}`, {
        label: 'Undo',
        fn: () => {
          const currentNight = sleepNightsRef.current.find((n) => n.nightDateKey === createdKey)
          if (!currentNight) return
          void upsertSleepNight({
            ...currentNight,
            events: currentNight.events.filter((ev) => ev.id !== createdId),
          })
        },
      })
      return newEvent
    },
    [getOrCreateNight, upsertSleepNight, showToast],
  )

  const updateSleepEvent = useCallback(
    async (
      eventId: string,
      patch: Partial<Omit<SleepEvent, 'id'>>,
      options?: { silent?: boolean },
    ) => {
      const sourceNight = sleepNightsRef.current.find((n) =>
        n.events.some((ev) => ev.id === eventId),
      )
      if (!sourceNight) return

      const existing = sourceNight.events.find((ev) => ev.id === eventId)
      if (!existing) return

      const normalizedPatch: Partial<Omit<SleepEvent, 'id'>> =
        patch.timestamp !== undefined
          ? { ...patch, timestamp: truncateToMinute(patch.timestamp) }
          : patch
      const updated: SleepEvent = { ...existing, ...normalizedPatch }
      const targetDateKey = toLocalDateKey(new Date(updated.timestamp))

      if (targetDateKey === sourceNight.nightDateKey) {
        await upsertSleepNight({
          ...sourceNight,
          events: sourceNight.events.map((ev) => (ev.id === eventId ? updated : ev)),
        })
      } else {
        // Move event cleanly to the new calendar date record while preserving both records
        await upsertSleepNight({
          ...sourceNight,
          events: sourceNight.events.filter((ev) => ev.id !== eventId),
        })
        const destNight = getOrCreateNight(targetDateKey)
        await upsertSleepNight({
          ...destNight,
          events: [...destNight.events.filter((ev) => ev.id !== eventId), updated],
        })
      }

      if (!options?.silent) {
        showToast('Updated sleep event')
      }
    },
    [getOrCreateNight, upsertSleepNight, showToast],
  )

  const removeSleepEvent = useCallback(
    async (eventId: string) => {
      const sourceNight = sleepNightsRef.current.find((n) =>
        n.events.some((ev) => ev.id === eventId),
      )
      if (!sourceNight) return
      const removed = sourceNight.events.find((ev) => ev.id === eventId)
      if (!removed) return

      const originalKey = sourceNight.nightDateKey
      await upsertSleepNight({
        ...sourceNight,
        events: sourceNight.events.filter((ev) => ev.id !== eventId),
      })

      showToast(`Removed ${SLEEP_EVENT_META[removed.type].shortLabel}`, {
        label: 'Undo',
        fn: () => {
          const currentNight = getOrCreateNight(originalKey)
          upsertSleepNight({
            ...currentNight,
            events: [...currentNight.events, removed],
          })
        },
      })
    },
    [getOrCreateNight, upsertSleepNight, showToast],
  )

  const updateSleepNightMeta = useCallback(
    async (
      nightDateKey: string,
      patch: Partial<
        Pick<
          SleepNightLog,
          | 'bedtimeMood'
          | 'morningMood'
          | 'isSick'
          | 'daySetting'
          | 'dinnerIntake'
          | 'bathTime'
          | 'activeDay'
          | 'screenBeforeBed'
          | 'bedtimeSnack'
          | 'napLocation'
          | 'windDownStyle'
          | 'moodTags'
          | 'note'
        >
      >,
    ) => {
      const night = getOrCreateNight(nightDateKey)
      await upsertSleepNight({
        ...night,
        ...patch,
      })
    },
    [getOrCreateNight, upsertSleepNight],
  )

  const loadSampleSleepData = useCallback(async () => {
    const sampleNights = generateSampleSleepNights(todayKey)
    for (const night of sampleNights) {
      await putSleepNight(night)
    }
    const mergedMap = new Map<string, SleepNightLog>()
    for (const existing of sleepNightsRef.current) {
      mergedMap.set(existing.nightDateKey, existing)
    }
    for (const sample of sampleNights) {
      mergedMap.set(sample.nightDateKey, sample)
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      b.nightDateKey.localeCompare(a.nightDateKey),
    )
    sleepNightsRef.current = merged
    setSleepNights(merged)
    showToast('Loaded 14 nights of sample sleep data')
  }, [todayKey, showToast])

  const loadDemoData = useCallback(async () => {
    const sample = generateSampleDataset(todayKey)
    const nextSettings: UserSettings = { ...settingsRef.current, demoSeeded: true }
    settingsRef.current = nextSettings
    sleepNightsRef.current = sample.sleepNights
    await replaceAllWellnessData({
      activities: sample.activities,
      moods: sample.moods,
      sleepNights: sample.sleepNights,
      settings: nextSettings,
    })
    setActivities(sample.activities.sort((a, b) => b.timestamp - a.timestamp))
    setMoods(sample.moods.sort((a, b) => b.timestamp - a.timestamp))
    setSleepNights(sample.sleepNights)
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
    sleepNightsRef.current = []
    await replaceAllWellnessData({
      activities: [],
      moods: [],
      sleepNights: [],
      settings: freshSettings,
    })
    setActivities([])
    setMoods([])
    setSleepNights([])
    setSettings(freshSettings)
    showToast('Cleared all history')
  }, [showToast])

  const importBackup = useCallback(
    async (backup: WellnessBackupV1) => {
      const restoredSleep = [...(backup.sleepNights || [])].sort((a, b) =>
        b.nightDateKey.localeCompare(a.nightDateKey),
      )
      settingsRef.current = backup.settings
      sleepNightsRef.current = restoredSleep
      await replaceAllWellnessData({
        activities: backup.activities,
        moods: backup.moods,
        sleepNights: restoredSleep,
        settings: backup.settings,
      })
      setActivities([...backup.activities].sort((a, b) => b.timestamp - a.timestamp))
      setMoods([...backup.moods].sort((a, b) => b.timestamp - a.timestamp))
      setSleepNights(restoredSleep)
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
    sleepNights,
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
    sleepAnalytics,
    rigorousAnalytics,
    toast,
    dismissToast,
    showToast,
    logActivity,
    removeActivity,
    logMood,
    removeMood,
    addSleepEvent,
    updateSleepEvent,
    removeSleepEvent,
    updateSleepNightMeta,
    loadSampleSleepData,
    updateSettings,
    togglePlannedRestDate,
    addCustomPreset,
    removeCustomPreset,
    loadDemoData,
    clearAllData,
    importBackup,
  }
}
