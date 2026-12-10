import { FlaskConical } from 'lucide-react'
import type { RigorousAnalyticsReport } from '../../domain/analytics'
import { InsightCardView } from './InsightCard'

interface ExecutiveSummarySectionProps {
  report: RigorousAnalyticsReport
}

export function ExecutiveSummarySection({ report }: ExecutiveSummarySectionProps) {
  const { executive, tier, completeSleepCycles, adultMoodDays, crossStreamPairsCount, tier2 } =
    report
  const tierLabel =
    tier === 2
      ? 'Full analysis'
      : tier === 1
        ? 'Patterns active'
        : 'Collecting data'

  return (
    <section className="band" aria-label="Key takeaways">
      <div className="section-header section-header-center">
        <h2 className="section-kicker">Key Takeaways</h2>
        <span className={`tier-pill tier-${tier}`}>{tierLabel}</span>
      </div>

      <p className="exec-headline">{executive.headline}</p>

      <div className="metric-rail cols-4" style={{ marginTop: 10, marginBottom: 14 }}>
        <div className="metric-cell">
          <span className="metric-val">{completeSleepCycles}</span>
          <span className="metric-lbl">Nights</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{adultMoodDays}</span>
          <span className="metric-lbl">Mood days</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{crossStreamPairsCount}</span>
          <span className="metric-lbl">Paired</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">
            {tier2.unlocked ? 'Active' : `${completeSleepCycles}/${tier2.requiredCycles}`}
          </span>
          <span className="metric-lbl">Deep view</span>
        </div>
      </div>

      {executive.takeaways.length > 0 && (
        <div className="insights-stack">
          {executive.takeaways.map((card) => (
            <InsightCardView key={`exec_${card.id}`} card={card} compact />
          ))}
        </div>
      )}

      {executive.nextExperiment && (
        <div className="experiment-card" style={{ marginTop: 14 }}>
          <div className="experiment-head">
            <span className="experiment-kicker">
              <FlaskConical size={14} />
              <span>What to Try Next</span>
            </span>
            <span className="insight-sample-pill mono-num">
              {executive.nextExperiment.durationLabel}
            </span>
          </div>

          <h3 className="experiment-title">{executive.nextExperiment.title}</h3>

          {executive.nextExperiment.liveWindowLabel && (
            <div className="experiment-live-pill mono-num">
              {executive.nextExperiment.liveWindowLabel}
            </div>
          )}

          <p className="experiment-hypothesis">{executive.nextExperiment.hypothesis}</p>

          <dl className="experiment-spec-grid">
            <div className="experiment-spec-row">
              <dt>Plan</dt>
              <dd>{executive.nextExperiment.protocol}</dd>
            </div>
            <div className="experiment-spec-row">
              <dt>Watch</dt>
              <dd>{executive.nextExperiment.targetMetric}</dd>
            </div>
            <div className="experiment-spec-row">
              <dt>Expected</dt>
              <dd>{executive.nextExperiment.expectedEffect}</dd>
            </div>
            <div className="experiment-spec-row">
              <dt>Stop if</dt>
              <dd>{executive.nextExperiment.abortRule}</dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  )
}
