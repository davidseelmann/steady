import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  SlidersHorizontal,
  Sparkles,
  Target,
} from 'lucide-react'
import {
  formatMinutesAsDuration,
  formatTimestamp24h,
  type CanonicalSleepCycle,
  type NightScorePoint,
  type NightScoreSimulatorFactor,
  type NightScoreTier,
  type RigorousAnalyticsReport,
  type SleepPressurePoint,
  type SleepRecommendation,
  type TrackedFactorStatus,
  type WakingClockDot,
} from '../../domain/analytics'
import { formatFriendlyDate, getRecentDateKeys } from '../../domain/dateUtils'
import { formatClockMinutes24h, formatNightMinutes24h } from '../../domain/sleepAnalytics'

interface ChildSleepSectionProps {
  report: RigorousAnalyticsReport
  todayKey: string
  onSelectNight?: (nightDateKey: string) => void
}

type DriverTab = 'bedtime' | 'wakings' | 'total_sleep'
type WakingSubview = 'drivers' | 'clock'
type WakingMetric = 'day_awake' | 'morning_wake' | 'nap_length'
type TotalSubview = 'daily_total' | 'schedule'
type MaximizerTab = 'levers' | 'blueprint' | 'simulator'

interface WakingDriverPoint {
  dateKey: string
  xVal: number
  wasoMin: number
  wakingCount: number
  isSplitNight: boolean
}

function formatMaybeDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—'
  return formatMinutesAsDuration(Math.round(minutes))
}

function formatShortHourTick(minutes: number): string {
  const h = minutes / 60
  if (Math.abs(h - Math.round(h)) < 0.05) return `${Math.round(h)}h`
  return `${h.toFixed(1)}h`
}

function formatShortDateTick(dateKey: string): string {
  const [, monthStr, dayStr] = dateKey.split('-')
  return `${Number(monthStr)}/${Number(dayStr)}`
}

function nightScoreTierLabel(tier: NightScoreTier): string {
  switch (tier) {
    case 'great':
      return 'Great'
    case 'good':
      return 'Good'
    case 'fair':
      return 'Fair'
    case 'rough':
      return 'Rough'
  }
}

function nightScoreTierColor(tier: NightScoreTier): string {
  switch (tier) {
    case 'great':
      return 'var(--restore-solid)'
    case 'good':
      return 'var(--sleep-solid)'
    case 'fair':
      return 'var(--reflect-solid)'
    case 'rough':
      return 'var(--danger-solid)'
  }
}

function pillarLabel(pillar?: SleepRecommendation['pillar']): string {
  if (pillar === 'bedtime') return 'Bedtime'
  if (pillar === 'wakings') return 'Night Wakings'
  if (pillar === 'total_sleep') return 'Total Sleep'
  if (pillar === 'routine') return 'Routine'
  return 'Sleep'
}

function factorStatusLabel(status: TrackedFactorStatus['status']): string {
  switch (status) {
    case 'strong':
      return 'Strong'
    case 'promising':
      return 'Promising'
    case 'confounded':
      return 'Overlaps'
    case 'steady':
      return 'Steady'
    case 'needs_data':
      return 'Need data'
  }
}

function computeMedianNum(values: (number | null | undefined)[]): number | null {
  const valid = values
    .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v))
    .sort((a, b) => a - b)
  if (valid.length === 0) return null
  const mid = Math.floor(valid.length / 2)
  return valid.length % 2 === 1 ? valid[mid] : Math.round((valid[mid - 1] + valid[mid]) / 2)
}

export function ChildSleepSection({ report, todayKey, onSelectNight }: ChildSleepSectionProps) {
  const { childSleep, cycles } = report
  const {
    tonightPlan,
    recentTrend,
    sleepBudget,
    sleepPressure,
    carryingBreakdown,
    recommendations,
    wakingClock,
    wakingDriverThresholdMin,
    avgWakingsPerNight,
    napNightBuckets,
    settingComparison,
    trackedFactors,
    nightScore,
    coaching,
  } = childSleep

  const [formulaOpen, setFormulaOpen] = useState(false)
  const [selectedScoreKey, setSelectedScoreKey] = useState<string | null>(null)
  const [maxTab, setMaxTab] = useState<MaximizerTab>('levers')
  const [openMaxIds, setOpenMaxIds] = useState<Record<string, boolean>>({})
  const [simOverrides, setSimOverrides] = useState<Record<string, boolean>>({})

  const [openRecIds, setOpenRecIds] = useState<Record<string, boolean>>({})
  const [activeDriverTab, setActiveDriverTab] = useState<DriverTab>('bedtime')
  const [wakingSubview, setWakingSubview] = useState<WakingSubview>('drivers')
  const [wakingMetric, setWakingMetric] = useState<WakingMetric>('day_awake')
  const [totalSubview, setTotalSubview] = useState<TotalSubview>('daily_total')
  const [factorsOpen, setFactorsOpen] = useState(false)

  const [selectedBedtimeKey, setSelectedBedtimeKey] = useState<string | null>(null)
  const [selectedWakingDriverKey, setSelectedWakingDriverKey] = useState<string | null>(null)
  const [selectedClockDotId, setSelectedClockDotId] = useState<string | null>(null)
  const [selectedDailyKey, setSelectedDailyKey] = useState<string | null>(null)
  const [selectedScheduleKey, setSelectedScheduleKey] = useState<string | null>(null)

  const cycleByKey = useMemo(() => {
    const map = new Map<string, CanonicalSleepCycle>()
    for (const c of cycles) map.set(c.dateKey, c)
    return map
  }, [cycles])

  const scorePointByKey = useMemo(() => {
    const map = new Map<string, NightScorePoint>()
    for (const pt of nightScore.series) map.set(pt.dateKey, pt)
    return map
  }, [nightScore.series])

  const recentKeys14 = useMemo(() => getRecentDateKeys(todayKey, 14), [todayKey])

  const recentCycles14 = useMemo(
    () => recentKeys14.map((dateKey) => ({ dateKey, cycle: cycleByKey.get(dateKey) ?? null })),
    [recentKeys14, cycleByKey],
  )

  const toggleRec = (id: string) => {
    setOpenRecIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const toggleMax = (id: string) => {
    setOpenMaxIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const getSimOn = (f: NightScoreSimulatorFactor) =>
    simOverrides[f.id] ?? (f.todayObservedState ?? false)

  const toggleSimFactor = (f: NightScoreSimulatorFactor) => {
    const current = getSimOn(f)
    setSimOverrides((prev) => ({ ...prev, [f.id]: !current }))
  }

  const wakingDriverPoints = useMemo<WakingDriverPoint[]>(() => {
    const complete = cycles.filter(
      (c): c is CanonicalSleepCycle & { wasoMin: number } =>
        c.isCompleteNight && c.wasoMin !== null,
    )
    const out: WakingDriverPoint[] = []
    for (const c of complete) {
      let xVal: number | null = null
      if (wakingMetric === 'day_awake') {
        xVal = c.totalDayAwakeMin ?? c.totalDayAwakeToSleepMin
      } else if (wakingMetric === 'morning_wake') {
        xVal = c.morningWakeClockMin
      } else {
        xVal = c.totalNapMin > 0 ? c.totalNapMin : null
      }
      if (xVal === null || !Number.isFinite(xVal)) continue
      out.push({
        dateKey: c.dateKey,
        xVal,
        wasoMin: c.wasoMin,
        wakingCount: c.wakingCount ?? 0,
        isSplitNight: Boolean(c.isSplitNight),
      })
    }
    return out
  }, [cycles, wakingMetric])

  if (childSleep.totalCycles === 0) {
    return (
      <section className="band" aria-label="Sleep analysis overview">
        <div className="compact-empty-note">
          Log your first night to unlock personalized sleep targets, patterns, and recommendations.
        </div>
      </section>
    )
  }

  const selectedScorePoint: NightScorePoint | null = selectedScoreKey
    ? scorePointByKey.get(selectedScoreKey) ?? null
    : null

  const selectedBedtimePt: SleepPressurePoint | null =
    sleepPressure.points.find((p) => p.dateKey === selectedBedtimeKey) ?? null

  const selectedWakingDriverPt: WakingDriverPoint | null =
    wakingDriverPoints.find((p) => p.dateKey === selectedWakingDriverKey) ?? null

  const selectedClockDot: WakingClockDot | null =
    wakingClock.dots.find(
      (d, idx) => `${d.dateKey}_${d.wokeMinFromNoon}_${idx}` === selectedClockDotId,
    ) ?? null

  const selectedDailyCycle = selectedDailyKey ? cycleByKey.get(selectedDailyKey) ?? null : null
  const selectedScheduleCycle = selectedScheduleKey
    ? cycleByKey.get(selectedScheduleKey) ?? null
    : null

  const strongOrPromisingCount = trackedFactors.filter(
    (f) => f.status === 'strong' || f.status === 'promising',
  ).length

  const renderNightScoreChart = () => {
    if (nightScore.series.length === 0) return null
    const left = 30
    const right = 330
    const top = 16
    const bottom = 132
    const plotW = right - left
    const plotH = bottom - top

    const pointsToPlot = recentKeys14.some((k) => scorePointByKey.has(k))
      ? recentKeys14.map((k) => ({ dateKey: k, pt: scorePointByKey.get(k) ?? null }))
      : nightScore.series.slice(-14).map((pt) => ({ dateKey: pt.dateKey, pt }))

    const colW = plotW / pointsToPlot.length
    const barW = Math.min(15, Math.max(8, colW - 6))
    const toY = (val: number) => bottom - (Math.max(0, Math.min(100, val)) / 100) * plotH
    const yTicks = [0, 50, 85, 100]
    const avgY = nightScore.avgScore !== null ? toY(nightScore.avgScore) : null

    return (
      <>
        <svg
          className="chart-svg"
          viewBox="0 0 340 156"
          role="img"
          aria-label="14-day Night Score trend chart"
        >
          {yTicks.map((tick) => {
            const y = toY(tick)
            const isGreat = tick === 85
            return (
              <g key={tick}>
                <line
                  x1={left}
                  y1={y}
                  x2={right}
                  y2={y}
                  stroke={
                    tick === 0
                      ? 'var(--rule-strong)'
                      : isGreat
                        ? 'var(--restore-solid)'
                        : 'var(--rule)'
                  }
                  strokeWidth={isGreat ? '1' : '1'}
                  strokeDasharray={isGreat ? '3 3' : undefined}
                  opacity={isGreat ? '0.65' : '1'}
                />
                <text
                  x={left - 5}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill={isGreat ? 'var(--restore-text)' : 'var(--ink-muted)'}
                >
                  {tick}
                </text>
              </g>
            )
          })}

          {avgY !== null && (
            <line
              x1={left}
              y1={avgY}
              x2={right}
              y2={avgY}
              stroke="var(--ink-secondary)"
              strokeWidth="1"
              strokeDasharray="4 3"
              opacity="0.7"
            />
          )}

          {pointsToPlot.map(({ dateKey, pt }, idx) => {
            const cx = left + idx * colW + colW / 2
            const bx = cx - barW / 2
            const selected = selectedScoreKey === dateKey
            const showDateTick =
              idx === 0 ||
              idx === pointsToPlot.length - 1 ||
              (pointsToPlot.length >= 10 && (idx === 4 || idx === 9))

            return (
              <g
                key={dateKey}
                role={pt ? 'button' : undefined}
                tabIndex={pt ? 0 : undefined}
                style={{ cursor: pt ? 'pointer' : 'default' }}
                aria-label={
                  pt
                    ? `${formatFriendlyDate(dateKey, todayKey)}: Night Score ${pt.score} out of 100`
                    : `${formatFriendlyDate(dateKey, todayKey)}: no Night Score`
                }
                onClick={() => {
                  if (!pt) return
                  setSelectedScoreKey((prev) => (prev === dateKey ? null : dateKey))
                }}
                onKeyDown={(e) => {
                  if (!pt) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedScoreKey((prev) => (prev === dateKey ? null : dateKey))
                  }
                }}
              >
                {selected && (
                  <rect
                    x={bx - 2}
                    y={top}
                    width={barW + 4}
                    height={plotH}
                    fill="var(--bg-subtle)"
                    stroke="var(--ink-primary)"
                    strokeWidth="1"
                    rx="3"
                  />
                )}
                {pt ? (
                  <>
                    <rect
                      x={bx}
                      y={toY(pt.score)}
                      width={barW}
                      height={Math.max(4, bottom - toY(pt.score))}
                      fill={nightScoreTierColor(pt.tier)}
                      opacity={0.92}
                      rx="2.5"
                    />
                    {pointsToPlot.length <= 14 && (
                      <text
                        x={cx}
                        y={Math.max(top + 8, toY(pt.score) - 3)}
                        textAnchor="middle"
                        fontSize="7.8"
                        fontWeight="700"
                        fill="var(--ink-secondary)"
                      >
                        {pt.score}
                      </text>
                    )}
                  </>
                ) : (
                  <line
                    x1={bx + 2}
                    y1={bottom - 3}
                    x2={bx + barW - 2}
                    y2={bottom - 3}
                    stroke="var(--rule-strong)"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                )}
                {showDateTick && (
                  <text
                    x={cx}
                    y={bottom + 14}
                    textAnchor="middle"
                    fontSize="9"
                    fill="var(--ink-muted)"
                  >
                    {dateKey === todayKey ? 'Today' : formatShortDateTick(dateKey)}
                  </text>
                )}
                <rect x={left + idx * colW} y={top} width={colW} height={plotH} fill="transparent" />
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend">
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--restore-solid)' }} />
            Great (85+)
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--sleep-solid)' }} />
            Good (65–84)
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--reflect-solid)' }} />
            Fair (45–64)
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--danger-solid)' }} />
            Rough (&lt;45)
          </span>
        </div>

        {selectedScorePoint && (
          <div className="inline-callout banner-surface">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedScorePoint.dateKey, todayKey)}</strong> ·{' '}
              <span className="mono-num">{selectedScorePoint.score}/100</span>
              {selectedScorePoint.breakdown.bedtimeWalkMin > 0
                ? ` · Bed walk ${selectedScorePoint.breakdown.bedtimeWalkMin}m${selectedScorePoint.breakdown.bedtimeWalkEstimated ? ' est.' : ''} (−${selectedScorePoint.breakdown.bedtimeWalkPtsLost} pts)`
                : ' · Solo bedtime (0)'}
              {selectedScorePoint.breakdown.walkedWakingCount > 0
                ? ` · ${selectedScorePoint.breakdown.walkedWakingCount} walked wake${selectedScorePoint.breakdown.walkedWakingCount === 1 ? '' : 's'} ${selectedScorePoint.breakdown.walkedWakeAwakeMin}m+${selectedScorePoint.breakdown.walkedWakeTaxMin}m (−${selectedScorePoint.breakdown.walkedWakePtsLost} pts)`
                : ' · 0 walked wakes'}
              {selectedScorePoint.breakdown.soloWakingCount > 0
                ? ` · ${selectedScorePoint.breakdown.soloWakingCount} solo wake (0)`
                : ''}
              {selectedScorePoint.breakdown.bedtimePreWalkWaitMin > 0
                ? ` · ${selectedScorePoint.breakdown.bedtimePreWalkWaitMin}m pre-walk in bed (0)`
                : ''}
            </div>
            {onSelectNight && (
              <button
                type="button"
                className="callout-open-btn"
                onClick={() => onSelectNight(selectedScorePoint.dateKey)}
              >
                Open <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  // Bedtime scatter scales
  const renderBedtimeChart = () => {
    const pts = sleepPressure.points
    if (pts.length === 0) {
      return (
        <div className="compact-empty-note">
          Log nap end and bedtime room entry to chart how post-nap timing affects settling.
        </div>
      )
    }

    const left = 38
    const right = 326
    const top = 20
    const bottom = 160
    const plotW = right - left
    const plotH = bottom - top

    const optMin = sleepPressure.optimalRoomEntryMin
    const optMax = sleepPressure.optimalRoomEntryMax
    const floorMed = sleepPressure.ww2ToSleepSummary.median

    const xValues = pts.map((p) => p.ww2ToRoomMin)
    if (optMin !== null) xValues.push(optMin)
    if (optMax !== null) xValues.push(optMax)
    if (floorMed !== null) xValues.push(floorMed)

    let xMin = Math.floor((Math.min(...xValues) - 15) / 30) * 30
    let xMax = Math.ceil((Math.max(...xValues) + 15) / 30) * 30
    if (xMax - xMin < 60) {
      xMin -= 30
      xMax += 30
    }

    const rawMaxY = Math.max(30, ...pts.map((p) => p.onsetLatencyMin))
    const yMax = Math.max(60, Math.ceil((rawMaxY + 10) / 30) * 30)

    const toX = (val: number) => left + ((val - xMin) / (xMax - xMin)) * plotW
    const toY = (val: number) => bottom - (Math.max(0, Math.min(val, yMax)) / yMax) * plotH

    const xTickStep = xMax - xMin > 150 ? 60 : 30
    const xTicks: number[] = []
    const firstTick = Math.ceil(xMin / xTickStep) * xTickStep
    for (let t = firstTick; t <= xMax; t += xTickStep) xTicks.push(t)

    const yTickStep = yMax <= 90 ? 30 : Math.ceil(yMax / 3 / 30) * 30
    const yTicks: number[] = []
    for (let t = 0; t <= yMax; t += yTickStep) yTicks.push(t)

    const zoneX1 = optMin !== null ? Math.max(left, Math.min(right, toX(optMin))) : null
    const zoneX2 = optMax !== null ? Math.max(left, Math.min(right, toX(optMax))) : null
    const floorX =
      floorMed !== null && floorMed >= xMin && floorMed <= xMax ? toX(floorMed) : null

    return (
      <>
        <svg
          className="chart-svg"
          viewBox="0 0 340 190"
          role="img"
          aria-label="Post-nap wake before room versus time to fall asleep"
        >
          {zoneX1 !== null && zoneX2 !== null && (
            <>
              <rect
                x={zoneX1}
                y={top}
                width={Math.max(2, zoneX2 - zoneX1)}
                height={plotH}
                fill="var(--restore-soft)"
                opacity="0.75"
                rx="3"
              />
              <text
                x={(zoneX1 + zoneX2) / 2}
                y={top - 6}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="var(--restore-text)"
              >
                Sweet spot
              </text>
            </>
          )}

          {yTicks.map((tick) => {
            const y = toY(tick)
            return (
              <g key={tick}>
                <line
                  x1={left}
                  y1={y}
                  x2={right}
                  y2={y}
                  stroke={tick === 0 ? 'var(--rule-strong)' : 'var(--rule)'}
                  strokeWidth="1"
                />
                <text
                  x={left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                >
                  {tick}m
                </text>
              </g>
            )
          })}

          {floorX !== null && (
            <>
              <line
                x1={floorX}
                y1={top}
                x2={floorX}
                y2={bottom}
                stroke="var(--ink-muted)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              <text
                x={floorX > right - 42 ? floorX - 4 : floorX + 4}
                y={top + 10}
                textAnchor={floorX > right - 42 ? 'end' : 'start'}
                fontSize="8.5"
                fontWeight="600"
                fill="var(--ink-muted)"
              >
                Floor {formatMinutesAsDuration(Math.round(floorMed!))}
              </text>
            </>
          )}

          {xTicks.map((tick) => {
            const x = toX(tick)
            return (
              <g key={tick}>
                <line x1={x} y1={bottom} x2={x} y2={bottom + 4} stroke="var(--rule-strong)" />
                <text
                  x={x}
                  y={bottom + 15}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                >
                  {formatShortHourTick(tick)}
                </text>
              </g>
            )
          })}

          {pts.map((pt) => {
            const cx = toX(pt.ww2ToRoomMin)
            const cy = toY(pt.onsetLatencyMin)
            const selected = selectedBedtimeKey === pt.dateKey
            const dotColor =
              pt.onsetLatencyMin <= 30
                ? 'var(--restore-solid)'
                : pt.onsetLatencyMin >= 55
                  ? 'var(--danger-solid)'
                  : 'var(--sleep-solid)'
            return (
              <g
                key={pt.dateKey}
                role="button"
                tabIndex={0}
                style={{ cursor: 'pointer' }}
                aria-label={`${formatFriendlyDate(pt.dateKey, todayKey)}: ${formatMinutesAsDuration(pt.ww2ToRoomMin)} after nap, ${formatMinutesAsDuration(pt.onsetLatencyMin)} to sleep`}
                onClick={() =>
                  setSelectedBedtimeKey((prev) => (prev === pt.dateKey ? null : pt.dateKey))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedBedtimeKey((prev) => (prev === pt.dateKey ? null : pt.dateKey))
                  }
                }}
              >
                {selected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={8.5}
                    fill="none"
                    stroke="var(--ink-primary)"
                    strokeWidth="2"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={selected ? 6.2 : 5}
                  fill={dotColor}
                  opacity={pt.isCompleteNight ? 0.92 : 0.65}
                  stroke="var(--bg-elevated)"
                  strokeWidth="1.2"
                />
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend">
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--restore-solid)' }} />
            Calm (&le;30m)
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--sleep-solid)' }} />
            31–54m
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--danger-solid)' }} />
            Long (55m+)
          </span>
        </div>

        {selectedBedtimePt && (
          <div className="inline-callout banner-surface">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedBedtimePt.dateKey, todayKey)}</strong> · Entered{' '}
              {formatMinutesAsDuration(selectedBedtimePt.ww2ToRoomMin)} after nap · Settled in{' '}
              {formatMinutesAsDuration(selectedBedtimePt.onsetLatencyMin)}
              {selectedBedtimePt.bedtimeCarryMin > 0
                ? ` (${formatMinutesAsDuration(selectedBedtimePt.bedtimeCarryMin)} walk/carry)`
                : ' (calm settle)'}
            </div>
            {onSelectNight && (
              <button
                type="button"
                className="callout-open-btn"
                onClick={() => onSelectNight(selectedBedtimePt.dateKey)}
              >
                Open <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {carryingBreakdown.bedtimeSampleCount > 0 && (
          <div className="bedtime-split-strip">
            <div className="bedtime-split-item">
              <span className="bedtime-split-lbl">Median settle</span>
              <span className="bedtime-split-val mono-num">
                {formatMaybeDuration(carryingBreakdown.bedtimeMedianLatencyMin)}
              </span>
            </div>
            <div className="bedtime-split-item">
              <span className="bedtime-split-lbl">Wait in bed</span>
              <span className="bedtime-split-val mono-num">
                {formatMaybeDuration(carryingBreakdown.bedtimeMedianWaitMin)}
              </span>
            </div>
            <div className="bedtime-split-item">
              <span className="bedtime-split-lbl">Walk / carry</span>
              <span className="bedtime-split-val mono-num">
                {formatMaybeDuration(carryingBreakdown.bedtimeMedianCarryMin)}
              </span>
            </div>
          </div>
        )}
      </>
    )
  }

  // Night Wakings — Drivers SVG scatter
  const renderWakingDriversChart = () => {
    const pts = wakingDriverPoints
    if (pts.length === 0) {
      return (
        <div className="compact-empty-note">
          Complete nights with overnight wake tracking will appear here.
        </div>
      )
    }

    const left = 38
    const right = 326
    const top = 20
    const bottom = 160
    const plotW = right - left
    const plotH = bottom - top

    const xVals = pts.map((p) => p.xVal)
    if (wakingMetric === 'day_awake' && wakingDriverThresholdMin !== null) {
      xVals.push(wakingDriverThresholdMin)
    }

    const tickStep = wakingMetric === 'morning_wake' ? 30 : 60
    let xMin = Math.floor((Math.min(...xVals) - 15) / tickStep) * tickStep
    let xMax = Math.ceil((Math.max(...xVals) + 15) / tickStep) * tickStep
    if (wakingMetric === 'nap_length') xMin = Math.max(0, xMin)
    if (xMax - xMin < tickStep) xMax = xMin + tickStep

    const rawMaxY = Math.max(30, ...pts.map((p) => p.wasoMin))
    const yMax = Math.max(60, Math.ceil((rawMaxY + 10) / 30) * 30)

    const toX = (val: number) => left + ((val - xMin) / (xMax - xMin)) * plotW
    const toY = (val: number) => bottom - (Math.max(0, Math.min(val, yMax)) / yMax) * plotH

    const xTickStep =
      xMax - xMin > tickStep * 4
        ? tickStep * 2
        : wakingMetric === 'morning_wake' && xMax - xMin > 120
          ? 60
          : tickStep
    const xTicks: number[] = []
    for (
      let t = Math.ceil(xMin / xTickStep) * xTickStep;
      t <= xMax;
      t += xTickStep
    ) {
      xTicks.push(t)
    }

    const yTickStep = yMax <= 90 ? 30 : Math.ceil(yMax / 3 / 30) * 30
    const yTicks: number[] = []
    for (let t = 0; t <= yMax; t += yTickStep) yTicks.push(t)

    const calmStart =
      wakingMetric === 'day_awake' && wakingDriverThresholdMin !== null
        ? Math.max(left, Math.min(right, toX(wakingDriverThresholdMin)))
        : null

    const formatXTick = (val: number) => {
      if (wakingMetric === 'morning_wake') return formatClockMinutes24h(val)
      return formatShortHourTick(val)
    }

    const formatXDetail = (val: number) => {
      if (wakingMetric === 'day_awake') return `${formatMinutesAsDuration(Math.round(val))} day awake`
      if (wakingMetric === 'morning_wake') return `Woke ${formatClockMinutes24h(val)}`
      return `${formatMinutesAsDuration(Math.round(val))} nap`
    }

    return (
      <>
        <svg
          className="chart-svg"
          viewBox="0 0 340 190"
          role="img"
          aria-label="Daytime sleep driver versus overnight awake minutes"
        >
          {calmStart !== null && right > calmStart + 6 && (
            <>
              <rect
                x={calmStart}
                y={top}
                width={right - calmStart}
                height={plotH}
                fill="var(--restore-soft)"
                opacity="0.65"
                rx="3"
              />
              <text
                x={(calmStart + right) / 2}
                y={top - 6}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="var(--restore-text)"
              >
                Calm zone
              </text>
            </>
          )}

          {yTicks.map((tick) => {
            const y = toY(tick)
            return (
              <g key={tick}>
                <line
                  x1={left}
                  y1={y}
                  x2={right}
                  y2={y}
                  stroke={tick === 0 ? 'var(--rule-strong)' : 'var(--rule)'}
                  strokeWidth="1"
                />
                <text
                  x={left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                >
                  {tick}m
                </text>
              </g>
            )
          })}

          {xTicks.map((tick) => {
            const x = toX(tick)
            return (
              <g key={tick}>
                <line x1={x} y1={bottom} x2={x} y2={bottom + 4} stroke="var(--rule-strong)" />
                <text
                  x={x}
                  y={bottom + 15}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                >
                  {formatXTick(tick)}
                </text>
              </g>
            )
          })}

          {pts.map((pt) => {
            const cx = toX(pt.xVal)
            const cy = toY(pt.wasoMin)
            const selected = selectedWakingDriverKey === pt.dateKey
            const dotColor = pt.isSplitNight
              ? 'var(--danger-solid)'
              : pt.wasoMin <= 15
                ? 'var(--restore-solid)'
                : 'var(--sleep-solid)'
            return (
              <g
                key={pt.dateKey}
                role="button"
                tabIndex={0}
                style={{ cursor: 'pointer' }}
                aria-label={`${formatFriendlyDate(pt.dateKey, todayKey)}: ${formatXDetail(pt.xVal)}, ${formatMinutesAsDuration(pt.wasoMin)} night awake`}
                onClick={() =>
                  setSelectedWakingDriverKey((prev) =>
                    prev === pt.dateKey ? null : pt.dateKey,
                  )
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedWakingDriverKey((prev) =>
                      prev === pt.dateKey ? null : pt.dateKey,
                    )
                  }
                }}
              >
                {selected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={8.5}
                    fill="none"
                    stroke="var(--ink-primary)"
                    strokeWidth="2"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={selected ? 6.2 : 5}
                  fill={dotColor}
                  opacity={0.92}
                  stroke="var(--bg-elevated)"
                  strokeWidth="1.2"
                />
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend">
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--restore-solid)' }} />
            Calm (&le;15m)
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--sleep-solid)' }} />
            Brief waking
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--danger-solid)' }} />
            Split night (45m+)
          </span>
        </div>

        {selectedWakingDriverPt && (
          <div className="inline-callout banner-surface">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedWakingDriverPt.dateKey, todayKey)}</strong> ·{' '}
              {formatXDetail(selectedWakingDriverPt.xVal)} · Night awake{' '}
              {formatMinutesAsDuration(selectedWakingDriverPt.wasoMin)} (
              {selectedWakingDriverPt.wakingCount} wake
              {selectedWakingDriverPt.wakingCount === 1 ? '' : 's'}
              {selectedWakingDriverPt.isSplitNight ? ', split night' : ''})
            </div>
            {onSelectNight && (
              <button
                type="button"
                className="callout-open-btn"
                onClick={() => onSelectNight(selectedWakingDriverPt.dateKey)}
              >
                Open <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  // Night Wakings — Clock SVG scatter
  const renderWakingClockChart = () => {
    const dots = wakingClock.dots
    if (dots.length === 0) {
      return (
        <div className="compact-empty-note">
          No overnight wakings logged across {wakingClock.completeNights} complete nights.
        </div>
      )
    }

    const left = 38
    const right = 326
    const top = 16
    const bottom = 148
    const plotW = right - left
    const plotH = bottom - top

    const xMin = 480 // 20:00
    const xMax = 1080 // 06:00
    const rawMaxY = Math.max(30, ...dots.map((d) => d.wasoMin))
    const yMax = Math.max(60, Math.ceil((rawMaxY + 10) / 30) * 30)

    const toX = (minFromNoon: number) =>
      left + ((Math.max(xMin, Math.min(xMax, minFromNoon)) - xMin) / (xMax - xMin)) * plotW
    const toY = (val: number) => bottom - (Math.max(0, Math.min(val, yMax)) / yMax) * plotH

    const maxBucketWaso = Math.max(1, ...wakingClock.buckets.map((b) => b.totalWasoMin))
    const xTicks = [480, 600, 720, 840, 960, 1080]
    const yTickStep = yMax <= 90 ? 30 : Math.ceil(yMax / 3 / 30) * 30
    const yTicks: number[] = []
    for (let t = 0; t <= yMax; t += yTickStep) yTicks.push(t)

    return (
      <>
        <svg
          className="chart-svg"
          viewBox="0 0 340 175"
          role="img"
          aria-label="Overnight waking clock distribution from 20:00 to 06:00"
        >
          {wakingClock.buckets.map((b) => {
            const startMin = b.hourFromNoon * 60
            if (startMin < xMin || startMin >= xMax || b.totalWasoMin === 0) return null
            const bx1 = toX(startMin)
            const bx2 = toX(Math.min(xMax, startMin + 60))
            const barH = Math.max(4, (b.totalWasoMin / maxBucketWaso) * (plotH * 0.45))
            return (
              <rect
                key={b.hourFromNoon}
                x={bx1 + 1}
                y={bottom - barH}
                width={Math.max(4, bx2 - bx1 - 2)}
                height={barH}
                fill="var(--sleep-soft)"
                opacity="0.7"
                rx="2"
              />
            )
          })}

          {yTicks.map((tick) => {
            const y = toY(tick)
            return (
              <g key={tick}>
                <line
                  x1={left}
                  y1={y}
                  x2={right}
                  y2={y}
                  stroke={tick === 0 ? 'var(--rule-strong)' : 'var(--rule)'}
                  strokeWidth="1"
                />
                <text
                  x={left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                >
                  {tick}m
                </text>
              </g>
            )
          })}

          {xTicks.map((tick) => {
            const x = toX(tick)
            return (
              <g key={tick}>
                <line x1={x} y1={bottom} x2={x} y2={bottom + 4} stroke="var(--rule-strong)" />
                <text
                  x={x}
                  y={bottom + 15}
                  textAnchor="middle"
                  fontSize="9"
                  fill="var(--ink-muted)"
                >
                  {formatNightMinutes24h(tick)}
                </text>
              </g>
            )
          })}

          {dots.map((dot, idx) => {
            const dotId = `${dot.dateKey}_${dot.wokeMinFromNoon}_${idx}`
            const cx = toX(dot.wokeMinFromNoon)
            const cy = toY(dot.wasoMin)
            const selected = selectedClockDotId === dotId
            const dotColor = dot.isSplit
              ? 'var(--danger-solid)'
              : dot.solo
                ? 'var(--restore-solid)'
                : 'var(--sleep-solid)'
            return (
              <g
                key={dotId}
                role="button"
                tabIndex={0}
                style={{ cursor: 'pointer' }}
                aria-label={`${formatFriendlyDate(dot.dateKey, todayKey)}: woke ${dot.clockLabel}, awake ${formatMinutesAsDuration(dot.wasoMin)}`}
                onClick={() => setSelectedClockDotId((prev) => (prev === dotId ? null : dotId))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedClockDotId((prev) => (prev === dotId ? null : dotId))
                  }
                }}
              >
                {selected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={8.5}
                    fill="none"
                    stroke="var(--ink-primary)"
                    strokeWidth="2"
                  />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={selected ? 6.2 : 5}
                  fill={dotColor}
                  opacity={0.92}
                  stroke="var(--bg-elevated)"
                  strokeWidth="1.2"
                />
                <circle cx={cx} cy={cy} r={14} fill="transparent" />
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend">
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--restore-solid)' }} />
            Self-settled
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--sleep-solid)' }} />
            Walk/carried
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--danger-solid)' }} />
            Split (45m+)
          </span>
        </div>

        {selectedClockDot && (
          <div className="inline-callout banner-surface">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedClockDot.dateKey, todayKey)}</strong> · Woke{' '}
              {selectedClockDot.clockLabel} · Awake{' '}
              {formatMinutesAsDuration(selectedClockDot.wasoMin)} ·{' '}
              {selectedClockDot.solo
                ? 'Self-settled'
                : `Carry ${formatMinutesAsDuration(selectedClockDot.carryMin)}`}
            </div>
            {onSelectNight && (
              <button
                type="button"
                className="callout-open-btn"
                onClick={() => onSelectNight(selectedClockDot.dateKey)}
              >
                Open <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  // Total Sleep — Daily Total 14d Stacked Bar Chart
  const renderDailyTotalChart = () => {
    const left = 36
    const right = 328
    const top = 16
    const bottom = 158
    const plotW = right - left
    const plotH = bottom - top
    const colW = plotW / recentCycles14.length
    const barW = Math.min(14, Math.max(9, colW - 6))

    const budgetMin = sleepBudget.total24hSleepSummary.median
    const maxDataMin = recentCycles14.reduce((mx, { cycle }) => {
      if (!cycle) return mx
      const sum = (cycle.nightSleepMin ?? 0) + cycle.totalNapMin + (cycle.wasoMin ?? 0)
      return Math.max(mx, sum)
    }, 0)
    const yMax = Math.max(
      780,
      Math.ceil((Math.max(maxDataMin, budgetMin ?? 0) + 60) / 120) * 120,
    )

    const toY = (val: number) => bottom - (Math.max(0, Math.min(val, yMax)) / yMax) * plotH
    const yTicks = [0, 240, 480, 720]
    if (yMax >= 840) yTicks.push(840)

    const budgetY = budgetMin !== null ? toY(budgetMin) : null

    return (
      <>
        <svg
          className="chart-svg"
          viewBox="0 0 340 185"
          role="img"
          aria-label="14-day daily sleep breakdown showing night sleep, naps, and overnight awake time"
        >
          {yTicks.map((tick) => {
            const y = toY(tick)
            return (
              <g key={tick}>
                <line
                  x1={left}
                  y1={y}
                  x2={right}
                  y2={y}
                  stroke={tick === 0 ? 'var(--rule-strong)' : 'var(--rule)'}
                  strokeWidth="1"
                />
                <text
                  x={left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill="var(--ink-muted)"
                >
                  {Math.round(tick / 60)}h
                </text>
              </g>
            )
          })}

          {budgetY !== null && (
            <>
              <line
                x1={left}
                y1={budgetY}
                x2={right}
                y2={budgetY}
                stroke="var(--ink-secondary)"
                strokeWidth="1.2"
                strokeDasharray="4 3"
              />
              <rect
                x={right - 84}
                y={budgetY - 13}
                width={84}
                height={12}
                rx={3}
                fill="var(--bg-elevated)"
                opacity="0.92"
              />
              <text
                x={right - 3}
                y={budgetY - 4}
                textAnchor="end"
                fontSize="8.5"
                fontWeight="600"
                fill="var(--ink-secondary)"
              >
                Budget {formatMinutesAsDuration(Math.round(budgetMin!))}
              </text>
            </>
          )}

          {recentCycles14.map(({ dateKey, cycle }, idx) => {
            const cx = left + idx * colW + colW / 2
            const bx = cx - barW / 2
            const night = cycle?.nightSleepMin ?? 0
            const nap = cycle?.totalNapMin ?? 0
            const waso = cycle?.wasoMin ?? 0
            const hasBar = Boolean(cycle && (night > 0 || nap > 0))
            const selected = selectedDailyKey === dateKey

            const yNightTop = toY(night)
            const hNight = bottom - yNightTop
            const yNapTop = toY(night + nap)
            const hNap = yNightTop - yNapTop
            const yWasoTop = toY(night + nap + waso)
            const hWaso = yNapTop - yWasoTop

            const showDateTick = idx === 0 || idx === 4 || idx === 9 || idx === 13

            return (
              <g
                key={dateKey}
                role="button"
                tabIndex={0}
                style={{ cursor: cycle ? 'pointer' : 'default' }}
                aria-label={`${formatFriendlyDate(dateKey, todayKey)}${cycle ? `: ${formatMinutesAsDuration(night + nap)} sleep` : ': no data'}`}
                onClick={() => {
                  if (!cycle) return
                  setSelectedDailyKey((prev) => (prev === dateKey ? null : dateKey))
                }}
                onKeyDown={(e) => {
                  if (!cycle) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedDailyKey((prev) => (prev === dateKey ? null : dateKey))
                  }
                }}
              >
                {selected && (
                  <rect
                    x={bx - 2}
                    y={top}
                    width={barW + 4}
                    height={plotH}
                    fill="var(--bg-subtle)"
                    stroke="var(--ink-primary)"
                    strokeWidth="1"
                    rx="3"
                  />
                )}
                {hasBar ? (
                  <>
                    {night > 0 && (
                      <rect
                        x={bx}
                        y={yNightTop}
                        width={barW}
                        height={Math.max(1, hNight)}
                        fill="var(--sleep-solid)"
                        rx="2"
                      />
                    )}
                    {nap > 0 && (
                      <rect
                        x={bx}
                        y={yNapTop}
                        width={barW}
                        height={Math.max(2, hNap)}
                        fill="var(--restore-solid)"
                        rx="2"
                      />
                    )}
                    {waso > 0 && (
                      <rect
                        x={bx}
                        y={yWasoTop}
                        width={barW}
                        height={Math.max(1.5, hWaso)}
                        fill="var(--danger-solid)"
                        rx="1.5"
                      />
                    )}
                  </>
                ) : (
                  <line
                    x1={bx + 2}
                    y1={bottom - 3}
                    x2={bx + barW - 2}
                    y2={bottom - 3}
                    stroke="var(--rule-strong)"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                )}
                {showDateTick && (
                  <text
                    x={cx}
                    y={bottom + 15}
                    textAnchor="middle"
                    fontSize="9"
                    fill="var(--ink-muted)"
                  >
                    {dateKey === todayKey ? 'Today' : formatShortDateTick(dateKey)}
                  </text>
                )}
                <rect x={left + idx * colW} y={top} width={colW} height={plotH} fill="transparent" />
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend">
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--sleep-solid)' }} />
            Night
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--restore-solid)' }} />
            Nap
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--danger-solid)' }} />
            Night awake
          </span>
        </div>

        {selectedDailyCycle && (
          <div className="inline-callout banner-surface">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedDailyCycle.dateKey, todayKey)}</strong> ·{' '}
              {selectedDailyCycle.nightSleepMin !== null
                ? `Total ${formatMinutesAsDuration(selectedDailyCycle.nightSleepMin + selectedDailyCycle.totalNapMin)}`
                : 'In progress'}{' '}
              (Night {formatMaybeDuration(selectedDailyCycle.nightSleepMin)} · Nap{' '}
              {formatMinutesAsDuration(selectedDailyCycle.totalNapMin)} · Awake{' '}
              {formatMaybeDuration(selectedDailyCycle.wasoMin)})
              {selectedDailyCycle.daySetting
                ? ` · ${selectedDailyCycle.daySetting === 'daycare' ? 'Daycare' : 'Home'}`
                : ''}
            </div>
            {onSelectNight && (
              <button
                type="button"
                className="callout-open-btn"
                onClick={() => onSelectNight(selectedDailyCycle.dateKey)}
              >
                Open <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  // Total Sleep — Schedule 14d Vertical Timeline from CanonicalSleepCycle
  const renderScheduleChart = () => {
    const left = 40
    const right = 328
    const top = 14
    const bottom = 178
    const plotW = right - left
    const plotH = bottom - top
    const colW = plotW / recentCycles14.length
    const segW = Math.min(11, Math.max(7, colW - 8))

    const yMin = 390 // 18:30
    const yMax = 1260 // 09:00
    const toY = (minFromNoon: number) =>
      top + ((Math.max(yMin, Math.min(yMax, minFromNoon)) - yMin) / (yMax - yMin)) * plotH

    const yTicks = [480, 600, 720, 840, 960, 1080, 1200]
    const medAsleep = computeMedianNum(
      recentCycles14.map((item) =>
        item.cycle?.isCompleteNight ? item.cycle.firstAsleepMinFromNoon : null,
      ),
    )
    const medWake = computeMedianNum(
      recentCycles14.map((item) =>
        item.cycle?.isCompleteNight ? item.cycle.nextMorningWakeMinFromNoon : null,
      ),
    )

    return (
      <>
        <svg
          className="chart-svg"
          viewBox="0 0 340 202"
          role="img"
          aria-label="14-day sleep schedule showing room entry, sleep segments, and wake times"
        >
          {yTicks.map((tick) => {
            const y = toY(tick)
            return (
              <g key={tick}>
                <line x1={left} y1={y} x2={right} y2={y} stroke="var(--rule)" strokeWidth="1" />
                <text
                  x={left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill="var(--ink-muted)"
                >
                  {formatNightMinutes24h(tick)}
                </text>
              </g>
            )
          })}

          {medAsleep !== null && (
            <line
              x1={left}
              y1={toY(medAsleep)}
              x2={right}
              y2={toY(medAsleep)}
              stroke="var(--restore-solid)"
              strokeWidth="1.1"
              strokeDasharray="3 3"
              opacity="0.85"
            />
          )}
          {medWake !== null && (
            <line
              x1={left}
              y1={toY(medWake)}
              x2={right}
              y2={toY(medWake)}
              stroke="var(--sleep-solid)"
              strokeWidth="1.1"
              strokeDasharray="3 3"
              opacity="0.85"
            />
          )}

          {recentCycles14.map(({ dateKey, cycle }, idx) => {
            const cx = left + idx * colW + colW / 2
            const bx = cx - segW / 2
            const selected = selectedScheduleKey === dateKey
            const showDateTick = idx === 0 || idx === 4 || idx === 9 || idx === 13

            return (
              <g
                key={dateKey}
                role="button"
                tabIndex={0}
                style={{ cursor: cycle ? 'pointer' : 'default' }}
                aria-label={`${formatFriendlyDate(dateKey, todayKey)} sleep schedule`}
                onClick={() => {
                  if (!cycle) return
                  setSelectedScheduleKey((prev) => (prev === dateKey ? null : dateKey))
                }}
                onKeyDown={(e) => {
                  if (!cycle) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setSelectedScheduleKey((prev) => (prev === dateKey ? null : dateKey))
                  }
                }}
              >
                {selected && (
                  <rect
                    x={bx - 2.5}
                    y={top}
                    width={segW + 5}
                    height={plotH}
                    fill="var(--bg-subtle)"
                    stroke="var(--ink-primary)"
                    strokeWidth="1"
                    rx="3"
                  />
                )}

                {cycle?.sleepSegments.map((seg, sIdx) => {
                  if (
                    seg.startMinFromNoon === undefined ||
                    seg.endMinFromNoon === undefined ||
                    !Number.isFinite(seg.startMinFromNoon) ||
                    !Number.isFinite(seg.endMinFromNoon)
                  ) {
                    return null
                  }
                  const sy1 = toY(seg.startMinFromNoon)
                  const sy2 = toY(seg.endMinFromNoon)
                  return (
                    <rect
                      key={`${seg.startEventId}_${sIdx}`}
                      x={bx}
                      y={sy1}
                      width={segW}
                      height={Math.max(3, sy2 - sy1)}
                      fill="var(--sleep-solid)"
                      opacity={0.9}
                      rx="3"
                    />
                  )
                })}

                {cycle?.wentToRoomMinFromNoon !== null &&
                  cycle?.wentToRoomMinFromNoon !== undefined && (
                    <circle
                      cx={cx}
                      cy={toY(cycle.wentToRoomMinFromNoon)}
                      r={3.2}
                      fill="var(--bg-elevated)"
                      stroke="var(--restore-solid)"
                      strokeWidth="1.8"
                    />
                  )}

                {showDateTick && (
                  <text
                    x={cx}
                    y={bottom + 15}
                    textAnchor="middle"
                    fontSize="9"
                    fill="var(--ink-muted)"
                  >
                    {dateKey === todayKey ? 'Today' : formatShortDateTick(dateKey)}
                  </text>
                )}

                <rect x={left + idx * colW} y={top} width={colW} height={plotH} fill="transparent" />
              </g>
            )
          })}
        </svg>

        <div className="heatmap-legend">
          <span className="heatmap-legend-item">
            <span
              className="legend-dot"
              style={{
                background: 'var(--bg-elevated)',
                border: '2px solid var(--restore-solid)',
              }}
            />
            Entered room
          </span>
          <span className="heatmap-legend-item">
            <span className="legend-dot" style={{ background: 'var(--sleep-solid)' }} />
            Asleep window
          </span>
        </div>

        {selectedScheduleCycle && (
          <div className="inline-callout banner-surface">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedScheduleCycle.dateKey, todayKey)}</strong> · Room{' '}
              {selectedScheduleCycle.wentToRoomMinFromNoon !== null
                ? formatNightMinutes24h(selectedScheduleCycle.wentToRoomMinFromNoon)
                : '—'}{' '}
              · Asleep{' '}
              {selectedScheduleCycle.firstAsleepMinFromNoon !== null
                ? formatNightMinutes24h(selectedScheduleCycle.firstAsleepMinFromNoon)
                : '—'}{' '}
              · Wake{' '}
              {selectedScheduleCycle.nextMorningWakeMinFromNoon !== null &&
              selectedScheduleCycle.nextMorningWakeMinFromNoon !== undefined
                ? formatNightMinutes24h(selectedScheduleCycle.nextMorningWakeMinFromNoon)
                : '—'}{' '}
              · Night {formatMaybeDuration(selectedScheduleCycle.nightSleepMin)}
            </div>
            {onSelectNight && (
              <button
                type="button"
                className="callout-open-btn"
                onClick={() => onSelectNight(selectedScheduleCycle.dateKey)}
              >
                Open <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  // Compute live What-If Night Score projection
  const simBaseScore = nightScore.baselineScore ?? 70
  const simBaseWakes = nightScore.baselineWalkedWakes ?? 1
  const simBaseWalk = nightScore.baselineBedtimeWalkMin ?? 15
  let simScoreDelta = 0
  let simWakeDelta = 0
  let simWalkDelta = 0
  for (const sf of nightScore.simulatorFactors) {
    const on = getSimOn(sf)
    const weight = on ? 1 - sf.optimalShare : -sf.optimalShare
    simScoreDelta += weight * sf.scoreLiftPts
    simWakeDelta += weight * sf.wakingsDelta
    simWalkDelta += weight * sf.bedtimeWalkDeltaMin
  }
  const simProjectedScore = Math.max(0, Math.min(100, Math.round(simBaseScore + simScoreDelta)))
  const simProjectedDiff = simProjectedScore - simBaseScore
  const simProjectedWakes = Math.max(0, Math.round((simBaseWakes + simWakeDelta) * 10) / 10)
  const simProjectedWalk = Math.max(0, Math.round(simBaseWalk + simWalkDelta))

  return (
    <div className="insights-stack">
      {/* Night Score Hero & 14-Day Trend */}
      {nightScore.scoredNights > 0 && nightScore.latestNight && (
        <section className="band-tight" aria-label="Night Score summary">
          <div className="section-header">
            <h2 className="section-kicker">Night Score</h2>
            <button
              id="night-score-formula-btn"
              type="button"
              className="rec-stats-btn"
              aria-expanded={formulaOpen}
              onClick={() => setFormulaOpen((prev) => !prev)}
            >
              <HelpCircle size={12} aria-hidden="true" />
              <span>{formulaOpen ? 'Hide rules' : 'How it scores'}</span>
            </button>
          </div>

          {formulaOpen && (
            <div className="formula-drawer">
              <div className="formula-line">
                <strong>100</strong> = sleeping straight through with no bedtime walking (pre-walk time in bed costs <strong>0</strong>).
              </div>
              <div className="formula-line">
                <strong>Walked wakeups</strong>: each removes time awake + 30m (scaled across 240m = 0). Solo resettles cost <strong>0</strong>.
              </div>
              <div className="formula-line">
                <strong>Bedtime walking</strong>: removes active walking minutes before falling asleep.
              </div>
            </div>
          )}

          <div className={`night-score-card tier-${nightScore.latestNight.tier}`}>
            <div className="night-score-hero-row">
              <div className="night-score-main">
                <div className="night-score-num-row">
                  <span id="night-score-hero-val" className="night-score-val mono-num">
                    {nightScore.latestNight.score}
                  </span>
                  <span className="night-score-denom mono-num">/100</span>
                  <span className={`night-score-tier-pill tier-${nightScore.latestNight.tier}`}>
                    {nightScoreTierLabel(nightScore.latestNight.tier)}
                  </span>
                </div>
                <div className="night-score-date">
                  Last night · {formatFriendlyDate(nightScore.latestNight.dateKey, todayKey)}
                </div>
                <div className="night-score-subline">
                  {nightScore.latestNight.breakdown.totalPenaltyMin === 0
                    ? nightScore.latestNight.breakdown.soloWakingCount > 0
                      ? `Solo bedtime · ${nightScore.latestNight.breakdown.soloWakingCount} solo resettle (0 penalty)`
                      : 'Slept straight through · 0m walked'
                    : [
                        nightScore.latestNight.breakdown.bedtimeWalkMin > 0
                          ? `${nightScore.latestNight.breakdown.bedtimeWalkMin}m bed walk`
                          : 'Solo bedtime',
                        nightScore.latestNight.breakdown.walkedWakingCount > 0
                          ? `${nightScore.latestNight.breakdown.walkedWakingCount} walked wake${nightScore.latestNight.breakdown.walkedWakingCount === 1 ? '' : 's'} (${nightScore.latestNight.breakdown.walkedWakeAwakeMin}m+${nightScore.latestNight.breakdown.walkedWakeTaxMin}m)`
                          : '0 walked wakes',
                        nightScore.latestNight.breakdown.bedtimePreWalkWaitMin > 0
                          ? `${nightScore.latestNight.breakdown.bedtimePreWalkWaitMin}m pre-walk in bed (0)`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                </div>
              </div>

              <div className="night-score-stats-col">
                <div className="night-score-mini">
                  <span className="night-score-mini-lbl">
                    {nightScore.scoredNights >= 7 ? '7d Avg' : 'Avg'}
                  </span>
                  <span className="night-score-mini-val mono-num">
                    {nightScore.recent7dAvg ?? nightScore.avgScore ?? '—'}
                    {nightScore.trendDelta !== null && Math.abs(nightScore.trendDelta) >= 2 && (
                      <span
                        className={`trend-pill mono-num ${nightScore.trendDelta > 0 ? 'good' : 'warn'}`}
                        style={{ marginLeft: 4 }}
                      >
                        {nightScore.trendDelta > 0 ? '+' : ''}
                        {nightScore.trendDelta}
                      </span>
                    )}
                  </span>
                </div>
                <div className="night-score-mini">
                  <span className="night-score-mini-lbl">Best</span>
                  <span className="night-score-mini-val mono-num">{nightScore.bestScore ?? '—'}</span>
                </div>
                <div className="night-score-mini">
                  <span className="night-score-mini-lbl">Straight thru</span>
                  <span className="night-score-mini-val mono-num">
                    {nightScore.straightThroughCount}/{nightScore.scoredNights}
                  </span>
                </div>
              </div>
            </div>

            {nightScore.avgBedtimePtsLost !== null &&
              nightScore.avgWakingPtsLost !== null &&
              nightScore.avgBedtimePtsLost + nightScore.avgWakingPtsLost > 0.05 && (
                <div className="score-leak-box">
                  <div className="score-leak-head">
                    <span>
                      {nightScore.biggestPointLeak === 'wakings'
                        ? 'Biggest point leak: walked night wakes'
                        : nightScore.biggestPointLeak === 'bedtime'
                          ? 'Biggest point leak: bedtime walking'
                          : 'Point loss split across wakings & bedtime'}
                    </span>
                    <span className="mono-num">
                      Avg −{Math.round(nightScore.avgWakingPtsLost + nightScore.avgBedtimePtsLost)} pts/n
                    </span>
                  </div>
                  <div className="score-leak-track" aria-hidden="true">
                    <div
                      className="score-leak-seg wakings"
                      style={{ width: `${nightScore.wakingLeakSharePct ?? 0}%` }}
                    />
                    <div
                      className="score-leak-seg bedtime"
                      style={{ width: `${nightScore.bedtimeLeakSharePct ?? 0}%` }}
                    />
                  </div>
                  <div className="score-leak-labels mono-num">
                    <span>
                      Walked wakes: −{nightScore.avgWakingPtsLost} pts ({nightScore.wakingLeakSharePct}%)
                    </span>
                    <span>
                      Bedtime walk: −{nightScore.avgBedtimePtsLost} pts ({nightScore.bedtimeLeakSharePct}%)
                    </span>
                  </div>
                </div>
              )}

            {renderNightScoreChart()}
          </div>
        </section>
      )}

      {/* How to Maximize Night Score */}
      {nightScore.scoredNights >= 1 && nightScore.scoredNights < 4 && (
        <section className="band-tight" aria-label="How to maximize Night Score progress">
          <div className="section-header">
            <h2 className="section-kicker">How to Maximize It</h2>
            <span className="section-meta mono-num">{nightScore.scoredNights}/4 nights</span>
          </div>
          <div className="compact-empty-note">
            Log {4 - nightScore.scoredNights} more complete night{4 - nightScore.scoredNights === 1 ? '' : 's'} to unlock ranked score levers, your best-night blueprint, and the tonight score simulator.
          </div>
        </section>
      )}

      {nightScore.scoredNights >= 4 && (
        <section className="band" aria-label="How to maximize Night Score">
          <div className="section-header section-header-wrap">
            <h2 className="section-kicker">How to Maximize It</h2>
            <div className="mini-seg" role="tablist" aria-label="Night score maximizer view">
              <button
                id="max-tab-levers"
                type="button"
                role="tab"
                aria-selected={maxTab === 'levers'}
                className={`mini-seg-btn ${maxTab === 'levers' ? 'active' : ''}`}
                onClick={() => setMaxTab('levers')}
              >
                Levers
              </button>
              <button
                id="max-tab-blueprint"
                type="button"
                role="tab"
                aria-selected={maxTab === 'blueprint'}
                className={`mini-seg-btn ${maxTab === 'blueprint' ? 'active' : ''}`}
                onClick={() => setMaxTab('blueprint')}
              >
                Best Nights
              </button>
              <button
                id="max-tab-simulator"
                type="button"
                role="tab"
                aria-selected={maxTab === 'simulator'}
                className={`mini-seg-btn ${maxTab === 'simulator' ? 'active' : ''}`}
                onClick={() => setMaxTab('simulator')}
              >
                What-If
              </button>
            </div>
          </div>

          {maxTab === 'levers' && (
            <div className="rec-stack" role="tabpanel" aria-label="Top Night Score levers">
              {nightScore.maximizers.length === 0 ? (
                <div className="compact-empty-note">
                  Scores are steady across these {nightScore.scoredNights} nights — check Best Nights or What-If to compare habits.
                </div>
              ) : (
                nightScore.maximizers.map((m) => {
                  const mathOpen = Boolean(openMaxIds[m.id])
                  const chipTone = m.tier === 'solid' ? 'solid' : 'promising'
                  return (
                    <article
                      key={m.id}
                      className={`rec-card ${m.tier === 'solid' ? 'tier-solid' : ''}`}
                    >
                      <div className="rec-card-top">
                        <span className="rec-pillar-tag">{m.label}</span>
                        <div className="rec-badges">
                          <span className="rec-early-tag">
                            {m.tier === 'solid'
                              ? 'Clear'
                              : m.tier === 'promising'
                                ? 'Early signal'
                                : 'Pattern'}
                          </span>
                          <span className={`p-chip ${chipTone} mono-num`}>
                            +{m.scoreLiftPts} pts
                          </span>
                        </div>
                      </div>

                      <div className="rec-action">{m.action}</div>
                      <p className="rec-why">{m.whyText}</p>

                      <div className="rec-bottom">
                        <span className="rec-proof mono-num">
                          {m.winningLabel}: {m.winningAvgScore} vs {m.losingLabel}: {m.losingAvgScore}
                        </span>
                        <button
                          type="button"
                          className="rec-stats-btn"
                          aria-expanded={mathOpen}
                          onClick={() => toggleMax(m.id)}
                        >
                          {mathOpen ? 'Hide' : 'Details'}{' '}
                          {mathOpen ? (
                            <ChevronUp size={12} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={12} aria-hidden="true" />
                          )}
                        </button>
                      </div>

                      {mathOpen && (
                        <div className="math-drawer">
                          <div className="math-row">
                            <span className="math-key">Sample</span>
                            <span className="math-val">{m.sampleLabel}</span>
                          </div>
                          <div className="math-row">
                            <span className="math-key">Comparison</span>
                            <span className="math-val">{m.math.effectFormula}</span>
                          </div>
                          <div className="math-row">
                            <span className="math-key">Result</span>
                            <span className="math-val mono-num">
                              {m.math.statisticLabel} · p ={' '}
                              {m.pValue < 0.001 ? '<0.001' : m.pValue.toFixed(4)}
                            </span>
                          </div>
                          <div className="math-row">
                            <span className="math-key">95% CI</span>
                            <span className="math-val mono-num">{m.math.ciLabel}</span>
                          </div>
                        </div>
                      )}
                    </article>
                  )
                })
              )}

              {coaching.experiment && (
                <div className="experiment-card">
                  <div className="experiment-card-head">
                    <span className="experiment-kicker">
                      <Target size={12} aria-hidden="true" />
                      5-Night Experiment
                    </span>
                    <span className="p-chip solid mono-num">
                      {coaching.experiment.expectedLiftLabel}
                    </span>
                  </div>
                  <div className="experiment-title">{coaching.experiment.title}</div>
                  <p className="experiment-protocol">{coaching.experiment.protocol}</p>
                  <div className="experiment-metric">
                    Track: {coaching.experiment.successMetric}
                  </div>
                </div>
              )}
            </div>
          )}

          {maxTab === 'blueprint' && (
            <div className="blueprint-card" role="tabpanel" aria-label="Best nights blueprint">
              {nightScore.blueprint && nightScore.blueprint.rows.length > 0 ? (
                <>
                  <div className="blueprint-head-strip">
                    <span>
                      Top {nightScore.blueprint.bestCount} nights avg{' '}
                      <strong className="mono-num">{nightScore.blueprint.bestAvgScore}/100</strong>
                    </span>
                    <span>
                      Toughest {nightScore.blueprint.roughCount} avg{' '}
                      <strong className="mono-num">{nightScore.blueprint.roughAvgScore}/100</strong>
                    </span>
                  </div>
                  <table className="compare-table">
                    <thead>
                      <tr>
                        <th>Habit / Timing</th>
                        <th>Best</th>
                        <th>Rough</th>
                        <th>Gap</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nightScore.blueprint.rows.map((row) => (
                        <tr key={row.id}>
                          <td>{row.label}</td>
                          <td className="mono-num">
                            <strong>{row.bestValue}</strong>
                          </td>
                          <td className="mono-num">{row.roughValue}</td>
                          <td className="mono-num">{row.deltaHint ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : (
                <div className="compact-empty-note">
                  Keep logging naps, morning wakes, and room times to compare best vs. rough nights.
                </div>
              )}
            </div>
          )}

          {maxTab === 'simulator' && (
            <div className="simulator-card" role="tabpanel" aria-label="What-if Night Score simulator">
              {nightScore.simulatorFactors.length === 0 ? (
                <div className="compact-empty-note">
                  Need more variation across logged nights to simulate tonight’s Night Score.
                </div>
              ) : (
                <>
                  <div className="simulator-head">
                    <div>
                      <div className="simulator-kicker">Projected Tonight Score</div>
                      <div className="simulator-score-row">
                        <span className="simulator-base mono-num">Avg {simBaseScore}</span>
                        <span className="simulator-arrow">&rarr;</span>
                        <span id="sim-projected-score" className="simulator-proj mono-num">
                          {simProjectedScore}
                        </span>
                        <span
                          className={`trend-pill mono-num ${
                            simProjectedDiff > 0 ? 'good' : simProjectedDiff < 0 ? 'warn' : ''
                          }`}
                        >
                          {simProjectedDiff >= 0 ? `+${simProjectedDiff}` : simProjectedDiff} pts
                        </span>
                      </div>
                    </div>
                    <div className="simulator-quick-btns">
                      <button
                        type="button"
                        className="rec-stats-btn"
                        onClick={() =>
                          setSimOverrides(
                            Object.fromEntries(nightScore.simulatorFactors.map((f) => [f.id, true])),
                          )
                        }
                      >
                        Optimal
                      </button>
                      <button
                        type="button"
                        className="rec-stats-btn"
                        onClick={() => setSimOverrides({})}
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  <div className="simulator-meter-track" aria-hidden="true">
                    <div
                      className="simulator-meter-fill"
                      style={{
                        width: `${simProjectedScore}%`,
                        background:
                          simProjectedScore >= 85
                            ? 'var(--restore-solid)'
                            : simProjectedScore >= 65
                              ? 'var(--sleep-solid)'
                              : 'var(--reflect-solid)',
                      }}
                    />
                  </div>

                  <div className="simulator-est-strip mono-num">
                    <span>Est. walked wakes: {simProjectedWakes.toFixed(1)}</span>
                    <span>Est. bedtime walk: {simProjectedWalk}m</span>
                  </div>

                  <p className="simulator-hint">Toggle tonight’s habits to preview your score.</p>

                  <div className="simulator-list">
                    {nightScore.simulatorFactors.map((sf) => {
                      const on = getSimOn(sf)
                      return (
                        <button
                          key={sf.id}
                          type="button"
                          className={`simulator-row ${on ? 'is-on' : ''}`}
                          aria-pressed={on}
                          onClick={() => toggleSimFactor(sf)}
                        >
                          <div className="simulator-row-left">
                            <span className="simulator-row-lbl">{sf.label}</span>
                            <span className="simulator-row-sub">
                              {on ? sf.optimalLabel : sf.offTargetLabel}
                              {sf.todayNote ? ` · ${sf.todayNote}` : ''}
                            </span>
                          </div>
                          <div className="simulator-row-right">
                            <span className="simulator-row-pts mono-num">+{sf.scoreLiftPts}</span>
                            <span className={`sim-toggle-pill ${on ? 'on' : 'off'}`}>
                              {on ? 'On' : 'Off'}
                            </span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Tonight's Plan Hero Card */}
      {tonightPlan && (
        <section className="band-tight" aria-label="Tonight's sleep plan">
          <div className="tonight-plan-card">
            <div className="tonight-plan-top">
              <span className="tonight-plan-kicker">
                <Sparkles size={13} aria-hidden="true" />
                {tonightPlan.mode === 'general_guide' ? 'Bedtime Guide' : "Tonight's Plan"}
              </span>
              {tonightPlan.contextBadge && (
                <span className="tonight-context-pill mono-num">{tonightPlan.contextBadge}</span>
              )}
            </div>

            <div className="tonight-plan-headline mono-num">{tonightPlan.headline}</div>
            {tonightPlan.subline && <div className="tonight-plan-sub">{tonightPlan.subline}</div>}

            {tonightPlan.expectedNightSleepMin !== null &&
              tonightPlan.expectedAsleepTs !== null && (
                <div className="tonight-forecast-grid">
                  <div className="tonight-forecast-cell">
                    <span className="tonight-forecast-lbl">Asleep ~</span>
                    <span className="tonight-forecast-val mono-num">
                      {formatTimestamp24h(tonightPlan.expectedAsleepTs)}
                    </span>
                  </div>
                  <div className="tonight-forecast-cell">
                    <span className="tonight-forecast-lbl">Night ~</span>
                    <span className="tonight-forecast-val mono-num">
                      {formatMinutesAsDuration(tonightPlan.expectedNightSleepMin)}
                    </span>
                  </div>
                  <div className="tonight-forecast-cell">
                    <span className="tonight-forecast-lbl">Wake ~</span>
                    <span className="tonight-forecast-val mono-num">
                      {tonightPlan.expectedMorningWakeStartTs !== null &&
                      tonightPlan.expectedMorningWakeEndTs !== null
                        ? `${formatTimestamp24h(tonightPlan.expectedMorningWakeStartTs)}–${formatTimestamp24h(tonightPlan.expectedMorningWakeEndTs)}`
                        : '—'}
                    </span>
                  </div>
                </div>
              )}

            {tonightPlan.statusNote && (
              <div className={`tonight-status-row tone-${tonightPlan.statusTone}`}>
                {tonightPlan.statusTone === 'good' && (
                  <CheckCircle2 size={14} aria-hidden="true" />
                )}
                {tonightPlan.statusTone === 'caution' && (
                  <AlertTriangle size={14} aria-hidden="true" />
                )}
                {tonightPlan.statusTone === 'neutral' && (
                  <span className="tonight-status-dot" aria-hidden="true" />
                )}
                <span>{tonightPlan.statusNote}</span>
              </div>
            )}

            {tonightPlan.napCapGuidance && (
              <div className="tonight-status-row tone-good">
                <Target size={14} aria-hidden="true" />
                <span>{tonightPlan.napCapGuidance}</span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Your Baseline (2x2 Grid) */}
      <section className="band" aria-label="Sleep baseline">
        <div className="section-header section-header-wrap">
          <h2 className="section-kicker">Your Baseline</h2>
          <span className="section-meta mono-num">
            {childSleep.completeNights}n
            {recentTrend ? ` · ${recentTrend.recentLabel} vs ${recentTrend.priorLabel}` : ''}
          </span>
        </div>

        <div className="baseline-grid">
          <div className="baseline-cell">
            <span className="baseline-lbl">Total / 24h</span>
            <div className="baseline-val-row">
              <span className="baseline-val mono-num">
                {formatMaybeDuration(sleepBudget.total24hSleepSummary.median)}
              </span>
            </div>
            <span className="baseline-sub">
              Night {formatMaybeDuration(sleepBudget.nightSleepSummary.median)} · Nap{' '}
              {formatMaybeDuration(sleepBudget.napSummary.median)}
            </span>
          </div>

          <div className="baseline-cell">
            <span className="baseline-lbl">Time to sleep</span>
            <div className="baseline-val-row">
              <span className="baseline-val mono-num">
                {formatMaybeDuration(sleepPressure.onsetLatencySummary.median)}
              </span>
              {recentTrend &&
                recentTrend.latencyDeltaMin !== null &&
                Math.abs(recentTrend.latencyDeltaMin) >= 5 && (
                  <span
                    className={`trend-pill mono-num ${recentTrend.latencyDeltaMin < 0 ? 'good' : 'warn'}`}
                  >
                    {recentTrend.latencyDeltaMin > 0 ? '+' : ''}
                    {Math.round(recentTrend.latencyDeltaMin)}m
                  </span>
                )}
            </div>
            <span className="baseline-sub">
              {carryingBreakdown.bedtimeMedianCarryMin !== null
                ? `Walk/carry ${formatMinutesAsDuration(Math.round(carryingBreakdown.bedtimeMedianCarryMin))}`
                : 'No carry logged'}
            </span>
          </div>

          <div className="baseline-cell">
            <span className="baseline-lbl">Night awake</span>
            <div className="baseline-val-row">
              <span className="baseline-val mono-num">
                {formatMaybeDuration(sleepBudget.wasoSummary.median)}
              </span>
              {recentTrend &&
                recentTrend.wasoDeltaMin !== null &&
                Math.abs(recentTrend.wasoDeltaMin) >= 5 && (
                  <span
                    className={`trend-pill mono-num ${recentTrend.wasoDeltaMin < 0 ? 'good' : 'warn'}`}
                  >
                    {recentTrend.wasoDeltaMin > 0 ? '+' : ''}
                    {Math.round(recentTrend.wasoDeltaMin)}m
                  </span>
                )}
            </div>
            <span className="baseline-sub">
              {avgWakingsPerNight !== null ? `${avgWakingsPerNight.toFixed(1)} wakes/n` : '—'} ·{' '}
              {carryingBreakdown.splitNightCount} split
              {carryingBreakdown.splitNightCount === 1 ? '' : 's'}
              {recentTrend &&
              carryingBreakdown.splitNightCount > 0 &&
              recentTrend.recentSplitCount === 0
                ? ' (0 recent)'
                : ''}
            </span>
          </div>

          <div className="baseline-cell">
            <span className="baseline-lbl">Longest stretch</span>
            <div className="baseline-val-row">
              <span className="baseline-val mono-num">
                {formatMaybeDuration(sleepBudget.longestStretchSummary.median)}
              </span>
            </div>
            <span className="baseline-sub">
              1st stretch {formatMaybeDuration(sleepBudget.firstStretchSummary.median)}
            </span>
          </div>
        </div>
      </section>

      {/* What to Do */}
      {childSleep.completeNights >= 5 && (
        <section className="band" aria-label="Actionable recommendations">
          <div className="section-header">
            <h2 className="section-kicker">What to Do</h2>
            <span className="section-meta mono-num">
              {recommendations.length > 0
                ? `Top ${recommendations.length} lever${recommendations.length === 1 ? '' : 's'}`
                : 'Steady'}
            </span>
          </div>

          {recommendations.length === 0 ? (
            <div className="compact-empty-note">
              Her sleep has been steady across these nights — no single adjustment stands out yet.
              Keep logging to uncover new levers.
            </div>
          ) : (
            <div className="rec-stack">
              {recommendations.map((rec) => {
                const mathOpen = Boolean(openRecIds[rec.id])
                return (
                  <article key={rec.id} className={`rec-card tier-${rec.tier}`}>
                    <div className="rec-card-top">
                      <span className="rec-pillar-tag">{pillarLabel(rec.pillar)}</span>
                      <div className="rec-badges">
                        {rec.tier === 'promising' && (
                          <span className="rec-early-tag">Early signal</span>
                        )}
                        <span className={`p-chip ${rec.tier} mono-num`}>{rec.impactBadge}</span>
                      </div>
                    </div>

                    <div className="rec-action">{rec.action}</div>
                    <p className="rec-why">{rec.whyText ?? rec.proofLine}</p>

                    <div className="rec-bottom">
                      <span className="rec-proof">{rec.proofLine}</span>
                      <button
                        type="button"
                        className="rec-stats-btn"
                        aria-expanded={mathOpen}
                        onClick={() => toggleRec(rec.id)}
                      >
                        {mathOpen ? 'Hide' : 'Details'}{' '}
                        {mathOpen ? (
                          <ChevronUp size={12} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={12} aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {mathOpen && (
                      <div className="math-drawer">
                        <div className="math-row">
                          <span className="math-key">Sample</span>
                          <span className="math-val">{rec.sampleLabel}</span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">Test</span>
                          <span className="math-val">{rec.math.testName}</span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">Result</span>
                          <span className="math-val mono-num">
                            {rec.math.statisticLabel} · p ={' '}
                            {rec.pValue < 0.001 ? '<0.001' : rec.pValue.toFixed(4)} (
                            {rec.pMethod === 'exact' ? 'exact' : 'permutation'})
                          </span>
                        </div>
                        <div className="math-row">
                          <span className="math-key">95% CI</span>
                          <span className="math-val mono-num">{rec.math.ciLabel}</span>
                        </div>
                        {rec.math.caveat && <p className="math-caveat">{rec.math.caveat}</p>}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Sleep Coach: Circadian Anchors & Walking-to-Solo Progress */}
      {(coaching.anchors.length > 0 || coaching.weaningTakeaway) && (
        <section className="band" aria-label="Sleep Coach">
          <div className="section-header">
            <h2 className="section-kicker">Sleep Coach</h2>
            <span className="section-meta">Habits &amp; rhythm</span>
          </div>

          <div className="coach-stack">
            {coaching.anchors.length > 0 && (
              <div className="coach-card">
                <div className="coach-card-title">Schedule Consistency</div>
                <div className="anchor-grid">
                  {coaching.anchors.map((a) => (
                    <div key={a.id} className="anchor-cell">
                      <span className="anchor-lbl">{a.label}</span>
                      <span className="anchor-val mono-num">{a.medianLabel}</span>
                      <span className={`anchor-spread-pill status-${a.status} mono-num`}>
                        &plusmn;{a.spreadMin}m
                      </span>
                    </div>
                  ))}
                </div>
                {coaching.anchorTakeaway && (
                  <p className="coach-takeaway">{coaching.anchorTakeaway}</p>
                )}
              </div>
            )}

            {coaching.recentBedtimeWalkMin !== null && (
              <div className="coach-card">
                <div className="coach-card-title">Walking &rarr; Solo Progress</div>
                <div className="anchor-grid">
                  <div className="anchor-cell">
                    <span className="anchor-lbl">Bedtime walk</span>
                    <span className="anchor-val mono-num">
                      {coaching.recentBedtimeWalkMin}m
                      {coaching.bedtimeWalkDeltaMin !== null &&
                        Math.abs(coaching.bedtimeWalkDeltaMin) >= 3 && (
                          <span
                            className={`trend-pill mono-num ${
                              coaching.bedtimeWalkDeltaMin < 0 ? 'good' : 'warn'
                            }`}
                            style={{ marginLeft: 4 }}
                          >
                            {coaching.bedtimeWalkDeltaMin > 0 ? '+' : ''}
                            {coaching.bedtimeWalkDeltaMin}m
                          </span>
                        )}
                    </span>
                  </div>
                  <div className="anchor-cell">
                    <span className="anchor-lbl">Walked wakes/n</span>
                    <span className="anchor-val mono-num">
                      {coaching.recentWalkedWakesPerNight !== null
                        ? coaching.recentWalkedWakesPerNight.toFixed(1)
                        : '—'}
                    </span>
                  </div>
                  <div className="anchor-cell">
                    <span className="anchor-lbl">Solo resettles</span>
                    <span className="anchor-val mono-num">{coaching.soloWakingsTotal}</span>
                  </div>
                </div>
                {coaching.weaningTakeaway && (
                  <p className="coach-takeaway">{coaching.weaningTakeaway}</p>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Band 4: Sleep Drivers Explorer */}
      <section className="band" aria-label="Sleep drivers explorer">
        <div className="section-header">
          <h2 className="section-kicker">Sleep Drivers</h2>
        </div>

        <div className="seg-control" role="tablist" aria-label="Sleep driver topic">
          <button
            type="button"
            role="tab"
            aria-selected={activeDriverTab === 'bedtime'}
            className={`seg-btn ${activeDriverTab === 'bedtime' ? 'active' : ''}`}
            onClick={() => setActiveDriverTab('bedtime')}
          >
            Bedtime
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeDriverTab === 'wakings'}
            className={`seg-btn ${activeDriverTab === 'wakings' ? 'active' : ''}`}
            onClick={() => setActiveDriverTab('wakings')}
          >
            Night Wakings
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeDriverTab === 'total_sleep'}
            className={`seg-btn ${activeDriverTab === 'total_sleep' ? 'active' : ''}`}
            onClick={() => setActiveDriverTab('total_sleep')}
          >
            Total Sleep
          </button>
        </div>

        {activeDriverTab === 'bedtime' && (
          <div className="subpanel-block" role="tabpanel" aria-label="Bedtime settling drivers">
            <p className="driver-takeaway">
              {sleepPressure.optimalRoomEntryMin !== null &&
              sleepPressure.optimalRoomEntryMax !== null &&
              sleepPressure.ww2ToSleepSummary.median !== null
                ? `She typically falls asleep around ${formatMinutesAsDuration(Math.round(sleepPressure.ww2ToSleepSummary.median))} after nap. Entering the room at ${formatMinutesAsDuration(Math.round(sleepPressure.optimalRoomEntryMin))}–${formatMinutesAsDuration(Math.round(sleepPressure.optimalRoomEntryMax))} cuts bedtime battles.`
                : 'Tap any night to inspect post-nap room timing versus settling time.'}
            </p>
            {renderBedtimeChart()}
          </div>
        )}

        {activeDriverTab === 'wakings' && (
          <div className="subpanel-block" role="tabpanel" aria-label="Night waking drivers">
            <div className="driver-header-row">
              <p className="driver-takeaway">
                {wakingSubview === 'drivers'
                  ? wakingMetric === 'day_awake'
                    ? wakingDriverThresholdMin !== null
                      ? `Nights with ≥${formatMinutesAsDuration(wakingDriverThresholdMin)} daytime awake before bed have far calmer overnight sleep.`
                      : 'How total daytime awake hours before bed relate to overnight waking.'
                    : wakingMetric === 'morning_wake'
                      ? 'Earlier morning wakes give her more runway to build daytime sleep pressure.'
                      : 'Compare total nap duration against overnight awake minutes.'
                  : wakingClock.peakWindowLabel
                    ? `${wakingClock.totalWakings} wakings across ${wakingClock.completeNights} nights (${wakingClock.zeroWakingNights} calm). Peak window: ${wakingClock.peakWindowLabel} (${wakingClock.peakWindowSharePct}%).`
                    : `${wakingClock.zeroWakingNights} calm nights across ${wakingClock.completeNights} complete nights.`}
              </p>

              <div className="mini-seg" role="group" aria-label="Night wakings view">
                <button
                  type="button"
                  className={`mini-seg-btn ${wakingSubview === 'drivers' ? 'active' : ''}`}
                  onClick={() => setWakingSubview('drivers')}
                >
                  Drivers
                </button>
                <button
                  type="button"
                  className={`mini-seg-btn ${wakingSubview === 'clock' ? 'active' : ''}`}
                  onClick={() => setWakingSubview('clock')}
                >
                  Clock
                </button>
              </div>
            </div>

            {wakingSubview === 'drivers' ? (
              <>
                <div className="driver-pill-row" role="group" aria-label="Daytime waking driver">
                  <button
                    type="button"
                    className={`driver-pill ${wakingMetric === 'day_awake' ? 'active' : ''}`}
                    onClick={() => {
                      setWakingMetric('day_awake')
                      setSelectedWakingDriverKey(null)
                    }}
                  >
                    Day Awake
                  </button>
                  <button
                    type="button"
                    className={`driver-pill ${wakingMetric === 'morning_wake' ? 'active' : ''}`}
                    onClick={() => {
                      setWakingMetric('morning_wake')
                      setSelectedWakingDriverKey(null)
                    }}
                  >
                    Morning Wake
                  </button>
                  <button
                    type="button"
                    className={`driver-pill ${wakingMetric === 'nap_length' ? 'active' : ''}`}
                    onClick={() => {
                      setWakingMetric('nap_length')
                      setSelectedWakingDriverKey(null)
                    }}
                  >
                    Nap Length
                  </button>
                </div>
                {renderWakingDriversChart()}
              </>
            ) : (
              renderWakingClockChart()
            )}
          </div>
        )}

        {activeDriverTab === 'total_sleep' && (
          <div className="subpanel-block" role="tabpanel" aria-label="Total sleep and schedule">
            <div className="driver-header-row">
              <p className="driver-takeaway">
                {sleepBudget.total24hSleepSummary.median !== null
                  ? `Her 24h sleep averages ${formatMinutesAsDuration(Math.round(sleepBudget.total24hSleepSummary.median))} — longer naps trade into shorter nights.`
                  : '14-day sleep totals and overnight sleep windows.'}
              </p>

              <div className="mini-seg" role="group" aria-label="Total sleep view">
                <button
                  type="button"
                  className={`mini-seg-btn ${totalSubview === 'daily_total' ? 'active' : ''}`}
                  onClick={() => setTotalSubview('daily_total')}
                >
                  Daily Total
                </button>
                <button
                  type="button"
                  className={`mini-seg-btn ${totalSubview === 'schedule' ? 'active' : ''}`}
                  onClick={() => setTotalSubview('schedule')}
                >
                  Schedule
                </button>
              </div>
            </div>

            {totalSubview === 'daily_total' ? renderDailyTotalChart() : renderScheduleChart()}

            {napNightBuckets.length >= 2 && (
              <div className="driver-subblock">
                <div className="driver-subblock-head">
                  <h3 className="driver-subblock-title">Nap &harr; Night Balance</h3>
                  <span className="section-meta">24h trade-off</span>
                </div>
                <table className="compare-table">
                  <thead>
                    <tr>
                      <th>Nap</th>
                      <th>Nights</th>
                      <th>Night</th>
                      <th>24h</th>
                      <th>Awake</th>
                    </tr>
                  </thead>
                  <tbody>
                    {napNightBuckets.map((bucket) => (
                      <tr key={bucket.id}>
                        <td>{bucket.label}</td>
                        <td className="mono-num">{bucket.count}</td>
                        <td className="mono-num">
                          {formatMinutesAsDuration(bucket.medianNightSleepMin)}
                        </td>
                        <td className="mono-num">
                          {formatMinutesAsDuration(bucket.median24hSleepMin)}
                        </td>
                        <td className="mono-num">
                          {formatMinutesAsDuration(bucket.medianWasoMin)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {settingComparison && (
              <div className="setting-compare-card">
                <div className="setting-compare-head">
                  <h3 className="driver-subblock-title">Daycare vs. Home</h3>
                  {settingComparison.napExplainsNightGap && (
                    <span className="setting-explain-pill">Same 24h budget</span>
                  )}
                </div>

                <div className="setting-compare-grid">
                  <div className="setting-compare-row setting-compare-hdr">
                    <span>Metric</span>
                    <span className="mono-num">Daycare ({settingComparison.daycare.count}n)</span>
                    <span className="mono-num">Home ({settingComparison.home.count}n)</span>
                  </div>
                  <div className="setting-compare-row">
                    <span>Nap</span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.daycare.medianNapMin)}
                    </span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.home.medianNapMin)}
                    </span>
                  </div>
                  <div className="setting-compare-row">
                    <span>Night sleep</span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.daycare.medianNightSleepMin)}
                    </span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.home.medianNightSleepMin)}
                    </span>
                  </div>
                  <div className="setting-compare-row">
                    <span>Total / 24h</span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.daycare.median24hSleepMin)}
                    </span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.home.median24hSleepMin)}
                    </span>
                  </div>
                  <div className="setting-compare-row">
                    <span>Night awake</span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.daycare.medianWasoMin)}
                    </span>
                    <span className="mono-num">
                      {formatMaybeDuration(settingComparison.home.medianWasoMin)}
                    </span>
                  </div>
                  <div className="setting-compare-row">
                    <span>Fell asleep</span>
                    <span className="mono-num">
                      {settingComparison.daycare.medianAsleepMinFromNoon !== null
                        ? formatNightMinutes24h(settingComparison.daycare.medianAsleepMinFromNoon)
                        : '—'}
                    </span>
                    <span className="mono-num">
                      {settingComparison.home.medianAsleepMinFromNoon !== null
                        ? formatNightMinutes24h(settingComparison.home.medianAsleepMinFromNoon)
                        : '—'}
                    </span>
                  </div>
                </div>

                <p className="setting-compare-takeaway">{settingComparison.takeaway}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Footer: Collapsed All Tracked Factors Drawer */}
      {trackedFactors.length > 0 && (
        <section className="band-tight" aria-label="All tracked sleep factors">
          <button
            type="button"
            className="factors-drawer-btn"
            aria-expanded={factorsOpen}
            onClick={() => setFactorsOpen((prev) => !prev)}
          >
            <span className="factors-drawer-left">
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span>All Tracked Factors ({trackedFactors.length})</span>
            </span>
            <span className="factors-drawer-right mono-num">
              <span>{strongOrPromisingCount} active</span>
              {factorsOpen ? (
                <ChevronUp size={15} aria-hidden="true" />
              ) : (
                <ChevronDown size={15} aria-hidden="true" />
              )}
            </span>
          </button>

          {factorsOpen && (
            <div className="tracked-factor-list">
              {trackedFactors.map((factor) => (
                <div key={factor.id} className="tracked-factor-row">
                  <div className="tracked-factor-top">
                    <span className="tracked-factor-lbl">{factor.label}</span>
                    <div className="tracked-factor-meta">
                      <span className="tracked-factor-badge mono-num">{factor.badge}</span>
                      <span className={`factor-status-badge status-${factor.status}`}>
                        {factorStatusLabel(factor.status)}
                      </span>
                    </div>
                  </div>
                  <p className="tracked-factor-detail">{factor.detail}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
