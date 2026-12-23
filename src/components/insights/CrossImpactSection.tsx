import { useState } from 'react'
import { formatMinutesAsDuration, type CrossStreamPair, type RigorousAnalyticsReport } from '../../domain/analytics'
import { parseLocalDateKey } from '../../domain/dateUtils'
import { InsightCardView } from './InsightCard'

interface CrossImpactSectionProps {
  report: RigorousAnalyticsReport
}

function formatShortMonthDay(dateKey: string): string {
  return parseLocalDateKey(dateKey).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

export function CrossImpactSection({ report }: CrossImpactSectionProps) {
  const { crossImpact } = report
  const [selectedNightKey, setSelectedNightKey] = useState<string | null>(null)

  if (crossImpact.pairedNights === 0) {
    return (
      <section className="band" aria-label="How her sleep affects your day">
        <div className="section-header">
          <h2 className="section-kicker">How Her Sleep Affects Your Day</h2>
          <span className="section-meta tnum">0 nights</span>
        </div>
        <p className="empty-state-text">
          Log her overnight sleep and your next-day mood or workouts to see how rough nights affect your energy and exercise.
        </p>
      </section>
    )
  }

  const pairs = crossImpact.pairs.slice(-14)
  const activePair: CrossStreamPair =
    (selectedNightKey ? pairs.find((p) => p.nightDateKey === selectedNightKey) : null) ??
    pairs[pairs.length - 1]

  const renderCrossTimeline = () => {
    const width = 360
    const height = 166
    const padL = 32
    const padR = 26
    const padT = 14
    const padB = 34
    const plotW = width - padL - padR
    const plotH = height - padT - padB
    const colStep = plotW / pairs.length
    const barW = Math.max(12, Math.min(26, colStep * 0.56))

    const maxWaso = Math.max(90, ...pairs.map((p) => (p.childCycle.wasoMin ?? 0) + 15))
    const yWaso = (m: number) => padT + ((maxWaso - m) / maxWaso) * plotH
    const yEnergy = (e: number) => padT + ((5 - e) / 4) * plotH

    const energyPts = pairs
      .map((p, idx) => {
        const eVal = p.adultDay.morningEnergyMean ?? p.adultDay.energyMean
        if (eVal === null) return null
        return {
          x: padL + idx * colStep + colStep / 2,
          y: yEnergy(eVal),
          isAm: p.adultDay.morningEnergyMean !== null,
          val: eVal,
          nightDateKey: p.nightDateKey,
        }
      })
      .filter((v): v is NonNullable<typeof v> => v !== null)

    const energyLine = energyPts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')

    return (
      <div className="subpanel-block">
        <div className="section-header">
          <h3 className="section-kicker">Her Night Wakings &rarr; Your Next Day</h3>
          <span className="section-meta tnum">{pairs.length} nights</span>
        </div>
        <p className="chart-caption">
          Bars show her night awake time; the green line is your next-morning energy, and dots mark workout days.
        </p>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
          role="img"
          aria-label="Child overnight awake time paired with parent next-day energy and workouts"
        >
          {[0, Math.round(maxWaso / 2), maxWaso].map((w) => {
            const y = yWaso(w)
            return (
              <g key={w}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="var(--rule-strong)"
                  strokeDasharray="3 3"
                />
                <text
                  x={2}
                  y={y + 3.5}
                  fontSize="9"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {w}m
                </text>
              </g>
            )
          })}

          {[1, 3, 5].map((e) => (
            <text
              key={e}
              x={width - 4}
              y={yEnergy(e) + 3.5}
              textAnchor="end"
              fontSize="9"
              fill="var(--restore-text)"
              fontFamily="var(--font-mono)"
            >
              E{e}
            </text>
          ))}

          {pairs.map((p, idx) => {
            const cx = padL + idx * colStep + colStep / 2
            const waso = p.childCycle.wasoMin ?? 0
            const yTop = yWaso(waso)
            const barH = Math.max(waso > 0 ? 3 : 1, padT + plotH - yTop)
            const isSel = activePair.nightDateKey === p.nightDateKey

            return (
              <g
                key={p.nightDateKey}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedNightKey(p.nightDateKey)}
              >
                <rect
                  x={padL + idx * colStep}
                  y={padT}
                  width={colStep}
                  height={plotH}
                  fill={isSel ? 'var(--sleep-soft)' : 'transparent'}
                  rx="4"
                />
                <rect
                  x={cx - barW / 2}
                  y={yTop}
                  width={barW}
                  height={barH}
                  rx="2"
                  fill={
                    p.childCycle.isSplitNight
                      ? 'var(--move-solid)'
                      : waso > 0
                        ? 'var(--sleep-solid)'
                        : 'var(--bg-subtle-hover)'
                  }
                  opacity={isSel ? 1 : 0.85}
                />
                {/* Exercise indicator dot below baseline */}
                <circle
                  cx={cx}
                  cy={height - 20}
                  r="3.4"
                  fill={
                    p.adultDay.hasMove
                      ? 'var(--restore-solid)'
                      : p.adultDay.hasAnyActivity
                        ? 'var(--reflect-solid)'
                        : 'var(--bg-subtle-hover)'
                  }
                  stroke={
                    !p.adultDay.hasAnyActivity ? 'var(--ink-muted)' : 'transparent'
                  }
                  strokeWidth="1"
                />
                <text
                  x={cx}
                  y={height - 5}
                  textAnchor="middle"
                  fontSize="8.5"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {p.nextDateKey.slice(8)}
                </text>
              </g>
            )
          })}

          {energyPts.length >= 2 && (
            <polyline
              fill="none"
              stroke="var(--restore-solid)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={energyLine}
            />
          )}
          {energyPts.map((pt) => (
            <circle
              key={pt.nightDateKey}
              cx={pt.x}
              cy={pt.y}
              r="3.5"
              fill={pt.isAm ? 'var(--restore-solid)' : 'var(--bg-canvas)'}
              stroke="var(--restore-solid)"
              strokeWidth="1.8"
            />
          ))}
        </svg>

        <div className="heatmap-legend" style={{ marginTop: 6 }}>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
            Long wake (45m+)
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
            Brief wake
          </span>
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{ background: 'var(--restore-solid)', borderRadius: '50%' }}
            />
            Energy / move
          </span>
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{ background: 'var(--reflect-solid)', borderRadius: '50%' }}
            />
            Restore
          </span>
        </div>

        <div className="inline-callout banner-surface">
          <div className="timeline-body">
            <span className="timeline-title">
              {formatShortMonthDay(activePair.nightDateKey)} night &rarr; {formatShortMonthDay(activePair.nextDateKey)}
            </span>
            <span className="timeline-meta">
              Awake {formatMinutesAsDuration(activePair.childCycle.wasoMin ?? 0)} (
              {activePair.childCycle.wakingCount ?? 0}x,{' '}
              {formatMinutesAsDuration(activePair.childCycle.overnightCarryMin ?? 0)} walked) &rarr;{' '}
              {activePair.adultDay.checkinCount > 0
                ? `Energy ${activePair.adultDay.energyMean?.toFixed(1)}${activePair.adultDay.morningEnergyMean !== null ? ` (AM ${activePair.adultDay.morningEnergyMean.toFixed(1)})` : ''} · Mood ${activePair.adultDay.moodMean?.toFixed(1)}`
                : 'No mood logs'}
              {' · '}
              {activePair.adultDay.hasAnyActivity
                ? `${activePair.adultDay.activityCount} session${activePair.adultDay.activityCount === 1 ? '' : 's'}`
                : 'Rest day'}
            </span>
          </div>
        </div>
      </div>
    )
  }

  const grp = crossImpact.highVsLowWaso

  return (
    <section className="band" aria-label="How her sleep affects your day">
      <div className="section-header">
        <h2 className="section-kicker">How Her Sleep Affects Your Day</h2>
        <span className="section-meta tnum">{crossImpact.pairedNights} nights</span>
      </div>

      {renderCrossTimeline()}

      {grp && (
        <div className="subpanel-block">
          <div className="section-header">
            <h3 className="section-kicker">
              After Tough Nights ({grp.thresholdWasoMin}m+ awake) vs. Calmer Nights
            </h3>
            <span className="section-meta mono-num">
              {grp.highWasoCount} vs {grp.lowWasoCount} nights
            </span>
          </div>
          <p className="chart-caption">
            Your next-day averages after nights with {grp.thresholdWasoMin}m+ awake compared to calmer nights.
          </p>

          <div className="cross-compare-table">
            <div className="cross-compare-head">
              <span>Next day</span>
              <span>Tough</span>
              <span>Calm</span>
              <span>Diff</span>
            </div>
            {grp.metrics.map((m) => {
              const isPct = m.id === 'parent_move_rate'
              const fmtV = (v: number | null) =>
                v === null ? '—' : isPct ? `${Math.round(v * 100)}%` : v.toFixed(2)
              const fmtD = (v: number | null) =>
                v === null
                  ? '—'
                  : isPct
                    ? `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`
                    : `${v >= 0 ? '+' : ''}${v.toFixed(2)}`
              return (
                <div key={m.id} className="cross-compare-row">
                  <span className="cross-compare-lbl">{m.label}</span>
                  <span className="cross-compare-val mono-num">{fmtV(m.highMean)}</span>
                  <span className="cross-compare-val mono-num">{fmtV(m.lowMean)}</span>
                  <span className="cross-compare-val mono-num">{fmtD(m.diff)}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {crossImpact.parentDayToChildNight && (
        <div className="subpanel-block" style={{ marginTop: 14 }}>
          <div className="section-header">
            <h3 className="section-kicker">Your Day &rarr; Her Night</h3>
            <span className="section-meta mono-num">
              {crossImpact.parentDayToChildNight.pairedDays} days
            </span>
          </div>
          {crossImpact.parentDayToChildNight.takeaway && (
            <p className="chart-caption">{crossImpact.parentDayToChildNight.takeaway}</p>
          )}
          <div className="compare-table" style={{ marginTop: 8 }}>
            <div className="compare-head">
              <span>Signal</span>
              <span>Link</span>
              <span>Detail</span>
            </div>
            {crossImpact.parentDayToChildNight.moodToScoreRho !== null && (
              <div className="compare-row">
                <span>Your mood &rarr; score</span>
                <span className="mono-num">
                  rho {crossImpact.parentDayToChildNight.moodToScoreRho >= 0 ? '+' : ''}
                  {crossImpact.parentDayToChildNight.moodToScoreRho.toFixed(2)}
                </span>
                <span className="mono-num">
                  {crossImpact.parentDayToChildNight.moodToWasoRho !== null
                    ? `WASO ${crossImpact.parentDayToChildNight.moodToWasoRho >= 0 ? '+' : ''}${crossImpact.parentDayToChildNight.moodToWasoRho.toFixed(2)}`
                    : '—'}
                </span>
              </div>
            )}
            {crossImpact.parentDayToChildNight.energyToScoreRho !== null && (
              <div className="compare-row">
                <span>Your energy &rarr; score</span>
                <span className="mono-num">
                  rho {crossImpact.parentDayToChildNight.energyToScoreRho >= 0 ? '+' : ''}
                  {crossImpact.parentDayToChildNight.energyToScoreRho.toFixed(2)}
                </span>
                <span className="mono-num">
                  {crossImpact.parentDayToChildNight.energyToWasoRho !== null
                    ? `WASO ${crossImpact.parentDayToChildNight.energyToWasoRho >= 0 ? '+' : ''}${crossImpact.parentDayToChildNight.energyToWasoRho.toFixed(2)}`
                    : '—'}
                </span>
              </div>
            )}
            {crossImpact.parentDayToChildNight.activeDayAvgScore !== null &&
              crossImpact.parentDayToChildNight.restDayAvgScore !== null && (
                <div className="compare-row">
                  <span>Active vs rest day</span>
                  <span className="mono-num">
                    {crossImpact.parentDayToChildNight.activeDayAvgScore} vs{' '}
                    {crossImpact.parentDayToChildNight.restDayAvgScore}
                  </span>
                  <span className="mono-num">
                    {crossImpact.parentDayToChildNight.activeDayCount} vs{' '}
                    {crossImpact.parentDayToChildNight.restDayCount}n
                  </span>
                </div>
              )}
          </div>
        </div>
      )}

      {crossImpact.insights.length > 0 && (
        <div className="insights-stack" style={{ marginTop: 14 }}>
          {crossImpact.insights.map((card) => (
            <InsightCardView key={card.id} card={card} />
          ))}
        </div>
      )}
    </section>
  )
}
