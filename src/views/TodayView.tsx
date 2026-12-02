import { Dumbbell, Footprints, HeartHandshake, RotateCw, Sparkles, Wind } from 'lucide-react'
import type {
  ActivityEntry,
  DailyRingsStatus,
  LevelSummary,
  MoodEntry,
  StreakSummary,
} from '../types/wellness'
import { formatDurationShort } from '../domain/dateUtils'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { WellnessRings } from '../components/home/WellnessRings'
import { TodayTimeline } from '../components/home/TodayTimeline'
import { DayMoodChart } from '../components/insights/DayMoodChart'
import type { MoodCheckinPreset } from '../components/loggers/MoodCheckin'

export type LoggerModalType = 'strength' | 'run' | 'stretch' | 'meditation' | 'mood' | null

interface TodayViewProps {
  todayKey: string
  userName: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  streak: StreakSummary
  todayRings: DailyRingsStatus
  level: LevelSummary
  onOpenLogger: (modal: Exclude<LoggerModalType, null>) => void
  onOpenMoodCheckin: (preset?: MoodCheckinPreset) => void
  onQuickRepeat: (act: ActivityEntry) => void
  onDeleteActivity: (id: string) => void
  onDeleteMood: (id: string) => void
  onLoadSampleData: () => void
}

export function TodayView({
  todayKey,
  userName,
  activities,
  moods,
  streak,
  todayRings,
  level,
  onOpenLogger,
  onOpenMoodCheckin,
  onQuickRepeat,
  onDeleteActivity,
  onDeleteMood,
  onLoadSampleData,
}: TodayViewProps) {
  const todayActivities = activities.filter((a) => a.dateKey === todayKey)
  const todayMoods = moods.filter((m) => m.dateKey === todayKey)

  const latestTodayActivity = todayActivities[0]
  const latestTodayMood = todayMoods[0]

  const lastStrength = activities.find((a) => a.category === 'strength')
  const isBrandNew = activities.length === 0 && moods.length === 0
  const showReflectNudge =
    Boolean(latestTodayActivity) &&
    (!latestTodayMood || latestTodayActivity.timestamp > latestTodayMood.timestamp)

  return (
    <>
      <HeaderStreak title="Today" userName={userName} showGreeting streak={streak} />

      <main className="view-container animate-view">
        <WellnessRings rings={todayRings} level={level} streak={streak} />

        {/* Post-Activity Mood Reflection Nudge */}
        {showReflectNudge && latestTodayActivity && (
          <div className="instant-repeat-bar reflect-nudge">
            <span className="instant-repeat-label">
              <strong>After {latestTodayActivity.label}:</strong> How are your mood & energy now?
            </span>
            <button
              id="nudge-checkin-btn"
              type="button"
              className="pill-action-btn"
              onClick={() =>
                onOpenMoodCheckin({
                  exerciseContext: 'after_exercise',
                  linkedActivityId: latestTodayActivity.id,
                })
              }
            >
              <Sparkles size={13} strokeWidth={2.3} />
              <span>Check in</span>
            </button>
          </div>
        )}

        {/* Quick Log Grid */}
        <section aria-label="Quick log actions">
          <div className="section-header">
            <h2 className="section-title">Quick Log</h2>
            <span className="section-subtitle">Tap to record</span>
          </div>

          <div className="quick-actions-grid">
            <button
              id="open-strength-logger-btn"
              type="button"
              className="quick-action-btn"
              onClick={() => onOpenLogger('strength')}
            >
              <div className="qa-icon-box move">
                <Dumbbell size={20} strokeWidth={2.1} />
              </div>
              <div className="qa-text">
                <span className="qa-title">Strength</span>
                <span className="qa-hint">Bodyweight</span>
              </div>
            </button>

            <button
              id="open-run-logger-btn"
              type="button"
              className="quick-action-btn"
              onClick={() => onOpenLogger('run')}
            >
              <div className="qa-icon-box move">
                <Footprints size={20} strokeWidth={2.1} />
              </div>
              <div className="qa-text">
                <span className="qa-title">Free Run</span>
                <span className="qa-hint">Time & feel</span>
              </div>
            </button>

            <button
              id="open-stretch-logger-btn"
              type="button"
              className="quick-action-btn"
              onClick={() => onOpenLogger('stretch')}
            >
              <div className="qa-icon-box restore">
                <HeartHandshake size={20} strokeWidth={2.1} />
              </div>
              <div className="qa-text">
                <span className="qa-title">Stretch</span>
                <span className="qa-hint">Mobility reset</span>
              </div>
            </button>

            <button
              id="open-meditation-logger-btn"
              type="button"
              className="quick-action-btn"
              onClick={() => onOpenLogger('meditation')}
            >
              <div className="qa-icon-box restore">
                <Wind size={20} strokeWidth={2.1} />
              </div>
              <div className="qa-text">
                <span className="qa-title">Meditate</span>
                <span className="qa-hint">Timer & breath</span>
              </div>
            </button>

            <button
              id="open-mood-logger-btn"
              type="button"
              className="quick-action-btn span-full"
              onClick={() => onOpenMoodCheckin()}
            >
              <div className="qa-icon-box reflect">
                <Sparkles size={20} strokeWidth={2.1} />
              </div>
              <div className="qa-text">
                <span className="qa-title">Mood & Energy Check-in</span>
                <span className="qa-hint">
                  {todayMoods.length === 0
                    ? 'Track mood along the day & around workouts'
                    : todayMoods.length === 1
                      ? '1 check-in today · tap to log another'
                      : `${todayMoods.length} check-ins today · tap to add another`}
                </span>
              </div>
            </button>
          </div>
        </section>

        {/* 1-Tap Repeat Last Home Exercise */}
        {lastStrength && (
          <div className="instant-repeat-bar">
            <span className="instant-repeat-label">
              Last exercise:{' '}
              <strong>
                {lastStrength.sets && lastStrength.sets > 1 ? `${lastStrength.sets}× ` : ''}
                {lastStrength.reps
                  ? `${lastStrength.reps} ${lastStrength.label}`
                  : `${formatDurationShort(lastStrength.durationSec || 45)} ${lastStrength.label}`}
              </strong>
            </span>
            <button
              id="one-tap-repeat-btn"
              type="button"
              className="pill-action-btn"
              onClick={() => onQuickRepeat(lastStrength)}
            >
              <RotateCw size={13} strokeWidth={2.4} />
              <span>Repeat</span>
            </button>
          </div>
        )}

        {/* Today's Timeline */}
        <section className="surface-card" aria-label="Today's logged entries">
          <div className="section-header">
            <h2 className="section-title">Today’s Log</h2>
            <span className="section-subtitle mono-num">
              {todayActivities.length + todayMoods.length} entries
            </span>
          </div>

          {(todayMoods.length >= 2 ||
            (todayMoods.length >= 1 && todayActivities.length >= 1)) && (
            <div className="today-mood-arc">
              <DayMoodChart moods={todayMoods} activities={todayActivities} compact />
            </div>
          )}

          <TodayTimeline
            activities={todayActivities}
            moods={todayMoods}
            onDeleteActivity={onDeleteActivity}
            onDeleteMood={onDeleteMood}
          />

          {isBrandNew && (
            <div style={{ textAlign: 'center', marginTop: 8 }}>
              <button
                id="home-load-sample-btn"
                type="button"
                className="secondary-btn"
                onClick={onLoadSampleData}
              >
                Explore with 24-day sample history
              </button>
            </div>
          )}
        </section>
      </main>
    </>
  )
}
