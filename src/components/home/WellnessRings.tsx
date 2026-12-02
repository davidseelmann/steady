import type { DailyRingsStatus, LevelSummary, StreakSummary } from '../../types/wellness'

interface WellnessRingsProps {
  rings: DailyRingsStatus
  level: LevelSummary
  streak: StreakSummary
}

export function WellnessRings({ rings, level, streak }: WellnessRingsProps) {
  const outerR = 50
  const midR = 37
  const innerR = 24

  const outerCirc = 2 * Math.PI * outerR
  const midCirc = 2 * Math.PI * midR
  const innerCirc = 2 * Math.PI * innerR

  // Show subtle starter nub (8%) when 0 so tracks feel alive, 100% when closed
  const movePct = rings.moveDone ? 1 : 0.06
  const restorePct = rings.restoreDone ? 1 : 0.06
  const reflectPct = rings.reflectDone ? 1 : 0.06

  return (
    <section className="surface-card" aria-label="Daily wellness rings">
      <div className="rings-hero">
        <div className="rings-svg-wrap">
          <svg width="124" height="124" viewBox="0 0 124 124">
            <g transform="rotate(-90 62 62)">
              {/* Move Ring (Outer) */}
              <circle
                cx="62"
                cy="62"
                r={outerR}
                fill="none"
                stroke="var(--move-track)"
                strokeWidth="9"
              />
              <circle
                className="ring-progress-circle"
                cx="62"
                cy="62"
                r={outerR}
                fill="none"
                stroke="var(--move-solid)"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={outerCirc}
                strokeDashoffset={outerCirc * (1 - movePct)}
              />

              {/* Restore Ring (Middle) */}
              <circle
                cx="62"
                cy="62"
                r={midR}
                fill="none"
                stroke="var(--restore-track)"
                strokeWidth="9"
              />
              <circle
                className="ring-progress-circle"
                cx="62"
                cy="62"
                r={midR}
                fill="none"
                stroke="var(--restore-solid)"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={midCirc}
                strokeDashoffset={midCirc * (1 - restorePct)}
              />

              {/* Reflect Ring (Inner) */}
              <circle
                cx="62"
                cy="62"
                r={innerR}
                fill="none"
                stroke="var(--reflect-track)"
                strokeWidth="9"
              />
              <circle
                className="ring-progress-circle"
                cx="62"
                cy="62"
                r={innerR}
                fill="none"
                stroke="var(--reflect-solid)"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={innerCirc}
                strokeDashoffset={innerCirc * (1 - reflectPct)}
              />
            </g>
          </svg>

          <div className="rings-center-label">
            <span className="rings-center-count">{rings.ringsClosed}/3</span>
            <span className="rings-center-sub">rings</span>
          </div>
        </div>

        <div className="rings-legend">
          <div className="ring-legend-row">
            <div className="ring-legend-left">
              <span className="ring-dot move" />
              <span className="ring-name">Move</span>
            </div>
            <span className="ring-status">
              {rings.moveDone
                ? `${rings.moveCount} logged`
                : 'Strength or run'}
            </span>
          </div>

          <div className="ring-legend-row">
            <div className="ring-legend-left">
              <span className="ring-dot restore" />
              <span className="ring-name">Restore</span>
            </div>
            <span className="ring-status">
              {rings.restoreDone
                ? `${rings.restoreCount} logged`
                : 'Stretch or sit'}
            </span>
          </div>

          <div className="ring-legend-row">
            <div className="ring-legend-left">
              <span className="ring-dot reflect" />
              <span className="ring-name">Reflect</span>
            </div>
            <span className="ring-status">
              {rings.reflectDone
                ? `${rings.reflectCount} check-in${rings.reflectCount === 1 ? '' : 's'}`
                : 'Mood check-in'}
            </span>
          </div>
        </div>
      </div>

      <div className="level-strip">
        <div className="level-strip-top">
          <span className="level-badge-label">
            Lv. {level.level} · {level.title}
          </span>
          <span className="level-xp-text mono-num">
            {streak.activeToday
              ? 'Streak safe today'
              : `${level.currentLevelXp}/${level.nextLevelXp} XP`}
          </span>
        </div>
        <div className="xp-bar-track" role="progressbar" aria-valuenow={level.progressPct} aria-valuemin={0} aria-valuemax={100}>
          <div className="xp-bar-fill" style={{ width: `${Math.max(4, level.progressPct)}%` }} />
        </div>
      </div>
    </section>
  )
}
