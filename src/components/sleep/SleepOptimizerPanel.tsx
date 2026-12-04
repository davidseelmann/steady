import { useMemo, useState } from 'react'
import {
  CheckCircle2,
  Compass,
  Sliders,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react'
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
  onLoadSampleSleep,
}: SleepOptimizerPanelProps) {
  const fm = analytics.factorModel
  const [factorScope, setFactorScope] = useState<'controllable' | 'all'>('controllable')
  const [simOpen, setSimOpen] = useState(true)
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
    return (
      <section className="surface-card" aria-label="Sleep optimization factor model">
        <div className="section-header">
          <div>
            <h2 className="section-title">Sleep Optimizer</h2>
            <span className="section-subtitle">
              Multivariate factor model · needs 4+ completed nights
            </span>
          </div>
          <Compass size={17} color="var(--sleep-solid)" />
        </div>
        <div className="empty-state">
          <p className="empty-state-text">
            Log at least 4 completed nights ({fm.sampleNights}/4 so far) to unlock Night Quality
            Scores, a confounder-adjusted Factor Model, and personalized Tonight’s Playbook tips.
          </p>
          {analytics.nightsTracked === 0 && onLoadSampleSleep && (
            <button
              id="optimizer-load-sample-btn"
              type="button"
              className="secondary-btn"
              onClick={onLoadSampleSleep}
            >
              Load 14 Sample Days & Nights
            </button>
          )}
        </div>
      </section>
    )
  }

  const displayScore = fm.recent7dAvgScore ?? fm.avgScore ?? fm.baselineScore
  const scoreRingCircumference = 2 * Math.PI * 24
  const scoreRingDash = (displayScore / 100) * scoreRingCircumference
  const showWalkingProjection = baselineWalkingMin >= 10

  return (
    <>
      {/* 1. Night Quality Score Hero + Model Fit */}
      <section className="surface-card optimizer-hero-card" aria-label="Night quality score summary">
        <div className="optimizer-hero-row">
          <div className="optimizer-score-ring-wrap">
            <svg viewBox="0 0 60 60" className="optimizer-score-ring" aria-hidden="true">
              <circle
                cx="30"
                cy="30"
                r="24"
                fill="none"
                stroke="var(--bg-subtle)"
                strokeWidth="5"
              />
              <circle
                cx="30"
                cy="30"
                r="24"
                fill="none"
                stroke={
                  displayScore >= 80
                    ? 'var(--restore-solid)'
                    : displayScore >= 65
                      ? 'var(--sleep-solid)'
                      : displayScore >= 45
                        ? 'var(--reflect-solid)'
                        : 'var(--move-solid)'
                }
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={`${scoreRingDash.toFixed(1)} ${scoreRingCircumference.toFixed(1)}`}
                transform="rotate(-90 30 30)"
              />
            </svg>
            <div className="optimizer-score-ring-center">
              <span className="optimizer-score-num mono-num">{displayScore}</span>
              <span className="optimizer-score-sub">/100</span>
            </div>
          </div>

          <div className="optimizer-hero-copy">
            <div className="optimizer-hero-top">
              <h2 className="section-title">Night Quality Score</h2>
              <span className={`optimizer-conf-badge conf-${fm.confidence}`}>
                {fm.confidence === 'strong'
                  ? 'Strong fit'
                  : fm.confidence === 'moderate'
                    ? 'Moderate fit'
                    : 'Early signal'}
              </span>
            </div>
            <p className="optimizer-hero-meta">
              7d avg <strong className="mono-num">{displayScore}</strong> · Best{' '}
              <strong className="mono-num">{fm.bestNightScore ?? '—'}</strong> · Model explains{' '}
              <strong className="mono-num">{fm.varianceExplainedPct ?? 0}%</strong> of night-to-night
              variation ({fm.sampleNights} nights)
            </p>
            <span className="optimizer-weight-note">
              Weighted on walking effort (28) · sleep (25) · awake time (25) · wakings (12) · settling (10)
            </span>
          </div>
        </div>
      </section>

      {/* 2. Prescriptive "Tonight's Playbook" — What To Do */}
      {recommendations.length > 0 && (
        <section className="surface-card" aria-label="Tonight's sleep playbook">
          <div className="section-header">
            <div>
              <h2 className="section-title">Tonight’s Playbook</h2>
              <span className="section-subtitle">
                Prescriptive targets aligned with her best nights
              </span>
            </div>
            <Target size={17} color="var(--restore-solid)" />
          </div>

          <div className="playbook-list">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className={`playbook-item priority-${rec.priority} ${rec.status === 'done' ? 'is-done' : ''}`}
              >
                <div className="playbook-item-top">
                  <span className="playbook-item-title">
                    {rec.status === 'done' && (
                      <CheckCircle2 size={14} className="playbook-done-icon" />
                    )}
                    {rec.title}
                  </span>
                  <div className="playbook-badges">
                    <span className="playbook-target-pill mono-num">{rec.targetValue}</span>
                    {rec.expectedScoreLift !== null && rec.expectedScoreLift >= 2 && (
                      <span className="playbook-lift-pill mono-num">
                        +{rec.expectedScoreLift} pts
                      </span>
                    )}
                  </div>
                </div>
                <p className="playbook-rationale">{rec.rationale}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. Multivariate Factor Model (Ridge-Adjusted Score Impact) */}
      {fm.factors.length > 0 && (
        <section className="surface-card" aria-label="Multivariate sleep factor model">
          <div className="section-header" style={{ alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 className="section-title">What Moves Her Score</h2>
              <span className="section-subtitle">
                Confounder-adjusted impact
              </span>
            </div>
            <div
              className="sleep-chart-toggle compact-toggle"
              role="tablist"
              aria-label="Factor scope"
              style={{ flexShrink: 0 }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={factorScope === 'controllable'}
                className={`sleep-toggle-btn ${factorScope === 'controllable' ? 'active' : ''}`}
                onClick={() => setFactorScope('controllable')}
              >
                Levers
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={factorScope === 'all'}
                className={`sleep-toggle-btn ${factorScope === 'all' ? 'active' : ''}`}
                onClick={() => setFactorScope('all')}
              >
                All
              </button>
            </div>
          </div>

          <div className="factor-model-list">
            {visibleFactors.slice(0, 8).map((f) => {
              const barPct = Math.min(100, (Math.abs(f.scoreDelta) / maxAbsDelta) * 100)
              const isPos = f.scoreDelta > 0
              const isNeg = f.scoreDelta < 0
              return (
                <div key={f.id} className="factor-row">
                  <div className="factor-row-head">
                    <span className="factor-row-label">
                      {f.label}
                      {!f.controllable && <span className="factor-context-tag">Context</span>}
                    </span>
                    <span
                      className={`factor-row-delta mono-num ${isPos ? 'pos' : isNeg ? 'neg' : 'flat'}`}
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
        </section>
      )}

      {/* 4. Best-Nights Blueprint */}
      {fm.blueprint.length > 0 && (
        <section className="surface-card" aria-label="Best nights blueprint">
          <div className="section-header">
            <div>
              <h2 className="section-title">Best-Nights Blueprint</h2>
              <span className="section-subtitle">Top-scoring nights vs. toughest nights</span>
            </div>
            <TrendingUp size={16} color="var(--restore-solid)" />
          </div>

          <div className="blueprint-table">
            <div className="blueprint-head">
              <span>Lever</span>
              <span>Best nights</span>
              <span>Tough nights</span>
            </div>
            {fm.blueprint.map((row) => (
              <div key={row.id} className="blueprint-row">
                <span className="blueprint-lbl">{row.label}</span>
                <span className="blueprint-best mono-num">{row.bestTarget}</span>
                <span className="blueprint-rough mono-num">{row.roughTypical}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Dynamic Data-Backed "What-If Tonight" Simulator (100% synced with Factor Model & Playbook) */}
      {simResult && activeSimFactors.length > 0 && (
        <section className="surface-card" aria-label="What-if tonight sleep simulator">
          <div className="section-header" style={{ alignItems: 'center' }}>
            <div>
              <h2 className="section-title">What-If Tonight Simulator</h2>
              <span className="section-subtitle">
                Synced directly to her active factor model
              </span>
            </div>
            <button
              type="button"
              className="sleep-live-more-btn"
              onClick={() => setSimOpen((v) => !v)}
              aria-expanded={simOpen}
            >
              <Sliders size={12} />
              <span>{simOpen ? 'Hide' : 'Try'}</span>
            </button>
          </div>

          {/* Live Predicted Outcome Banner */}
          <div className={`sim-result-banner tier-${simResult.tier}`}>
            <div className="sim-score-block">
              <span className="sim-score-big mono-num">{simResult.predictedScore}</span>
              <div className="sim-score-meta">
                <span className="sim-tier-label">{tierLabel(simResult.tier)} night</span>
                <span className="sim-delta-label mono-num">
                  {simResult.deltaFromBaseline >= 0
                    ? `+${simResult.deltaFromBaseline}`
                    : simResult.deltaFromBaseline}{' '}
                  vs avg
                </span>
              </div>
            </div>
            <div className="sim-projections">
              <div className="sim-proj-item">
                <span className="sim-proj-val mono-num">
                  {formatSleepDuration(simResult.estSleepMin)}
                </span>
                <span className="sim-proj-lbl">Est. sleep</span>
              </div>
              {showWalkingProjection ? (
                <div className="sim-proj-item">
                  <span className="sim-proj-val mono-num">
                    {formatSleepDuration(simResult.estWalkingMin)}
                  </span>
                  <span className="sim-proj-lbl">Est. walk</span>
                </div>
              ) : (
                <div className="sim-proj-item">
                  <span className="sim-proj-val mono-num">{simResult.estWakings.toFixed(1)}</span>
                  <span className="sim-proj-lbl">Est. wakes</span>
                </div>
              )}
            </div>
          </div>

          {simOpen && (
            <div className="sim-controls-grid">
              {activeSimFactors.map((factor) => {
                const isOptimal = effectiveLeverState[factor.id] ?? true
                return (
                  <div key={factor.id} className="sim-control-row">
                    <span className="sim-control-lbl">{factor.label}</span>
                    <div className="sim-seg-group">
                      <button
                        type="button"
                        className={`sim-seg-btn ${isOptimal ? 'active-good' : ''}`}
                        onClick={() =>
                          setLeverOverrides((prev) => ({ ...prev, [factor.id]: true }))
                        }
                      >
                        {factor.optimalLabel}
                      </button>
                      <button
                        type="button"
                        className={`sim-seg-btn ${!isOptimal ? 'active-alert' : ''}`}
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
          )}

          <div className="sim-footnote">
            <Sparkles size={12} />
            <span>
              Only factors observed across her {fm.sampleNights} nights are shown — log varied
              dinner, bath, or solo nights to unlock more levers.
            </span>
          </div>
        </section>
      )}
    </>
  )
}
