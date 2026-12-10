import { useState } from 'react'
import {
  formatMinutesAsDuration,
  type RigorousAnalyticsReport,
  type SleepPressurePoint,
} from '../../domain/analytics'
import { formatFriendlyDate } from '../../domain/dateUtils'
import { InsightCardView } from './InsightCard'

interface ChildSleepSectionProps {
  report: RigorousAnalyticsReport
  todayKey: string
}

function fmtDurOrDash(val: number | null): string {
  return val !== null ? formatMinutesAsDuration(val) : '—'
}

export function ChildSleepSection({ report, todayKey }: ChildSleepSectionProps) {
  const { childSleep, cycles } = report
  const { sleepPressure, carryingBreakdown, sleepBudget } = childSleep
  const [selectedPoint, setSelectedPoint] = useState<SleepPressurePoint | null>(null)
  const [selectedCycleKey, setSelectedCycleKey] = useState<string | null>(null)

  const ww2LatTest = childSleep.bivariateTests.find((t) => t.id === 'ww2_room_to_latency')

  const renderSleepPressureScatter = () => {
    const pts = sleepPressure.points
    if (pts.length < 3) return null

    const width = 360
    const height = 166
    const padL = 38
    const padR = 16
    const padT = 16
    const padB = 28
    const plotW = width - padL - padR
    const plotH = height - padT - padB

    const xValues = pts.map((p) => p.ww2ToRoomMin)
    if (sleepPressure.optimalRoomEntryMax !== null) {
      xValues.push(sleepPressure.optimalRoomEntryMax + 10)
    }
    if (sleepPressure.ww2ToSleepSummary.median !== null) {
      xValues.push(sleepPressure.ww2ToSleepSummary.median + 5)
    }

    const minX = Math.floor((Math.min(...xValues) - 15) / 30) * 30
    const maxX = Math.ceil((Math.max(...xValues) + 10) / 30) * 30
    const spanX = Math.max(60, maxX - minX)

    const maxY = Math.max(
      40,
      Math.ceil((Math.max(...pts.map((p) => p.onsetLatencyMin)) + 10) / 15) * 15,
    )

    const toX = (m: number) => padL + ((m - minX) / spanX) * plotW
    const toY = (m: number) => padT + ((maxY - m) / maxY) * plotH

    const optMin = sleepPressure.optimalRoomEntryMin
    const optMax = sleepPressure.optimalRoomEntryMax
    const floorMin = sleepPressure.ww2ToSleepSummary.median

    const xTicks: number[] = []
    for (let x = minX; x <= maxX; x += Math.max(30, Math.round(spanX / 4 / 15) * 15)) {
      xTicks.push(x)
    }

    const activePt = selectedPoint ?? pts[pts.length - 1]

    return (
      <div className="subpanel-block">
        <div className="section-header">
          <h3 className="section-kicker">Best Time to Start Bedtime</h3>
          {optMin !== null && optMax !== null && (
            <span className="delta-readout positive mono-num">
              Aim {formatMinutesAsDuration(optMin)}–{formatMinutesAsDuration(optMax)}
            </span>
          )}
        </div>
        <p className="chart-caption">
          Time awake after her nap (bottom) vs. minutes to fall asleep (left). Shaded zone is the sweet spot — tap any dot for details.
        </p>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
          role="img"
          aria-label="Room entry wake window versus bedtime latency"
        >
          {optMin !== null && optMax !== null && (
            <rect
              x={Math.max(padL, toX(optMin))}
              y={padT}
              width={Math.max(
                6,
                Math.min(width - padR, toX(optMax)) - Math.max(padL, toX(optMin)),
              )}
              height={plotH}
              fill="var(--restore-soft)"
              rx="4"
            />
          )}

          {floorMin !== null && (
            <g>
              <line
                x1={toX(floorMin)}
                y1={padT}
                x2={toX(floorMin)}
                y2={padT + plotH}
                stroke="var(--restore-solid)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              <text
                x={Math.min(width - padR - 2, toX(floorMin) - 3)}
                y={padT + 9}
                textAnchor="end"
                fontSize="8.5"
                fill="var(--restore-text)"
                fontFamily="var(--font-mono)"
              >
                Avg {formatMinutesAsDuration(floorMin)}
              </text>
            </g>
          )}

          {[0, Math.round(maxY / 2), maxY].map((lat) => {
            const y = toY(lat)
            return (
              <g key={lat}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="var(--rule-strong)"
                  strokeDasharray="3 3"
                />
                <text
                  x={4}
                  y={y + 3.5}
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {lat}m
                </text>
              </g>
            )
          })}

          {ww2LatTest && Math.abs(ww2LatTest.rho) >= 0.45 && (
            <line
              x1={toX(Math.min(...pts.map((p) => p.ww2ToRoomMin)))}
              y1={toY(
                Math.max(
                  0,
                  Math.min(
                    maxY,
                    ww2LatTest.theilSenIntercept +
                      ww2LatTest.theilSenSlope * Math.min(...pts.map((p) => p.ww2ToRoomMin)),
                  ),
                ),
              )}
              x2={toX(Math.max(...pts.map((p) => p.ww2ToRoomMin)))}
              y2={toY(
                Math.max(
                  0,
                  Math.min(
                    maxY,
                    ww2LatTest.theilSenIntercept +
                      ww2LatTest.theilSenSlope * Math.max(...pts.map((p) => p.ww2ToRoomMin)),
                  ),
                ),
              )}
              stroke="var(--sleep-solid)"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              opacity="0.7"
            />
          )}

          {xTicks.map((xMin, idx) => (
            <text
              key={`${xMin}_${idx}`}
              x={toX(xMin)}
              y={height - 6}
              textAnchor={idx === 0 ? 'start' : idx === xTicks.length - 1 ? 'end' : 'middle'}
              fontSize="9.5"
              fill="var(--ink-muted)"
              fontFamily="var(--font-mono)"
            >
              {(xMin / 60).toFixed(1)}h
            </text>
          ))}

          {pts.map((p) => {
            const cx = toX(p.ww2ToRoomMin)
            const cy = toY(p.onsetLatencyMin)
            const isSel = activePt?.dateKey === p.dateKey
            const fill = !p.isCompleteNight
              ? 'var(--bg-canvas)'
              : p.isSplitNight
                ? 'var(--move-solid)'
                : (p.wasoMin ?? 0) <= 15
                  ? 'var(--restore-solid)'
                  : 'var(--sleep-solid)'
            const stroke = !p.isCompleteNight ? 'var(--ink-secondary)' : 'var(--bg-canvas)'
            return (
              <g
                key={p.dateKey}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedPoint(p)}
              >
                <circle cx={cx} cy={cy} r="13" fill="transparent" />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isSel ? '5.4' : '4.2'}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isSel ? '2' : '1.4'}
                />
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend" style={{ marginTop: 6 }}>
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{ background: 'var(--restore-solid)', borderRadius: '50%' }}
            />
            Calm (&le;15m)
          </span>
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{ background: 'var(--sleep-solid)', borderRadius: '50%' }}
            />
            Some waking (16–44m)
          </span>
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{ background: 'var(--move-solid)', borderRadius: '50%' }}
            />
            Long wake (45m+)
          </span>
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{
                background: 'var(--bg-canvas)',
                border: '1.5px solid var(--ink-secondary)',
                borderRadius: '50%',
              }}
            />
            Tonight
          </span>
        </div>

        {activePt && (
          <div className="inline-callout banner-surface">
            <div className="timeline-body">
              <span className="timeline-title mono-num">
                {formatFriendlyDate(activePt.dateKey, todayKey)} · Room{' '}
                {formatMinutesAsDuration(activePt.ww2ToRoomMin)} after nap
              </span>
              <span className="timeline-meta mono-num">
                Took {activePt.onsetLatencyMin}m to sleep (
                {activePt.waitBeforeCarryMin !== null ? `${activePt.waitBeforeCarryMin}m waiting + ` : ''}
                {activePt.bedtimeCarryMin}m carried) ·{' '}
                {activePt.isCompleteNight
                  ? `Night awake ${activePt.wasoMin ?? 0}m`
                  : 'In progress'}
              </span>
            </div>
          </div>
        )}
      </div>
    )
  }

  const renderCarryingBreakdown = () => {
    if (carryingBreakdown.bedtimeSampleCount === 0 && carryingBreakdown.overnightSampleCount === 0) {
      return null
    }
    const waitShare = carryingBreakdown.bedtimeWaitSharePct ?? 0
    const carryBedShare = Math.max(0, 100 - waitShare)
    const nightCarryShare = carryingBreakdown.overnightCarrySharePct ?? 0
    const nightAwakeShare = Math.max(0, 100 - nightCarryShare)

    return (
      <div className="subpanel-block">
        <div className="section-header">
          <h3 className="section-kicker">Waiting vs. Carrying Time</h3>
          <span className="section-meta tnum">
            {carryingBreakdown.splitNightCount} long-wake night
            {carryingBreakdown.splitNightCount === 1 ? '' : 's'}
          </span>
        </div>
        <p className="chart-caption">
          How settling and night waking time splits between waiting and carrying.
        </p>

        {carryingBreakdown.bedtimeSampleCount > 0 && (
          <div className="carry-breakdown-row">
            <div className="carry-breakdown-head">
              <span>Bedtime settling (typical {fmtDurOrDash(carryingBreakdown.bedtimeMedianLatencyMin)})</span>
              <span className="mono-num">
                {fmtDurOrDash(carryingBreakdown.bedtimeMedianWaitMin)} waiting ·{' '}
                {fmtDurOrDash(carryingBreakdown.bedtimeMedianCarryMin)} carried
              </span>
            </div>
            <div className="carry-stack-bar" role="img" aria-label={`Bedtime settling split: ${waitShare}% waiting, ${carryBedShare}% carrying`}>
              <div
                className="carry-stack-seg wait"
                style={{ width: `${waitShare}%` }}
                title={`Waiting in room: ${waitShare}%`}
              />
              <div
                className="carry-stack-seg carry"
                style={{ width: `${carryBedShare}%` }}
                title={`Active carrying: ${carryBedShare}%`}
              />
            </div>
            <span className="carry-breakdown-note tnum">
              {waitShare}% of bedtime is spent waiting in the room before carrying starts.
            </span>
          </div>
        )}

        {carryingBreakdown.overnightSampleCount > 0 && (
          <div className="carry-breakdown-row" style={{ marginTop: 10 }}>
            <div className="carry-breakdown-head">
              <span>
                Night wakings (typical {fmtDurOrDash(carryingBreakdown.overnightMedianWasoMin)})
              </span>
              <span className="mono-num">
                avg {fmtDurOrDash(carryingBreakdown.overnightMeanWasoMin)} awake ·{' '}
                {fmtDurOrDash(carryingBreakdown.overnightMeanCarryMin)} carried
              </span>
            </div>
            <div className="carry-stack-bar" role="img" aria-label={`Overnight awake split: ${nightAwakeShare}% awake without carry, ${nightCarryShare}% carrying`}>
              <div
                className="carry-stack-seg awake"
                style={{ width: `${nightAwakeShare}%` }}
                title={`Awake without carry: ${nightAwakeShare}%`}
              />
              <div
                className="carry-stack-seg carry"
                style={{ width: `${nightCarryShare}%` }}
                title={`Active overnight carrying: ${nightCarryShare}%`}
              />
            </div>
            <span className="carry-breakdown-note tnum">
              {nightCarryShare}% of night awake time involves carrying (
              {carryingBreakdown.splitNightRatePct ?? 0}% of nights had a 45m+ waking).
            </span>
          </div>
        )}
      </div>
    )
  }

  const renderSleepBudgetTimeline = () => {
    const plotCycles = cycles.slice(-12)
    if (plotCycles.length === 0) return null

    const width = 360
    const height = 166
    const padL = 32
    const padR = 10
    const padT = 14
    const padB = 28
    const plotW = width - padL - padR
    const plotH = height - padT - padB
    const colStep = plotW / plotCycles.length
    const barW = Math.max(12, Math.min(24, colStep * 0.62))

    const maxHrs = Math.max(
      13,
      ...plotCycles.map(
        (c) => (c.totalNapMin + (c.nightSleepMin ?? 0) + (c.wasoMin ?? 0)) / 60 + 0.5,
      ),
    )
    const yForMin = (min: number) => padT + ((maxHrs - min / 60) / maxHrs) * plotH

    const activeCycle =
      (selectedCycleKey ? plotCycles.find((c) => c.dateKey === selectedCycleKey) : null) ??
      plotCycles[plotCycles.length - 1]

    return (
      <div className="subpanel-block">
        <div className="section-header">
          <h3 className="section-kicker">Daily Sleep Total (Nap + Night)</h3>
          {sleepBudget.total24hSleepSummary.median !== null && (
            <span className="section-meta mono-num">
              Typical {formatMinutesAsDuration(sleepBudget.total24hSleepSummary.median)}
            </span>
          )}
        </div>
        <p className="chart-caption">
          Total sleep per 24 hours. Dashed line marks her typical daily total — tap any bar for details.
        </p>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
          role="img"
          aria-label="24-hour sleep budget and overnight WASO timeline"
        >
          {[4, 8, 12].map((hr) => {
            if (hr > maxHrs) return null
            const y = yForMin(hr * 60)
            return (
              <g key={hr}>
                <line
                  x1={padL}
                  y1={y}
                  x2={width - padR}
                  y2={y}
                  stroke="var(--rule-strong)"
                  strokeDasharray="3 3"
                />
                <text
                  x={4}
                  y={y + 3.5}
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {hr}h
                </text>
              </g>
            )
          })}

          {sleepBudget.total24hSleepSummary.median !== null && (
            <line
              x1={padL}
              y1={yForMin(sleepBudget.total24hSleepSummary.median)}
              x2={width - padR}
              y2={yForMin(sleepBudget.total24hSleepSummary.median)}
              stroke="var(--ink-primary)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
              opacity="0.55"
            />
          )}

          {sleepBudget.splitNightOpportunityThresholdMin !== null && (
            <line
              x1={padL}
              y1={yForMin(sleepBudget.splitNightOpportunityThresholdMin)}
              x2={width - padR}
              y2={yForMin(sleepBudget.splitNightOpportunityThresholdMin)}
              stroke="var(--move-solid)"
              strokeWidth="1.1"
              strokeDasharray="2 3"
              opacity="0.7"
            />
          )}

          {plotCycles.map((c, idx) => {
            const cx = padL + idx * colStep + colStep / 2
            const nightMin = c.nightSleepMin ?? 0
            const napMin = c.totalNapMin
            const wasoMin = c.wasoMin ?? 0
            const isSel = activeCycle?.dateKey === c.dateKey

            const yBase = yForMin(0)
            const yNightTop = yForMin(nightMin)
            const yNapTop = yForMin(nightMin + napMin)
            const yWasoTop = yForMin(nightMin + napMin + wasoMin)

            const shortDate = c.dateKey.slice(5)

            return (
              <g
                key={c.dateKey}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedCycleKey(c.dateKey)}
              >
                <rect
                  x={padL + idx * colStep}
                  y={padT}
                  width={colStep}
                  height={plotH}
                  fill={isSel ? 'var(--sleep-soft)' : 'transparent'}
                  rx="4"
                />
                {nightMin > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yNightTop}
                    width={barW}
                    height={Math.max(2, yBase - yNightTop)}
                    fill="var(--sleep-solid)"
                    rx="2"
                  />
                )}
                {napMin > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yNapTop}
                    width={barW}
                    height={Math.max(2, yNightTop - yNapTop)}
                    fill="var(--restore-solid)"
                    rx="2"
                  />
                )}
                {wasoMin > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yWasoTop}
                    width={barW}
                    height={Math.max(2, yNapTop - yWasoTop)}
                    fill={c.isSplitNight ? 'var(--move-solid)' : 'var(--reflect-solid)'}
                    rx="2"
                  />
                )}
                {!c.isCompleteNight && (
                  <rect
                    x={cx - barW / 2}
                    y={yForMin(napMin + 45)}
                    width={barW}
                    height={Math.max(6, yNapTop - yForMin(napMin + 45))}
                    fill="none"
                    stroke="var(--ink-muted)"
                    strokeDasharray="2 2"
                    rx="2"
                  />
                )}
                {(idx === 0 || idx === plotCycles.length - 1 || idx % 2 === 0) && (
                  <text
                    x={cx}
                    y={height - 6}
                    textAnchor="middle"
                    fontSize="8.5"
                    fill="var(--ink-muted)"
                    fontFamily="var(--font-mono)"
                  >
                    {shortDate}
                  </text>
                )}
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend" style={{ marginTop: 6 }}>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
            Night sleep
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} />
            Day nap
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--reflect-solid)' }} />
            Brief waking (&lt;45m)
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
            Long wake (45m+)
          </span>
        </div>

        {activeCycle && (
          <div className="inline-callout banner-surface">
            <div className="timeline-body">
              <span className="timeline-title mono-num">
                {formatFriendlyDate(activeCycle.dateKey, todayKey)} ·{' '}
                {activeCycle.isCompleteNight
                  ? activeCycle.total24hSleepMin !== null
                    ? `${formatMinutesAsDuration(activeCycle.total24hSleepMin)} total`
                    : `Night ${formatMinutesAsDuration(activeCycle.nightSleepMin ?? 0)}`
                  : 'In progress'}
              </span>
              <span className="timeline-meta mono-num">
                Nap {activeCycle.napCount > 0 ? formatMinutesAsDuration(activeCycle.totalNapMin) : '—'}
                {activeCycle.isCompleteNight
                  ? ` · Night ${formatMinutesAsDuration(activeCycle.nightSleepMin ?? 0)} · Awake ${activeCycle.wasoMin ?? 0}m (${activeCycle.wakingCount ?? 0}x)${activeCycle.isSplitNight ? ' · Long wake' : ''}`
                  : activeCycle.onsetLatencyMin !== null
                    ? ` · Bedtime settling ${activeCycle.onsetLatencyMin}m (tonight in progress)`
                    : ' · Waiting for morning wake'}
              </span>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="band" aria-label="Sleep summary and bedtime timing">
      <div className="section-header">
        <h2 className="section-kicker">Sleep Summary &amp; Bedtime Timing</h2>
        <span className="section-meta tnum">
          {childSleep.completeNights} nights
          {childSleep.inProgressNightDateKey ? ' + tonight' : ''}
        </span>
      </div>

      <div className="metric-rail cols-3 grid-2row">
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.ww1Summary.median)}</span>
          <span className="metric-lbl">Morning awake</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.napSummary.median)}</span>
          <span className="metric-lbl">Day nap</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepPressure.ww2ToSleepSummary.median)}</span>
          <span className="metric-lbl">Nap &rarr; asleep</span>
          {sleepPressure.ww2ToSleepSummary.q25 !== null &&
            sleepPressure.ww2ToSleepSummary.q75 !== null && (
              <span className="metric-sub mono-num">
                {formatMinutesAsDuration(sleepPressure.ww2ToSleepSummary.q25)}–
                {formatMinutesAsDuration(sleepPressure.ww2ToSleepSummary.q75)}
              </span>
            )}
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepPressure.onsetLatencySummary.median)}</span>
          <span className="metric-lbl">Time to sleep</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.total24hSleepSummary.median)}</span>
          <span className="metric-lbl">24h sleep</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.wasoSummary.median)}</span>
          <span className="metric-lbl">Night awake</span>
          {carryingBreakdown.splitNightCount > 0 && (
            <span className="metric-sub mono-num">
              {carryingBreakdown.splitNightCount} long wake
              {carryingBreakdown.splitNightCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>

      {renderSleepPressureScatter()}
      {renderCarryingBreakdown()}
      {renderSleepBudgetTimeline()}

      {childSleep.insights.length > 0 && (
        <div className="insights-stack" style={{ marginTop: 14 }}>
          {childSleep.insights.map((card) => (
            <InsightCardView key={card.id} card={card} />
          ))}
        </div>
      )}
    </section>
  )
}
