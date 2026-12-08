import { useEffect, useState } from 'react'
import { useWellnessData } from './hooks/useWellnessData'
import { BottomNav, type AppTab } from './components/layout/BottomNav'
import { BottomSheet } from './components/loggers/BottomSheet'
import { StrengthLogger } from './components/loggers/StrengthLogger'
import { RunLogger } from './components/loggers/RunLogger'
import { StretchLogger } from './components/loggers/StretchLogger'
import { MeditateLogger } from './components/loggers/MeditateLogger'
import { MoodCheckin, type MoodCheckinPreset } from './components/loggers/MoodCheckin'
import { TodayView, type LoggerModalType } from './views/TodayView'
import { SleepView } from './views/SleepView'
import { ProgressView } from './views/ProgressView'
import { InsightsView } from './views/InsightsView'
import { SettingsView } from './views/SettingsView'
import type { ActivityEntry } from './types/wellness'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type ActivityModalKind = 'strength' | 'run' | 'stretch' | 'meditation'

const ACTIVITY_TABS: { id: ActivityModalKind; label: string }[] = [
  { id: 'strength', label: 'Strength' },
  { id: 'run', label: 'Run' },
  { id: 'stretch', label: 'Stretch' },
  { id: 'meditation', label: 'Meditate' },
]

export function App() {
  const store = useWellnessData()
  const [activeTab, setActiveTab] = useState<AppTab>('today')
  const [prevTab, setPrevTab] = useState<Exclude<AppTab, 'settings'>>('today')
  const [sleepDockVisible, setSleepDockVisible] = useState(true)
  const [activeSheet, setActiveSheet] = useState<'activity' | 'mood' | null>(null)
  const [activityKind, setActivityKind] = useState<ActivityModalKind>('strength')
  const [moodPreset, setMoodPreset] = useState<MoodCheckinPreset | null>(null)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  useEffect(() => {
    const tabTitles: Record<AppTab, string> = {
      today: 'Steady — Today’s Wellness',
      sleep: 'Steady — Daughter’s Sleep',
      progress: 'Steady — Streaks & Progress',
      insights: 'Steady — Insights',
      settings: 'Steady — Settings & Backup',
    }
    document.title = tabTitles[activeTab]
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [activeTab])

  const handleSelectTab = (tab: AppTab) => {
    if (store.toast && !store.toast.onUndo) {
      store.dismissToast()
    }
    if (tab !== 'settings') {
      setPrevTab(tab)
    } else if (activeTab !== 'settings') {
      setPrevTab(activeTab)
    }
    setActiveTab(tab)
  }

  const handleOpenSettings = () => {
    if (store.toast && !store.toast.onUndo) {
      store.dismissToast()
    }
    if (activeTab !== 'settings') {
      setPrevTab(activeTab)
    }
    setActiveTab('settings')
  }

  const handleOpenLogger = (modal: Exclude<LoggerModalType, null>) => {
    store.dismissToast()
    if (modal === 'mood') {
      setMoodPreset(null)
      setActiveSheet('mood')
      return
    }
    setActivityKind(modal)
    setActiveSheet('activity')
  }

  const handleOpenMoodCheckin = (preset?: MoodCheckinPreset) => {
    store.dismissToast()
    setMoodPreset(preset ?? null)
    setActiveSheet('mood')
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

  const handleInstallPwa = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    setInstallPrompt(null)
  }

  if (store.isLoading) {
    return <div className="app-shell" aria-busy="true" />
  }

  const sheetTitle = activeSheet === 'mood' ? 'Mood Check-in' : 'Log Activity'
  const toastDockClass =
    activeTab === 'sleep' && sleepDockVisible
      ? 'above-sleep-dock'
      : activeTab === 'today'
        ? 'above-today-dock'
        : ''

  return (
    <div className="app-shell">
      {activeTab === 'today' && (
        <TodayView
          todayKey={store.todayKey}
          userName={store.settings.userName}
          activities={store.activities}
          moods={store.moods}
          streak={store.streak}
          todayRings={store.todayRings}
          onOpenLogger={handleOpenLogger}
          onOpenMoodCheckin={handleOpenMoodCheckin}
          onQuickRepeat={handleQuickRepeat}
          onDeleteActivity={store.removeActivity}
          onDeleteMood={store.removeMood}
          onLoadSampleData={store.loadDemoData}
          onOpenProgress={() => handleSelectTab('progress')}
          onOpenSettings={handleOpenSettings}
        />
      )}

      {activeTab === 'sleep' && (
        <SleepView
          todayKey={store.todayKey}
          sleepNights={store.sleepNights}
          analytics={store.sleepAnalytics}
          rigorousAnalytics={store.rigorousAnalytics}
          onAddEvent={store.addSleepEvent}
          onUpdateEvent={store.updateSleepEvent}
          onRemoveEvent={store.removeSleepEvent}
          onUpdateNightMeta={store.updateSleepNightMeta}
          onLoadSampleSleep={store.loadSampleSleepData}
          onDockVisibleChange={setSleepDockVisible}
          onOpenSettings={handleOpenSettings}
        />
      )}

      {activeTab === 'progress' && (
        <ProgressView
          todayKey={store.todayKey}
          activities={store.activities}
          moods={store.moods}
          manualFreezeDates={store.settings.manualFreezeDates}
          streak={store.streak}
          level={store.level}
          weekly={store.weeklyOverview}
          personalBests={store.personalBests}
          badges={store.badges}
          onToggleRestDate={store.togglePlannedRestDate}
          onDeleteActivity={store.removeActivity}
          onDeleteMood={store.removeMood}
          onOpenSettings={handleOpenSettings}
        />
      )}

      {activeTab === 'insights' && (
        <InsightsView
          todayKey={store.todayKey}
          activities={store.activities}
          moods={store.moods}
          streak={store.streak}
          analytics={store.rigorousAnalytics}
          onLoadSampleData={store.loadDemoData}
          onOpenSettings={handleOpenSettings}
        />
      )}

      {activeTab === 'settings' && (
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
          onBack={() => setActiveTab(prevTab)}
        />
      )}

      <BottomNav activeTab={activeTab} onSelectTab={handleSelectTab} />

      <BottomSheet
        isOpen={activeSheet !== null}
        title={sheetTitle}
        onClose={() => setActiveSheet(null)}
        headerSlot={
          activeSheet === 'activity' ? (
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
          ) : undefined
        }
      >
        {activeSheet === 'activity' && activityKind === 'strength' && (
          <StrengthLogger
            todayKey={store.todayKey}
            presets={store.strengthPresets}
            recentActivities={store.activities}
            onLog={store.logActivity}
            onDone={() => setActiveSheet(null)}
          />
        )}
        {activeSheet === 'activity' && activityKind === 'run' && (
          <RunLogger
            todayKey={store.todayKey}
            onLog={store.logActivity}
            onDone={() => setActiveSheet(null)}
          />
        )}
        {activeSheet === 'activity' && activityKind === 'stretch' && (
          <StretchLogger
            todayKey={store.todayKey}
            presets={store.stretchPresets}
            onLog={store.logActivity}
            onDone={() => setActiveSheet(null)}
          />
        )}
        {activeSheet === 'activity' && activityKind === 'meditation' && (
          <MeditateLogger
            todayKey={store.todayKey}
            presets={store.meditationPresets}
            onLog={store.logActivity}
            onDone={() => setActiveSheet(null)}
          />
        )}
        {activeSheet === 'mood' && (
          <MoodCheckin
            todayKey={store.todayKey}
            activities={store.activities}
            moods={store.moods}
            preset={moodPreset}
            onLogMood={store.logMood}
            onDone={() => {
              setMoodPreset(null)
              setActiveSheet(null)
            }}
          />
        )}
      </BottomSheet>

      {store.toast && (
        <div
          className={`toast-banner ${toastDockClass}`}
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
