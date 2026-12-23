import { useState } from 'react'
import { ArrowRight, Dumbbell, Footprints, RotateCw, Wind, Sparkles } from 'lucide-react'
import type {
  ActivityCategory,
  ActivityEntry,
  DailyRingsStatus,
  LevelSummary,
  MilestoneBadge,
  MoodEntry,
  PersonalBestItem,
  StreakSummary,
} from '../types/wellness'
import type { WeeklyOverview } from '../domain/progress'
import { formatDurationShort } from '../domain/dateUtils'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { TodayTimeline } from '../components/home/TodayTimeline'
import { ConsistencyCalendar } from '../components/progress/ConsistencyCalendar'
import { ExerciseProgression } from '../components/progress/ExerciseProgression'
import { PersonalBests } from '../components/progress/PersonalBests'
import { BadgesShelf } from '../components/progress/BadgesShelf'
import type { MoodCheckinPreset } from '../components/loggers/MoodCheckin'

interface ExerciseViewProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  manualFreezeDates: string[]
  streak: StreakSummary
  todayRings: DailyRingsStatus
  level: LevelSummary
  weekly: WeeklyOverview
  personalBests: PersonalBestItem[]
  badges: MilestoneBadge[]
  onOpenActivityLogger: (category: ActivityCategory) => void
  onOpenMoodWithPreset: (preset: MoodCheckinPreset) => void
  onQuickRepeat: (act: ActivityEntry) => void
  onToggleRestDate: (dateKey: string) => void
  onDeleteActivity: (id: string) => void
  onDeleteMood: (id: string) => void
  onBack: () => void
}

type ExerciseTab = 'today' | 'progress'

const MODALITIES: {
  id: ActivityCategory
  label: string
  hint: string
  icon: typeof Dumbbell
}[] = [
  { id: 'strength', label: 'Strength', hint: 'Reps', icon: Dumbbell },
  { id: 'run', label: 'Run', hint: 'Outdoor', icon: Footprints },
  { id: 'stretch', label: 'Stretch', hint: 'Mobility', icon: Sparkles },
  { id: 'meditation', label: 'Meditate', hint: 'Breath', icon: Wind },
]

function formatRepeatLabel(act: ActivityEntry): string {
  const qty = act.reps
    ? `${act.sets && act.sets > 1 ? `${act.sets}×` : ''}${act.reps}`
    : formatDurationShort(act.durationSec || 45)
  return `${qty} ${act.label}`
}

export function ExerciseView({
  todayKey,
  activities,
  moods,
  manualFreezeDates,
  streak,
  todayRings,
  level,
  weekly,
  personalBests,
  badges,
  onOpenActivityLogger,
  onOpenMoodWithPreset,
  onQuickRepeat,
  onToggleRestDate,
  onDeleteActivity,
  onDeleteMood,
  onBack,
}: ExerciseViewProps) {
  const [activeTab, setActiveTab] = useState<ExerciseTab>('today')

  const todayActivities = activities.filter((a) => a.dateKey === todayKey)
  const todayMoods = moods.filter((m) => m.dateKey === todayKey)
  const latestTodayActivity = todayActivities[0]
  const latestTodayMood = todayMoods[0]
  const repeatTarget = activities.find((a) => a.category === 'strength') ?? activities[0]

  const showMoodBridge =
    Boolean(latestTodayActivity) &&
    (!latestTodayMood || latestTodayActivity.timestamp > latestTodayMood.timestamp)

  // Dual concentric Apple-Fitness-inspired SVG rings (Move outer, Restore inner)
  const outerR = 38
  const innerR = 28
  const outerC = 2 * Math.PI * outerR
  const innerC = 2 * Math.PI * innerR
  const movePct = todayRings.moveDone ? 1 : Math.min(0.14, 0.08)
  const restorePct = todayRings.restoreDone ? 1 : Math.min(0.14, 0.08)

  return (
    <>
      <HeaderStreak
        title="Exercise"
        showStreak
        streak={streak}
        onBack={onBack}
      />

      <main className="view-container animate-view">
        <div className="subtab-bar">
          <div className="seg-track cols-2" role="tablist" aria-label="Exercise section">
            <button
              id="exercise-tab-today"
              type="button"
              role="tab"
              aria-selected={activeTab === 'today'}
              className={`seg-btn ${activeTab === 'today' ? 'active' : ''}`}
              onClick={() => setActiveTab('today')}
            >
              Today
            </button>
            <button
              id="exercise-tab-progress"
              type="button"
              role="tab"
              aria-selected={activeTab === 'progress'}
              className={`seg-btn ${activeTab === 'progress' ? 'active' : ''}`}
              onClick={() => setActiveTab('progress')}
            >
              Progress
            </button>
          </div>
        </div>

        {activeTab === 'today' ? (
          <>
            {/* Momentum Stage: Dual Rings + Weekly Rhythm */}
            <section className="exercise-hero" aria-label="Daily movement momentum">
              <div className="exercise-ring-block">
                <svg className="exercise-dual-rings" viewBox="0 0 96 96" aria-hidden="true">
                  <circle
                    cx="48"
                    cy="48"
                    r={outerR}
                    fill="none"
                    stroke="var(--move-track)"
                    strokeWidth="7.5"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={outerR}
                    fill="none"
                    stroke="var(--move-solid)"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    strokeDasharray={outerC}
                    strokeDashoffset={outerC * (1 - movePct)}
                    transform="rotate(-90 48 48)"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={innerR}
                    fill="none"
                    stroke="var(--restore-track)"
                    strokeWidth="7.5"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={innerR}
                    fill="none"
                    stroke="var(--restore-solid)"
                    strokeWidth="7.5"
                    strokeLinecap="round"
                    strokeDasharray={innerC}
                    strokeDashoffset={innerC * (1 - restorePct)}
                    transform="rotate(-90 48 48)"
                  />
                </svg>
                <div className="exercise-ring-legend">
                  <div className="ring-stat">
                    <span className="ring-stat-dot move" aria-hidden="true" />
                    <span className="ring-stat-label">Move</span>
                    <span className="ring-stat-val tnum">
                      {todayRings.moveDone ? `${todayRings.moveCount} logged` : 'Open'}
                    </span>
                  </div>
                  <div className="ring-stat">
                    <span className="ring-stat-dot restore" aria-hidden="true" />
                    <span className="ring-stat-label">Restore</span>
                    <span className="ring-stat-val tnum">
                      {todayRings.restoreDone ? `${todayRings.restoreCount} logged` : 'Open'}
                    </span>
                  </div>
                  {streak.currentStreak > 0 && (
                    <div className="ring-stat">
                      <span className="ring-stat-val muted tnum">
                        {streak.currentStreak}d streak
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="exercise-week-rail">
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

            {/* Quick-Start 4-Modality Row */}
            <section className="band-tight" aria-label="Start logging an exercise">
              <div className="modality-grid">
                {MODALITIES.map((mod) => {
                  const Icon = mod.icon
                  const isRestore = mod.id === 'stretch' || mod.id === 'meditation'
                  return (
                    <button
                      key={mod.id}
                      id={`quick-start-${mod.id}`}
                      type="button"
                      className={`modality-btn ${isRestore ? 'is-restore' : 'is-move'}`}
                      onClick={() => onOpenActivityLogger(mod.id)}
                    >
                      <span className="modality-icon-disc" aria-hidden="true">
                        <Icon size={18} strokeWidth={2} />
                      </span>
                      <span className="modality-label">{mod.label}</span>
                      <span className="modality-hint">{mod.hint}</span>
                    </button>
                  )
                })}
              </div>
            </section>

            {repeatTarget && (
              <section className="band-tight" aria-label="Repeat last workout">
                <button
                  id="one-tap-repeat-btn"
                  type="button"
                  className="repeat-row-btn"
                  onClick={() => onQuickRepeat(repeatTarget)}
                >
                  <span className="repeat-strip-left">
                    <RotateCw size={14} strokeWidth={2.2} />
                    <span>Repeat last</span>
                  </span>
                  <span className="repeat-strip-val tnum">{formatRepeatLabel(repeatTarget)}</span>
                </button>
              </section>
            )}

            {showMoodBridge && latestTodayActivity && (
              <section className="band-tight" aria-label="Post-workout mood prompt">
                <button
                  id="exercise-to-mood-bridge"
                  type="button"
                  className="inline-bridge-row"
                  onClick={() =>
                    onOpenMoodWithPreset({
                      exerciseContext: 'after_exercise',
                      linkedActivityId: latestTodayActivity.id,
                    })
                  }
                >
                  <span>
                    After <strong>{latestTodayActivity.label}</strong> — log how you feel
                  </span>
                  <ArrowRight size={15} />
                </button>
              </section>
            )}

            <section className="band" aria-label="Today's sessions">
              <div className="section-header">
                <h2 className="section-kicker">Today’s Sessions</h2>
                <span className="section-meta tnum">
                  {todayActivities.length} {todayActivities.length === 1 ? 'session' : 'sessions'}
                </span>
              </div>
              <TodayTimeline
                activities={todayActivities}
                moods={[]}
                onQuickRepeat={onQuickRepeat}
                onDeleteActivity={onDeleteActivity}
                onDeleteMood={onDeleteMood}
              />
            </section>
          </>
        ) : (
          <>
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
            <BadgesShelf badges={badges} level={level} />
          </>
        )}
      </main>
    </>
  )
}
