import type { CorrelationReport } from '../../types/wellness'

interface CorrelationCardsProps {
  report: CorrelationReport
  onLoadSampleData: () => void
}

export function CorrelationCards({ report, onLoadSampleData }: CorrelationCardsProps) {
  if (!report.isReady) {
    const remaining = Math.max(1, 5 - report.totalTrackedMoodDays)
    return (
      <section className="surface-card">
        <div className="section-header">
          <h2 className="section-title">Habit–Mood Correlations</h2>
          <span className="section-subtitle mono-num">
            {report.totalTrackedMoodDays}/5 days
          </span>
        </div>
        <div className="empty-state">
          <p className="empty-state-text">
            Log mood check-ins on <strong>{remaining} more {remaining === 1 ? 'day' : 'days'}</strong> to unlock personalized comparisons between your workouts, runs, meditation, and mood.
          </p>
          <button
            id="insights-load-demo-btn"
            type="button"
            className="secondary-btn"
            style={{ marginTop: 8 }}
            onClick={onLoadSampleData}
          >
            Preview with 24-day sample data
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="surface-card" aria-label="Mood correlations">
      <div className="section-header">
        <h2 className="section-title">What Lifts Your Mood</h2>
        <span className="section-subtitle mono-num">{report.totalTrackedMoodDays} days analyzed</span>
      </div>

      {report.factors.length === 0 ? (
        <p className="empty-state-text">
          Keep mixing active and rest days — once each habit has at least 2 active and 2 rest days, comparisons will appear here.
        </p>
      ) : (
        <div className="correlation-list">
          {report.factors.map((f) => {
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
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <span className={`corr-delta-pill ${toneClass}`}>
                      {sign}
                      {f.moodDelta.toFixed(1)} mood
                    </span>
                    {Math.abs(f.energyDelta) >= 0.2 && (
                      <span className="corr-delta-pill neutral">
                        {energySign}
                        {f.energyDelta.toFixed(1)} energy
                      </span>
                    )}
                  </div>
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
                    <span className="mono-num">{f.withFactorMood.toFixed(1)}</span>
                  </div>

                  <div className="corr-bar-line">
                    <span>Without ({f.daysWithoutFactor}d)</span>
                    <div className="corr-bar-track">
                      <div
                        className="corr-bar-fill without-factor"
                        style={{ width: `${(f.withoutFactorMood / 5) * 100}%` }}
                      />
                    </div>
                    <span className="mono-num">{f.withoutFactorMood.toFixed(1)}</span>
                  </div>
                </div>

                <p className="corr-summary">{f.summaryText}</p>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
