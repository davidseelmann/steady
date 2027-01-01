import { useCallback, useEffect, useMemo, useState } from 'react'
import { useWellnessData } from './hooks/useWellnessData'
import { BottomSheet } from './components/loggers/BottomSheet'
import { StrengthLogger } from './components/loggers/StrengthLogger'
import { RunLogger } from './components/loggers/RunLogger'
import { StretchLogger } from './components/loggers/StretchLogger'
import { MeditateLogger } from './components/loggers/MeditateLogger'
import type { MoodCheckinPreset } from './components/loggers/MoodCheckin'
import { HubView } from './views/HubView'
import { SleepView } from './views/SleepView'
import { ExerciseView } from './views/ExerciseView'
import { MoodView } from './views/MoodView'
import { InsightsView, type InsightsLens } from './views/InsightsView'
import { SettingsView } from './views/SettingsView'
import { TabBar } from './components/layout/TabBar'
import { flattenSleepEvents, getCurrentSleepState, truncateToMinute } from './domain/sleepAnalytics'
import { computeDailySleepForecast } from './domain/dailyForecast'
import type { ActivityCategory, ActivityEntry, SleepEventType } from './types/wellness'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type AppRoute = 'hub' | 'sleep' | 'exercise' | 'mood' | 'insights' | 'settings'

const ACTIVITY_TABS: { id: ActivityCategory; label: string }[] = [
  { id: 'strength', label: 'Strength' },
  { id: 'run', label: 'Run' },
  { id: 'stretch', label: 'Stretch' },
  { id: 'meditation', label: 'Meditate' },
]

export function App() {
  const store = useWellnessData()
  const [route, setRoute] = useState<AppRoute>('hub')
  const [prevRoute, setPrevRoute] = useState<Exclude<AppRoute, 'settings'>>('hub')
  const [activitySheetOpen, setActivitySheetOpen] = useState(false)
  const [activityKind, setActivityKind] = useState<ActivityCategory>('strength')
  const [moodPreset, setMoodPreset] = useState<MoodCheckinPreset | null>(null)
  const [insightsLens, setInsightsLens] = useState<InsightsLens>('tonight')
  const [sleepFocusDateKey, setSleepFocusDateKey] = useState<string | null>(null)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  // Sync route with browser history so Android back swipe returns cleanly to Hub
  useEffect(() => {
    const handlePop = (e: PopStateEvent) => {
      const next = (e.state?.route as AppRoute | undefined) ?? 'hub'
      setRoute(next)
    }
    window.addEventListener('popstate', handlePop)
    return () => window.removeEventListener('popstate', handlePop)
  }, [])

  const navigate = useCallback(
    (next: AppRoute) => {
      if (store.toast && !store.toast.onUndo) store.dismissToast()
      if (next !== route) {
        if (next === 'settings' && route !== 'settings') {
          setPrevRoute(route)
        } else if (next !== 'settings') {
          setPrevRoute(next)
        }
        window.history.pushState({ route: next }, '')
        setRoute(next)
      }
    },
    [route, store],
  )

  const goHome = useCallback(() => {
    if (store.toast && !store.toast.onUndo) store.dismissToast()
    if (route !== 'hub') {
      window.history.pushState({ route: 'hub' }, '')
      setRoute('hub')
    }
  }, [route, store])

  useEffect(() => {
    const titles: Record<AppRoute, string> = {
      hub: 'Steady',
      sleep: 'Steady — Baby Sleep',
      exercise: 'Steady — Exercise',
      mood: 'Steady — Mood',
      insights: 'Steady — Insights',
      settings: 'Steady — Settings',
    }
    document.title = titles[route]
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [route])

  // Sync status-bar color with active theme
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]')
    if (!meta) return
    const resolvedTheme = document.documentElement.getAttribute('data-theme')
    meta.setAttribute('content', resolvedTheme === 'light' ? '#F2F2F7' : '#000000')
  }, [store.settings.theme])

  const allSortedSleepEvents = useMemo(
    () => flattenSleepEvents(store.sleepNights),
    [store.sleepNights],
  )

  const liveSleepState = useMemo(
    () => getCurrentSleepState(allSortedSleepEvents, null, nowMs),
    [allSortedSleepEvents, nowMs],
  )

  const dailyForecast = useMemo(
    () =>
      computeDailySleepForecast({
        todayKey: store.todayKey,
        sleepNights: store.sleepNights,
        sleepAnalytics: store.sleepAnalytics,
        rigorousAnalytics: store.rigorousAnalytics,
        liveState: liveSleepState,
        nowMs,
      }),
    [store.todayKey, store.sleepNights, store.sleepAnalytics, store.rigorousAnalytics, liveSleepState, nowMs],
  )

  const handleQuickLogSleepFromHub = async (
    type: SleepEventType,
    offsetMinutes = 0,
    customTimestamp?: number,
  ) => {
    const carried =
      type === 'fell_asleep'
        ? liveSleepState.phase === 'walking'
          ? true
          : false
        : type === 'carried'
          ? true
          : type === 'nap_start'
            ? false
            : undefined
    const timestamp =
      customTimestamp !== undefined
        ? truncateToMinute(customTimestamp)
        : truncateToMinute(Date.now() + offsetMinutes * 60_000)
    await store.addSleepEvent({
      type,
      timestamp,
      carried,
    })
  }

  const handleOpenActivityLogger = (category: ActivityCategory) => {
    store.dismissToast()
    setActivityKind(category)
    setActivitySheetOpen(true)
  }

  const handleOpenMoodWithPreset = (preset: MoodCheckinPreset) => {
    setMoodPreset(preset)
    navigate('mood')
  }

  const handleQuickRepeat = async (act: ActivityEntry) => {
    await store.logActivity({
      category: act.category,
      subtype: act.subtype,
      label: act.label,
      reps: act.reps,
      sets: act.sets,
      durationSec: act.durationSec,
    })
  }

  const handleSelectNightFromInsights = (nightDateKey: string) => {
    setSleepFocusDateKey(nightDateKey)
    navigate('sleep')
  }

  const handleInstallPwa = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    setInstallPrompt(null)
  }

  if (store.isLoading) {
    return <div className="app-shell" data-view="hub" aria-busy="true" />
  }

  const showTabBar = route === 'hub' || route === 'sleep' || route === 'insights'

  return (
    <div className="app-shell" data-view={route}>
      {route === 'hub' && (
        <HubView
          todayKey={store.todayKey}
          userName={store.settings.userName}
          activities={store.activities}
          moods={store.moods}
          sleepNights={store.sleepNights}
          streak={store.streak}
          todayRings={store.todayRings}
          rigorousAnalytics={store.rigorousAnalytics}
          forecast={dailyForecast}
          liveState={liveSleepState}
          nowMs={nowMs}
          onNavigate={(dest) => {
            if (dest === 'insights') setInsightsLens('tonight')
            navigate(dest)
          }}
          onQuickLogSleep={handleQuickLogSleepFromHub}
          onAddSleepEvent={store.addSleepEvent}
          onUpdateSleepNightMeta={store.updateSleepNightMeta}
          onLoadSampleData={store.loadDemoData}
          onOpenSettings={() => navigate('settings')}
        />
      )}

      {route === 'sleep' && (
        <SleepView
          todayKey={store.todayKey}
          sleepNights={store.sleepNights}
          analytics={store.sleepAnalytics}
          rigorousAnalytics={store.rigorousAnalytics}
          forecast={dailyForecast}
          focusDateKey={sleepFocusDateKey}
          onClearFocusDate={() => setSleepFocusDateKey(null)}
          onAddEvent={store.addSleepEvent}
          onUpdateEvent={store.updateSleepEvent}
          onRemoveEvent={store.removeSleepEvent}
          onUpdateNightMeta={store.updateSleepNightMeta}
          onLoadSampleSleep={store.loadSampleSleepData}
          onOpenSleepInsights={() => {
            setInsightsLens('tonight')
            navigate('insights')
          }}
        />
      )}

      {route === 'exercise' && (
        <ExerciseView
          todayKey={store.todayKey}
          activities={store.activities}
          moods={store.moods}
          manualFreezeDates={store.settings.manualFreezeDates}
          streak={store.streak}
          todayRings={store.todayRings}
          level={store.level}
          weekly={store.weeklyOverview}
          personalBests={store.personalBests}
          badges={store.badges}
          onOpenActivityLogger={handleOpenActivityLogger}
          onOpenMoodWithPreset={handleOpenMoodWithPreset}
          onQuickRepeat={handleQuickRepeat}
          onToggleRestDate={store.togglePlannedRestDate}
          onDeleteActivity={store.removeActivity}
          onDeleteMood={store.removeMood}
          onBack={goHome}
        />
      )}

      {route === 'mood' && (
        <MoodView
          todayKey={store.todayKey}
          activities={store.activities}
          moods={store.moods}
          preset={moodPreset}
          onClearPreset={() => setMoodPreset(null)}
          onLogMood={store.logMood}
          onDeleteMood={store.removeMood}
          onOpenMoodInsights={() => {
            setInsightsLens('you')
            navigate('insights')
          }}
          onBack={goHome}
        />
      )}

      {route === 'insights' && (
        <InsightsView
          todayKey={store.todayKey}
          activities={store.activities}
          moods={store.moods}
          streak={store.streak}
          analytics={store.rigorousAnalytics}
          initialLens={insightsLens}
          onLoadSampleData={store.loadDemoData}
          onSelectNight={handleSelectNightFromInsights}
        />
      )}

      {route === 'settings' && (
        <SettingsView
          activities={store.activities}
          moods={store.moods}
          sleepNights={store.sleepNights}
          settings={store.settings}
          storageHealth={store.storageHealth}
          streak={store.streak}
          canInstallPwa={Boolean(installPrompt)}
          onInstallPwa={handleInstallPwa}
          onUpdateSettings={store.updateSettings}
          onAddCustomPreset={store.addCustomPreset}
          onRemoveCustomPreset={store.removeCustomPreset}
          onLoadDemoData={store.loadDemoData}
          onClearAllData={store.clearAllData}
          onImportBackup={store.importBackup}
          onErrorToast={store.showToast}
          onBack={() => navigate(prevRoute)}
        />
      )}

      {showTabBar && (
        <TabBar
          activeTab={route}
          onSelectTab={(tab) => {
            if (tab === 'insights') setInsightsLens('tonight')
            navigate(tab)
          }}
        />
      )}

      <BottomSheet
        isOpen={activitySheetOpen}
        title="Log Exercise"
        onClose={() => setActivitySheetOpen(false)}
        headerSlot={
          <div className="seg-track cols-4" role="tablist" aria-label="Activity type">
            {ACTIVITY_TABS.map((t) => (
              <button
                key={t.id}
                id={`activity-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={activityKind === t.id}
                className={`seg-btn ${activityKind === t.id ? 'active' : ''}`}
                onClick={() => setActivityKind(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        }
      >
        {activityKind === 'strength' && (
          <StrengthLogger
            todayKey={store.todayKey}
            presets={store.strengthPresets}
            recentActivities={store.activities}
            onLog={store.logActivity}
            onDone={() => setActivitySheetOpen(false)}
          />
        )}
        {activityKind === 'run' && (
          <RunLogger
            todayKey={store.todayKey}
            onLog={store.logActivity}
            onDone={() => setActivitySheetOpen(false)}
          />
        )}
        {activityKind === 'stretch' && (
          <StretchLogger
            todayKey={store.todayKey}
            presets={store.stretchPresets}
            onLog={store.logActivity}
            onDone={() => setActivitySheetOpen(false)}
          />
        )}
        {activityKind === 'meditation' && (
          <MeditateLogger
            todayKey={store.todayKey}
            presets={store.meditationPresets}
            onLog={store.logActivity}
            onDone={() => setActivitySheetOpen(false)}
          />
        )}
      </BottomSheet>

      {store.toast && (
        <div
          className="toast-banner"
          role="status"
          aria-live="polite"
          onClick={() => store.dismissToast()}
        >
          <span>{store.toast.message}</span>
          {store.toast.onUndo && (
            <button
              id="toast-undo-btn"
              type="button"
              className="toast-undo-btn"
              onClick={(e) => {
                e.stopPropagation()
                store.toast?.onUndo?.()
                store.dismissToast()
              }}
            >
              {store.toast.undoLabel || 'Undo'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default App
