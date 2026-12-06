import type { DailyRingsStatus, LevelSummary, StreakSummary } from '../../types/wellness'

interface WellnessRingsProps {
  rings: DailyRingsStatus
  level: LevelSummary
  streak: StreakSummary
  onTapMove?: () => void
  onTapRestore?: () => void
  onTapReflect?: () => void
}

export function WellnessRings({
  rings,
  level,
  streak,
  onTapMove,
  onTapRestore,
  onTapReflect,
}: WellnessRingsProps) {
  const outerR = 34
  const midR = 26
  const innerR = 18

  const outerCirc = 2 * Math.PI * outerR
  const midCirc = 2 * Math.PI * midR
  const innerCirc = 2 * Math.PI * innerR

  const movePct = rings.moveDone ? 1 : 0.06
  const restorePct = rings.restoreDone ? 1 : 0.06
  const reflectPct = rings.reflectDone ? 1 : 0.06

  return (
    <section className="band band-rhythm" aria-label="Daily wellness rhythm">
      <div className="rhythm-hero">
        <div className="rings-svg-wrap">
          <svg width="82" height="82" viewBox="0 0 82 82" aria-hidden="true">
            <g transform="rotate(-90 41 41)">
              <circle cx="41" cy="41" r={outerR} fill="none" stroke="var(--move-track)" strokeWidth="5.5" />
              <circle
                className="ring-progress-circle"
                cx="41"
                cy="41"
                r={outerR}
                fill="none"
                stroke="var(--move-solid)"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={outerCirc}
                strokeDashoffset={outerCirc * (1 - movePct)}
              />

              <circle cx="41" cy="41" r={midR} fill="none" stroke="var(--restore-track)" strokeWidth="5.5" />
              <circle
                className="ring-progress-circle"
                cx="41"
                cy="41"
                r={midR}
                fill="none"
                stroke="var(--restore-solid)"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={midCirc}
                strokeDashoffset={midCirc * (1 - restorePct)}
              />

              <circle cx="41" cy="41" r={innerR} fill="none" stroke="var(--reflect-track)" strokeWidth="5.5" />
              <circle
                className="ring-progress-circle"
                cx="41"
                cy="41"
                r={innerR}
                fill="none"
                stroke="var(--reflect-solid)"
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={innerCirc}
                strokeDashoffset={innerCirc * (1 - reflectPct)}
              />
            </g>
          </svg>

          <div className="rings-center-label">
            <span className="rings-center-count">{rings.ringsClosed}/3</span>
          </div>
        </div>

        <div className="rings-legend">
          <button type="button" className="pillar-row-btn" onClick={onTapMove}>
            <span className="pillar-left">
              <span className="pillar-dot move" />
              <span className="pillar-name">Move</span>
            </span>
            <span className={`pillar-status mono-num ${rings.moveDone ? 'done' : ''}`}>
              {rings.moveDone ? `${rings.moveCount} logged` : 'Log'}
            </span>
          </button>

          <button type="button" className="pillar-row-btn" onClick={onTapRestore}>
            <span className="pillar-left">
              <span className="pillar-dot restore" />
              <span className="pillar-name">Restore</span>
            </span>
            <span className={`pillar-status mono-num ${rings.restoreDone ? 'done' : ''}`}>
              {rings.restoreDone ? `${rings.restoreCount} logged` : 'Log'}
            </span>
          </button>

          <button type="button" className="pillar-row-btn" onClick={onTapReflect}>
            <span className="pillar-left">
              <span className="pillar-dot reflect" />
              <span className="pillar-name">Reflect</span>
            </span>
            <span className={`pillar-status mono-num ${rings.reflectDone ? 'done' : ''}`}>
              {rings.reflectDone ? `${rings.reflectCount} today` : 'Check in'}
            </span>
          </button>
        </div>
      </div>

      <div className="level-strip">
        <div className="level-strip-top">
          <span className="level-badge-label">
            Lv. {level.level} · {level.title}
          </span>
          <span className="level-xp-text mono-num">
            {level.currentLevelXp}/{level.nextLevelXp} XP
            {streak.activeToday ? ' · Safe today' : ''}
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
    </section>
  )
}
