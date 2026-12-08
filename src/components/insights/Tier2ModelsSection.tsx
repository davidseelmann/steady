import { Lock, Unlock } from 'lucide-react'
import type { Tier2Report } from '../../domain/analytics'

interface Tier2ModelsSectionProps {
  tier2: Tier2Report
}

export function Tier2ModelsSection({ tier2 }: Tier2ModelsSectionProps) {
  const pct = Math.min(100, Math.round((tier2.completeCycles / tier2.requiredCycles) * 100))

  return (
    <section className="band" aria-label="Tier 2 multivariable models">
      <div className="section-header section-header-center">
        <h2 className="section-kicker">Tier 2 · Multivariable &amp; FDR Models</h2>
        <span className={`tier-pill ${tier2.unlocked ? 'tier-2' : 'tier-locked'}`}>
          {tier2.unlocked ? <Unlock size={12} /> : <Lock size={12} />}
          <span>
            {tier2.unlocked
              ? 'Active'
              : `Locked · ${tier2.completeCycles}/${tier2.requiredCycles} cycles`}
          </span>
        </span>
      </div>

      {!tier2.unlocked ? (
        <div className="tier2-lock-card">
          <div className="tier2-progress-head">
            <span className="tier2-progress-title">
              {tier2.remainingCycles} more complete night{tier2.remainingCycles === 1 ? '' : 's'} to unlock multivariable models
            </span>
            <span className="mono-num tier2-progress-pct">{pct}%</span>
          </div>
          <div className="tier-progress-track" aria-hidden="true">
            <div className="tier-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="tier2-lock-explain">
            Multivariable Ridge regression, rolling-origin cross-validation, nonlinear sweet-spot curves, and Benjamini-Hochberg FDR control stay locked until N &ge; {tier2.requiredCycles} complete cycles so small-sample collinearity cannot manufacture overfit weights.
            {' '}({tier2.completeCycles}/{tier2.requiredCycles} child sleep cycles · {tier2.adultTrackedDays}/{tier2.requiredCycles} adult mood days.)
          </p>

          <div className="tier2-locked-list">
            {tier2.models.map((m) => (
              <div key={m.id} className="tier2-locked-row">
                <span className="tier2-locked-name">{m.title}</span>
                <span className="tier2-locked-meta mono-num">
                  {m.sampleN}/{m.requiredN}
                </span>
              </div>
            ))}
            <div className="tier2-locked-row">
              <span className="tier2-locked-name">
                Nonlinear Sweet-Spot Bins (Nap &amp; WW2)
              </span>
              <span className="tier2-locked-meta mono-num">
                {tier2.completeCycles}/{tier2.requiredCycles}
              </span>
            </div>
            <div className="tier2-locked-row">
              <span className="tier2-locked-name">
                Benjamini-Hochberg FDR Multiple-Testing Gate
              </span>
              <span className="tier2-locked-meta mono-num">
                {tier2.completeCycles}/{tier2.requiredCycles}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="insights-stack">
          <div className="tier2-fdr-banner">
            <span className="mono-num">
              BH-FDR gate across {tier2.fdrTestedCount} hypothesis tests:{' '}
              <strong>{tier2.fdrSignificantCount}</strong> survive at q &lt; 0.05
            </span>
          </div>

          {tier2.models.map((m) => (
            <article key={m.id} className="insight-card">
              <div className="insight-card-meta-row">
                <span className="confidence-badge high">Rolling-Origin CV Ridge</span>
                <span className="insight-sample-pill mono-num">
                  n={m.sampleN}
                  {m.selectedLambda !== null ? ` · lambda=${m.selectedLambda}` : ''}
                </span>
              </div>

              <div className="insight-card-head">
                <h3 className="insight-card-title">{m.title}</h3>
                {m.cvRSquaredPct !== null && (
                  <span
                    className={`delta-readout ${m.cvRSquaredPct >= 10 ? 'positive' : 'neutral'}`}
                  >
                    CV R² {m.cvRSquaredPct.toFixed(1)}%
                  </span>
                )}
              </div>

              <p className="insight-card-summary">{m.summary}</p>

              {m.unlocked && m.predictors.length > 0 && (
                <div className="tier2-coef-table">
                  <div className="tier2-coef-head">
                    <span>Predictor (controlled)</span>
                    <span>Std &beta;</span>
                    <span>Raw 95% CI</span>
                    <span>Sign%</span>
                  </div>
                  {m.predictors.slice(0, 6).map((p) => (
                    <div key={p.featureId} className="tier2-coef-row">
                      <span className="tier2-coef-lbl">{p.label}</span>
                      <span
                        className={`mono-num ${p.standardizedBeta > 0.05 ? 'positive' : p.standardizedBeta < -0.05 ? 'negative' : 'neutral'}`}
                      >
                        {p.standardizedBeta >= 0 ? '+' : ''}
                        {p.standardizedBeta.toFixed(2)}
                      </span>
                      <span className="mono-num tier2-coef-ci">
                        [{p.ciLow.toFixed(2)}, {p.ciHigh.toFixed(2)}]
                      </span>
                      <span className="mono-num">{p.bootstrapSignConsistencyPct}%</span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}

          {tier2.sweetSpots.map((sp) => (
            <article key={sp.id} className="insight-card">
              <div className="insight-card-meta-row">
                <span className={`confidence-badge ${sp.hasSignificantCurvature ? 'moderate' : 'early'}`}>
                  {sp.hasSignificantCurvature ? 'Curvature Confirmed' : 'No Curvature Yet'}
                </span>
                <span className="insight-sample-pill mono-num">
                  n={sp.n} · quad p={sp.quadraticPValue?.toFixed(3) ?? '—'}
                </span>
              </div>
              <div className="insight-card-head">
                <h3 className="insight-card-title">{sp.title}</h3>
                {sp.optimalBinLabel && (
                  <span className="delta-readout positive">{sp.optimalBinLabel}</span>
                )}
              </div>
              <p className="insight-card-summary">{sp.summary}</p>
              <div className="compare-table" style={{ marginTop: 6 }}>
                <div className="compare-head">
                  <span>{sp.xLabel}</span>
                  <span>n</span>
                  <span>Med {sp.yLabel}</span>
                  <span>Mean</span>
                </div>
                {sp.bins.map((b) => (
                  <div
                    key={b.label}
                    className={`compare-row ${b.label === sp.optimalBinLabel ? 'is-best' : ''}`}
                  >
                    <span className="compare-lbl mono-num">{b.label}</span>
                    <span className="compare-val mono-num">{b.n}</span>
                    <span className="compare-val mono-num">
                      {b.medianY}
                      {sp.yUnit}
                    </span>
                    <span className="compare-val mono-num">
                      {b.meanY}
                      {sp.yUnit}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
