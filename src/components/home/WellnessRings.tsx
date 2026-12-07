import type { DailyRingsStatus } from '../../types/wellness'

interface WellnessRingsProps {
  rings: DailyRingsStatus
  onTapMove?: () => void
  onTapRestore?: () => void
  onTapReflect?: () => void
}

export function WellnessRings({
  rings,
  onTapMove,
  onTapRestore,
  onTapReflect,
}: WellnessRingsProps) {
  const heading =
    rings.ringsClosed === 3
      ? 'All 3 closed'
      : rings.ringsClosed > 0
        ? `${rings.ringsClosed} of 3 closed`
        : 'Start today’s rhythm'

  return (
    <section className="band" aria-label="Daily wellness rhythm">
      <div className="rhythm-strip-head">
        <h2 className="rhythm-status-title">{heading}</h2>
        <span className="rhythm-count-meta tnum">{rings.ringsClosed}/3</span>
      </div>

      <div className="rhythm-triad-bar">
        <button
          type="button"
          className={`triad-cell move ${rings.moveDone ? 'done' : ''}`}
          onClick={onTapMove}
        >
          <span className="triad-name">Move</span>
          <span className="triad-meta tnum">
            {rings.moveDone ? `${rings.moveCount} logged` : '+ Log'}
          </span>
        </button>

        <button
          type="button"
          className={`triad-cell restore ${rings.restoreDone ? 'done' : ''}`}
          onClick={onTapRestore}
        >
          <span className="triad-name">Restore</span>
          <span className="triad-meta tnum">
            {rings.restoreDone ? `${rings.restoreCount} logged` : '+ Log'}
          </span>
        </button>

        <button
          type="button"
          className={`triad-cell reflect ${rings.reflectDone ? 'done' : ''}`}
          onClick={onTapReflect}
        >
          <span className="triad-name">Reflect</span>
          <span className="triad-meta tnum">
            {rings.reflectDone ? `${rings.reflectCount} today` : '+ Check in'}
          </span>
        </button>
      </div>
    </section>
  )
}
