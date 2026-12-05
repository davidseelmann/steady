import { ChevronRight, RotateCw } from 'lucide-react'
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

  const todayCounts = {
    strength: todayActivities.filter((a) => a.category === 'strength').length,
    run: todayActivities.filter((a) => a.category === 'run').length,
    stretch: todayActivities.filter((a) => a.category === 'stretch').length,
    meditation: todayActivities.filter((a) => a.category === 'meditation').length,
  }

  const lastStrength = activities.find((a) => a.category === 'strength')
  const isBrandNew = activities.length === 0 && moods.length === 0
  const showReflectNudge =
    Boolean(latestTodayActivity) &&
    (!latestTodayMood || latestTodayActivity.timestamp > latestTodayMood.timestamp)

  return (
    <>
      <HeaderStreak title="Today" userName={userName} showGreeting showStreak streak={streak} />

      <main className="view-container animate-view">
        <WellnessRings
          rings={todayRings}
          level={level}
          streak={streak}
          onTapMove={() => onOpenLogger('strength')}
          onTapRestore={() => onOpenLogger('stretch')}
          onTapReflect={() => onOpenMoodCheckin()}
        />

        {/* Direct Quick Log Ledger */}
        <section className="band" aria-label="Log an entry">
          <div className="section-header">
            <h2 className="section-kicker">Log</h2>
          </div>

          <div className="action-ledger">
            <button
              id="open-strength-logger-btn"
              type="button"
              className="action-tile"
              onClick={() => onOpenLogger('strength')}
            >
              <span className="action-tile-left">
                <span className="action-tile-accent move" aria-hidden="true" />
                <span className="action-tile-copy">
                  <span className="action-tile-title">Strength</span>
                  {todayCounts.strength > 0 && (
                    <span className="action-tile-sub mono-num">{todayCounts.strength} today</span>
                  )}
                </span>
              </span>
              <ChevronRight size={16} className="action-tile-icon" />
            </button>

            <button
              id="open-run-logger-btn"
              type="button"
              className="action-tile"
              onClick={() => onOpenLogger('run')}
            >
              <span className="action-tile-left">
                <span className="action-tile-accent move" aria-hidden="true" />
                <span className="action-tile-copy">
                  <span className="action-tile-title">Run</span>
                  {todayCounts.run > 0 && (
                    <span className="action-tile-sub mono-num">{todayCounts.run} today</span>
                  )}
                </span>
              </span>
              <ChevronRight size={16} className="action-tile-icon" />
            </button>

            <button
              id="open-stretch-logger-btn"
              type="button"
              className="action-tile"
              onClick={() => onOpenLogger('stretch')}
            >
              <span className="action-tile-left">
                <span className="action-tile-accent restore" aria-hidden="true" />
                <span className="action-tile-copy">
                  <span className="action-tile-title">Stretch</span>
                  {todayCounts.stretch > 0 && (
                    <span className="action-tile-sub mono-num">{todayCounts.stretch} today</span>
                  )}
                </span>
              </span>
              <ChevronRight size={16} className="action-tile-icon" />
            </button>

            <button
              id="open-meditation-logger-btn"
              type="button"
              className="action-tile"
              onClick={() => onOpenLogger('meditation')}
            >
              <span className="action-tile-left">
                <span className="action-tile-accent restore" aria-hidden="true" />
                <span className="action-tile-copy">
                  <span className="action-tile-title">Meditate</span>
                  {todayCounts.meditation > 0 && (
                    <span className="action-tile-sub mono-num">{todayCounts.meditation} today</span>
                  )}
                </span>
              </span>
              <ChevronRight size={16} className="action-tile-icon" />
            </button>

            <button
              id="open-mood-logger-btn"
              type="button"
              className="action-tile span-full"
              onClick={() => onOpenMoodCheckin()}
            >
              <span className="action-tile-left">
                <span className="action-tile-accent reflect" aria-hidden="true" />
                <span className="action-tile-copy">
                  <span className="action-tile-title">Mood & Energy</span>
                  <span className="action-tile-sub mono-num">
                    {todayMoods.length === 0
                      ? 'Not logged today'
                      : `${todayMoods.length} check-in${todayMoods.length === 1 ? '' : 's'} today`}
                  </span>
                </span>
              </span>
              <ChevronRight size={16} className="action-tile-icon" />
            </button>
          </div>

          {/* Post-Activity Mood Reflection Nudge */}
          {showReflectNudge && latestTodayActivity && (
            <div className="inline-callout banner-surface">
              <span className="inline-callout-text">
                <strong>After {latestTodayActivity.label}:</strong> log how you feel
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
                Check in
              </button>
            </div>
          )}

          {/* 1-Tap Repeat Last Home Exercise */}
          {lastStrength && (
            <div className="inline-callout">
              <span className="inline-callout-text">
                Repeat{' '}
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
                <RotateCw size={14} strokeWidth={2.3} />
                <span>Repeat</span>
              </button>
            </div>
          )}
        </section>

        {/* Today's Timeline */}
        <section className="band" aria-label="Today's logged entries">
          <div className="section-header">
            <h2 className="section-kicker">Today’s Log</h2>
            <span className="section-meta mono-num">
              {todayActivities.length + todayMoods.length}{' '}
              {todayActivities.length + todayMoods.length === 1 ? 'entry' : 'entries'}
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
            <div style={{ marginTop: 8 }}>
              <button
                id="home-load-sample-btn"
                type="button"
                className="secondary-btn"
                onClick={onLoadSampleData}
              >
                Load 24-day sample history
              </button>
            </div>
          )}
        </section>
      </main>
    </>
  )
}
