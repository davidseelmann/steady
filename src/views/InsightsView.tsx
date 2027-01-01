import { useEffect, useState } from 'react'
import type { ActivityEntry, MoodEntry, StreakSummary } from '../types/wellness'
import type { RigorousAnalyticsReport } from '../domain/analytics'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { ChildSleepInsights } from '../components/insights/ChildSleepInsights'
import { AdultMoodSection } from '../components/insights/AdultMoodSection'
import { CrossImpactSection } from '../components/insights/CrossImpactSection'
import { Tier2ModelsSection } from '../components/insights/Tier2ModelsSection'

export type InsightsLens = 'tonight' | 'you' | 'link'

interface InsightsViewProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  streak: StreakSummary
  analytics: RigorousAnalyticsReport
  initialLens?: InsightsLens
  onLoadSampleData: () => void
  onSelectNight: (nightDateKey: string) => void
  onBack?: () => void
}

export function InsightsView({
  todayKey,
  activities,
  moods,
  analytics,
  initialLens = 'tonight',
  onLoadSampleData,
  onSelectNight,
  onBack,
}: InsightsViewProps) {
  const [lens, setLens] = useState<InsightsLens>(initialLens)

  useEffect(() => {
    setLens(initialLens)
  }, [initialLens])

  const isCompletelyEmpty =
    analytics.totalSleepCycles === 0 &&
    analytics.adultMoodDays === 0 &&
    activities.length === 0

  const sampleBadge =
    analytics.completeSleepCycles > 0 || analytics.adultMoodDays > 0
      ? `${analytics.completeSleepCycles}n · ${analytics.adultMoodDays}d`
      : undefined

  return (
    <>
      <HeaderStreak
        title="Insights"
        onBack={onBack}
        rightSlot={sampleBadge ? <span className="header-meta-pill mono-num">{sampleBadge}</span> : undefined}
      />

      <main className={`view-container animate-view ${onBack ? '' : 'has-tab-bar'}`}>
        {!isCompletelyEmpty && (
          <div className="subtab-bar">
            <div className="seg-track cols-3" role="tablist" aria-label="Insights lens">
              {(
                [
                  { id: 'tonight', label: 'Tonight' },
                  { id: 'you', label: 'You' },
                  { id: 'link', label: 'Link' },
                ] as { id: InsightsLens; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  id={`insights-filter-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={lens === tab.id}
                  className={`seg-btn ${lens === tab.id ? 'active' : ''}`}
                  onClick={() => setLens(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {isCompletelyEmpty ? (
          <section className="band" aria-label="Insights empty state">
            <div className="empty-state">
              <span className="section-kicker tnum">0 / 5 days</span>
              <h2 className="empty-state-title">Patterns unlock after 5 days</h2>
              <p className="empty-state-text">
                Log baby sleep and your mood check-ins to uncover best nap and bedtime windows, what boosts your mood, and how rough nights affect your next day.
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
            {lens === 'tonight' && (
              <ChildSleepInsights
                report={analytics}
                todayKey={todayKey}
                onSelectNight={onSelectNight}
                onLoadSampleData={onLoadSampleData}
              />
            )}

            {lens === 'you' && (
              <AdultMoodSection
                report={analytics}
                todayKey={todayKey}
                activities={activities}
                moods={moods}
              />
            )}

            {lens === 'link' && (
              <>
                <CrossImpactSection report={analytics} />
                <Tier2ModelsSection tier2={analytics.tier2} scope="all" />
              </>
            )}
          </>
        )}
      </main>
    </>
  )
}
