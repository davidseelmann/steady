import type {
  ActivityEntry,
  CorrelationReport,
  MoodEntry,
  StreakSummary,
} from '../types/wellness'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { MoodTrendChart } from '../components/insights/MoodTrendChart'
import { IntradayMoodPatterns } from '../components/insights/IntradayMoodPatterns'
import { CorrelationCards } from '../components/insights/CorrelationCards'

interface InsightsViewProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  streak: StreakSummary
  correlations: CorrelationReport
  onLoadSampleData: () => void
}

export function InsightsView({
  todayKey,
  activities,
  moods,
  streak,
  correlations,
  onLoadSampleData,
}: InsightsViewProps) {
  return (
    <>
      <HeaderStreak title="Insights" streak={streak} />

      <main className="view-container animate-view">
        {/* Baseline Mood & Energy Strip */}
        <section className="surface-card" aria-label="Mood baseline summary">
          <div className="section-header">
            <h2 className="section-title">Overall Baseline</h2>
            <span className="section-subtitle mono-num">
              {correlations.intraday.totalCheckins} check-in
              {correlations.intraday.totalCheckins === 1 ? '' : 's'}
            </span>
          </div>

          <div className="stats-summary-strip" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <div className="mini-stat">
              <span className="mini-stat-val">
                {correlations.totalTrackedMoodDays > 0
                  ? correlations.overallAvgMood.toFixed(1)
                  : '—'}
              </span>
              <span className="mini-stat-lbl">Avg mood</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-val">
                {correlations.totalTrackedMoodDays > 0
                  ? correlations.overallAvgEnergy.toFixed(1)
                  : '—'}
              </span>
              <span className="mini-stat-lbl">Avg energy</span>
            </div>
            <div className="mini-stat">
              <span className="mini-stat-val">{correlations.totalTrackedMoodDays}</span>
              <span className="mini-stat-lbl">Mood days</span>
            </div>
          </div>
        </section>

        <IntradayMoodPatterns
          todayKey={todayKey}
          activities={activities}
          moods={moods}
          intraday={correlations.intraday}
        />

        <MoodTrendChart activities={activities} moods={moods} todayKey={todayKey} />

        <CorrelationCards report={correlations} onLoadSampleData={onLoadSampleData} />
      </main>
    </>
  )
}
