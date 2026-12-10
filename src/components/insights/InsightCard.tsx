import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { ConfidenceLevel, InsightCard as InsightCardType } from '../../domain/analytics'

interface InsightCardProps {
  card: InsightCardType
  compact?: boolean
}

function confidenceLabel(c: ConfidenceLevel): string {
  if (c === 'high') return 'Strong pattern'
  if (c === 'moderate') return 'Clear pattern'
  return 'Early clue'
}

function formatPDisplay(p: number | null, method: 'exact' | 'mc' | 'none'): string {
  if (p === null || method === 'none') return 'n/a'
  const tag = method === 'exact' ? 'exact perm' : 'MC perm'
  if (p < 0.001) return `< 0.001 (${tag})`
  return `${p.toFixed(3)} (${tag})`
}

export function InsightCardView({ card, compact = false }: InsightCardProps) {
  const [mathOpen, setMathOpen] = useState(false)

  const toneClass =
    card.effectDirection === 'positive'
      ? 'positive'
      : card.effectDirection === 'negative'
        ? 'negative'
        : 'neutral'

  return (
    <article className={`insight-card ${compact ? 'is-compact' : ''}`}>
      <div className="insight-card-meta-row">
        <div className="insight-badges-left">
          <span className={`confidence-badge ${card.confidence}`}>
            {confidenceLabel(card.confidence)}
          </span>
          <span className="insight-sample-pill mono-num">{card.sampleLabel}</span>
        </div>
        <span className="insight-lag-pill">{card.directionLag}</span>
      </div>

      <div className="insight-card-head">
        <h3 className="insight-card-title">{card.headline}</h3>
        <span className={`delta-readout ${toneClass}`}>{card.effectLabel}</span>
      </div>

      <p className="insight-card-summary">{card.summary}</p>

      <div className="insight-card-footer">
        <button
          type="button"
          className="math-toggle-btn"
          aria-expanded={mathOpen}
          onClick={() => setMathOpen((v) => !v)}
        >
          <span>Details &amp; stats</span>
          {mathOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      </div>

      {mathOpen && (
        <div className="math-drawer">
          <div className="math-row">
            <span className="math-key">Test</span>
            <span className="math-val">{card.math.testName}</span>
          </div>
          <div className="math-row">
            <span className="math-key">Statistic</span>
            <span className="math-val mono-num">{card.math.statisticLabel}</span>
          </div>
          <div className="math-row">
            <span className="math-key">p-value</span>
            <span className="math-val mono-num">
              {formatPDisplay(card.math.pValue, card.math.pMethod)}
              {card.math.fdrQValue !== null && card.math.fdrQValue !== undefined
                ? ` · BH q=${card.math.fdrQValue.toFixed(3)}`
                : ''}
            </span>
          </div>
          <div className="math-row">
            <span className="math-key">CI</span>
            <span className="math-val mono-num">{card.math.ciLabel}</span>
          </div>
          <div className="math-row">
            <span className="math-key">Effect</span>
            <span className="math-val">{card.math.effectFormula}</span>
          </div>
          <div className="math-caveat">{card.math.caveat}</div>
        </div>
      )}
    </article>
  )
}
