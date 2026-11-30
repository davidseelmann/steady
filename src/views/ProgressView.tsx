import type {
  ActivityEntry,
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
  weekly: WeeklyOverview
  personalBests: PersonalBestItem[]
  badges: MilestoneBadge[]
  onToggleRestDate: (dateKey: string) => void
  onDeleteActivity: (id: string) => void
  onDeleteMood: (id: string) => void
}

export function ProgressView({
  todayKey,
  activities,
  moods,
  manualFreezeDates,
  streak,
  weekly,
  personalBests,
  badges,
  onToggleRestDate,
  onDeleteActivity,
  onDeleteMood,
}: ProgressViewProps) {
  return (
    <>
      <HeaderStreak title="Progress" streak={streak} />

      <main className="view-container animate-view">
        {/* Rolling 7-Day Snapshot */}
        <section className="surface-card" aria-label="Past 7 days summary">
          <div className="section-header">
            <h2 className="section-title">Past 7 Days</h2>
            <span className="section-subtitle">
              {streak.freezesAvailable >= 2
                ? 'Max 2 Freeze Shields banked'
                : `Next shield in ${streak.daysUntilNextFreeze} active d`}
            </span>
          </div>

          <div className="stats-summary-strip">
            <div className="mini-stat">
              <span className="mini-stat-val">{weekly.activeDaysThisWeek}/7</span>
              <span className="mini-stat-lbl">Active days</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-val">{weekly.strengthSets}</span>
              <span className="mini-stat-lbl">Home sets</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-val">{weekly.runMinutes}m</span>
              <span className="mini-stat-lbl">Free runs</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-val">{weekly.restoreMinutes}m</span>
              <span className="mini-stat-lbl">Stretch/Sit</span>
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
