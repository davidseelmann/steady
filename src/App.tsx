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

const MODAL_TITLES: Record<Exclude<LoggerModalType, null>, string> = {
  strength: 'Home Bodyweight',
  run: 'Unstructured Run',
  stretch: 'Stretch & Mobility',
  meditation: 'Meditate & Breathe',
  mood: 'Mood Check-in',
}

export function App() {
  const store = useWellnessData()
  const [activeTab, setActiveTab] = useState<AppTab>('today')
  const [activeModal, setActiveModal] = useState<LoggerModalType>(null)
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
      insights: 'Steady — Mood Correlations',
      settings: 'Steady — Settings & Backup',
    }
    document.title = tabTitles[activeTab]
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [activeTab])

  const handleOpenLogger = (modal: Exclude<LoggerModalType, null>) => {
    store.dismissToast()
    setMoodPreset(null)
    setActiveModal(modal)
  }

  const handleOpenMoodCheckin = (preset?: MoodCheckinPreset) => {
    store.dismissToast()
    setMoodPreset(preset ?? null)
    setActiveModal('mood')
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
          level={store.level}
          onOpenLogger={handleOpenLogger}
          onOpenMoodCheckin={handleOpenMoodCheckin}
          onQuickRepeat={handleQuickRepeat}
          onDeleteActivity={store.removeActivity}
          onDeleteMood={store.removeMood}
          onLoadSampleData={store.loadDemoData}
        />
      )}

      {activeTab === 'sleep' && (
        <SleepView
          todayKey={store.todayKey}
          sleepNights={store.sleepNights}
          analytics={store.sleepAnalytics}
          onAddEvent={store.addSleepEvent}
          onUpdateEvent={store.updateSleepEvent}
          onRemoveEvent={store.removeSleepEvent}
          onUpdateNightMeta={store.updateSleepNightMeta}
          onLoadSampleSleep={store.loadSampleSleepData}
        />
      )}

      {activeTab === 'progress' && (
        <ProgressView
          todayKey={store.todayKey}
          activities={store.activities}
          moods={store.moods}
          manualFreezeDates={store.settings.manualFreezeDates}
          streak={store.streak}
          weekly={store.weeklyOverview}
          personalBests={store.personalBests}
          badges={store.badges}
          onToggleRestDate={store.togglePlannedRestDate}
          onDeleteActivity={store.removeActivity}
          onDeleteMood={store.removeMood}
        />
      )}

      {activeTab === 'insights' && (
        <InsightsView
          todayKey={store.todayKey}
          activities={store.activities}
          moods={store.moods}
          streak={store.streak}
          correlations={store.correlations}
          onLoadSampleData={store.loadDemoData}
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
        />
      )}

      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} />

      <BottomSheet
        isOpen={activeModal !== null}
        title={activeModal ? MODAL_TITLES[activeModal] : ''}
        onClose={() => setActiveModal(null)}
      >
        {activeModal === 'strength' && (
          <StrengthLogger
            todayKey={store.todayKey}
            presets={store.strengthPresets}
            recentActivities={store.activities}
            onLog={store.logActivity}
            onDone={() => setActiveModal(null)}
          />
        )}
        {activeModal === 'run' && (
          <RunLogger
            todayKey={store.todayKey}
            onLog={store.logActivity}
            onDone={() => setActiveModal(null)}
          />
        )}
        {activeModal === 'stretch' && (
          <StretchLogger
            todayKey={store.todayKey}
            presets={store.stretchPresets}
            onLog={store.logActivity}
            onDone={() => setActiveModal(null)}
          />
        )}
        {activeModal === 'meditation' && (
          <MeditateLogger
            todayKey={store.todayKey}
            presets={store.meditationPresets}
            onLog={store.logActivity}
            onDone={() => setActiveModal(null)}
          />
        )}
        {activeModal === 'mood' && (
          <MoodCheckin
            todayKey={store.todayKey}
            activities={store.activities}
            moods={store.moods}
            preset={moodPreset}
            onLogMood={store.logMood}
            onDone={() => {
              setMoodPreset(null)
              setActiveModal(null)
            }}
          />
        )}
      </BottomSheet>

      {store.toast && (
        <div
          className={`toast-banner ${activeTab === 'sleep' ? 'above-sleep-dock' : ''}`}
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
