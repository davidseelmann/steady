import { useState } from 'react'
import { ChevronDown, ChevronUp, Lock, Unlock } from 'lucide-react'
import type { Tier2Report } from '../../domain/analytics'

interface Tier2ModelsSectionProps {
  tier2: Tier2Report
}

function formatPredictorEffect(beta: number, lowerIsBetter: boolean): {
  label: string
  tone: 'positive' | 'negative' | 'neutral'
} {
  const absB = Math.abs(beta)
  const dir = beta >= 0 ? '↑' : '↓'
  const strength =
    absB >= 0.4 ? 'Strong' : absB >= 0.2 ? 'Moderate' : absB >= 0.08 ? 'Slight' : 'Minimal'
  const label = strength === 'Minimal' ? 'Minimal' : `${dir} ${strength}`
  const isHelpful = lowerIsBetter ? beta < -0.05 : beta > 0.05
  const isUnhelpful = lowerIsBetter ? beta > 0.05 : beta < -0.05
  return {
    label,
    tone: isHelpful ? 'positive' : isUnhelpful ? 'negative' : 'neutral',
  }
}

export function Tier2ModelsSection({ tier2 }: Tier2ModelsSectionProps) {
  const [openMathIds, setOpenMathIds] = useState<Record<string, boolean>>({})
  const pct = Math.min(100, Math.round((tier2.completeCycles / tier2.requiredCycles) * 100))

  const toggleMath = (id: string) => {
    setOpenMathIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <section className="band" aria-label="Deeper patterns">
      <div className="section-header section-header-center">
        <h2 className="section-kicker">Deeper Patterns ({tier2.requiredCycles}+ Nights)</h2>
        <span className={`tier-pill ${tier2.unlocked ? 'tier-2' : 'tier-locked'}`}>
          {tier2.unlocked ? <Unlock size={12} /> : <Lock size={12} />}
          <span>
            {tier2.unlocked
              ? 'Active'
              : `Unlocks at ${tier2.requiredCycles} nights (${tier2.completeCycles}/${tier2.requiredCycles})`}
          </span>
        </span>
      </div>

      {!tier2.unlocked ? (
        <div className="tier2-lock-card">
          <div className="tier2-progress-head">
            <span className="tier2-progress-title">
              {tier2.remainingCycles} more complete night{tier2.remainingCycles === 1 ? '' : 's'} to unlock deeper patterns
            </span>
            <span className="mono-num tier2-progress-pct">{pct}%</span>
          </div>
          <div className="tier-progress-track" aria-hidden="true">
            <div className="tier-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <p className="tier2-lock-explain">
            At {tier2.requiredCycles} complete nights, Steady compares all factors at once (nap length, bedtime timing, daycare, illness, and more) to separate real drivers from coincidence — and finds ideal sweet-spot ranges. ({tier2.completeCycles}/{tier2.requiredCycles} sleep nights · {tier2.adultTrackedDays}/{tier2.requiredCycles} mood days.)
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
                Best nap &amp; bedtime sweet spots
              </span>
              <span className="tier2-locked-meta mono-num">
                {tier2.completeCycles}/{tier2.requiredCycles}
              </span>
            </div>
            <div className="tier2-locked-row">
              <span className="tier2-locked-name">
                False-alarm filter across all patterns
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
              <strong>{tier2.fdrSignificantCount}</strong> of {tier2.fdrTestedCount} patterns passed strict reliability checks
            </span>
          </div>

          {tier2.models.map((m) => {
            const lowerIsBetter = m.id === 'child_latency' || m.id === 'child_waso'
            const sampleUnit = m.id.startsWith('adult') ? 'days' : 'nights'
            const mathOpen = Boolean(openMathIds[m.id])

            return (
              <article key={m.id} className="insight-card">
                <div className="insight-card-meta-row">
                  <span className="confidence-badge high">Combined Model</span>
                  <span className="insight-sample-pill mono-num">
                    {m.sampleN} {sampleUnit}
                  </span>
                </div>

                <div className="insight-card-head">
                  <h3 className="insight-card-title">{m.title}</h3>
                  {m.cvRSquaredPct !== null && (
                    <span
                      className={`delta-readout ${m.cvRSquaredPct >= 10 ? 'positive' : 'neutral'}`}
                    >
                      {m.cvRSquaredPct > 0
                        ? `Explains ${m.cvRSquaredPct.toFixed(0)}%`
                        : 'Weak link so far'}
                    </span>
                  )}
                </div>

                <p className="insight-card-summary">{m.summary}</p>

                {m.unlocked && m.predictors.length > 0 && (
                  <div className="tier2-coef-table">
                    <div className="tier2-coef-head">
                      <span>Factor</span>
                      <span>Effect</span>
                      <span>Reliability</span>
                    </div>
                    {m.predictors.slice(0, 6).map((p) => {
                      const effect = formatPredictorEffect(p.standardizedBeta, lowerIsBetter)
                      return (
                        <div key={p.featureId} className="tier2-coef-row">
                          <span className="tier2-coef-lbl">{p.label}</span>
                          <span className={`mono-num ${effect.tone}`}>{effect.label}</span>
                          <span className="mono-num tier2-coef-ci">
                            {p.bootstrapSignConsistencyPct}% steady
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                {m.unlocked && (
                  <>
                    <div className="insight-card-footer">
                      <button
                        type="button"
                        className="math-toggle-btn"
                        aria-expanded={mathOpen}
                        onClick={() => toggleMath(m.id)}
                      >
                        <span>Details &amp; stats</span>
                        {mathOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                    </div>

                    {mathOpen && (
                      <div className="math-drawer">
                        <div className="math-row">
                          <span className="math-key">Model</span>
                          <span className="math-val">Rolling-Origin CV Ridge</span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">CV R²</span>
                          <span className="math-val mono-num">
                            {m.cvRSquaredPct !== null ? `${m.cvRSquaredPct.toFixed(1)}%` : '—'}
                            {m.selectedLambda !== null ? ` · lambda=${m.selectedLambda}` : ''}
                          </span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">RMSE</span>
                          <span className="math-val mono-num">
                            {m.cvRmse !== null ? m.cvRmse.toFixed(2) : '—'} vs baseline{' '}
                            {m.baselineRmse !== null ? m.baselineRmse.toFixed(2) : '—'}
                          </span>
                        </div>

                        {m.predictors.length > 0 && (
                          <div className="tier2-math-table">
                            <div className="tier2-math-head">
                              <span>Predictor</span>
                              <span>Std &beta;</span>
                              <span>Raw 95% CI</span>
                              <span>Sign%</span>
                            </div>
                            {m.predictors.slice(0, 6).map((p) => (
                              <div key={`math_${p.featureId}`} className="tier2-math-row">
                                <span className="tier2-coef-lbl">{p.label}</span>
                                <span className="mono-num">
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
                      </div>
                    )}
                  </>
                )}
              </article>
            )
          })}

          {tier2.sweetSpots.map((sp) => {
            const mathOpen = Boolean(openMathIds[sp.id])
            return (
              <article key={sp.id} className="insight-card">
                <div className="insight-card-meta-row">
                  <span className={`confidence-badge ${sp.hasSignificantCurvature ? 'moderate' : 'early'}`}>
                    {sp.hasSignificantCurvature ? 'Sweet spot found' : 'No clear sweet spot yet'}
                  </span>
                  <span className="insight-sample-pill mono-num">{sp.n} nights</span>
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
                    <span>Nights</span>
                    <span>Typical</span>
                    <span>Avg</span>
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

                {sp.quadraticPValue !== null && (
                  <>
                    <div className="insight-card-footer">
                      <button
                        type="button"
                        className="math-toggle-btn"
                        aria-expanded={mathOpen}
                        onClick={() => toggleMath(sp.id)}
                      >
                        <span>Details &amp; stats</span>
                        {mathOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                    </div>
                    {mathOpen && (
                      <div className="math-drawer">
                        <div className="math-row">
                          <span className="math-key">Test</span>
                          <span className="math-val">Quadratic curvature permutation</span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">p-value</span>
                          <span className="math-val mono-num">
                            {sp.quadraticPValue.toFixed(3)}
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
