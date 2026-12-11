import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, Clock, Sparkles } from 'lucide-react'
import {
  formatMinutesAsDuration,
  formatTimestamp24h,
  type CanonicalSleepCycle,
  type NightlyEffortPoint,
  type RigorousAnalyticsReport,
  type SleepFactorComparison,
  type SleepPressurePoint,
  type SleepRecommendation,
  type WakingClockDot,
} from '../../domain/analytics'
import { formatFriendlyDate } from '../../domain/dateUtils'

interface ChildSleepSectionProps {
  report: RigorousAnalyticsReport
  todayKey: string
}

type DriverAxis = 'nap' | 'day_awake' | 'bedtime'
type LeverTab = 'top' | 'all'

function fmtDurOrDash(val: number | null): string {
  return val !== null ? formatMinutesAsDuration(val) : '—'
}

function fmtPShort(p: number): string {
  if (p < 0.001) return 'p<.001'
  if (p < 0.01) return `p=${p.toFixed(3)}`
  return `p=${p.toFixed(2)}`
}

function fmtMinFromNoon(m: number): string {
  const total = (((12 * 60 + Math.round(m)) % 1440) + 1440) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function ChildSleepSection({ report, todayKey }: ChildSleepSectionProps) {
  const { childSleep, cycles } = report
  const {
    sleepPressure,
    carryingBreakdown,
    sleepBudget,
    wakingClock,
    effortSeries,
    factorComparisons,
    recommendations,
  } = childSleep

  const [leverTab, setLeverTab] = useState<LeverTab>('top')
  const [openRecMath, setOpenRecMath] = useState<Record<string, boolean>>({})
  const [selectedFactorId, setSelectedFactorId] = useState<string | null>(null)
  const [selectedPoint, setSelectedPoint] = useState<SleepPressurePoint | null>(null)
  const [selectedWaking, setSelectedWaking] = useState<WakingClockDot | null>(null)
  const [driverAxis, setDriverAxis] = useState<DriverAxis>('nap')
  const [selectedDriverKey, setSelectedDriverKey] = useState<string | null>(null)
  const [selectedEffortKey, setSelectedEffortKey] = useState<string | null>(null)
  const [selectedCycleKey, setSelectedCycleKey] = useState<string | null>(null)

  const ww2LatTest = childSleep.bivariateTests.find((t) => t.id === 'ww2_room_to_latency')
  const napWasoTest = childSleep.bivariateTests.find((t) => t.id === 'nap_dur_to_waso')
  const dayAwakeWasoTest = childSleep.bivariateTests.find((t) => t.id === 'day_awake_to_waso')
  const bedtimeWasoTest = childSleep.bivariateTests.find((t) => t.id === 'bedtime_clock_to_waso')

  const toggleRecMath = (id: string) => {
    setOpenRecMath((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  // --- 1. Tonight's Game Plan Banner ---
  const renderTonightPlan = () => {
    const sp = sleepPressure
    const target = sp.tonightTarget
    const optMin = sp.optimalRoomEntryMin
    const optMax = sp.optimalRoomEntryMax
    const floorMed = sp.ww2ToSleepSummary.median
    const topRec = recommendations[0] ?? null

    if (!target && optMin === null && !topRec) return null

    const hasLiveClock = Boolean(target && !target.alreadyAsleep)
    const headline = hasLiveClock && target
      ? `Room ${formatTimestamp24h(target.targetRoomStartTs)}–${formatTimestamp24h(target.targetRoomEndTs)}`
      : optMin !== null && optMax !== null
        ? `Aim ${formatMinutesAsDuration(optMin)}–${formatMinutesAsDuration(optMax)} after nap`
        : topRec
          ? topRec.action
          : 'Building tonight’s target'

    const subline = hasLiveClock && target
      ? `Nap ended ${formatTimestamp24h(target.lastNapEndTs)} · Expected asleep ~${formatTimestamp24h(target.predictedSleepFloorTs)}`
      : floorMed !== null
        ? `Usually asleep ~${formatMinutesAsDuration(floorMed)} post-nap · ${sleepBudget.splitNightOpportunityThresholdMin !== null ? `Cap 24h bed time <${formatMinutesAsDuration(sleepBudget.splitNightOpportunityThresholdMin)}` : `24h sleep avg ${fmtDurOrDash(sleepBudget.total24hSleepSummary.median)}`}`
        : null

    return (
      <div className="tonight-plan-card" role="region" aria-label="Tonight's sleep plan">
        <div className="tonight-plan-top">
          <span className="tonight-plan-kicker">
            <Clock size={13} />
            <span>{hasLiveClock ? 'Tonight’s Window' : 'Bedtime Target'}</span>
          </span>
          {topRec && (
            <span className={`p-chip ${topRec.tier === 'solid' ? 'solid' : 'promising'} mono-num`}>
              {topRec.impactBadge}
            </span>
          )}
        </div>
        <div className="tonight-plan-headline mono-num">{headline}</div>
        {subline && <div className="tonight-plan-sub">{subline}</div>}
      </div>
    )
  }

  // --- 2. Low-p Recommendations & All Tested Factors Tornado ---
  const renderLeversSection = () => {
    if (childSleep.completeNights < 5) return null

    const maxMinutesSaved = Math.max(
      25,
      ...factorComparisons.map((f) => f.minutesSaved),
    )

    const activeFactor: SleepFactorComparison | null = selectedFactorId
      ? factorComparisons.find((f) => f.id === selectedFactorId) ?? null
      : null

    return (
      <div className="subpanel-block">
        <div className="section-header section-header-center">
          <h3 className="section-kicker">What Actually Moves the Needle</h3>
          {factorComparisons.length > 0 && (
            <div className="mini-seg" role="tablist" aria-label="Levers view">
              <button
                type="button"
                role="tab"
                aria-selected={leverTab === 'top'}
                className={`mini-seg-btn ${leverTab === 'top' ? 'active' : ''}`}
                onClick={() => setLeverTab('top')}
              >
                Top ({recommendations.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={leverTab === 'all'}
                className={`mini-seg-btn ${leverTab === 'all' ? 'active' : ''}`}
                onClick={() => setLeverTab('all')}
              >
                All ({factorComparisons.length})
              </button>
            </div>
          )}
        </div>

        {leverTab === 'top' ? (
          recommendations.length === 0 ? (
            <div className="compact-empty-note">
              No single factor beats random chance yet (p &lt; 0.15) across {childSleep.completeNights} nights. Switch to <strong>All</strong> to see every variable tested, or inspect the charts below.
            </div>
          ) : (
            <div className="rec-stack">
              {recommendations.map((rec: SleepRecommendation) => {
                const isOpen = Boolean(openRecMath[rec.id])
                return (
                  <article key={rec.id} className={`rec-card tier-${rec.tier}`}>
                    <div className="rec-card-top">
                      <div className="rec-badges">
                        <span className={`p-chip ${rec.tier} mono-num`}>
                          {rec.tier === 'solid' ? <Sparkles size={11} /> : null}
                          {fmtPShort(rec.pValue)}
                        </span>
                        <span className="insight-sample-pill mono-num">{rec.sampleLabel}</span>
                        {!rec.controllable && (
                          <span className="rec-context-tag">Context</span>
                        )}
                      </div>
                      <span className={`delta-readout ${rec.tone} mono-num`}>
                        {rec.impactBadge}
                      </span>
                    </div>

                    <div className="rec-action">{rec.action}</div>

                    <div className="rec-bottom">
                      <span className="rec-proof mono-num">{rec.proofLine}</span>
                      <button
                        type="button"
                        className="rec-stats-btn"
                        aria-expanded={isOpen}
                        onClick={() => toggleRecMath(rec.id)}
                      >
                        <span>Stats</span>
                        {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    </div>

                    {isOpen && (
                      <div className="math-drawer" style={{ marginTop: 4 }}>
                        <div className="math-row">
                          <span className="math-key">Test</span>
                          <span className="math-val">{rec.math.testName}</span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">Stat</span>
                          <span className="math-val mono-num">{rec.math.statisticLabel}</span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">CI</span>
                          <span className="math-val mono-num">{rec.math.ciLabel}</span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">Effect</span>
                          <span className="math-val">{rec.math.effectFormula}</span>
                        </div>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )
        ) : (
          <div className="factor-tornado-list">
            <p className="chart-caption">
              Ranked by lowest p-value. Green = solid (p &lt; 0.05), blue = promising (p &lt; 0.15), gray = noise so far. Tap any row.
            </p>
            {factorComparisons.map((fc) => {
              const barPct = Math.max(4, Math.min(100, (fc.minutesSaved / maxMinutesSaved) * 100))
              const tier = fc.pValue < 0.05 ? 'solid' : fc.pValue < 0.15 ? 'promising' : 'noise'
              const isSel = activeFactor?.id === fc.id
              const sign = fc.lowerIsBetter ? '-' : '+'
              return (
                <button
                  key={fc.id}
                  type="button"
                  className={`tornado-row ${isSel ? 'selected' : ''}`}
                  onClick={() => setSelectedFactorId(isSel ? null : fc.id)}
                >
                  <div className="tornado-row-head">
                    <span className="tornado-lbl">
                      {fc.label}
                      <span className="tornado-winner"> · {fc.betterGroupLabel}</span>
                    </span>
                    <span className={`tornado-val mono-num tier-${tier}`}>
                      {sign}
                      {fc.minutesSaved}m {fc.outcomeLabel}
                    </span>
                  </div>
                  <div className="tornado-bar-line">
                    <div className="tornado-track">
                      <div
                        className={`tornado-fill tier-${tier}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                    <span className={`tornado-p mono-num tier-${tier}`}>
                      {fmtPShort(fc.pValue)}
                    </span>
                  </div>
                  {isSel && (
                    <div className="tornado-detail mono-num">
                      {fc.groupALabel}: {formatMinutesAsDuration(fc.groupAMean)} ({fc.groupACount}n) vs{' '}
                      {fc.groupBLabel}: {formatMinutesAsDuration(fc.groupBMean)} ({fc.groupBCount}n) ·{' '}
                      {fc.actionHint}
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  // --- 3. Chart 1 (LOVED — Enhanced): Bedtime Sweet Spot Scatter ---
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
          <h3 className="section-kicker">Bedtime Sweet Spot</h3>
          {optMin !== null && optMax !== null && (
            <span className="delta-readout positive mono-num">
              Aim {formatMinutesAsDuration(optMin)}–{formatMinutesAsDuration(optMax)}
            </span>
          )}
        </div>
        <p className="chart-caption">
          Hours awake after nap (bottom) vs. minutes to fall asleep (left). Shaded = sweet spot.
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
                x={
                  toX(floorMin) < padL + 84
                    ? toX(floorMin) + 5
                    : Math.min(width - padR - 2, toX(floorMin) - 6)
                }
                y={padT + 9}
                textAnchor={toX(floorMin) < padL + 84 ? 'start' : 'end'}
                fontSize="8.5"
                fill="var(--restore-text)"
                fontFamily="var(--font-mono)"
              >
                Asleep ~{formatMinutesAsDuration(floorMin)}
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

          {ww2LatTest && Math.abs(ww2LatTest.rho) >= 0.4 && ww2LatTest.pValue < 0.15 && (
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
              strokeWidth="1.6"
              strokeDasharray="4 3"
              opacity="0.75"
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
            Waking (16–44m)
          </span>
          <span className="legend-swatch">
            <span
              className="swatch-box"
              style={{ background: 'var(--move-solid)', borderRadius: '50%' }}
            />
            Split (45m+)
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
                {activePt.onsetLatencyMin}m to sleep (
                {activePt.waitBeforeCarryMin !== null ? `${activePt.waitBeforeCarryMin}m wait + ` : ''}
                {activePt.bedtimeCarryMin}m carry) ·{' '}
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

  // --- 4. Chart 2 (NEW!): Night Waking "Danger Zones" Clock ---
  const renderWakingClockChart = () => {
    if (wakingClock.completeNights < 2) return null

    const width = 360
    const height = 164
    const padL = 34
    const padR = 12
    const padT = 16
    const padB = 26
    const plotW = width - padL - padR
    const plotH = height - padT - padB

    // Range: 20:00 (480 min from noon) to 07:00 (1140 min from noon)
    const minM = 480
    const maxM = 1140
    const spanM = maxM - minM
    const toX = (m: number) => padL + (Math.max(0, Math.min(spanM, m - minM)) / spanM) * plotW

    const maxWasoDot = Math.max(
      60,
      Math.ceil((Math.max(0, ...wakingClock.dots.map((d) => d.wasoMin)) + 10) / 15) * 15,
    )
    const toY = (w: number) => padT + ((maxWasoDot - w) / maxWasoDot) * plotH

    const maxBucketCount = Math.max(1, ...wakingClock.buckets.map((b) => b.count))
    const colW = plotW / wakingClock.buckets.length

    const activeDot =
      selectedWaking ??
      (wakingClock.dots.length > 0
        ? wakingClock.dots.reduce((mx, d) => (d.wasoMin > mx.wasoMin ? d : mx), wakingClock.dots[0])
        : null)

    return (
      <div className="subpanel-block">
        <div className="section-header">
          <h3 className="section-kicker">Night Waking Danger Zones</h3>
          <span className={`section-meta mono-num ${wakingClock.peakWindowLabel ? '' : 'positive'}`}>
            {wakingClock.peakWindowLabel
              ? `Peak ${wakingClock.peakWindowLabel} (${wakingClock.peakWindowSharePct}%)`
              : `${wakingClock.zeroWakingNights}/${wakingClock.completeNights} straight through`}
          </span>
        </div>
        <p className="chart-caption">
          When she wakes (clock time) and how long each waking lasts. Dashed line = 45m split night.
        </p>

        {wakingClock.totalWakings === 0 ? (
          <div className="compact-empty-note">
            Zero night wakings logged across {wakingClock.completeNights} complete nights.
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${width} ${height}`}
              style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
              role="img"
              aria-label="Night waking clock distribution and durations"
            >
              {/* Soft background frequency bars per hour */}
              {wakingClock.buckets.map((b, idx) => {
                if (b.count === 0) return null
                const barH = (b.count / maxBucketCount) * (plotH * 0.85)
                const bx = padL + idx * colW + 2
                return (
                  <rect
                    key={b.hourLabel}
                    x={bx}
                    y={padT + plotH - barH}
                    width={Math.max(4, colW - 4)}
                    height={barH}
                    rx="3"
                    fill={b.splitCount > 0 ? 'var(--move-soft)' : 'var(--sleep-soft)'}
                  />
                )
              })}

              {/* Y-axis gridlines */}
              {[0, Math.round(maxWasoDot / 2), maxWasoDot].map((v) => {
                const y = toY(v)
                return (
                  <g key={v}>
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
                      fontSize="9"
                      fill="var(--ink-muted)"
                      fontFamily="var(--font-mono)"
                    >
                      {v}m
                    </text>
                  </g>
                )
              })}

              {/* 45m split-night threshold line */}
              {maxWasoDot >= 45 && (
                <line
                  x1={padL}
                  y1={toY(45)}
                  x2={width - padR}
                  y2={toY(45)}
                  stroke="var(--move-solid)"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                  opacity="0.7"
                />
              )}

              {/* X-axis clock ticks */}
              {[
                { m: 480, lbl: '20:00' },
                { m: 600, lbl: '22:00' },
                { m: 720, lbl: '00:00' },
                { m: 840, lbl: '02:00' },
                { m: 960, lbl: '04:00' },
                { m: 1080, lbl: '06:00' },
              ].map((tick, idx, arr) => (
                <text
                  key={tick.lbl}
                  x={toX(tick.m)}
                  y={height - 6}
                  textAnchor={idx === 0 ? 'start' : idx === arr.length - 1 ? 'end' : 'middle'}
                  fontSize="9"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {tick.lbl}
                </text>
              ))}

              {/* Individual waking dots */}
              {wakingClock.dots.map((d, idx) => {
                const cx = toX(d.wokeMinFromNoon)
                const cy = toY(d.wasoMin)
                const isSel =
                  activeDot?.dateKey === d.dateKey &&
                  activeDot?.wokeMinFromNoon === d.wokeMinFromNoon
                const fill = d.isSplit
                  ? 'var(--move-solid)'
                  : d.solo
                    ? 'var(--restore-solid)'
                    : 'var(--reflect-solid)'
                return (
                  <g
                    key={`${d.dateKey}_${d.wokeMinFromNoon}_${idx}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedWaking(d)}
                  >
                    <circle cx={cx} cy={cy} r="13" fill="transparent" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSel ? '5.6' : d.isSplit ? '4.8' : '4'}
                      fill={fill}
                      stroke="var(--bg-canvas)"
                      strokeWidth={isSel ? '2' : '1.3'}
                    />
                  </g>
                )
              })}
            </svg>

            <div className="heatmap-legend" style={{ marginTop: 6 }}>
              <span className="legend-swatch">
                <span
                  className="swatch-box"
                  style={{ background: 'var(--move-solid)', borderRadius: '50%' }}
                />
                Split (45m+)
              </span>
              <span className="legend-swatch">
                <span
                  className="swatch-box"
                  style={{ background: 'var(--reflect-solid)', borderRadius: '50%' }}
                />
                Walked (&lt;45m)
              </span>
              <span className="legend-swatch">
                <span
                  className="swatch-box"
                  style={{ background: 'var(--restore-solid)', borderRadius: '50%' }}
                />
                Solo resettle
              </span>
            </div>

            {activeDot && (
              <div className="inline-callout banner-surface">
                <div className="timeline-body">
                  <span className="timeline-title mono-num">
                    {formatFriendlyDate(activeDot.dateKey, todayKey)} · Woke {activeDot.clockLabel} ·{' '}
                    {formatMinutesAsDuration(activeDot.wasoMin)} awake
                  </span>
                  <span className="timeline-meta mono-num">
                    {activeDot.solo
                      ? 'Settled back solo'
                      : `${formatMinutesAsDuration(activeDot.carryMin)} carried`}
                    {' · '}
                    {wakingClock.zeroWakingNights} of {wakingClock.completeNights} nights slept straight through
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  // --- 5. Chart 3 (NEW!): What Drives Night Wakings (3-Axis Explorer) ---
  const driverData = useMemo(() => {
    const complete = cycles.filter((c) => c.isCompleteNight && c.wasoMin !== null)
    const pts = complete
      .map((c) => {
        const x =
          driverAxis === 'nap'
            ? c.napCount > 0
              ? c.totalNapMin
              : null
            : driverAxis === 'day_awake'
              ? c.totalDayAwakeMin
              : c.firstAsleepMinFromNoon
        if (x === null) return null
        return {
          cycle: c,
          x,
          y: c.wasoMin!,
        }
      })
      .filter((v): v is { cycle: CanonicalSleepCycle; x: number; y: number } => v !== null)

    const stat =
      driverAxis === 'nap'
        ? napWasoTest
        : driverAxis === 'day_awake'
          ? dayAwakeWasoTest
          : bedtimeWasoTest

    return { pts, stat }
  }, [cycles, driverAxis, napWasoTest, dayAwakeWasoTest, bedtimeWasoTest])

  const renderNightWakingDriversChart = () => {
    const { pts, stat } = driverData
    const hasAnyAxisData =
      cycles.filter((c) => c.isCompleteNight && c.wasoMin !== null).length >= 3
    if (!hasAnyAxisData) return null

    const width = 360
    const height = 164
    const padL = 36
    const padR = 14
    const padT = 16
    const padB = 28
    const plotW = width - padL - padR
    const plotH = height - padT - padB

    const xs = pts.map((p) => p.x)
    const stepX = driverAxis === 'nap' ? 30 : 60
    const rawMinX = xs.length > 0 ? Math.min(...xs) : 0
    const rawMaxX = xs.length > 0 ? Math.max(...xs) : 120
    const minX = Math.floor((rawMinX - 10) / stepX) * stepX
    const maxX = Math.ceil((rawMaxX + 10) / stepX) * stepX
    const spanX = Math.max(stepX, maxX - minX)

    const maxY = Math.max(
      60,
      Math.ceil((Math.max(0, ...pts.map((p) => p.y)) + 10) / 15) * 15,
    )

    const toX = (x: number) => padL + ((x - minX) / spanX) * plotW
    const toY = (y: number) => padT + ((maxY - y) / maxY) * plotH

    const formatTickX = (v: number) => {
      if (driverAxis === 'nap') return `${Math.round(v)}m`
      if (driverAxis === 'day_awake') return `${(v / 60).toFixed(1)}h`
      return fmtMinFromNoon(v)
    }

    const xTicks: number[] = []
    const tickStride = Math.max(stepX, Math.round(spanX / 4 / 30) * 30)
    for (let t = minX; t <= maxX; t += tickStride) xTicks.push(t)

    const activeEntry =
      (selectedDriverKey ? pts.find((p) => p.cycle.dateKey === selectedDriverKey) : null) ??
      pts[pts.length - 1] ??
      null

    const statLabel = stat
      ? `${stat.rho >= 0 ? '+' : ''}${stat.rho.toFixed(2)} · ${fmtPShort(stat.pValue)}`
      : `${pts.length} nights`

    return (
      <div className="subpanel-block">
        <div className="section-header section-header-center">
          <h3 className="section-kicker">What Triggers Night Wakings</h3>
          <span
            className={`section-meta mono-num ${
              stat && stat.pValue < 0.05 ? 'positive' : ''
            }`}
          >
            {statLabel}
          </span>
        </div>

        <div className="seg-track cols-3" role="tablist" aria-label="Night waking driver axis" style={{ marginBottom: 10 }}>
          {(
            [
              { id: 'nap', label: 'Nap Length' },
              { id: 'day_awake', label: 'Day Awake' },
              { id: 'bedtime', label: 'Asleep Time' },
            ] as { id: DriverAxis; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={driverAxis === tab.id}
              className={`seg-btn ${driverAxis === tab.id ? 'active' : ''}`}
              onClick={() => {
                setDriverAxis(tab.id)
                setSelectedDriverKey(null)
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {pts.length < 3 ? (
          <div className="compact-empty-note">
            Need at least 3 complete nights with {driverAxis === 'nap' ? 'naps' : driverAxis === 'day_awake' ? 'morning wakes' : 'bedtimes'} logged to plot this view.
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${width} ${height}`}
              style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
              role="img"
              aria-label={`Night awake time versus ${driverAxis}`}
            >
              {[0, Math.round(maxY / 2), maxY].map((v) => {
                const y = toY(v)
                return (
                  <g key={v}>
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
                      fontSize="9"
                      fill="var(--ink-muted)"
                      fontFamily="var(--font-mono)"
                    >
                      {v}m
                    </text>
                  </g>
                )
              })}

              {maxY >= 45 && (
                <line
                  x1={padL}
                  y1={toY(45)}
                  x2={width - padR}
                  y2={toY(45)}
                  stroke="var(--move-solid)"
                  strokeWidth="1.1"
                  strokeDasharray="3 3"
                  opacity="0.65"
                />
              )}

              {stat && Math.abs(stat.rho) >= 0.35 && stat.pValue < 0.2 && (
                <line
                  x1={toX(rawMinX)}
                  y1={toY(
                    Math.max(
                      0,
                      Math.min(maxY, stat.theilSenIntercept + stat.theilSenSlope * rawMinX),
                    ),
                  )}
                  x2={toX(rawMaxX)}
                  y2={toY(
                    Math.max(
                      0,
                      Math.min(maxY, stat.theilSenIntercept + stat.theilSenSlope * rawMaxX),
                    ),
                  )}
                  stroke="var(--sleep-solid)"
                  strokeWidth="1.6"
                  strokeDasharray="4 3"
                  opacity="0.75"
                />
              )}

              {xTicks.map((t, idx) => (
                <text
                  key={`${t}_${idx}`}
                  x={toX(t)}
                  y={height - 6}
                  textAnchor={idx === 0 ? 'start' : idx === xTicks.length - 1 ? 'end' : 'middle'}
                  fontSize="9"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {formatTickX(t)}
                </text>
              ))}

              {pts.map((p) => {
                const cx = toX(p.x)
                const cy = toY(p.y)
                const isSel = activeEntry?.cycle.dateKey === p.cycle.dateKey
                const fill = p.cycle.isSplitNight
                  ? 'var(--move-solid)'
                  : p.y === 0
                    ? 'var(--restore-solid)'
                    : 'var(--sleep-solid)'
                return (
                  <g
                    key={p.cycle.dateKey}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedDriverKey(p.cycle.dateKey)}
                  >
                    <circle cx={cx} cy={cy} r="13" fill="transparent" />
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isSel ? '5.4' : '4.3'}
                      fill={fill}
                      stroke="var(--bg-canvas)"
                      strokeWidth={isSel ? '2' : '1.4'}
                    />
                  </g>
                )
              })}
            </svg>

            {activeEntry && (
              <div className="inline-callout banner-surface">
                <div className="timeline-body">
                  <span className="timeline-title mono-num">
                    {formatFriendlyDate(activeEntry.cycle.dateKey, todayKey)} ·{' '}
                    {driverAxis === 'nap'
                      ? `Nap ${formatMinutesAsDuration(activeEntry.x)}`
                      : driverAxis === 'day_awake'
                        ? `Day awake ${formatMinutesAsDuration(activeEntry.x)}`
                        : `Asleep ${fmtMinFromNoon(activeEntry.x)}`}
                  </span>
                  <span className="timeline-meta mono-num">
                    Night awake {formatMinutesAsDuration(activeEntry.y)} (
                    {activeEntry.cycle.wakingCount ?? 0}x) · Night sleep{' '}
                    {fmtDurOrDash(activeEntry.cycle.nightSleepMin)}
                    {activeEntry.cycle.isSick ? ' · Sick' : ''}
                    {activeEntry.cycle.daySetting ? ` · ${activeEntry.cycle.daySetting}` : ''}
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  // --- 6. Chart 4 (NEW!): Your Nightly Battle (Room & Hallway Time) ---
  const renderNightlyEffortChart = () => {
    const plotPts: NightlyEffortPoint[] = effortSeries.slice(-12)
    if (plotPts.length < 2) return null

    const width = 360
    const height = 164
    const padL = 36
    const padR = 10
    const padT = 14
    const padB = 28
    const plotW = width - padL - padR
    const plotH = height - padT - padB
    const colStep = plotW / plotPts.length
    const barW = Math.max(12, Math.min(24, colStep * 0.6))

    const maxMin = Math.max(
      60,
      Math.ceil((Math.max(...plotPts.map((p) => p.totalEffortMin)) + 15) / 30) * 30,
    )
    const yForMin = (m: number) => padT + ((maxMin - m) / maxMin) * plotH
    const medEffort = sleepBudget.totalParentEffortSummary.median

    const activePt =
      (selectedEffortKey ? plotPts.find((p) => p.dateKey === selectedEffortKey) : null) ??
      plotPts[plotPts.length - 1]

    const waitShare = carryingBreakdown.bedtimeWaitSharePct ?? 0
    const nightCarryShare = carryingBreakdown.overnightCarrySharePct ?? 0

    return (
      <div className="subpanel-block">
        <div className="section-header">
          <h3 className="section-kicker">Your Nightly Battle (Room + Night)</h3>
          {medEffort !== null && (
            <span className="section-meta mono-num">
              Typical {formatMinutesAsDuration(medEffort)}
            </span>
          )}
        </div>
        <p className="chart-caption">
          Total minutes you spent settling bedtime and handling night wakings — lower is better.
        </p>

        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block', touchAction: 'manipulation' }}
          role="img"
          aria-label="Nightly parent effort broken down into bedtime waiting, bedtime carrying, and overnight awake time"
        >
          {[0, Math.round(maxMin / 2), maxMin].map((m) => {
            const y = yForMin(m)
            return (
              <g key={m}>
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
                  fontSize="9"
                  fill="var(--ink-muted)"
                  fontFamily="var(--font-mono)"
                >
                  {m >= 60 ? `${(m / 60).toFixed(m % 60 === 0 ? 0 : 1)}h` : `${m}m`}
                </text>
              </g>
            )
          })}

          {medEffort !== null && (
            <line
              x1={padL}
              y1={yForMin(medEffort)}
              x2={width - padR}
              y2={yForMin(medEffort)}
              stroke="var(--ink-primary)"
              strokeWidth="1.2"
              strokeDasharray="4 3"
              opacity="0.55"
            />
          )}

          {plotPts.map((p, idx) => {
            const cx = padL + idx * colStep + colStep / 2
            const isSel = activePt?.dateKey === p.dateKey
            const waitM = p.bedtimeWaitMin + p.bedtimeOtherMin
            const carryBedM = p.bedtimeCarryMin
            const nightM = p.overnightAwakeMin

            const yBase = yForMin(0)
            const yWaitTop = yForMin(waitM)
            const yCarryTop = yForMin(waitM + carryBedM)
            const yNightTop = yForMin(waitM + carryBedM + nightM)

            return (
              <g
                key={p.dateKey}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedEffortKey(p.dateKey)}
              >
                <rect
                  x={padL + idx * colStep}
                  y={padT}
                  width={colStep}
                  height={plotH}
                  fill={isSel ? 'var(--sleep-soft)' : 'transparent'}
                  rx="4"
                />
                {waitM > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yWaitTop}
                    width={barW}
                    height={Math.max(2, yBase - yWaitTop)}
                    fill="var(--reflect-solid)"
                    rx="2"
                  />
                )}
                {carryBedM > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yCarryTop}
                    width={barW}
                    height={Math.max(2, yWaitTop - yCarryTop)}
                    fill="var(--move-solid)"
                    rx="2"
                  />
                )}
                {nightM > 0 && (
                  <rect
                    x={cx - barW / 2}
                    y={yNightTop}
                    width={barW}
                    height={Math.max(2, yCarryTop - yNightTop)}
                    fill={p.isSplitNight ? 'var(--danger-solid)' : 'var(--sleep-solid)'}
                    rx="2"
                  />
                )}
                {(idx === 0 ||
                  idx === plotPts.length - 1 ||
                  (idx % 2 === 0 && idx < plotPts.length - 2)) && (
                  <text
                    x={cx}
                    y={height - 6}
                    textAnchor="middle"
                    fontSize="8.5"
                    fill="var(--ink-muted)"
                    fontFamily="var(--font-mono)"
                  >
                    {p.dateKey.slice(5)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend" style={{ marginTop: 6 }}>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--reflect-solid)' }} />
            Room wait
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
            Bed carry
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--sleep-solid)' }} />
            Night awake
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--danger-solid)' }} />
            Split (45m+)
          </span>
        </div>

        {activePt && (
          <div className="inline-callout banner-surface">
            <div className="timeline-body">
              <span className="timeline-title mono-num">
                {formatFriendlyDate(activePt.dateKey, todayKey)} ·{' '}
                {formatMinutesAsDuration(activePt.totalEffortMin)} total effort
              </span>
              <span className="timeline-meta mono-num">
                Wait {activePt.bedtimeWaitMin + activePt.bedtimeOtherMin}m · Bed carry{' '}
                {activePt.bedtimeCarryMin}m · Night awake {activePt.overnightAwakeMin}m (
                {activePt.overnightCarryMin}m carried)
              </span>
            </div>
          </div>
        )}

        {(carryingBreakdown.bedtimeSampleCount > 0 || carryingBreakdown.overnightSampleCount > 0) && (
          <div className="carry-mini-strip mono-num">
            {carryingBreakdown.bedtimeSampleCount > 0 && (
              <span>
                Bedtime: <strong>{waitShare}%</strong> waiting ·{' '}
                <strong>{Math.max(0, 100 - waitShare)}%</strong> carrying
              </span>
            )}
            {carryingBreakdown.overnightSampleCount > 0 && (
              <span>
                Overnight: <strong>{nightCarryShare}%</strong> carried ·{' '}
                <strong>{carryingBreakdown.splitNightCount}</strong> split
                {carryingBreakdown.splitNightCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
        )}
      </div>
    )
  }

  // --- 7. Chart 5 (LOVED): Daily Sleep Total (Nap + Night + Awake) ---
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
          24h sleep budget. Dashed line = her typical total; red dashed = split-night ceiling.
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
                {(idx === 0 ||
                  idx === plotCycles.length - 1 ||
                  (idx % 2 === 0 && idx < plotCycles.length - 2)) && (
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
            Night
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--restore-solid)' }} />
            Nap
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--reflect-solid)' }} />
            Waking
          </span>
          <span className="legend-swatch">
            <span className="swatch-box" style={{ background: 'var(--move-solid)' }} />
            Split (45m+)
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
                  ? ` · Night ${formatMinutesAsDuration(activeCycle.nightSleepMin ?? 0)} · Awake ${activeCycle.wasoMin ?? 0}m (${activeCycle.wakingCount ?? 0}x)${activeCycle.firstStretchMin ? ` · 1st stretch ${formatMinutesAsDuration(activeCycle.firstStretchMin)}` : ''}`
                  : activeCycle.onsetLatencyMin !== null
                    ? ` · Settling ${activeCycle.onsetLatencyMin}m (tonight)`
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
        <h2 className="section-kicker">Sleep Overview</h2>
        <span className="section-meta tnum">
          {childSleep.completeNights} nights
          {childSleep.inProgressNightDateKey ? ' + tonight' : ''}
        </span>
      </div>

      {renderTonightPlan()}

      <div className="metric-rail cols-3 grid-2row">
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.firstStretchSummary.median)}</span>
          <span className="metric-lbl">1st stretch</span>
          {sleepBudget.longestStretchSummary.median !== null && (
            <span className="metric-sub mono-num">
              best {formatMinutesAsDuration(sleepBudget.longestStretchSummary.median)}
            </span>
          )}
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepPressure.onsetLatencySummary.median)}</span>
          <span className="metric-lbl">Time to sleep</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.wasoSummary.median)}</span>
          <span className="metric-lbl">Night awake</span>
          {carryingBreakdown.splitNightCount > 0 && (
            <span className="metric-sub mono-num">
              {carryingBreakdown.splitNightCount} split
              {carryingBreakdown.splitNightCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.napSummary.median)}</span>
          <span className="metric-lbl">Day nap</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepPressure.ww2ToSleepSummary.median)}</span>
          <span className="metric-lbl">Nap &rarr; asleep</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{fmtDurOrDash(sleepBudget.total24hSleepSummary.median)}</span>
          <span className="metric-lbl">24h sleep</span>
        </div>
      </div>

      {renderLeversSection()}
      {renderSleepPressureScatter()}
      {renderWakingClockChart()}
      {renderNightWakingDriversChart()}
      {renderNightlyEffortChart()}
      {renderSleepBudgetTimeline()}
    </section>
  )
}
