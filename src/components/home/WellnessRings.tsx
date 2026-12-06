import { Check } from 'lucide-react'
import type { DailyRingsStatus, StreakSummary } from '../../types/wellness'

interface WellnessRingsProps {
  rings: DailyRingsStatus
  streak: StreakSummary
  onTapMove?: () => void
  onTapRestore?: () => void
  onTapReflect?: () => void
}

export function WellnessRings({
  rings,
  streak,
  onTapMove,
  onTapRestore,
  onTapReflect,
}: WellnessRingsProps) {
  const outerR = 18
  const midR = 13.5
  const innerR = 9

  const outerCirc = 2 * Math.PI * outerR
  const midCirc = 2 * Math.PI * midR
  const innerCirc = 2 * Math.PI * innerR

  const movePct = rings.moveDone ? 1 : 0.08
  const restorePct = rings.restoreDone ? 1 : 0.08
  const reflectPct = rings.reflectDone ? 1 : 0.08

  const heading =
    rings.ringsClosed === 3
      ? 'All 3 steady today'
      : rings.ringsClosed > 0
        ? `${rings.ringsClosed} of 3 closed`
        : 'Start today’s rhythm'

  const subline = streak.activeToday
    ? `${streak.currentStreak}-day streak protected`
    : 'Move, restore, or reflect with one tap'

  return (
    <section className="band band-rhythm" aria-label="Daily wellness rhythm">
      <div className="rhythm-summary-head">
        <div className="rhythm-summary-left">
          <div className="rings-svg-mini" aria-hidden="true">
            <svg width="44" height="44" viewBox="0 0 44 44">
              <g transform="rotate(-90 22 22)">
                <circle cx="22" cy="22" r={outerR} fill="none" stroke="var(--move-track)" strokeWidth="3.2" />
                <circle
                  className="ring-progress-circle"
                  cx="22"
                  cy="22"
                  r={outerR}
                  fill="none"
                  stroke="var(--move-solid)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray={outerCirc}
                  strokeDashoffset={outerCirc * (1 - movePct)}
                />

                <circle cx="22" cy="22" r={midR} fill="none" stroke="var(--restore-track)" strokeWidth="3.2" />
                <circle
                  className="ring-progress-circle"
                  cx="22"
                  cy="22"
                  r={midR}
                  fill="none"
                  stroke="var(--restore-solid)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray={midCirc}
                  strokeDashoffset={midCirc * (1 - restorePct)}
                />

                <circle cx="22" cy="22" r={innerR} fill="none" stroke="var(--reflect-track)" strokeWidth="3.2" />
                <circle
                  className="ring-progress-circle"
                  cx="22"
                  cy="22"
                  r={innerR}
                  fill="none"
                  stroke="var(--reflect-solid)"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeDasharray={innerCirc}
                  strokeDashoffset={innerCirc * (1 - reflectPct)}
                />
              </g>
            </svg>
          </div>
          <div className="rhythm-heading-group">
            <h2 className="rhythm-status-title">{heading}</h2>
            <span className="rhythm-status-sub">{subline}</span>
          </div>
        </div>
        <span className="rhythm-count-pill mono-num">{rings.ringsClosed}/3</span>
      </div>

      <div className="triad-grid">
        <button
          type="button"
          className={`triad-tile move ${rings.moveDone ? 'done' : ''}`}
          onClick={onTapMove}
        >
          <span className="triad-tile-top">
            <span className="pillar-dot move" />
            {rings.moveDone && (
              <span className="triad-check" aria-hidden="true">
                <Check size={14} strokeWidth={2.6} />
              </span>
            )}
          </span>
          <span className="triad-name">Move</span>
          <span className="triad-meta mono-num">
            {rings.moveDone ? `${rings.moveCount} logged` : 'Log'}
          </span>
        </button>

        <button
          type="button"
          className={`triad-tile restore ${rings.restoreDone ? 'done' : ''}`}
          onClick={onTapRestore}
        >
          <span className="triad-tile-top">
            <span className="pillar-dot restore" />
            {rings.restoreDone && (
              <span className="triad-check" aria-hidden="true">
                <Check size={14} strokeWidth={2.6} />
              </span>
            )}
          </span>
          <span className="triad-name">Restore</span>
          <span className="triad-meta mono-num">
            {rings.restoreDone ? `${rings.restoreCount} logged` : 'Log'}
          </span>
        </button>

        <button
          type="button"
          className={`triad-tile reflect ${rings.reflectDone ? 'done' : ''}`}
          onClick={onTapReflect}
        >
          <span className="triad-tile-top">
            <span className="pillar-dot reflect" />
            {rings.reflectDone && (
              <span className="triad-check" aria-hidden="true">
                <Check size={14} strokeWidth={2.6} />
              </span>
            )}
          </span>
          <span className="triad-name">Reflect</span>
          <span className="triad-meta mono-num">
            {rings.reflectDone ? `${rings.reflectCount} today` : 'Check in'}
          </span>
        </button>
      </div>
    </section>
  )
}
