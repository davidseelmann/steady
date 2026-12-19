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
  onQuickLogSleep: (type: SleepEventType) => Promise<void>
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
  onLoadSampleData,
  onOpenSettings,
}: HubViewProps) {
  const todayActivities = activities.filter((a) => a.dateKey === todayKey)
  const todayMoods = moods.filter((m) => m.dateKey === todayKey)
  const latestMood = todayMoods[0] ?? null
  const isCompletelyEmpty =
    activities.length === 0 && moods.length === 0 && sleepNights.length === 0

  const { nightScore } = rigorousAnalytics.childSleep
  const latestScore = nightScore.latestNight
  const recentScores = nightScore.series.slice(-7)

  const sleepSubtitle = (() => {
    const parts: string[] = []
    if (latestScore) {
      parts.push(`Last night ${latestScore.score}`)
    }
    if (forecast.todayNapTotalMin > 0) {
      const h = Math.floor(forecast.todayNapTotalMin / 60)
      const m = forecast.todayNapTotalMin % 60
      parts.push(`${h > 0 ? `${h}h ` : ''}${m}m nap`)
    } else if (!latestScore && sleepNights.length === 0) {
      return 'Log wake, naps & bedtime'
    }
    return parts.join(' · ') || 'Timeline & one-thumb logger'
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
    const topMaximizer = nightScore.maximizers[0]
    if (topMaximizer && topMaximizer.scoreLiftPts >= 4) {
      return `${topMaximizer.label} adds +${topMaximizer.scoreLiftPts} pts`
    }
    if (nightScore.avgScore !== null) {
      const activeCount =
        rigorousAnalytics.childSleep.recommendations.length +
        rigorousAnalytics.allInsights.filter((i) => i.stream !== 'child_sleep').length
      return `Avg ${nightScore.avgScore}/100 · ${activeCount || 0} pattern${activeCount === 1 ? '' : 's'}`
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
          onQuickLog={onQuickLogSleep}
          onOpenSleep={() => onNavigate('sleep')}
        />

        <nav className="portal-stack" aria-label="Choose workspace">
          {/* Portal 1: Baby Sleep (full-width luminous slate monolith) */}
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
                <ChevronRight size={17} className="portal-chevron" aria-hidden="true" />
              </div>
            </div>

            {/* Subtle horizontal mini circadian bar */}
            <div className="mini-ribbon" aria-hidden="true">
              {forecast.arc.spans.map((span) => {
                const leftPct = (span.startMin / (18 * 60)) * 100
                const widthPct = Math.max(2.5, ((span.endMin - span.startMin) / (18 * 60)) * 100)
                return (
                  <span
                    key={span.id}
                    className={`mini-ribbon-span kind-${span.kind}`}
                    style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                  />
                )
              })}
              <span
                className="mini-ribbon-now"
                style={{ left: `${(forecast.arc.nowMin / (18 * 60)) * 100}%` }}
              />
            </div>
          </button>

          {/* Portals 2 & 3: Exercise & Mood (refined asymmetric dual pair) */}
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
                <ChevronRight size={16} className="portal-chevron" aria-hidden="true" />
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
                <ChevronRight size={16} className="portal-chevron" aria-hidden="true" />
              </div>
              <div className="portal-copy">
                <span className="portal-title">Mood</span>
                <span className="portal-value tnum">{moodReadout}</span>
                <span className="portal-meta">{moodSub}</span>
              </div>
            </button>
          </div>

          {/* Portal 4: Insights (full-width editorial monolith with 7-night sparkline) */}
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
                <ChevronRight size={17} className="portal-chevron" aria-hidden="true" />
              </div>
            </div>
          </button>
        </nav>

        {isCompletelyEmpty && (
          <div className="hub-empty-cta">
            <button
              id="home-load-sample-btn"
              type="button"
              className="quiet-pill-btn"
              onClick={onLoadSampleData}
            >
              Preview with 24-day sample history
            </button>
          </div>
        )}
      </main>
    </>
  )
}
