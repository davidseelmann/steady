import { useState } from 'react'
import { ChevronRight, SlidersHorizontal } from 'lucide-react'
import type {
  ActivityEntry,
  DailyRingsStatus,
  MoodEntry,
  SleepEvent,
  SleepEventType,
  SleepNightLog,
  StreakSummary,
} from '../types/wellness'
import type { RigorousAnalyticsReport } from '../domain/analytics'
import type { DailySleepForecast } from '../domain/dailyForecast'
import type { LiveSleepState } from '../domain/sleepAnalytics'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { CircadianDayArc } from '../components/home/CircadianDayArc'
import {
  DayStateSheet,
  getDayStateCompletion,
  summarizeDayState,
  type SleepNightMetaPatch,
} from '../components/sleep/DayStateSheet'
import { SleepQuickSheet } from '../components/sleep/SleepQuickSheet'
import { SleepEventSheet } from '../components/sleep/SleepEventSheet'

export type HubDestination = 'sleep' | 'exercise' | 'mood' | 'insights'

interface HubViewProps {
  todayKey: string
  userName: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  sleepNights: SleepNightLog[]
  streak: StreakSummary
  todayRings: DailyRingsStatus
  rigorousAnalytics: RigorousAnalyticsReport
  forecast: DailySleepForecast
  liveState: LiveSleepState
  nowMs?: number
  onNavigate: (dest: HubDestination) => void
  onQuickLogSleep: (type: SleepEventType, offsetMinutes: number, customTimestamp?: number) => Promise<void>
  onAddSleepEvent: (input: Omit<SleepEvent, 'id'>) => Promise<unknown>
  onUpdateSleepNightMeta: (nightDateKey: string, patch: SleepNightMetaPatch) => Promise<void>
  onLoadSampleData: () => Promise<void>
  onOpenSettings: () => void
}

const MOOD_LABELS: Record<number, string> = {
  1: 'Low',
  2: 'Heavy',
  3: 'Okay',
  4: 'Good',
  5: 'Great',
}

const ENERGY_LABELS: Record<number, string> = {
  1: 'Drained',
  2: 'Tired',
  3: 'Steady',
  4: 'Fresh',
  5: 'Vibrant',
}

function getGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export function HubView({
  todayKey,
  userName,
  activities,
  moods,
  sleepNights,
  streak,
  todayRings,
  rigorousAnalytics,
  forecast,
  liveState,
  nowMs = Date.now(),
  onNavigate,
  onQuickLogSleep,
  onAddSleepEvent,
  onUpdateSleepNightMeta,
  onLoadSampleData,
  onOpenSettings,
}: HubViewProps) {
  const [dayStateOpen, setDayStateOpen] = useState(false)
  const [stateDateKey, setStateDateKey] = useState(todayKey)
  const [quickSheetOpen, setQuickSheetOpen] = useState(false)
  const [manualSheetOpen, setManualSheetOpen] = useState(false)
  const [carriedMode, setCarriedMode] = useState(false)

  const todayActivities = activities.filter((a) => a.dateKey === todayKey)
  const todayMoods = moods.filter((m) => m.dateKey === todayKey)
  const latestMood = todayMoods[0] ?? null
  const isCompletelyEmpty =
    activities.length === 0 && moods.length === 0 && sleepNights.length === 0

  const todayDayState = sleepNights.find((n) => n.nightDateKey === todayKey) ?? null
  const activeSheetDayState = sleepNights.find((n) => n.nightDateKey === stateDateKey) ?? null

  const { nightScore } = rigorousAnalytics.childSleep
  const latestScore = nightScore.latestNight

  const completion = getDayStateCompletion(todayDayState)
  const contextSummary =
    completion.filled === 0
      ? 'Log health, dinner, bath & mood'
      : completion.missingLabels.length > 0 && completion.filled < completion.total
        ? `${summarizeDayState(todayDayState)} · +${completion.missingLabels.slice(0, 2).join(', ')}`
        : summarizeDayState(todayDayState)

  const exerciseReadout =
    todayActivities.length > 0
      ? `${todayActivities.length} today`
      : streak.currentStreak > 0
        ? `${streak.currentStreak}d streak`
        : 'Ready to move'

  const exerciseSub =
    todayActivities.length > 0
      ? streak.currentStreak > 0
        ? `${streak.currentStreak}d streak`
        : todayActivities[0].label
      : 'Strength, run, stretch'

  const moodReadout = latestMood ? `${latestMood.mood}/5 · ${MOOD_LABELS[latestMood.mood]}` : 'Check in'
  const moodSub = latestMood
    ? ENERGY_LABELS[latestMood.energy]
    : 'Mood & energy log'

  // Radial progress fraction for Exercise card (Move + Restore)
  const exDoneCount = (todayRings.moveDone ? 1 : 0) + (todayRings.restoreDone ? 1 : 0)
  const ringCircumference = 2 * Math.PI * 16
  const ringOffset = ringCircumference * (1 - exDoneCount / 2)

  return (
    <>
      <HeaderStreak
        title={userName ? `${getGreeting()}, ${userName}` : 'Steady'}
        eyebrow={new Date().toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
        })}
        onOpenSettings={onOpenSettings}
      />

      <main className="view-container animate-view hub-main has-tab-bar">
        <CircadianDayArc
          forecast={forecast}
          liveState={liveState}
          latestNightScore={latestScore}
          nowMs={nowMs}
          onQuickLog={onQuickLogSleep}
          onOpenSleep={() => onNavigate('sleep')}
          onOpenInsights={() => onNavigate('insights')}
          onOpenMoreActions={() => setQuickSheetOpen(true)}
        />

        {/* Unified Daily Rhythm Section (Daily Context + Parent Wellness) */}
        <section className="portal-stack" aria-label="Daily Rhythm">
          <h2 className="portal-section-label">Daily Rhythm</h2>

          <button
            id="hub-day-state-btn"
            type="button"
            className="home-context-card"
            onClick={() => {
              setStateDateKey(todayKey)
              setDayStateOpen(true)
            }}
          >
            <span className="home-context-icon" aria-hidden="true">
              <SlidersHorizontal size={16} strokeWidth={2} />
            </span>
            <span className="home-context-copy">
              <span className="home-context-title">
                Daily Context
                <span className="home-context-count mono-num">
                  {completion.filled}/{completion.total}
                </span>
              </span>
              <span className="home-context-sub">{contextSummary}</span>
            </span>
            <ChevronRight size={16} strokeWidth={2.2} className="home-context-chev" aria-hidden="true" />
          </button>

          <div className="portal-pair">
            <button
              id="portal-exercise-btn"
              type="button"
              className="portal portal-compact portal-exercise"
              onClick={() => onNavigate('exercise')}
            >
              <div className="portal-compact-head">
                <svg className="portal-ring-svg" viewBox="0 0 40 40" aria-hidden="true">
                  <circle
                    cx="20"
                    cy="20"
                    r="16"
                    fill="none"
                    stroke="var(--wellness-exercise-track)"
                    strokeWidth="3.4"
                  />
                  <circle
                    cx="20"
                    cy="20"
                    r="16"
                    fill="none"
                    stroke="var(--wellness-exercise-solid)"
                    strokeWidth="3.4"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={exDoneCount === 0 ? ringCircumference * 0.92 : ringOffset}
                    transform="rotate(-90 20 20)"
                  />
                </svg>
                <ChevronRight size={15} strokeWidth={2.2} className="ios-chevron" aria-hidden="true" />
              </div>
              <div className="portal-copy">
                <span className="portal-title">Exercise</span>
                <span className="portal-value tnum">{exerciseReadout}</span>
                <span className="portal-meta">{exerciseSub}</span>
              </div>
            </button>

            <button
              id="portal-mood-btn"
              type="button"
              className="portal portal-compact portal-mood"
              onClick={() => onNavigate('mood')}
            >
              <div className="portal-compact-head">
                <div className="mood-spectrum-dots" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((lvl) => (
                    <span
                      key={lvl}
                      className={`spectrum-dot ${latestMood && lvl <= latestMood.mood ? `lit lvl-${latestMood.mood}` : ''}`}
                    />
                  ))}
                </div>
                <ChevronRight size={15} strokeWidth={2.2} className="ios-chevron" aria-hidden="true" />
              </div>
              <div className="portal-copy">
                <span className="portal-title">Mood</span>
                <span className="portal-value tnum">{moodReadout}</span>
                <span className="portal-meta">{moodSub}</span>
              </div>
            </button>
          </div>
        </section>

        {isCompletelyEmpty && (
          <div className="hub-empty-cta">
            <button
              id="home-load-sample-btn"
              type="button"
              className="secondary-btn"
              onClick={onLoadSampleData}
            >
              Preview with 24-day sample history
            </button>
          </div>
        )}
      </main>

      <SleepQuickSheet
        isOpen={quickSheetOpen}
        nowMs={nowMs}
        carriedMode={carriedMode}
        onSetCarriedMode={setCarriedMode}
        onQuickLog={async (type, offsetMin) => {
          await onQuickLogSleep(type, offsetMin)
        }}
        onOpenManualAdd={() => setManualSheetOpen(true)}
        onClose={() => setQuickSheetOpen(false)}
      />

      <SleepEventSheet
        isOpen={manualSheetOpen}
        editingEvent={null}
        defaultType={liveState.suggestedPrimary}
        defaultCarried={carriedMode}
        onSave={async (data) => {
          await onAddSleepEvent(data)
        }}
        onClose={() => setManualSheetOpen(false)}
      />

      <DayStateSheet
        isOpen={dayStateOpen}
        todayKey={todayKey}
        dateKey={stateDateKey}
        dayLog={activeSheetDayState}
        onChangeDateKey={setStateDateKey}
        onUpdateNightMeta={onUpdateSleepNightMeta}
        onClose={() => setDayStateOpen(false)}
      />
    </>
  )
}
