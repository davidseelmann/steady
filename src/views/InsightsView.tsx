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
  onOpenSettings: () => void
}

export function InsightsView({
  todayKey,
  activities,
  moods,
  correlations,
  onLoadSampleData,
  onOpenSettings,
}: InsightsViewProps) {
  const isEmpty = moods.length === 0

  return (
    <>
      <HeaderStreak title="Insights" onOpenSettings={onOpenSettings} />

      <main className="view-container animate-view">
        {isEmpty ? (
          <section className="band" aria-label="Insights empty state">
            <div className="empty-state">
              <span className="section-kicker mono-num">0 / 5 mood days</span>
              <h2 className="empty-state-title">Patterns appear after 5 days of check-ins</h2>
              <p className="empty-state-text">
                Log mood and energy on Today — especially before and after movement — to see which habits lift your mood most.
              </p>
              <button
                id="insights-load-demo-btn"
                type="button"
                className="secondary-btn"
                onClick={onLoadSampleData}
              >
                Preview with 24-day sample data
              </button>
            </div>
          </section>
        ) : (
          <>
            <section className="band" aria-label="Mood baseline summary">
              <div className="section-header">
                <h2 className="section-kicker">Baseline</h2>
                <span className="section-meta mono-num">
                  {correlations.intraday.totalCheckins} check-in
                  {correlations.intraday.totalCheckins === 1 ? '' : 's'}
                </span>
              </div>

              <div className="metric-rail cols-3">
                <div className="metric-cell">
                  <span className="metric-val">
                    {correlations.totalTrackedMoodDays > 0
                      ? correlations.overallAvgMood.toFixed(1)
                      : '—'}
                  </span>
                  <span className="metric-lbl">Avg mood</span>
                </div>
                <div className="metric-cell">
                  <span className="metric-val">
                    {correlations.totalTrackedMoodDays > 0
                      ? correlations.overallAvgEnergy.toFixed(1)
                      : '—'}
                  </span>
                  <span className="metric-lbl">Avg energy</span>
                </div>
                <div className="metric-cell">
                  <span className="metric-val">{correlations.totalTrackedMoodDays}</span>
                  <span className="metric-lbl">Tracked days</span>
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
          </>
        )}
      </main>
    </>
  )
}
