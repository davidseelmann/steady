import { useState } from 'react'
import { Sparkles, Target, Utensils } from 'lucide-react'
import type { SleepAnalyticsReport, SleepVariableImpact } from '../../types/wellness'
import { formatHoursCompact, formatSleepDuration } from '../../domain/sleepAnalytics'

interface SleepVariableAnalysisProps {
  analytics: SleepAnalyticsReport
  onLoadSampleSleep?: () => Promise<void>
}

type ImpactFilter = 'all' | 'ww_naps' | 'method_routine' | 'state_mood'

export function SleepVariableAnalysis({
  analytics,
  onLoadSampleSleep,
}: SleepVariableAnalysisProps) {
  const [filter, setFilter] = useState<ImpactFilter>('all')
  const [showAllImpacts, setShowAllImpacts] = useState(false)

  const filteredImpacts = analytics.variableImpacts.filter((item) => {
    if (filter === 'all') return true
    if (filter === 'ww_naps') return item.category === 'wake_window' || item.category === 'naps'
    if (filter === 'method_routine')
      return item.category === 'method' || item.category === 'routine'
    return item.category === 'state' || item.category === 'mood' || item.category === 'context'
  })

  const shownImpacts = showAllImpacts ? filteredImpacts : filteredImpacts.slice(0, 4)

  const populatedDinnerBuckets = analytics.dinnerBreakdown.filter((b) => b.nightCount > 0)

  // Scatter data: Pre-bed Wake Window (minutes) vs Sleep Onset Latency (minutes)
  const scatterPts = analytics.nightMetrics.filter(
    (m) => m.preBedWakeWindowMin !== null && m.onsetLatencyMin !== null,
  )

  const renderWakeWindowScatter = () => {
    if (scatterPts.length < 3) return null
    const width = 340
    const height = 128
    const padL = 32
    const padR = 14
    const padT = 14
    const padB = 26
    const plotW = width - padL - padR
    const plotH = height - padT - padB

    const wwVals = scatterPts.map((m) => m.preBedWakeWindowMin!)
    const onsetVals = scatterPts.map((m) => m.onsetLatencyMin!)
    const minWw = Math.floor((Math.min(...wwVals) - 15) / 30) * 30
    const maxWw = Math.ceil((Math.max(...wwVals) + 15) / 30) * 30
    const wwSpan = Math.max(60, maxWw - minWw)
    const maxOnset = Math.max(35, Math.ceil((Math.max(...onsetVals) + 5) / 10) * 10)

    const xForWw = (min: number) => padL + ((min - minWw) / wwSpan) * plotW
    const yForOnset = (min: number) => padT + ((maxOnset - min) / maxOnset) * plotH

    const opt = analytics.optimalPreBedWindow

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', marginTop: 10 }}
        aria-label="Pre-bed wake window versus time to fall asleep"
      >
        {/* Sweet spot shaded band */}
        {opt && (
          <rect
            x={Math.max(padL, xForWw(opt.minMinutes))}
            y={padT}
            width={Math.max(
              8,
              Math.min(width - padR, xForWw(opt.maxMinutes)) -
                Math.max(padL, xForWw(opt.minMinutes)),
            )}
            height={plotH}
            fill="var(--restore-soft)"
            rx="4"
          />
        )}

        {/* Y gridlines (time to fall asleep) */}
        {[0, Math.round(maxOnset / 2), maxOnset].map((val) => {
          const y = yForOnset(val)
          return (
            <g key={val}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="var(--hairline-strong)"
                strokeDasharray="3 3"
              />
              <text
                x={4}
                y={y + 3.5}
                fontSize="8.5"
                fill="var(--ink-muted)"
                fontFamily="var(--font-mono)"
              >
                {val}m
              </text>
            </g>
          )
        })}

        {/* X axis labels */}
        {[minWw, Math.round((minWw + maxWw) / 2), maxWw].map((ww, idx) => (
          <text
            key={ww}
            x={xForWw(ww)}
            y={height - 6}
            textAnchor={idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}
            fontSize="8.5"
            fill="var(--ink-muted)"
            fontFamily="var(--font-mono)"
          >
            {formatHoursCompact(ww)}
          </text>
        ))}

        {/* Data points: color indicates wakings (green=0, blue=1, terracotta=2+) */}
        {scatterPts.map((m) => {
          const cx = xForWw(m.preBedWakeWindowMin!)
          const cy = yForOnset(m.onsetLatencyMin!)
          const fill =
            m.nightWakings === 0
              ? 'var(--restore-solid)'
              : m.nightWakings === 1
                ? 'var(--sleep-solid)'
                : 'var(--move-solid)'
          return (
            <circle
              key={m.nightDateKey}
              cx={cx}
              cy={cy}
              r="4.2"
              fill={fill}
              stroke="var(--bg-surface)"
              strokeWidth="1.4"
            />
          )
        })}
      </svg>
    )
  }

  return (
    <>
      {/* Wake Window Sweet Spot Analysis */}
      <section className="surface-card" aria-label="Wake window sweet spot analysis">
        <div className="section-header">
          <div>
            <h2 className="section-title">Wake Window Sweet Spot</h2>
            <span className="section-subtitle">Last nap end → bedtime sleep</span>
          </div>
          <Target size={17} color="var(--restore-solid)" />
        </div>

        {analytics.wakeWindowBuckets.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">
              Log daytime naps alongside bedtime for at least 4 days to discover her ideal pre-bed wake window.
            </p>
            {analytics.nightsTracked === 0 && onLoadSampleSleep && (
              <button
                type="button"
                className="secondary-btn"
                onClick={onLoadSampleSleep}
              >
                Load 14 Sample Days & Nights
              </button>
            )}
          </div>
        ) : (
          <>
            {analytics.optimalPreBedWindow && (
              <div className="sweet-spot-banner">
                <div className="sweet-spot-top">
                  <span className="sweet-spot-kicker">Optimal pre-bed window</span>
                  <span className="sweet-spot-range mono-num">
                    {analytics.optimalPreBedWindow.label}
                  </span>
                </div>
                <p className="corr-summary">
                  Best sleep quality: median{' '}
                  <strong>
                    {analytics.optimalPreBedWindow.medianOnsetMin !== null
                      ? `${Math.round(analytics.optimalPreBedWindow.medianOnsetMin)}m`
                      : '—'}
                  </strong>{' '}
                  to fall asleep,{' '}
                  <strong>
                    {analytics.optimalPreBedWindow.medianWakings !== null
                      ? analytics.optimalPreBedWindow.medianWakings.toFixed(1)
                      : '—'}
                  </strong>{' '}
                  wakings, and{' '}
                  <strong>
                    {analytics.optimalPreBedWindow.medianNightSleepMin !== null
                      ? formatSleepDuration(analytics.optimalPreBedWindow.medianNightSleepMin)
                      : '—'}
                  </strong>{' '}
                  night sleep.
                </p>
              </div>
            )}

            {/* 3-Band Comparison Grid */}
            <div className="ww-buckets-grid">
              {analytics.wakeWindowBuckets.map((b) => (
                <div
                  key={b.id}
                  className={`ww-bucket-card ${b.isSweetSpot ? 'sweet-spot' : ''}`}
                >
                  <div className="ww-bucket-head">
                    <span className="ww-bucket-label mono-num">{b.label}</span>
                    {b.isSweetSpot && <span className="ww-sweet-tag">Best</span>}
                  </div>
                  <div className="ww-bucket-metrics">
                    <div className="ww-bucket-row">
                      <span>To sleep</span>
                      <strong className="mono-num">
                        {b.medianOnsetMin !== null ? `${Math.round(b.medianOnsetMin)}m` : '—'}
                      </strong>
                    </div>
                    <div className="ww-bucket-row">
                      <span>Wakings</span>
                      <strong className="mono-num">
                        {b.medianWakings !== null ? b.medianWakings.toFixed(1) : '—'}
                      </strong>
                    </div>
                    <div className="ww-bucket-row">
                      <span>Sleep</span>
                      <strong className="mono-num">
                        {b.medianNightSleepMin !== null
                          ? formatSleepDuration(b.medianNightSleepMin)
                          : '—'}
                      </strong>
                    </div>
                  </div>
                  <span className="ww-bucket-count">
                    {b.nightCount} {b.nightCount === 1 ? 'night' : 'nights'}
                  </span>
                </div>
              ))}
            </div>

            {renderWakeWindowScatter()}

            {scatterPts.length >= 3 && (
              <div className="heatmap-legend" style={{ marginTop: 6 }}>
                <span className="legend-swatch">
                  <span
                    className="swatch-box"
                    style={{ background: 'var(--restore-solid)', borderRadius: '50%' }}
                  />
                  0 wakings
                </span>
                <span className="legend-swatch">
                  <span
                    className="swatch-box"
                    style={{ background: 'var(--sleep-solid)', borderRadius: '50%' }}
                  />
                  1 waking
                </span>
                <span className="legend-swatch">
                  <span
                    className="swatch-box"
                    style={{ background: 'var(--move-solid)', borderRadius: '50%' }}
                  />
                  2+ wakings
                </span>
              </div>
            )}
          </>
        )}
      </section>

      {/* Dinner Intake Breakdown (Little / nothing vs Normal vs Ate well) */}
      {populatedDinnerBuckets.length >= 2 && (
        <section className="surface-card" aria-label="Dinner intake impact on sleep">
          <div className="section-header">
            <div>
              <h2 className="section-title">Dinner vs. Night Sleep</h2>
              <span className="section-subtitle">Median sleep by dinner amount</span>
            </div>
            <Utensils size={16} color="var(--reflect-solid)" />
          </div>

          <div className="ww-buckets-grid">
            {analytics.dinnerBreakdown.map((b) => (
              <div
                key={b.level}
                className={`ww-bucket-card ${b.level === 'well' && b.nightCount > 0 ? 'sweet-spot' : ''}`}
              >
                <div className="ww-bucket-head">
                  <span className="ww-bucket-label">{b.label}</span>
                </div>
                <div className="ww-bucket-metrics">
                  <div className="ww-bucket-row">
                    <span>Sleep</span>
                    <strong className="mono-num">
                      {b.medianNightSleepMin !== null
                        ? formatSleepDuration(b.medianNightSleepMin)
                        : '—'}
                    </strong>
                  </div>
                  <div className="ww-bucket-row">
                    <span>Stretch</span>
                    <strong className="mono-num">
                      {b.medianLongestStretchMin !== null
                        ? formatSleepDuration(b.medianLongestStretchMin)
                        : '—'}
                    </strong>
                  </div>
                  <div className="ww-bucket-row">
                    <span>Wakings</span>
                    <strong className="mono-num">
                      {b.medianWakings !== null ? b.medianWakings.toFixed(1) : '—'}
                    </strong>
                  </div>
                </div>
                <span className="ww-bucket-count">
                  {b.nightCount} {b.nightCount === 1 ? 'night' : 'nights'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Automatic Multi-Variable Impact Analysis */}
      <section className="surface-card" aria-label="Variable impact analysis">
        <div className="section-header">
          <div>
            <h2 className="section-title">What Affects Her Sleep</h2>
            <span className="section-subtitle">Auto-ranked by impact</span>
          </div>
          <Sparkles size={16} color="var(--sleep-solid)" />
        </div>

        {analytics.variableImpacts.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">
              Track 4+ nights with naps, day states, carrying, and mood to automatically rank what helps her sleep longest with fewer wakings.
            </p>
          </div>
        ) : (
          <>
            <div className="chip-group" style={{ marginBottom: 12 }}>
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'ww_naps', label: 'Wake Windows & Naps' },
                  { id: 'state_mood', label: 'Day States & Mood' },
                  { id: 'method_routine', label: 'Carried & Bedtime' },
                ] as { id: ImpactFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`choice-chip ${filter === f.id ? 'selected' : ''}`}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="sleep-patterns-list">
              {shownImpacts.length === 0 ? (
                <p className="corr-summary" style={{ textAlign: 'center', padding: '10px 0' }}>
                  No strong drivers in this category yet.
                </p>
              ) : (
                shownImpacts.map((imp: SleepVariableImpact) => (
                  <div key={imp.id} className="sleep-pattern-card">
                    <div className="sleep-pattern-top">
                      <span className="sleep-impact-var">{imp.variableLabel}</span>
                      <div className="sleep-impact-badges">
                        <span className={`sleep-pattern-badge ${imp.tone} mono-num`}>
                          {imp.impactBadge}
                        </span>
                        {imp.secondaryBadge && (
                          <span className="sleep-pattern-badge neutral mono-num">
                            {imp.secondaryBadge}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="sleep-pattern-title">{imp.headline}</span>
                    <p className="corr-summary">{imp.summary}</p>
                    <span className="sleep-impact-sample">{imp.sampleLabel}</span>
                  </div>
                ))
              )}
            </div>

            {filteredImpacts.length > 4 && (
              <button
                type="button"
                className="secondary-btn"
                style={{ marginTop: 10, width: '100%', justifyContent: 'center' }}
                onClick={() => setShowAllImpacts((v) => !v)}
              >
                {showAllImpacts
                  ? 'Show fewer variables'
                  : `Show all ${filteredImpacts.length} variable breakdowns`}
              </button>
            )}
          </>
        )}
      </section>
    </>
  )
}
