import { Plus, RotateCw, Smile } from 'lucide-react'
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
  onOpenProgress: () => void
  onOpenSettings: () => void
}

function formatRepeatCompact(act: ActivityEntry): string {
  const shortName = act.label
    .replace(/^Bodyweight\s+/i, '')
    .replace(/^Reverse\s+/i, '')
    .replace(/^Glute\s+/i, '')
    .replace(/\s+Hold$/i, '')
  const qty = act.reps
    ? `${act.sets && act.sets > 1 ? `${act.sets}×` : ''}${act.reps}`
    : formatDurationShort(act.durationSec || 45)
  return `${qty} ${shortName}`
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
  onOpenProgress,
  onOpenSettings,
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
      <HeaderStreak
        title="Today"
        userName={userName}
        showGreeting
        showStreak
        streak={streak}
        onStreakClick={onOpenProgress}
        onOpenSettings={onOpenSettings}
      />

      <main className="view-container animate-view has-today-dock">
        <WellnessRings
          rings={todayRings}
          level={level}
          streak={streak}
          onTapMove={() => onOpenLogger('strength')}
          onTapRestore={() => onOpenLogger('stretch')}
          onTapReflect={() => onOpenMoodCheckin()}
        />

        {showReflectNudge && latestTodayActivity && (
          <section className="band-tight" aria-label="Post-activity mood prompt">
            <div className="inline-callout">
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
          </section>
        )}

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
            <div style={{ marginTop: 10 }}>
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

      <aside className="today-bottom-dock" aria-label="Quick log bar">
        <button
          id="open-activity-logger-btn"
          type="button"
          className="today-dock-primary"
          onClick={() => onOpenLogger('strength')}
        >
          <Plus size={17} strokeWidth={2.4} />
          <span>{lastStrength ? 'Log' : 'Activity'}</span>
        </button>

        <button
          id="open-mood-logger-btn"
          type="button"
          className="today-dock-secondary"
          onClick={() => onOpenMoodCheckin()}
        >
          <Smile size={16} strokeWidth={2} />
          <span>Mood</span>
        </button>

        {lastStrength && (
          <button
            id="one-tap-repeat-btn"
            type="button"
            className="today-dock-repeat"
            onClick={() => onQuickRepeat(lastStrength)}
            aria-label={`Repeat ${lastStrength.sets && lastStrength.sets > 1 ? `${lastStrength.sets} sets of ` : ''}${lastStrength.reps ? `${lastStrength.reps} ` : `${formatDurationShort(lastStrength.durationSec || 45)} `}${lastStrength.label}`}
            title={`Repeat ${lastStrength.label}`}
          >
            <RotateCw size={14} strokeWidth={2.3} />
            <span className="today-dock-repeat-text mono-num">
              {formatRepeatCompact(lastStrength)}
            </span>
          </button>
        )}
      </aside>
    </>
  )
}
