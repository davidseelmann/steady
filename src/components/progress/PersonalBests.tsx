import type { PersonalBestItem } from '../../types/wellness'

interface PersonalBestsProps {
  items: PersonalBestItem[]
}

export function PersonalBests({ items }: PersonalBestsProps) {
  const hasAnyBest = items.some((item) => item.valueLabel !== '—')
  if (!hasAnyBest) {
    return null
  }

  return (
    <section className="band" aria-label="Personal bests and totals">
      <div className="section-header">
        <h2 className="section-kicker">Personal Highlights</h2>
      </div>

      <div className="highlights-ledger">
        {items.map((item) => (
          <div key={item.id} className="highlight-cell">
            <span className="highlight-val">{item.valueLabel}</span>
            <span className="highlight-lbl">{item.label}</span>
            <span className="highlight-sub">{item.subLabel}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
