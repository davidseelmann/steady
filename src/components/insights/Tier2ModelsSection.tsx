import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { Tier2Report } from '../../domain/analytics'

interface Tier2ModelsSectionProps {
  tier2: Tier2Report
  scope?: 'all' | 'sleep' | 'adult'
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

export function Tier2ModelsSection({ tier2, scope = 'all' }: Tier2ModelsSectionProps) {
  const [openMathIds, setOpenMathIds] = useState<Record<string, boolean>>({})

  const toggleMath = (id: string) => {
    setOpenMathIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const scopedModels =
    scope === 'sleep'
      ? tier2.models.filter((m) => m.id.startsWith('child_'))
      : scope === 'adult'
        ? tier2.models.filter((m) => m.id.startsWith('adult_'))
        : tier2.models
  const scopedSweetSpots = scope === 'adult' ? [] : tier2.sweetSpots

  const activeModels = scopedModels.filter((m) => m.unlocked && m.predictors.length > 0)
  const hasAnything = activeModels.length > 0 || scopedSweetSpots.length > 0

  if (!hasAnything) {
    if (tier2.completeCycles === 0) return null
    return (
      <section className="band" aria-label="Sweet spots and combined model">
        <div className="section-header">
          <h2 className="section-kicker">Sweet Spots &amp; Combined Model</h2>
          <span className="section-meta mono-num">
            {tier2.completeCycles}/{tier2.requiredCycles} nights
          </span>
        </div>
        <div className="compact-empty-note">
          Starts after {tier2.requiredCycles} complete nights ({tier2.remainingCycles} more to go).
        </div>
      </section>
    )
  }

  return (
    <section className="band" aria-label="Sweet spots and combined model">
      <div className="section-header section-header-center">
        <h2 className="section-kicker">Sweet Spots &amp; Combined Model</h2>
        <span className="section-meta mono-num">
          {tier2.completeCycles} nights
          {tier2.fdrSignificantCount > 0 ? ` · ${tier2.fdrSignificantCount} strong` : ''}
        </span>
      </div>

      <div className="insights-stack">
        {/* Visual Sweet-Spot Charts first — super scannable! */}
        {scopedSweetSpots.map((sp) => {
          const mathOpen = Boolean(openMathIds[sp.id])
          const maxBinY = Math.max(1, ...sp.bins.map((b) => Math.max(b.medianY, b.meanY)))

          return (
            <article key={sp.id} className="insight-card">
              <div className="insight-card-meta-row">
                <span className={`confidence-badge ${sp.hasSignificantCurvature ? 'high' : 'moderate'}`}>
                  {sp.hasSignificantCurvature ? 'Clear sweet spot' : 'Best range'}
                </span>
                <span className="insight-sample-pill mono-num">
                  {sp.n} nights
                  {sp.quadraticPValue !== null ? ` · p=${sp.quadraticPValue.toFixed(2)}` : ''}
                </span>
              </div>

              <div className="insight-card-head">
                <h3 className="insight-card-title">{sp.title}</h3>
                {sp.optimalBinLabel && (
                  <span className="delta-readout positive mono-num">{sp.optimalBinLabel}</span>
                )}
              </div>

              {/* Visual horizontal bin bars */}
              <div className="sweet-bars">
                {sp.bins.map((b) => {
                  const isBest = b.label === sp.optimalBinLabel
                  const pct = Math.max(6, Math.round((b.medianY / maxBinY) * 100))
                  return (
                    <div key={b.label} className={`sweet-bar-row ${isBest ? 'is-best' : ''}`}>
                      <span className="sweet-bar-lbl mono-num">{b.label}</span>
                      <div className="sweet-bar-track">
                        <div
                          className={`sweet-bar-fill ${isBest ? 'best' : ''}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="sweet-bar-val mono-num">
                        {Math.round(b.medianY)}
                        {sp.yUnit}
                        <small> ({b.n}n)</small>
                      </span>
                    </div>
                  )
                })}
              </div>

              <p className="insight-card-summary">{sp.summary}</p>

              {sp.quadraticPValue !== null && (
                <>
                  <div className="insight-card-footer">
                    <button
                      type="button"
                      className="math-toggle-btn"
                      aria-expanded={mathOpen}
                      onClick={() => toggleMath(sp.id)}
                    >
                      <span>Stats</span>
                      {mathOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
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

        {/* Combined Ridge Factor Models with visual effect bars */}
        {activeModels.map((m) => {
          const lowerIsBetter =
            m.id === 'child_latency' || m.id === 'child_waso' || m.id === 'child_carry'
          const sampleUnit = m.id.startsWith('adult') ? 'days' : 'nights'
          const mathOpen = Boolean(openMathIds[m.id])
          const topPredictors = m.predictors.slice(0, 5)
          const maxBeta = Math.max(0.35, ...topPredictors.map((p) => Math.abs(p.standardizedBeta)))

          return (
            <article key={m.id} className="insight-card">
              <div className="insight-card-meta-row">
                <span className="confidence-badge moderate">Combined Model</span>
                <span className="insight-sample-pill mono-num">
                  {m.sampleN} {sampleUnit}
                </span>
              </div>

              <div className="insight-card-head">
                <h3 className="insight-card-title">{m.title}</h3>
                {m.cvRSquaredPct !== null && (
                  <span
                    className={`delta-readout ${m.cvRSquaredPct >= 10 ? 'positive' : 'neutral'} mono-num`}
                  >
                    {m.cvRSquaredPct > 0
                      ? `Explains ${m.cvRSquaredPct.toFixed(0)}%`
                      : 'Early fit'}
                  </span>
                )}
              </div>

              <p className="insight-card-summary">{m.summary}</p>

              <div className="ridge-bars">
                {topPredictors.map((p) => {
                  const effect = formatPredictorEffect(p.standardizedBeta, lowerIsBetter)
                  const widthPct = Math.max(
                    6,
                    Math.min(100, (Math.abs(p.standardizedBeta) / maxBeta) * 100),
                  )
                  return (
                    <div key={p.featureId} className="ridge-bar-row">
                      <div className="ridge-bar-head">
                        <span className="tier2-coef-lbl">{p.label}</span>
                        <span className={`mono-num ${effect.tone}`} style={{ fontSize: '0.76rem', fontWeight: 700 }}>
                          {effect.label} · {p.bootstrapSignConsistencyPct}%
                        </span>
                      </div>
                      <div className="tornado-track">
                        <div
                          className={`tornado-fill ${
                            effect.tone === 'positive'
                              ? 'tier-solid'
                              : effect.tone === 'negative'
                                ? 'tier-danger'
                                : 'tier-noise'
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="insight-card-footer">
                <button
                  type="button"
                  className="math-toggle-btn"
                  aria-expanded={mathOpen}
                  onClick={() => toggleMath(m.id)}
                >
                  <span>Stats</span>
                  {mathOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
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
            </article>
          )
        })}
      </div>
    </section>
  )
}
