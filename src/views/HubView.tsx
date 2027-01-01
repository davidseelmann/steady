import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type {
  ActivityEntry,
  DailyRingsStatus,
  MoodEntry,
  SleepEventType,
  SleepNightLog,
  StreakSummary,
} from '../types/wellness'
import type { RigorousAnalyticsReport } from '../domain/analytics'
import type { DailySleepForecast } from '../domain/dailyForecast'
import type { LiveSleepState } from '../domain/sleepAnalytics'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { CircadianDayArc } from '../components/home/CircadianDayArc'
import { DayStateSheet, type SleepNightMetaPatch } from '../components/sleep/DayStateSheet'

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
  onNavigate: (dest: HubDestination) => void
  onQuickLogSleep: (type: SleepEventType, offsetMinutes: number) => Promise<void>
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
  onNavigate,
  onQuickLogSleep,
  onUpdateSleepNightMeta,
  onLoadSampleData,
  onOpenSettings,
}: HubViewProps) {
  const [dayStateOpen, setDayStateOpen] = useState(false)
  const [stateDateKey, setStateDateKey] = useState(todayKey)

  const todayActivities = activities.filter((a) => a.dateKey === todayKey)
  const todayMoods = moods.filter((m) => m.dateKey === todayKey)
  const latestMood = todayMoods[0] ?? null
  const isCompletelyEmpty =
    activities.length === 0 && moods.length === 0 && sleepNights.length === 0

  const todayDayState = sleepNights.find((n) => n.nightDateKey === todayKey) ?? null
  const activeSheetDayState = sleepNights.find((n) => n.nightDateKey === stateDateKey) ?? null

  const { nightScore, adaptive } = rigorousAnalytics.childSleep
  const latestScore = nightScore.latestNight
  const recentScores = nightScore.series.slice(-7)

  const sleepSubtitle = (() => {
    if (sleepNights.length === 0) return 'Log wake, naps & bedtime'
    const parts: string[] = ['Sleep log & timeline']
    if (forecast.todayNapTotalMin > 0) {
      const h = Math.floor(forecast.todayNapTotalMin / 60)
      const m = forecast.todayNapTotalMin % 60
      parts.push(`${h > 0 ? `${h}h ` : ''}${m}m nap today`)
    }
    return parts.join(' · ')
  })()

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

  const insightsLine = (() => {
    if (rigorousAnalytics.completeSleepCycles === 0 && rigorousAnalytics.adultMoodDays === 0) {
      return 'Unlocks after 5 days of rhythm'
    }
    const topAdaptive = adaptive?.byOutcome.night_score.recent.find((i) => i.controllable)
      ?? adaptive?.byOutcome.night_score.recent[0]
    if (topAdaptive) {
      const driftTag =
        topAdaptive.drift === 'rising'
          ? ' · ↑ rising'
          : topAdaptive.drift === 'new'
            ? ' · new'
            : ''
      return `Top: ${topAdaptive.label} (${topAdaptive.impactBadge})${driftTag}`
    }
    const topMaximizer = nightScore.maximizers[0]
    if (topMaximizer && topMaximizer.scoreLiftPts >= 2) {
      return `${topMaximizer.label} adds +${topMaximizer.scoreLiftPts} pts`
    }
    if (nightScore.avgScore !== null) {
      return `Avg ${nightScore.avgScore}/100 · adaptive patterns`
    }
    return `${rigorousAnalytics.completeSleepCycles} nights · ${rigorousAnalytics.adultMoodDays} mood days`
  })()

  // Radial progress fraction for Exercise portal (Move + Restore)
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

      <main className="view-container animate-view hub-main">
        <CircadianDayArc
          forecast={forecast}
          liveState={liveState}
          todayDayState={todayDayState}
          latestNightScore={latestScore}
          onQuickLog={onQuickLogSleep}
          onOpenSleep={() => onNavigate('sleep')}
          onOpenDayState={() => {
            setStateDateKey(todayKey)
            setDayStateOpen(true)
          }}
          onOpenInsights={() => onNavigate('insights')}
        />

        <nav className="portal-stack" aria-label="Choose workspace">
          {/* Portal 1: Baby Sleep log & timeline */}
          <button
            id="portal-sleep-btn"
            type="button"
            className="portal portal-sleep"
            onClick={() => onNavigate('sleep')}
          >
            <div className="portal-top-row">
              <div className="portal-copy">
                <span className="portal-title">Baby Sleep</span>
                <span className="portal-meta tnum">{sleepSubtitle}</span>
              </div>
              <div className="portal-right">
                {latestScore && (
                  <span className={`portal-score-chip tier-${latestScore.tier} mono-num`}>
                    {latestScore.score}
                  </span>
                )}
                <span className="portal-arrow-badge" aria-hidden="true">
                  <ChevronRight size={16} />
                </span>
              </div>
            </div>
          </button>

          {/* Portal 2: Adaptive Insights */}
          <button
            id="portal-insights-btn"
            type="button"
            className="portal portal-insights"
            onClick={() => onNavigate('insights')}
          >
            <div className="portal-top-row">
              <div className="portal-copy">
                <span className="portal-title">Insights</span>
                <span className="portal-meta">{insightsLine}</span>
              </div>
              <div className="portal-right">
                {recentScores.length > 0 && (
                  <div className="mini-spark-bars" aria-hidden="true">
                    {recentScores.map((pt) => (
                      <span
                        key={pt.dateKey}
                        className={`mini-spark-bar tier-${pt.tier}`}
                        style={{ height: `${Math.max(24, pt.score)}%` }}
                      />
                    ))}
                  </div>
                )}
                <span className="portal-arrow-badge" aria-hidden="true">
                  <ChevronRight size={16} />
                </span>
              </div>
            </div>
          </button>

          {/* Portals 3 & 4: Exercise & Mood */}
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
                    stroke="var(--move-track)"
                    strokeWidth="3.2"
                  />
                  <circle
                    cx="20"
                    cy="20"
                    r="16"
                    fill="none"
                    stroke={exDoneCount === 2 ? 'var(--restore-solid)' : 'var(--move-solid)'}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={exDoneCount === 0 ? ringCircumference * 0.92 : ringOffset}
                    transform="rotate(-90 20 20)"
                  />
                </svg>
                <span className="portal-arrow-badge" aria-hidden="true">
                  <ChevronRight size={15} />
                </span>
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
                <span className="portal-arrow-badge" aria-hidden="true">
                  <ChevronRight size={15} />
                </span>
              </div>
              <div className="portal-copy">
                <span className="portal-title">Mood</span>
                <span className="portal-value tnum">{moodReadout}</span>
                <span className="portal-meta">{moodSub}</span>
              </div>
            </button>
          </div>
        </nav>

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
