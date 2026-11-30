import { Award, Lock } from 'lucide-react'
import type { MilestoneBadge } from '../../types/wellness'

interface BadgesShelfProps {
  badges: MilestoneBadge[]
}

export function BadgesShelf({ badges }: BadgesShelfProps) {
  const unlockedCount = badges.filter((b) => b.unlocked).length

  return (
    <section className="surface-card" aria-label="Milestone badges">
      <div className="section-header">
        <h2 className="section-title">Milestones</h2>
        <span className="section-subtitle mono-num">
          {unlockedCount} / {badges.length} unlocked
        </span>
      </div>

      <div className="badges-list">
        {badges.map((badge) => (
          <div
            key={badge.id}
            className={`badge-tile ${badge.unlocked ? 'unlocked' : ''}`}
          >
            <div className="badge-top">
              <span className="badge-title">{badge.title}</span>
              {badge.unlocked ? (
                <Award size={16} color="var(--reflect-solid)" />
              ) : (
                <Lock size={14} color="var(--ink-muted)" />
              )}
            </div>
            <p className="badge-desc">{badge.description}</p>
            <span className="badge-prog">{badge.progressLabel}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
