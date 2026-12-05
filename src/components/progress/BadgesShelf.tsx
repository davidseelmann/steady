import { useState } from 'react'
import { Check } from 'lucide-react'
import type { MilestoneBadge } from '../../types/wellness'

interface BadgesShelfProps {
  badges: MilestoneBadge[]
}

export function BadgesShelf({ badges }: BadgesShelfProps) {
  const [expanded, setExpanded] = useState(false)
  const unlockedCount = badges.filter((b) => b.unlocked).length
  const visible = expanded ? badges : badges.slice(0, 4)

  return (
    <section className="band" aria-label="Milestone badges">
      <div className="section-header">
        <h2 className="section-kicker">Milestones</h2>
        <span className="section-meta mono-num">
          {unlockedCount}/{badges.length} unlocked
        </span>
      </div>

      <div className="milestones-list">
        {visible.map((badge) => (
          <div
            key={badge.id}
            className={`milestone-row ${badge.unlocked ? 'unlocked' : 'locked'}`}
          >
            <div className="milestone-main">
              <span className="milestone-title">
                {badge.unlocked && <Check size={14} strokeWidth={2.5} color="var(--restore-solid)" />}
                <span>{badge.title}</span>
              </span>
              <span className="milestone-desc">{badge.description}</span>
            </div>
            <span className="milestone-prog mono-num">{badge.progressLabel}</span>
          </div>
        ))}
      </div>

      {badges.length > 4 && (
        <button
          type="button"
          className="secondary-btn"
          style={{ width: '100%', marginTop: 12 }}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? 'Show fewer' : `Show all ${badges.length} milestones`}
        </button>
      )}
    </section>
  )
}
