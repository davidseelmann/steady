import type {
  ActivityEntry,
  LevelSummary,
  MilestoneBadge,
  MoodEntry,
  PersonalBestItem,
  StreakSummary,
} from '../types/wellness'
import type { WeeklyOverview } from '../domain/progress'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { ConsistencyCalendar } from '../components/progress/ConsistencyCalendar'
import { ExerciseProgression } from '../components/progress/ExerciseProgression'
import { PersonalBests } from '../components/progress/PersonalBests'
import { BadgesShelf } from '../components/progress/BadgesShelf'

interface ProgressViewProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  manualFreezeDates: string[]
  streak: StreakSummary
  level: LevelSummary
  weekly: WeeklyOverview
  personalBests: PersonalBestItem[]
  badges: MilestoneBadge[]
  onToggleRestDate: (dateKey: string) => void
  onDeleteActivity: (id: string) => void
  onDeleteMood: (id: string) => void
  onOpenSettings: () => void
}

export function ProgressView({
  todayKey,
  activities,
  moods,
  manualFreezeDates,
  streak,
  level,
  weekly,
  personalBests,
  badges,
  onToggleRestDate,
  onDeleteActivity,
  onDeleteMood,
  onOpenSettings,
}: ProgressViewProps) {
  return (
    <>
      <HeaderStreak
        title="Progress"
        showStreak
        streak={streak}
        onOpenSettings={onOpenSettings}
      />

      <main className="view-container animate-view">
        <section className="band-tight" aria-label="Rhythm level and shields">
          <div className="level-strip">
            <div className="level-strip-top">
              <span className="level-badge-label">
                Lv. {level.level} · {level.title}
              </span>
              <span className="level-xp-text mono-num">
                {level.currentLevelXp}/{level.nextLevelXp} XP
              </span>
            </div>
            <div
              className="xp-bar-track"
              role="progressbar"
              aria-valuenow={level.progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="xp-bar-fill" style={{ width: `${Math.max(3, level.progressPct)}%` }} />
            </div>
          </div>
        </section>

        <section className="band" aria-label="Past 7 days summary">
          <div className="section-header">
            <h2 className="section-kicker">Past 7 Days</h2>
            <span className="section-meta mono-num">
              {streak.freezesAvailable >= 2
                ? '2/2 shields'
                : `Shield in ${streak.daysUntilNextFreeze}d`}
            </span>
          </div>

          <div className="metric-rail">
            <div className="metric-cell">
              <span className="metric-val">{weekly.activeDaysThisWeek}/7</span>
              <span className="metric-lbl">Active</span>
            </div>
            <div className="metric-cell">
              <span className="metric-val">{weekly.strengthSets}</span>
              <span className="metric-lbl">Sets</span>
            </div>
            <div className="metric-cell">
              <span className="metric-val">{weekly.runMinutes}m</span>
              <span className="metric-lbl">Runs</span>
            </div>
            <div className="metric-cell">
              <span className="metric-val">{weekly.restoreMinutes}m</span>
              <span className="metric-lbl">Restore</span>
            </div>
          </div>
        </section>

        <ConsistencyCalendar
          activities={activities}
          moods={moods}
          streak={streak}
          manualFreezeDates={manualFreezeDates}
          todayKey={todayKey}
          onToggleRestDate={onToggleRestDate}
          onDeleteActivity={onDeleteActivity}
          onDeleteMood={onDeleteMood}
        />

        <ExerciseProgression activities={activities} />

        <PersonalBests items={personalBests} />

        <BadgesShelf badges={badges} />
      </main>
    </>
  )
}
