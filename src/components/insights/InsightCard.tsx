import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { InsightCard } from '../../domain/analytics'

interface InsightCardViewProps {
  card: InsightCard
  compact?: boolean
}

function confidenceLabel(conf: InsightCard['confidence']): string {
  switch (conf) {
    case 'high':
      return 'Strong'
    case 'moderate':
      return 'Promising'
    case 'early':
      return 'Early'
  }
}

export function InsightCardView({ card, compact = false }: InsightCardViewProps) {
  const [expanded, setExpanded] = useState(false)

  return (
    <article className={`accordion-row insight-row ${compact ? 'is-compact' : ''}`}>
      <button
        type="button"
        className="accordion-head"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span className="accordion-title-stack">
          <span className="accordion-title">{card.headline}</span>
          <span className="accordion-sub">
            {confidenceLabel(card.confidence)} · {card.sampleLabel}
          </span>
        </span>
        <span className="accordion-right">
          <span className={`impact-tag tone-${card.effectDirection} mono-num`}>
            {card.effectLabel}
          </span>
          {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </button>

      {expanded && (
        <div className="accordion-body">
          <p>{card.summary}</p>
          <div className="accordion-proof mono-num">
            <span>{card.math.testName}</span>
            {card.math.pValue !== null && <span>p = {card.math.pValue.toFixed(3)}</span>}
          </div>
        </div>
      )}
    </article>
  )
}
