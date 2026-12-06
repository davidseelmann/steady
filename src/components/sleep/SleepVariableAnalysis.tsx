import { useState } from 'react'
import type { SleepAnalyticsReport, SleepVariableImpact } from '../../types/wellness'
import { formatHoursCompact, formatSleepDuration } from '../../domain/sleepAnalytics'

interface SleepVariableAnalysisProps {
  analytics: SleepAnalyticsReport
  section?: 'wake_dinner' | 'impacts'
  onLoadSampleSleep?: () => Promise<void>
}

type ImpactFilter = 'all' | 'ww_naps' | 'method_routine' | 'state_mood'

export function SleepVariableAnalysis({
  analytics,
  section = 'wake_dinner',
  onLoadSampleSleep,
}: SleepVariableAnalysisProps) {
  const [filter, setFilter] = useState<ImpactFilter>('all')
  const [showAllImpacts, setShowAllImpacts] = useState(false)
  const [breakdownOpen, setBreakdownOpen] = useState(false)

  const filteredImpacts = analytics.variableImpacts.filter((item) => {
    if (filter === 'all') return true
    if (filter === 'ww_naps') return item.category === 'wake_window' || item.category === 'naps'
    if (filter === 'method_routine')
      return item.category === 'method' || item.category === 'routine'
    return item.category === 'state' || item.category === 'mood' || item.category === 'context'
  })

  const shownImpacts = showAllImpacts ? filteredImpacts : filteredImpacts.slice(0, 4)
  const populatedDinnerBuckets = analytics.dinnerBreakdown.filter((b) => b.nightCount > 0)

  const scatterPts = analytics.nightMetrics.filter(
    (m) => m.preBedWakeWindowMin !== null && m.onsetLatencyMin !== null,
  )

  const renderWakeWindowScatter = () => {
    if (scatterPts.length < 3) return null
    const width = 340
    const height = 130
    const padL = 36
    const padR = 12
    const padT = 12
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
        style={{ width: '100%', height: 'auto', display: 'block', marginTop: 12 }}
        aria-label="Pre-bed wake window versus time to fall asleep"
      >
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
                fontSize="9.5"
                fill="var(--ink-muted)"
                fontFamily="var(--font-mono)"
              >
                {val}m
              </text>
            </g>
          )
        })}

        {[minWw, Math.round((minWw + maxWw) / 2), maxWw].map((ww, idx) => (
          <text
            key={ww}
            x={xForWw(ww)}
            y={height - 6}
            textAnchor={idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}
            fontSize="9.5"
            fill="var(--ink-muted)"
            fontFamily="var(--font-mono)"
          >
            {formatHoursCompact(ww)}
          </text>
        ))}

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
              stroke="var(--bg-app)"
              strokeWidth="1.4"
            />
          )
        })}
      </svg>
    )
  }

  if (section === 'wake_dinner') {
    return (
      <div className="settings-stack" style={{ gap: 20 }}>
        {/* Wake Window Sweet Spot */}
        <div>
          <div className="section-header">
            <h3 className="section-kicker">Pre-Bed Wake Window</h3>
            {analytics.optimalPreBedWindow && (
              <span className="delta-readout positive">
                Best {analytics.optimalPreBedWindow.label}
              </span>
            )}
          </div>

          {analytics.wakeWindowBuckets.length === 0 ? (
            <div className="empty-state">
              <p className="empty-state-text">
                Log daytime naps and bedtime for 4+ days to find her ideal pre-bed wake window.
              </p>
              {analytics.nightsTracked === 0 && onLoadSampleSleep && (
                <button type="button" className="secondary-btn" onClick={onLoadSampleSleep}>
                  Load 14 Sample Days
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="compare-table">
                <div className="compare-head">
                  <span>Window</span>
                  <span>Onset</span>
                  <span>Wakes</span>
                  <span>Sleep</span>
                </div>
                {analytics.wakeWindowBuckets.map((b) => (
                  <div
                    key={b.id}
                    className={`compare-row ${b.isSweetSpot ? 'is-best' : ''}`}
                  >
                    <span className="compare-lbl mono-num">
                      {b.label}
                      <small>{b.nightCount}n</small>
                    </span>
                    <span className="compare-val mono-num">
                      {b.medianOnsetMin !== null ? `${Math.round(b.medianOnsetMin)}m` : '—'}
                    </span>
                    <span className="compare-val mono-num">
                      {b.medianWakings !== null ? b.medianWakings.toFixed(1) : '—'}
                    </span>
                    <span className="compare-val mono-num">
                      {b.medianNightSleepMin !== null
                        ? formatSleepDuration(b.medianNightSleepMin)
                        : '—'}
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
                    0 wakes
                  </span>
                  <span className="legend-swatch">
                    <span
                      className="swatch-box"
                      style={{ background: 'var(--sleep-solid)', borderRadius: '50%' }}
                    />
                    1 wake
                  </span>
                  <span className="legend-swatch">
                    <span
                      className="swatch-box"
                      style={{ background: 'var(--move-solid)', borderRadius: '50%' }}
                    />
                    2+ wakes
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Dinner Intake Breakdown */}
        {populatedDinnerBuckets.length >= 2 && (
          <div style={{ paddingTop: 14, borderTop: '1px solid var(--hairline)' }}>
            <div className="section-header">
              <h3 className="section-kicker">Dinner vs. Night Sleep</h3>
            </div>

            <div className="compare-table">
              <div className="compare-head">
                <span>Dinner</span>
                <span>Sleep</span>
                <span>Stretch</span>
                <span>Wakes</span>
              </div>
              {analytics.dinnerBreakdown.map((b) => (
                <div
                  key={b.level}
                  className={`compare-row ${b.level === 'well' && b.nightCount > 0 ? 'is-best' : ''}`}
                >
                  <span className="compare-lbl">
                    {b.label}
                    <small className="mono-num">{b.nightCount}n</small>
                  </span>
                  <span className="compare-val mono-num">
                    {b.medianNightSleepMin !== null
                      ? formatSleepDuration(b.medianNightSleepMin)
                      : '—'}
                  </span>
                  <span className="compare-val mono-num">
                    {b.medianLongestStretchMin !== null
                      ? formatSleepDuration(b.medianLongestStretchMin)
                      : '—'}
                  </span>
                  <span className="compare-val mono-num">
                    {b.medianWakings !== null ? b.medianWakings.toFixed(1) : '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }

  // Variable Impacts & Night Highlights
  return (
    <div style={{ paddingTop: 14, borderTop: '1px solid var(--hairline)' }}>
      {analytics.variableImpacts.length === 0 ? (
        <p className="corr-summary">
          Track 4+ nights with naps, day states, and mood to rank sleep drivers.
        </p>
      ) : !breakdownOpen ? (
        <button
          type="button"
          className="secondary-btn"
          style={{ width: '100%' }}
          onClick={() => setBreakdownOpen(true)}
        >
          Show individual variable breakdowns ({analytics.variableImpacts.length})
        </button>
      ) : (
        <>
          <div className="section-header">
            <h3 className="section-kicker">Variable Breakdown</h3>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setBreakdownOpen(false)}
            >
              Hide
            </button>
          </div>
          <div className="chip-group" style={{ marginBottom: 12 }}>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'ww_naps', label: 'Naps & WW' },
                { id: 'state_mood', label: 'State & Mood' },
                { id: 'method_routine', label: 'Method' },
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

          <div className="correlation-list">
            {shownImpacts.length === 0 ? (
              <p className="corr-summary">No strong drivers in this category yet.</p>
            ) : (
              shownImpacts.map((imp: SleepVariableImpact) => (
                <div key={imp.id} className="corr-row">
                  <div className="corr-head">
                    <span className="corr-title">{imp.headline}</span>
                    <span
                      className={`delta-readout ${
                        imp.tone === 'positive'
                          ? 'positive'
                          : imp.tone === 'attention'
                            ? 'negative'
                            : 'neutral'
                      }`}
                    >
                      {imp.impactBadge}
                    </span>
                  </div>
                  <p className="corr-summary">{imp.summary}</p>
                  <span className="factor-row-meta mono-num">
                    {imp.variableLabel} · {imp.sampleLabel}
                  </span>
                </div>
              ))
            )}
          </div>

          {filteredImpacts.length > 4 && (
            <button
              type="button"
              className="secondary-btn"
              style={{ marginTop: 10, width: '100%' }}
              onClick={() => setShowAllImpacts((v) => !v)}
            >
              {showAllImpacts ? 'Show fewer' : `Show all ${filteredImpacts.length} variables`}
            </button>
          )}
        </>
      )}
    </div>
  )
}
