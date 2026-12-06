import { useState } from 'react'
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

type InsightsPatternTab = 'trend' | 'intraday'

export function InsightsView({
  todayKey,
  activities,
  moods,
  correlations,
  onLoadSampleData,
  onOpenSettings,
}: InsightsViewProps) {
  const [patternTab, setPatternTab] = useState<InsightsPatternTab>('trend')
  const isEmpty = moods.length === 0
  const pairedShift = correlations.intraday.pairedShift

  return (
    <>
      <HeaderStreak title="Insights" onOpenSettings={onOpenSettings} />

      <main className="view-container animate-view">
        {isEmpty ? (
          <section className="band" aria-label="Insights empty state">
            <div className="empty-state">
              <span className="section-kicker mono-num">0 / 5 mood days</span>
              <h2 className="empty-state-title">Patterns unlock after 5 check-in days</h2>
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
            <section className="band" aria-label="Mood impact summary and baseline">
              {pairedShift && (
                <div className="shift-callout" style={{ marginBottom: 14 }}>
                  <span className="section-kicker">Same-Day Pre → Post</span>
                  <div
                    className={`shift-callout-metric delta-readout ${
                      pairedShift.moodLift >= 0.15
                        ? 'positive'
                        : pairedShift.moodLift <= -0.15
                          ? 'negative'
                          : 'neutral'
                    }`}
                  >
                    {pairedShift.moodLift > 0 ? '+' : ''}
                    {pairedShift.moodLift.toFixed(1)} mood
                    {Math.abs(pairedShift.energyLift) >= 0.15
                      ? ` · ${pairedShift.energyLift > 0 ? '+' : ''}${pairedShift.energyLift.toFixed(1)} energy`
                      : ''}
                  </div>
                  <p className="shift-callout-sub">
                    <strong className="mono-num">{pairedShift.beforeAvgMood.toFixed(1)}</strong> before →{' '}
                    <strong className="mono-num">{pairedShift.afterAvgMood.toFixed(1)}</strong> after ·
                    lifted on{' '}
                    <strong className="mono-num">
                      {pairedShift.improvedMoodDays}/{pairedShift.pairedDays}
                    </strong>{' '}
                    {pairedShift.pairedDays === 1 ? 'day' : 'days'}
                  </p>
                </div>
              )}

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
              mode="timing"
            />

            <section className="band" aria-label="Mood patterns">
              <div className="section-header">
                <h2 className="section-kicker">Mood Patterns</h2>
                <span className="section-meta mono-num">
                  {correlations.intraday.multiCheckinDays} multi-log{' '}
                  {correlations.intraday.multiCheckinDays === 1 ? 'day' : 'days'}
                </span>
              </div>

              <div
                className="underline-tabs"
                role="tablist"
                aria-label="Mood pattern view"
                style={{ marginBottom: 14 }}
              >
                <button
                  id="insights-pattern-trend"
                  type="button"
                  role="tab"
                  aria-selected={patternTab === 'trend'}
                  className={`underline-tab ${patternTab === 'trend' ? 'active' : ''}`}
                  onClick={() => setPatternTab('trend')}
                >
                  14-Day Trend
                </button>
                <button
                  id="insights-pattern-intraday"
                  type="button"
                  role="tab"
                  aria-selected={patternTab === 'intraday'}
                  className={`underline-tab ${patternTab === 'intraday' ? 'active' : ''}`}
                  onClick={() => setPatternTab('intraday')}
                >
                  By Time of Day
                </button>
              </div>

              {patternTab === 'trend' ? (
                <MoodTrendChart
                  activities={activities}
                  moods={moods}
                  todayKey={todayKey}
                  embedded
                />
              ) : (
                <IntradayMoodPatterns
                  todayKey={todayKey}
                  activities={activities}
                  moods={moods}
                  intraday={correlations.intraday}
                  mode="time_of_day"
                />
              )}
            </section>

            <CorrelationCards report={correlations} onLoadSampleData={onLoadSampleData} />
          </>
        )}
      </main>
    </>
  )
}
