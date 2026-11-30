import type { PersonalBestItem } from '../../types/wellness'

interface PersonalBestsProps {
  items: PersonalBestItem[]
}

export function PersonalBests({ items }: PersonalBestsProps) {
  return (
    <section className="surface-card" aria-label="Personal bests and totals">
      <div className="section-header">
        <h2 className="section-title">Personal Highlights</h2>
        <span className="section-subtitle">Home & outdoor</span>
      </div>

      <div className="pb-grid">
        {items.map((item) => (
          <div key={item.id} className="pb-item">
            <span className="pb-val">{item.valueLabel}</span>
            <span className="pb-label">{item.label}</span>
            <span className="pb-sub">{item.subLabel}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
