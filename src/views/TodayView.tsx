import { Plus, RotateCw, Smile } from 'lucide-react'
import type {
  ActivityEntry,
  DailyRingsStatus,
  MoodEntry,
  StreakSummary,
} from '../types/wellness'
import { formatDurationShort } from '../domain/dateUtils'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { WellnessRings } from '../components/home/WellnessRings'
import { TodayTimeline } from '../components/home/TodayTimeline'
import type { MoodCheckinPreset } from '../components/loggers/MoodCheckin'

export type LoggerModalType = 'strength' | 'run' | 'stretch' | 'meditation' | 'mood' | null

interface TodayViewProps {
  todayKey: string
  userName: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  streak: StreakSummary
  todayRings: DailyRingsStatus
  onOpenLogger: (modal: Exclude<LoggerModalType, null>) => void
  onOpenMoodCheckin: (preset?: MoodCheckinPreset) => void
  onQuickRepeat: (act: ActivityEntry) => void
  onDeleteActivity: (id: string) => void
  onDeleteMood: (id: string) => void
  onLoadSampleData: () => void
  onOpenProgress: () => void
  onOpenSettings: () => void
}

function formatRepeatLabel(act: ActivityEntry): string {
  const qty = act.reps
    ? `${act.sets && act.sets > 1 ? `${act.sets}×` : ''}${act.reps}`
    : formatDurationShort(act.durationSec || 45)
  return `${qty} ${act.label}`
}

export function TodayView({
  todayKey,
  userName,
  activities,
  moods,
  streak,
  todayRings,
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
  const earliestTodayMood = todayMoods[todayMoods.length - 1]

  const repeatTarget = activities.find((a) => a.category === 'strength') ?? activities[0]
  const isBrandNew = activities.length === 0 && moods.length === 0
  const showReflectNudge =
    Boolean(latestTodayActivity) &&
    (!latestTodayMood || latestTodayActivity.timestamp > latestTodayMood.timestamp)

  const totalCount = todayActivities.length + todayMoods.length
  const moodArcSummary =
    todayMoods.length >= 2 && earliestTodayMood && latestTodayMood
      ? earliestTodayMood.mood === latestTodayMood.mood
        ? `Mood ${latestTodayMood.mood}/5 · `
        : `Mood ${earliestTodayMood.mood}→${latestTodayMood.mood} · `
      : latestTodayMood
        ? `Mood ${latestTodayMood.mood}/5 · `
        : ''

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
          onTapMove={() => onOpenLogger('strength')}
          onTapRestore={() => onOpenLogger('stretch')}
          onTapReflect={() => onOpenMoodCheckin()}
        />

        {repeatTarget && (
          <section className="band-tight" aria-label="Quick repeat last activity">
            <button
              id="one-tap-repeat-btn"
              type="button"
              className="repeat-row-btn"
              onClick={() => onQuickRepeat(repeatTarget)}
              aria-label={`Repeat ${formatRepeatLabel(repeatTarget)}`}
            >
              <span className="repeat-strip-left">
                <RotateCw size={15} strokeWidth={2.2} style={{ flexShrink: 0 }} />
                <span>Repeat last</span>
              </span>
              <span className="repeat-strip-val tnum">{formatRepeatLabel(repeatTarget)}</span>
            </button>
          </section>
        )}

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
            <span className="section-meta tnum">
              {moodArcSummary}
              {totalCount} {totalCount === 1 ? 'entry' : 'entries'}
            </span>
          </div>

          <TodayTimeline
            activities={todayActivities}
            moods={todayMoods}
            onQuickRepeat={onQuickRepeat}
            onDeleteActivity={onDeleteActivity}
            onDeleteMood={onDeleteMood}
          />

          {isBrandNew && (
            <div style={{ marginTop: 12 }}>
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

      <aside className="bottom-dock-bar" aria-label="Quick log bar">
        <button
          id="open-activity-logger-btn"
          type="button"
          className="today-dock-primary"
          onClick={() => onOpenLogger('strength')}
        >
          <Plus size={17} strokeWidth={2.4} />
          <span>Log Activity</span>
        </button>

        <button
          id="open-mood-logger-btn"
          type="button"
          className="today-dock-secondary"
          onClick={() => onOpenMoodCheckin()}
        >
          <Smile size={16} strokeWidth={2} />
          <span>Check in</span>
        </button>
      </aside>
    </>
  )
}
