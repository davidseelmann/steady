import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { Tier2Report } from '../../domain/analytics'

interface Tier2ModelsSectionProps {
  tier2: Tier2Report
  scope?: 'all' | 'sleep' | 'adult'
}

export function Tier2ModelsSection({ tier2, scope = 'all' }: Tier2ModelsSectionProps) {
  const scopedModels = (
    scope === 'sleep'
      ? tier2.models.filter((m) => m.id.startsWith('child_'))
      : scope === 'adult'
        ? tier2.models.filter((m) => m.id.startsWith('adult_'))
        : tier2.models
  ).filter((m) => m.unlocked && m.predictors.length > 0)

  const scopedSweetSpots = scope === 'adult' ? [] : tier2.sweetSpots

  const tabs = [
    ...scopedModels.map((m) => ({
      id: m.id,
      label:
        m.id === 'child_night_score'
          ? 'Score'
          : m.id === 'child_latency'
            ? 'Settling'
            : m.id === 'child_waso'
              ? 'Wakings'
              : m.id === 'child_carry'
                ? 'Carry'
                : m.id === 'adult_energy'
                  ? 'Energy'
                  : 'Mood',
    })),
    ...(scopedSweetSpots.length > 0 ? [{ id: 'sweet_spots', label: 'Ranges' }] : []),
  ]

  const [selectedTab, setSelectedTab] = useState<string>(tabs[0]?.id ?? '')
  const [showSummary, setShowSummary] = useState(false)

  if (tabs.length === 0) {
    if (tier2.completeCycles === 0) return null
    return (
      <section className="band" aria-label="Combined models">
        <div className="section-header">
          <h2 className="section-kicker">Statistical Models</h2>
          <span className="section-meta mono-num">
            {tier2.completeCycles}/{tier2.requiredCycles} nights
          </span>
        </div>
        <p className="compact-empty-note">
          Combined models unlock after {tier2.requiredCycles} complete nights ({tier2.remainingCycles} more to go).
        </p>
      </section>
    )
  }

  const activeId = tabs.some((t) => t.id === selectedTab) ? selectedTab : tabs[0].id
  const activeModel = scopedModels.find((m) => m.id === activeId) ?? null

  return (
    <section className="band" aria-label="Statistical models explorer">
      <div className="section-header">
        <h2 className="section-kicker">Statistical Models</h2>
        <span className="section-meta mono-num">{tier2.completeCycles} nights</span>
      </div>

      <div className="scroll-strip" role="tablist" aria-label="Choose model" style={{ marginBottom: 14 }}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={activeId === t.id}
            className={`filter-pill ${activeId === t.id ? 'active' : ''}`}
            onClick={() => {
              setSelectedTab(t.id)
              setShowSummary(false)
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeId === 'sweet_spots' ? (
        <div className="model-panel">
          {scopedSweetSpots.map((sp) => {
            const maxBinY = Math.max(1, ...sp.bins.map((b) => Math.max(b.medianY, b.meanY)))
            return (
              <div key={sp.id} className="sweet-block">
                <div className="model-head">
                  <span className="model-title">{sp.title}</span>
                  {sp.optimalBinLabel && (
                    <span className="impact-tag tone-positive mono-num">{sp.optimalBinLabel}</span>
                  )}
                </div>
                <div className="sweet-bars">
                  {sp.bins.map((b) => {
                    const isBest = b.label === sp.optimalBinLabel
                    const pct = Math.max(8, Math.round((b.medianY / maxBinY) * 100))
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
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      ) : activeModel ? (
        <div className="model-panel">
          <div className="model-head">
            <span className="model-title">{activeModel.title}</span>
            <span className="section-meta mono-num">
              {activeModel.cvRSquaredPct !== null ? `R² ${activeModel.cvRSquaredPct}%` : `${activeModel.sampleN}n`}
            </span>
          </div>

          <div className="dual-tag-matrix">
            {activeModel.predictors.slice(0, 6).map((pred) => {
              const lowerIsBetter =
                activeModel.id === 'child_latency' ||
                activeModel.id === 'child_waso' ||
                activeModel.id === 'child_carry'
              const magPct = Math.min(100, Math.abs(pred.standardizedBeta) * 115)
              const isPos = lowerIsBetter ? pred.standardizedBeta < 0 : pred.standardizedBeta > 0
              return (
                <div key={pred.featureId} className="dual-bar-line model-bar">
                  <span className="model-pred-lbl">{pred.label}</span>
                  <div className="factor-bar-track">
                    <div className="factor-bar-center" />
                    <div
                      className={`factor-bar-fill ${isPos ? 'pos' : 'neg'}`}
                      style={
                        pred.standardizedBeta >= 0
                          ? { left: '50%', width: `${magPct / 2}%` }
                          : { right: '50%', width: `${magPct / 2}%` }
                      }
                    />
                  </div>
                  <span className={`dual-bar-num mono-num ${isPos ? 'positive' : 'negative'}`}>
                    {pred.standardizedBeta >= 0 ? '+' : ''}
                    {pred.standardizedBeta.toFixed(2)}
                  </span>
                </div>
              )
            })}
          </div>

          <button
            type="button"
            className="model-summary-toggle"
            onClick={() => setShowSummary((s) => !s)}
          >
            <span>Model summary</span>
            {showSummary ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {showSummary && <p className="chart-caption">{activeModel.summary}</p>}
        </div>
      ) : null}
    </section>
  )
}
