import { useMemo, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import type {
  SleepActionRecommendation,
  SleepAnalyticsReport,
  SleepNightScoreTier,
} from '../../types/wellness'
import { formatSleepDuration } from '../../domain/sleepAnalytics'
import { simulateTonightOutcome } from '../../domain/sleepOptimizer'

interface SleepOptimizerPanelProps {
  analytics: SleepAnalyticsReport
  recommendations: SleepActionRecommendation[]
  mode?: 'overview' | 'factors' | 'simulator'
  onLoadSampleSleep?: () => Promise<void>
}

function tierLabel(tier: SleepNightScoreTier | null): string {
  if (tier === 'great') return 'Great'
  if (tier === 'good') return 'Good'
  if (tier === 'fair') return 'Fair'
  if (tier === 'rough') return 'Rough'
  return '—'
}

export function SleepOptimizerPanel({
  analytics,
  recommendations,
  mode = 'overview',
  onLoadSampleSleep,
}: SleepOptimizerPanelProps) {
  const fm = analytics.factorModel
  const [factorScope, setFactorScope] = useState<'controllable' | 'all'>('controllable')
  const [showAllPlaybook, setShowAllPlaybook] = useState(false)
  const [leverOverrides, setLeverOverrides] = useState<Record<string, boolean>>({})

  const visibleFactors = useMemo(() => {
    if (factorScope === 'controllable') {
      return fm.factors.filter((f) => f.controllable)
    }
    return fm.factors
  }, [fm.factors, factorScope])

  const activeSimFactors = useMemo(
    () => fm.factors.filter((f) => Math.abs(f.scoreDelta) >= 1).slice(0, 7),
    [fm.factors],
  )

  const baselineWalkingMin = useMemo(() => {
    const scored = analytics.nightMetrics.filter((m) => m.nightScore !== null)
    if (scored.length === 0) return 0
    return Math.round(scored.reduce((s, m) => s + m.totalWalkingMin, 0) / scored.length)
  }, [analytics.nightMetrics])

  const maxAbsDelta = useMemo(() => {
    const vals = visibleFactors.map((f) => Math.abs(f.scoreDelta))
    return Math.max(10, ...vals)
  }, [visibleFactors])

  const effectiveLeverState = useMemo(() => {
    const state: Record<string, boolean> = {}
    for (const f of activeSimFactors) {
      state[f.id] = leverOverrides[f.id] ?? true
    }
    return state
  }, [activeSimFactors, leverOverrides])

  const simResult = useMemo(
    () =>
      fm.ready && activeSimFactors.length > 0
        ? simulateTonightOutcome(fm, effectiveLeverState, baselineWalkingMin)
        : null,
    [fm, activeSimFactors.length, effectiveLeverState, baselineWalkingMin],
  )

  if (!fm.ready) {
    if (mode !== 'overview') return null
    return (
      <section className="band" aria-label="Sleep optimizer status">
        <div className="empty-state">
          <span className="section-kicker mono-num">{fm.sampleNights} / 4 nights</span>
          <h2 className="empty-state-title">Night scores unlock after 4 completed nights</h2>
          <p className="empty-state-text">
            Keep logging bedtime, naps, and wake-ups to see her quality score, ideal pre-bed wake window, and tonight’s playbook.
          </p>
          {analytics.nightsTracked === 0 && onLoadSampleSleep && (
            <button
              id="optimizer-load-sample-btn"
              type="button"
              className="secondary-btn"
              onClick={onLoadSampleSleep}
            >
              Load 14 Sample Days
            </button>
          )}
        </div>
      </section>
    )
  }

  const displayScore = fm.recent7dAvgScore ?? fm.avgScore ?? fm.baselineScore
  const showWalkingProjection = baselineWalkingMin >= 10

  if (mode === 'overview') {
    const shownRecs = showAllPlaybook ? recommendations : recommendations.slice(0, 4)

    return (
      <>
        <section className="band" aria-label="Night quality score summary">
          <div className="section-header">
            <h2 className="section-kicker">Night Quality · 7d Avg</h2>
            <span className="section-meta mono-num">
              {fm.sampleNights} nights · {fm.varianceExplainedPct ?? 0}% fit
            </span>
          </div>

          <div className="score-hero">
            <div className="score-hero-num-wrap">
              <span className="score-hero-num">{displayScore}</span>
              <span className="score-hero-denom mono-num">/100</span>
            </div>
            <div className="score-hero-meta mono-num">
              <span>Best {fm.bestNightScore ?? '—'}</span>
              <span>
                {fm.confidence === 'strong'
                  ? 'Strong signal'
                  : fm.confidence === 'moderate'
                    ? 'Moderate signal'
                    : 'Early signal'}
              </span>
            </div>
          </div>

          <div className="score-gauge-track" aria-hidden="true">
            <div
              className="score-gauge-fill"
              style={{ width: `${Math.max(4, Math.min(100, displayScore ?? 0))}%` }}
            />
          </div>
        </section>

        {recommendations.length > 0 && (
          <section className="band" aria-label="Tonight's sleep playbook">
            <div className="section-header">
              <h2 className="section-kicker">Tonight’s Playbook</h2>
              <span className="section-meta mono-num">{recommendations.length} targets</span>
            </div>

            <div className="playbook-list">
              {shownRecs.map((rec, idx) => (
                <div
                  key={rec.id}
                  className={`playbook-row ${rec.status === 'done' ? 'is-done' : ''}`}
                >
                  <span className="playbook-idx mono-num">
                    {rec.status === 'done' ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      String(idx + 1).padStart(2, '0')
                    )}
                  </span>
                  <div className="playbook-content">
                    <span className="playbook-row-title">{rec.title}</span>
                    <span className="playbook-target mono-num">
                      {rec.targetValue}
                      {rec.expectedScoreLift !== null && rec.expectedScoreLift >= 2
                        ? ` · +${rec.expectedScoreLift}`
                        : ''}
                    </span>
                    <p className="playbook-rationale">{rec.rationale}</p>
                  </div>
                </div>
              ))}
            </div>

            {recommendations.length > 4 && (
              <button
                type="button"
                className="secondary-btn"
                style={{ width: '100%', marginTop: 12 }}
                onClick={() => setShowAllPlaybook((v) => !v)}
              >
                {showAllPlaybook ? 'Show top 4' : `Show all ${recommendations.length} targets`}
              </button>
            )}
          </section>
        )}
      </>
    )
  }

  if (mode === 'factors') {
    return (
      <div className="settings-stack" style={{ gap: 20 }}>
        {fm.factors.length > 0 && (
          <div>
            <div className="section-header section-header-center">
              <h3 className="section-kicker">Score Impact</h3>
              <div className="underline-tabs compact" role="tablist" aria-label="Factor scope">
                <button
                  type="button"
                  role="tab"
                  aria-selected={factorScope === 'controllable'}
                  className={`underline-tab ${factorScope === 'controllable' ? 'active' : ''}`}
                  onClick={() => setFactorScope('controllable')}
                >
                  Levers
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={factorScope === 'all'}
                  className={`underline-tab ${factorScope === 'all' ? 'active' : ''}`}
                  onClick={() => setFactorScope('all')}
                >
                  All
                </button>
              </div>
            </div>

            <div>
              {visibleFactors.slice(0, 8).map((f) => {
                const barPct = Math.min(100, (Math.abs(f.scoreDelta) / maxAbsDelta) * 100)
                const isPos = f.scoreDelta > 0
                const isNeg = f.scoreDelta < 0
                return (
                  <div key={f.id} className="factor-row">
                    <div className="factor-row-head">
                      <span className="factor-row-label">
                        {f.label}
                        {!f.controllable && <span className="factor-context-note">Context</span>}
                      </span>
                      <span
                        className={`delta-readout ${isPos ? 'positive' : isNeg ? 'negative' : 'neutral'}`}
                      >
                        {isPos ? `+${f.scoreDelta}` : f.scoreDelta} pts
                      </span>
                    </div>

                    <div className="factor-bar-track" aria-hidden="true">
                      <div className="factor-bar-center" />
                      {f.scoreDelta !== 0 && (
                        <div
                          className={`factor-bar-fill ${isPos ? 'pos' : 'neg'}`}
                          style={
                            isPos
                              ? { left: '50%', width: `${barPct / 2}%` }
                              : { right: '50%', width: `${barPct / 2}%` }
                          }
                        />
                      )}
                    </div>

                    <div className="factor-row-action">{f.actionHint}</div>
                    <div className="factor-row-meta">{f.detail}</div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {fm.blueprint.length > 0 && (
          <div style={{ paddingTop: 14, borderTop: '1px solid var(--hairline)' }}>
            <div className="section-header">
              <h3 className="section-kicker">Best vs. Tough Nights</h3>
            </div>

            <div className="blueprint-table">
              <div className="blueprint-head">
                <span>Lever</span>
                <span>Best</span>
                <span>Tough</span>
              </div>
              {fm.blueprint.map((row) => (
                <div key={row.id} className="blueprint-row">
                  <span className="blueprint-lbl">{row.label}</span>
                  <span className="blueprint-best mono-num">{row.bestTarget}</span>
                  <span className="blueprint-rough mono-num">{row.roughTypical}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }

  if (!simResult || activeSimFactors.length === 0) {
    return <p className="corr-summary">Log more varied nights to enable the tonight simulator.</p>
  }

  return (
    <div>
      <div className="sim-summary-bar">
        <div>
          <span className="sim-score-big mono-num">{simResult.predictedScore}</span>
          <span className="section-meta" style={{ marginLeft: 8 }}>
            {tierLabel(simResult.tier)} ·{' '}
            <span className="mono-num">
              {simResult.deltaFromBaseline >= 0
                ? `+${simResult.deltaFromBaseline}`
                : simResult.deltaFromBaseline}{' '}
              vs avg
            </span>
          </span>
        </div>
        <div className="section-meta mono-num">
          {formatSleepDuration(simResult.estSleepMin)}
          {showWalkingProjection
            ? ` · ${formatSleepDuration(simResult.estWalkingMin)} walk`
            : ` · ${simResult.estWakings.toFixed(1)} wakes`}
        </div>
      </div>

      <div>
        {activeSimFactors.map((factor) => {
          const isOptimal = effectiveLeverState[factor.id] ?? true
          return (
            <div key={factor.id} className="sim-switch-row">
              <span className="sim-control-lbl">{factor.label}</span>
              <div className="inline-pill-pair">
                <button
                  type="button"
                  className={`inline-pill-btn ${isOptimal ? 'active-good' : ''}`}
                  onClick={() =>
                    setLeverOverrides((prev) => ({ ...prev, [factor.id]: true }))
                  }
                >
                  {factor.optimalLabel}
                </button>
                <button
                  type="button"
                  className={`inline-pill-btn ${!isOptimal ? 'active-alert' : ''}`}
                  onClick={() =>
                    setLeverOverrides((prev) => ({ ...prev, [factor.id]: false }))
                  }
                >
                  {factor.offTargetLabel}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
