import { useState } from 'react'
import type { ActivityEntry, MoodEntry, StreakSummary } from '../types/wellness'
import type { RigorousAnalyticsReport } from '../domain/analytics'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { ExecutiveSummarySection } from '../components/insights/ExecutiveSummarySection'
import { ChildSleepSection } from '../components/insights/ChildSleepSection'
import { AdultMoodSection } from '../components/insights/AdultMoodSection'
import { CrossImpactSection } from '../components/insights/CrossImpactSection'
import { Tier2ModelsSection } from '../components/insights/Tier2ModelsSection'

interface InsightsViewProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  streak: StreakSummary
  analytics: RigorousAnalyticsReport
  onLoadSampleData: () => void
  onOpenSettings: () => void
}

type InsightsSectionFilter = 'all' | 'sleep' | 'you' | 'cross'

export function InsightsView({
  todayKey,
  activities,
  moods,
  analytics,
  onLoadSampleData,
  onOpenSettings,
}: InsightsViewProps) {
  const [sectionFilter, setSectionFilter] = useState<InsightsSectionFilter>('all')

  const isCompletelyEmpty =
    analytics.totalSleepCycles === 0 &&
    analytics.adultMoodDays === 0 &&
    activities.length === 0

  const showSleep = sectionFilter === 'all' || sectionFilter === 'sleep'
  const showYou = sectionFilter === 'all' || sectionFilter === 'you'
  const showCross = sectionFilter === 'all' || sectionFilter === 'cross'

  const maxTier1Progress = Math.max(analytics.completeSleepCycles, analytics.adultMoodDays)
  const daysToTier1 = Math.max(0, 5 - maxTier1Progress)

  return (
    <>
      <HeaderStreak title="Insights" onOpenSettings={onOpenSettings} />

      {!isCompletelyEmpty && (
        <div className="sleep-subtab-wrap">
          <div className="seg-track cols-4" role="tablist" aria-label="Insights stream filter">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'sleep', label: 'Sleep' },
                { id: 'you', label: 'You' },
                { id: 'cross', label: 'Cross' },
              ] as { id: InsightsSectionFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                id={`insights-filter-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={sectionFilter === tab.id}
                className={`seg-btn ${sectionFilter === tab.id ? 'active' : ''}`}
                onClick={() => setSectionFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <main className="view-container animate-view">
        {isCompletelyEmpty ? (
          <section className="band" aria-label="Insights empty state">
            <div className="empty-state">
              <span className="section-kicker tnum">0 / 5 days</span>
              <h2 className="empty-state-title">Patterns unlock after 5 days</h2>
              <p className="empty-state-text">
                Log her sleep and your mood/energy check-ins to see her best bedtime window, what boosts your mood, and how her nights affect your next day.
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
            {analytics.tier === 0 && (
              <section className="band-tight" aria-label="Baseline data collection progress">
                <div className="tier0-banner">
                  <div className="tier0-banner-head">
                    <span className="section-kicker">Collecting baseline</span>
                    <span className="mono-num tier0-count">{maxTier1Progress}/5 days</span>
                  </div>
                  <p className="tier0-banner-text">
                    {daysToTier1} more completed day{daysToTier1 === 1 ? '' : 's'} to unlock pattern insights. Your averages are shown below.
                  </p>
                </div>
              </section>
            )}

            {sectionFilter === 'all' && <ExecutiveSummarySection report={analytics} />}

            {showSleep && <ChildSleepSection report={analytics} todayKey={todayKey} />}

            {showYou && (
              <AdultMoodSection
                report={analytics}
                todayKey={todayKey}
                activities={activities}
                moods={moods}
              />
            )}

            {showCross && <CrossImpactSection report={analytics} />}

            {sectionFilter !== 'sleep' && (
              <Tier2ModelsSection
                tier2={analytics.tier2}
                scope={sectionFilter === 'you' ? 'adult' : 'all'}
              />
            )}
          </>
        )}
      </main>
    </>
  )
}
