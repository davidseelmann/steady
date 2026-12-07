import { useState } from 'react'
import { Check } from 'lucide-react'
import type { LevelSummary, MilestoneBadge } from '../../types/wellness'

interface BadgesShelfProps {
  badges: MilestoneBadge[]
  level: LevelSummary
}

export function BadgesShelf({ badges, level }: BadgesShelfProps) {
  const [expanded, setExpanded] = useState(false)
  const unlockedCount = badges.filter((b) => b.unlocked).length
  const visible = expanded ? badges : badges.slice(0, 4)

  return (
    <section className="band" aria-label="Milestone badges and level">
      <div className="section-header">
        <h2 className="section-kicker">Milestones</h2>
        <span className="section-meta tnum">
          {unlockedCount}/{badges.length} unlocked
        </span>
      </div>

      <div className="level-inline-strip" aria-label="Rhythm level">
        <div className="level-strip-top">
          <span className="level-badge-label">
            Lv. {level.level} · {level.title}
          </span>
          <span className="level-xp-text tnum">
            {level.currentLevelXp}/{level.nextLevelXp} XP
          </span>
        </div>
        <div
          className="xp-bar-track"
          role="progressbar"
          aria-valuenow={level.progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="xp-bar-fill" style={{ width: `${Math.max(3, level.progressPct)}%` }} />
        </div>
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
            <span className="milestone-prog tnum">{badge.progressLabel}</span>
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
