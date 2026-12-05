import { useState } from 'react'
import type { CorrelationReport } from '../../types/wellness'

interface CorrelationCardsProps {
  report: CorrelationReport
  onLoadSampleData: () => void
}

export function CorrelationCards({ report, onLoadSampleData }: CorrelationCardsProps) {
  const [showAll, setShowAll] = useState(false)

  if (!report.isReady) {
    const remaining = Math.max(1, 5 - report.totalTrackedMoodDays)
    return (
      <section className="band">
        <div className="section-header">
          <h2 className="section-kicker">Habit–Mood Correlations</h2>
          <span className="section-meta mono-num">{report.totalTrackedMoodDays}/5 days</span>
        </div>
        <div className="empty-state">
          <p className="empty-state-text">
            Log mood on <strong>{remaining} more {remaining === 1 ? 'day' : 'days'}</strong> to compare how workouts, runs, and meditation affect your mood.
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
    )
  }

  const visibleFactors = showAll ? report.factors : report.factors.slice(0, 5)

  return (
    <section className="band" aria-label="Mood correlations">
      <div className="section-header">
        <h2 className="section-kicker">What Lifts Your Mood</h2>
        <span className="section-meta mono-num">{report.totalTrackedMoodDays} days</span>
      </div>

      {report.factors.length === 0 ? (
        <p className="empty-state-text">
          Mix active and rest days — once a habit has 2+ active and 2+ rest days, comparisons appear here.
        </p>
      ) : (
        <>
          <div className="correlation-list">
            {visibleFactors.map((f) => {
              const sign = f.moodDelta > 0 ? '+' : ''
              const energySign = f.energyDelta > 0 ? '+' : ''
              const toneClass =
                f.moodDelta >= 0.15
                  ? 'positive'
                  : f.moodDelta <= -0.15
                    ? 'negative'
                    : 'neutral'

              return (
                <div key={f.id} className="corr-row">
                  <div className="corr-head">
                    <span className="corr-title">{f.label}</span>
                    <span className={`delta-readout ${toneClass}`}>
                      {sign}
                      {f.moodDelta.toFixed(1)}
                      {Math.abs(f.energyDelta) >= 0.2
                        ? ` · E ${energySign}${f.energyDelta.toFixed(1)}`
                        : ''}
                    </span>
                  </div>

                  <div className="corr-bars">
                    <div className="corr-bar-line">
                      <span>With ({f.daysWithFactor}d)</span>
                      <div className="corr-bar-track">
                        <div
                          className="corr-bar-fill with-factor"
                          style={{ width: `${(f.withFactorMood / 5) * 100}%` }}
                        />
                      </div>
                      <span className="mono-num" style={{ textAlign: 'right' }}>
                        {f.withFactorMood.toFixed(1)}
                      </span>
                    </div>

                    <div className="corr-bar-line">
                      <span>Without ({f.daysWithoutFactor}d)</span>
                      <div className="corr-bar-track">
                        <div
                          className="corr-bar-fill without-factor"
                          style={{ width: `${(f.withoutFactorMood / 5) * 100}%` }}
                        />
                      </div>
                      <span className="mono-num" style={{ textAlign: 'right' }}>
                        {f.withoutFactorMood.toFixed(1)}
                      </span>
                    </div>
                  </div>

                  <p className="corr-summary">{f.summaryText}</p>
                </div>
              )
            })}
          </div>

          {report.factors.length > 5 && (
            <button
              type="button"
              className="secondary-btn"
              style={{ width: '100%', marginTop: 12 }}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? 'Show top 5' : `Show all ${report.factors.length} factors`}
            </button>
          )}
        </>
      )}
    </section>
  )
}
