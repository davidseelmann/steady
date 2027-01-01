import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  ChevronUp,
  HelpCircle,
} from 'lucide-react'
import {
  formatMinutesAsDuration,
  type AdaptiveIndicator,
  type AdaptiveOutcomeId,
  type AdaptiveScatterPoint,
  type AdaptiveTimeWindow,
  type CanonicalSleepCycle,
  type NightScorePoint,
  type NightScoreSimulatorFactor,
  type NightScoreTier,
  type RigorousAnalyticsReport,
} from '../../domain/analytics'
import { formatFriendlyDate, getRecentDateKeys } from '../../domain/dateUtils'
import { BottomSheet } from '../loggers/BottomSheet'
import { Tier2ModelsSection } from './Tier2ModelsSection'

interface ChildSleepInsightsProps {
  report: RigorousAnalyticsReport
  todayKey: string
  onSelectNight?: (nightDateKey: string) => void
  onLoadSampleData?: () => void
}

type DeepToolTab = 'sim' | 'wakings' | 'coach'

const OUTCOME_TABS: { id: AdaptiveOutcomeId; label: string }[] = [
  { id: 'night_score', label: 'Night Score' },
  { id: 'wakings', label: 'Wakings' },
  { id: 'night_sleep', label: 'Night Sleep' },
  { id: 'settling', label: 'Settling' },
]

function fmtDur(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return '—'
  return formatMinutesAsDuration(Math.round(min))
}

function fmtClockShort(minFromMidnight: number): string {
  const tot = ((Math.round(minFromMidnight) % 1440) + 1440) % 1440
  return `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`
}

function fmtOutcomeValue(val: number, unit: 'pts' | 'min' | 'wakes'): string {
  if (unit === 'pts') return `${Math.round(val)}`
  if (unit === 'wakes') return `${Math.round(val * 10) / 10}`
  return val >= 60 ? fmtDur(val) : `${Math.round(val)}m`
}

function tierColor(tier: NightScoreTier): string {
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

function tierLabel(tier: NightScoreTier): string {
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

function scoreToTier(score: number): NightScoreTier {
  if (score >= 85) return 'great'
  if (score >= 65) return 'good'
  if (score >= 45) return 'fair'
  return 'rough'
}

function shortDate(dateKey: string): string {
  return dateKey.slice(8)
}

function driftBadgeInfo(ind: AdaptiveIndicator): { text: string; cls: string } | null {
  if (ind.drift === 'rising') return { text: '↑ Rising', cls: 'drift-rising' }
  if (ind.drift === 'fading') return { text: '↓ Fading', cls: 'drift-fading' }
  if (ind.drift === 'new') return { text: 'New', cls: 'drift-new' }
  if (!ind.controllable) return { text: 'Context', cls: 'drift-context' }
  return null
}

function AdaptiveIndicatorChartView({
  indicator,
  todayKey,
  onSelectNight,
}: {
  indicator: AdaptiveIndicator
  todayKey: string
  onSelectNight?: (nightDateKey: string) => void
}) {
  const [selectedPtKey, setSelectedPtKey] = useState<string | null>(null)
  const { chart } = indicator

  if (chart.kind === 'groups') {
    const maxVal = Math.max(
      1,
      ...chart.groups.map((g) => g.avgOutcome),
    )
    return (
      <div className="adaptive-group-chart">
        {chart.groups.map((g) => {
          const widthPct = Math.max(6, Math.round((Math.max(0, g.avgOutcome) / maxVal) * 100))
          return (
            <div key={g.label} className={`ag-row ${g.isWinner ? 'is-winner' : ''}`}>
              <div className="ag-head">
                <span className="ag-label">
                  {g.label}
                  <span className="ag-count mono-num"> ({g.count}n)</span>
                </span>
                <span className="ag-val mono-num">
                  avg {fmtOutcomeValue(g.avgOutcome, chart.yUnit)}
                  {chart.yUnit === 'pts' ? '/100' : chart.yUnit === 'wakes' ? ' wakes' : ''}
                </span>
              </div>
              <div className="ag-track">
                <div className="ag-fill" style={{ width: `${widthPct}%` }} />
              </div>
            </div>
          )
        })}
        <p className="adaptive-chart-note">
          {indicator.whyText}
          {indicator.healthyOnlyNote ? ` · ${indicator.healthyOnlyNote}` : ''}
        </p>
      </div>
    )
  }

  const pts = chart.points
  if (pts.length === 0) return null

  const left = 38
  const right = 324
  const top = 22
  const bottom = 148
  const plotW = right - left
  const plotH = bottom - top

  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const rawXMin = Math.min(...xs)
  const rawXMax = Math.max(...xs)
  const xPad = Math.max(1, (rawXMax - rawXMin) * 0.1)
  const xMin = rawXMin - xPad
  const xMax = Math.max(xMin + 2, rawXMax + xPad)

  const yMin = chart.yUnit === 'pts' ? 0 : Math.min(0, Math.min(...ys))
  const yMax =
    chart.yUnit === 'pts'
      ? 100
      : Math.max(chart.yUnit === 'wakes' ? 4 : 30, Math.ceil((Math.max(...ys) * 1.12) / (chart.yUnit === 'wakes' ? 1 : 15)) * (chart.yUnit === 'wakes' ? 1 : 15))

  const toX = (v: number) => left + ((v - xMin) / (xMax - xMin)) * plotW
  const toY = (v: number) => bottom - ((Math.max(yMin, Math.min(yMax, v)) - yMin) / Math.max(1, yMax - yMin)) * plotH

  const fmtXTick = (v: number) => {
    if (chart.xUnit === 'clock') return fmtClockShort(v)
    if (chart.xUnit === 'scale') return `${Math.round(v)}`
    return v >= 60 ? `${(v / 60).toFixed(1)}h` : `${Math.round(v)}m`
  }

  const optX1 = chart.optimalMin !== null ? Math.max(left, Math.min(right, toX(chart.optimalMin))) : null
  const optX2 = chart.optimalMax !== null ? Math.max(left, Math.min(right, toX(chart.optimalMax))) : null
  const cutX = Math.max(left, Math.min(right, toX(chart.cutValue)))

  const selectedPt: AdaptiveScatterPoint | null =
    selectedPtKey ? pts.find((p) => p.dateKey === selectedPtKey) ?? null : null

  return (
    <div className="adaptive-scatter-wrap">
      <svg
        className="chart-svg"
        viewBox="0 0 340 176"
        role="img"
        aria-label={`${indicator.label} scatter chart`}
      >
        {optX1 !== null && optX2 !== null && (
          <>
            <rect
              x={Math.min(optX1, optX2)}
              y={top}
              width={Math.max(6, Math.abs(optX2 - optX1))}
              height={plotH}
              fill="var(--restore-soft)"
              rx="4"
            />
            <text
              x={(optX1 + optX2) / 2}
              y={top - 7}
              textAnchor="middle"
              fontSize="8.5"
              fontWeight="600"
              fill="var(--restore-text)"
            >
              Better zone
            </text>
          </>
        )}

        <line
          x1={cutX}
          y1={top}
          x2={cutX}
          y2={bottom}
          stroke="var(--restore-solid)"
          strokeWidth="1.2"
          strokeDasharray="3 3"
          opacity="0.7"
        />

        {[yMin, Math.round((yMin + yMax) / 2), yMax].map((tick) => (
          <g key={tick}>
            <line
              x1={left}
              y1={toY(tick)}
              x2={right}
              y2={toY(tick)}
              stroke={tick === yMin ? 'var(--rule-strong)' : 'var(--rule)'}
              strokeWidth="1"
            />
            <text
              x={left - 6}
              y={toY(tick) + 3}
              textAnchor="end"
              fontSize="8.8"
              fontFamily="var(--font-mono)"
              fill="var(--ink-muted)"
            >
              {fmtOutcomeValue(tick, chart.yUnit)}
            </text>
          </g>
        ))}

        {[rawXMin, (rawXMin + rawXMax) / 2, rawXMax].map((tick, idx) => (
          <text
            key={idx}
            x={toX(tick)}
            y={bottom + 16}
            textAnchor="middle"
            fontSize="8.8"
            fontFamily="var(--font-mono)"
            fill="var(--ink-muted)"
          >
            {fmtXTick(tick)}
          </text>
        ))}

        {pts.map((pt) => {
          const cx = toX(pt.x)
          const cy = toY(pt.y)
          const sel = selectedPtKey === pt.dateKey
          const fill = pt.isSick
            ? 'var(--danger-solid)'
            : pt.isRecent
              ? 'var(--sleep-solid)'
              : 'var(--ink-muted)'
          return (
            <g
              key={pt.dateKey}
              style={{ cursor: 'pointer' }}
              onClick={() => setSelectedPtKey(sel ? null : pt.dateKey)}
            >
              {sel && (
                <circle
                  cx={cx}
                  cy={cy}
                  r="9"
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="1.8"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={sel ? 6 : pt.isRecent ? 5 : 4}
                fill={fill}
                opacity={pt.isRecent || pt.isSick || sel ? 0.94 : 0.42}
                stroke="var(--bg-canvas)"
                strokeWidth="1.4"
              />
              <circle cx={cx} cy={cy} r="13" fill="transparent" />
            </g>
          )
        })}
      </svg>

      <div className="adaptive-scatter-legend">
        <span><i className="legend-dot" style={{ background: 'var(--sleep-solid)' }} /> Recent</span>
        <span><i className="legend-dot" style={{ background: 'var(--ink-muted)', opacity: 0.5 }} /> Earlier</span>
        {pts.some((p) => p.isSick) && (
          <span><i className="legend-dot" style={{ background: 'var(--danger-solid)' }} /> Sick</span>
        )}
        <span className="mono-num">Split: {chart.cutLabel}</span>
      </div>

      <p className="adaptive-chart-note">
        {indicator.whyText}
        {indicator.healthyOnlyNote ? ` · ${indicator.healthyOnlyNote}` : ''}
      </p>

      {selectedPt && (
        <div className="inline-callout">
          <div className="inline-callout-main">
            <strong>{formatFriendlyDate(selectedPt.dateKey, todayKey)}</strong> · {selectedPt.xLabel} →{' '}
            <span className="mono-num">{selectedPt.yLabel}</span>
            {selectedPt.isSick ? ' (Sick)' : ''}
          </div>
          {onSelectNight && (
            <button
              type="button"
              className="callout-open-btn"
              onClick={() => onSelectNight(selectedPt.dateKey)}
            >
              Open <ArrowUpRight size={13} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function ChildSleepInsights({
  report,
  todayKey,
  onSelectNight,
  onLoadSampleData,
}: ChildSleepInsightsProps) {
  const { childSleep, cycles } = report
  const {
    tonightPlan,
    nightScore,
    wakingClock,
    wakingPhenotypes,
    associationAudit,
    sleepDebt,
    coaching,
    adaptive,
    wakingDriverThresholdMin,
  } = childSleep

  const [windowMode, setWindowMode] = useState<AdaptiveTimeWindow>('recent')
  const [outcome, setOutcome] = useState<AdaptiveOutcomeId>('night_score')
  const [selectedIndKey, setSelectedIndKey] = useState<string | null>(null)
  const [showAllIndicators, setShowAllIndicators] = useState(false)
  const [deepTool, setDeepTool] = useState<DeepToolTab | null>(null)
  const [selectedScoreKey, setSelectedScoreKey] = useState<string | null>(null)
  const [selectedDailyKey, setSelectedDailyKey] = useState<string | null>(null)
  const [simOverrides, setSimOverrides] = useState<Record<string, boolean>>({})
  const [formulaOpen, setFormulaOpen] = useState(false)

  const recentKeys14 = useMemo(() => getRecentDateKeys(todayKey, 14), [todayKey])
  const scoreByKey = useMemo(() => {
    const map = new Map<string, NightScorePoint>()
    for (const pt of nightScore.series) map.set(pt.dateKey, pt)
    return map
  }, [nightScore.series])
  const cycleByKey = useMemo(() => {
    const map = new Map<string, CanonicalSleepCycle>()
    for (const c of cycles) map.set(c.dateKey, c)
    return map
  }, [cycles])

  const activeIndicators: AdaptiveIndicator[] = useMemo(() => {
    if (!adaptive) return []
    const primary = adaptive.byOutcome[outcome][windowMode]
    if (primary.length > 0) return primary
    return adaptive.byOutcome[outcome].all
  }, [adaptive, outcome, windowMode])

  const selectedIndicator = useMemo(() => {
    if (activeIndicators.length === 0) return null
    return activeIndicators.find((i) => i.variableKey === selectedIndKey) ?? activeIndicators[0]
  }, [activeIndicators, selectedIndKey])

  if (childSleep.totalCycles === 0) {
    return (
      <section className="band" aria-label="Sleep insights empty state">
        <div className="empty-state">
          <span className="section-kicker tnum">0 / 5 nights</span>
          <h2 className="empty-state-title">Sleep patterns unlock at 5 nights</h2>
          <p className="empty-state-text">
            Log wake times, naps, bedtime, and night wakings to see what drives the best nights right now.
          </p>
          {onLoadSampleData && (
            <button type="button" className="secondary-btn" onClick={onLoadSampleData}>
              Load 24-day sample data
            </button>
          )}
        </div>
      </section>
    )
  }

  const latestScore = nightScore.latestNight
  const scoreLeak = adaptive?.scoreLeak
  const heroScore =
    scoreLeak?.recent7dAvg !== null && scoreLeak?.recent7dAvg !== undefined && nightScore.scoredNights >= 4
      ? scoreLeak.recent7dAvg
      : nightScore.avgScore ?? latestScore?.score ?? null
  const heroTier: NightScoreTier = heroScore === null ? 'good' : scoreToTier(heroScore)
  const heroDelta = scoreLeak?.trendDelta ?? nightScore.trendDelta

  const dialR = 36
  const dialC = 2 * Math.PI * dialR
  const dialOffset =
    heroScore !== null ? dialC * (1 - Math.min(100, Math.max(0, heroScore)) / 100) : dialC

  const selectedScorePt = selectedScoreKey ? scoreByKey.get(selectedScoreKey) ?? null : null
  const selectedDailyCycle = selectedDailyKey ? cycleByKey.get(selectedDailyKey) ?? null : null

  const totalLeak = scoreLeak
    ? Math.max(0.1, scoreLeak.avgSleepPtsLost + scoreLeak.avgWakePtsLost + scoreLeak.avgCarryPtsLost)
    : 1
  const sleepLeakPct = scoreLeak ? Math.round((scoreLeak.avgSleepPtsLost / totalLeak) * 100) : 0
  const wakeLeakPct = scoreLeak ? Math.round((scoreLeak.avgWakePtsLost / totalLeak) * 100) : 0
  const carryLeakPct = Math.max(0, 100 - sleepLeakPct - wakeLeakPct)

  const pointsToPlot = recentKeys14.some((k) => scoreByKey.has(k))
    ? recentKeys14.map((k) => ({ dateKey: k, pt: scoreByKey.get(k) ?? null }))
    : nightScore.series.slice(-14).map((pt) => ({ dateKey: pt.dateKey, pt }))

  const visibleIndicators = showAllIndicators ? activeIndicators : activeIndicators.slice(0, 5)

  // Interactive simulator projection
  const simFactors = nightScore.simulatorFactors
  const simBase = nightScore.baselineScore ?? nightScore.avgScore ?? 70
  const getSimOn = (f: NightScoreSimulatorFactor) => simOverrides[f.id] ?? (f.todayObservedState ?? false)
  const simDelta = simFactors.reduce((sum, f) => {
    const active = getSimOn(f)
    const weight = active ? 1 - f.optimalShare : -f.optimalShare
    return sum + f.scoreLiftPts * weight
  }, 0)
  const simProjected = Math.round(Math.max(0, Math.min(100, simBase + simDelta)))
  const simDiff = Math.round(simProjected - simBase)
  const simTier = scoreToTier(simProjected)

  const handleSwitchOutcome = (next: AdaptiveOutcomeId) => {
    setOutcome(next)
    setSelectedIndKey(null)
    setShowAllIndicators(false)
  }

  const handleSwitchWindow = (next: AdaptiveTimeWindow) => {
    setWindowMode(next)
    setSelectedIndKey(null)
    setShowAllIndicators(false)
  }

  const renderWakingsAndDaily = () => {
    const maxCount = Math.max(1, ...wakingClock.buckets.map((b) => b.count))
    const recent = recentKeys14.map((k) => ({ dateKey: k, cycle: cycleByKey.get(k) ?? null }))
    const maxH = 14 * 60
    const budgetMin = sleepDebt?.personal24hBudgetMin ?? null
    const budgetPct = budgetMin !== null ? Math.min(96, Math.max(20, (budgetMin / maxH) * 100)) : null

    return (
      <div className="deep-tool-stack">
        {wakingPhenotypes && wakingPhenotypes.totalWakings > 0 && (
          <div className="pheno-block">
            <div className="pheno-grid">
              {wakingPhenotypes.buckets.map((pb) => {
                const isDom = wakingPhenotypes.dominantPhenotype === pb.id && pb.count > 0
                return (
                  <div key={pb.id} className={`pheno-col ${isDom ? 'is-dominant' : ''} kind-${pb.id}`}>
                    <span className="pheno-head">
                      <span className="pheno-dot" aria-hidden="true" />
                      <span className="pheno-kicker">{pb.label}</span>
                    </span>
                    <span className="pheno-pct tnum">{pb.sharePct}%</span>
                    <span className="pheno-meta mono-num">
                      {pb.count}x · {pb.medianWasoMin !== null ? `med ${pb.medianWasoMin}m` : '—'}
                    </span>
                    <span className="pheno-win">{pb.windowLabel}</span>
                  </div>
                )
              })}
            </div>
            {wakingPhenotypes.prescriptionTitle && (
              <div className="pheno-rx">
                <strong>{wakingPhenotypes.prescriptionTitle}</strong>
                {wakingPhenotypes.prescriptionBody && <p>{wakingPhenotypes.prescriptionBody}</p>}
              </div>
            )}
          </div>
        )}

        {wakingClock.buckets.length > 0 && (
          <div>
            <span className="field-label">Overnight Waking Hours</span>
            <div className="waking-clock-bars">
              {wakingClock.buckets.map((b) => {
                const pct = (b.count / maxCount) * 100
                return (
                  <div key={b.hourLabel} className="wc-col">
                    <span className="wc-count mono-num">{b.count > 0 ? b.count : ''}</span>
                    <div className="wc-track">
                      <div
                        className={`wc-fill ${b.splitCount > 0 ? 'is-split' : ''}`}
                        style={{ height: b.count > 0 ? `${Math.max(12, pct)}%` : '2px' }}
                      />
                    </div>
                    <span className="wc-hour mono-num">{b.hourLabel.slice(0, 2)}</span>
                  </div>
                )
              })}
            </div>
            <p className="chart-caption">
              {wakingClock.peakWindowLabel
                ? `Most wakings happen around ${wakingClock.peakWindowLabel} (${wakingClock.peakWindowSharePct ?? 0}% of total).`
                : `${wakingClock.zeroWakingNights} straight-through nights out of ${wakingClock.completeNights}.`}
              {wakingDriverThresholdMin !== null ? ` Calmest nights clear ${fmtDur(wakingDriverThresholdMin)}+ day awake.` : ''}
            </p>
          </div>
        )}

        {recent.some((r) => r.cycle && ((r.cycle.nightSleepMin ?? 0) > 0 || r.cycle.totalNapMin > 0)) && (
          <div>
            <span className="field-label">14-Day Night + Nap Totals</span>
            <div className="daily-stack-wrap">
              {budgetPct !== null && budgetMin !== null && (
                <div className="daily-budget-line" style={{ bottom: `calc(${budgetPct}% + 18px)` }} aria-hidden="true">
                  <span className="daily-budget-tag mono-num">Avg {fmtDur(budgetMin)}</span>
                </div>
              )}
              <div className="daily-stack-bars">
                {recent.map(({ dateKey, cycle }) => {
                  const night = cycle?.nightSleepMin ?? 0
                  const nap = cycle?.totalNapMin ?? 0
                  const nightPct = Math.min(100, (night / maxH) * 100)
                  const napPct = Math.min(100 - nightPct, (nap / maxH) * 100)
                  const sel = selectedDailyKey === dateKey
                  return (
                    <button
                      key={dateKey}
                      type="button"
                      className={`ds-col ${sel ? 'selected' : ''}`}
                      onClick={() => setSelectedDailyKey(sel ? null : dateKey)}
                      aria-label={`${formatFriendlyDate(dateKey, todayKey)}: ${fmtDur(night)} night, ${fmtDur(nap)} nap`}
                    >
                      <div className="ds-track">
                        {nap > 0 && <div className="ds-seg nap" style={{ height: `${napPct}%` }} />}
                        {night > 0 && <div className="ds-seg night" style={{ height: `${nightPct}%` }} />}
                      </div>
                      <span className="ds-lbl mono-num">{dateKey.slice(8)}</span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="chart-legend-inline">
              <span><i className="legend-dot" style={{ background: 'var(--sleep-solid)' }} /> Night</span>
              <span><i className="legend-dot" style={{ background: 'var(--restore-solid)' }} /> Nap</span>
              {budgetMin !== null && <span><i className="legend-dash" /> 24h avg</span>}
            </div>
            {selectedDailyCycle && (
              <div className="inline-callout">
                <div className="inline-callout-main">
                  <strong>{formatFriendlyDate(selectedDailyCycle.dateKey, todayKey)}</strong> · Night {fmtDur(selectedDailyCycle.nightSleepMin)} · Nap {fmtDur(selectedDailyCycle.totalNapMin)}
                </div>
                {onSelectNight && (
                  <button type="button" className="callout-open-btn" onClick={() => onSelectNight(selectedDailyCycle.dateKey)}>
                    Open <ArrowUpRight size={13} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      {/* STAGE 1: Tonight & Recent Pulse (Important Info FIRST) */}
      <section className="insight-hero-stage" aria-label="Recent night score and tonight plan">
        <div className="score-hero-top">
          <div className="score-dial-wrap">
            <svg className="score-dial-svg" viewBox="0 0 96 96" aria-hidden="true">
              <circle cx="48" cy="48" r={dialR} fill="none" stroke="var(--rule-strong)" strokeWidth="6" />
              <circle
                cx="48"
                cy="48"
                r={dialR}
                fill="none"
                stroke={tierColor(heroTier)}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={dialC}
                strokeDashoffset={dialOffset}
                transform="rotate(-90 48 48)"
              />
            </svg>
            <div className="score-dial-center">
              <span className="score-dial-num tnum">{heroScore ?? '—'}</span>
              <span className="score-dial-lbl">{heroScore !== null ? tierLabel(heroTier) : 'Score'}</span>
            </div>
          </div>

          <div className="score-hero-copy">
            <div className="score-hero-kicker-row">
              <span className="section-kicker">
                {nightScore.scoredNights >= 4 ? 'Last 7 Nights' : 'Night Score'}
              </span>
              <div className="hero-top-actions">
                {latestScore && (
                  <button
                    type="button"
                    className={`score-mini-btn tier-${latestScore.tier}`}
                    onClick={() => setSelectedScoreKey(latestScore.dateKey)}
                  >
                    <span className="score-mini-label">Last</span>
                    <span className="mono-num">{latestScore.score}</span>
                  </button>
                )}
                <button
                  id="night-score-help-btn"
                  type="button"
                  className="icon-subtle-btn"
                  onClick={() => setFormulaOpen(true)}
                  aria-label="How Night Score works"
                >
                  <HelpCircle size={15} />
                </button>
              </div>
            </div>

            <div className="score-hero-headline">
              {tonightPlan ? tonightPlan.headline : 'Building tonight’s target'}
            </div>
            {tonightPlan?.subline && (
              <div className="score-hero-subline">{tonightPlan.subline}</div>
            )}
            <div className="score-hero-meta tnum">
              {scoreLeak?.allTimeAvg !== null && scoreLeak?.allTimeAvg !== undefined
                ? `All-time avg ${scoreLeak.allTimeAvg}`
                : `${nightScore.scoredNights} scored`}
              {heroDelta !== null && heroDelta !== 0 && (
                <span className={`hero-delta ${heroDelta > 0 ? 'pos' : 'neg'}`}>
                  {' '}
                  ({heroDelta > 0 ? `+${heroDelta}` : heroDelta} vs prior)
                </span>
              )}
              {nightScore.straightThroughCount > 0 ? ` · ${nightScore.straightThroughCount} zero-wake` : ''}
            </div>

            {scoreLeak && scoreLeak.recentSickCount > 0 && scoreLeak.healthy7dAvg !== null && (
              <div className="sick-callout-pill">
                Healthy 7d avg: <strong className="mono-num">{scoreLeak.healthy7dAvg}</strong>
                <span> ({scoreLeak.recentSickCount} sick night{scoreLeak.recentSickCount === 1 ? '' : 's'} in last 7)</span>
              </div>
            )}
          </div>
        </div>

        {/* 3-segment Where Points Go bar */}
        {scoreLeak && nightScore.scoredNights > 0 && (
          <div className="leak-bar-wrap" aria-label="Average points lost per night over last 7 nights">
            <div className="leak-bar-head">
              <span className="leak-bar-kicker">Where points go (7d avg)</span>
              <span className="leak-bar-values mono-num">
                <span className="lk-sleep">Sleep −{scoreLeak.avgSleepPtsLost}</span>
                <span className="lk-wake">Wakes −{scoreLeak.avgWakePtsLost}</span>
                <span className="lk-carry">Carry −{scoreLeak.avgCarryPtsLost}</span>
              </span>
            </div>
            <div className="leak-bar-track" aria-hidden="true">
              {sleepLeakPct > 0 && <span className="leak-seg seg-sleep" style={{ width: `${sleepLeakPct}%` }} />}
              {wakeLeakPct > 0 && <span className="leak-seg seg-wake" style={{ width: `${wakeLeakPct}%` }} />}
              {carryLeakPct > 0 && <span className="leak-seg seg-carry" style={{ width: `${carryLeakPct}%` }} />}
            </div>
          </div>
        )}

        {/* 14-night spark-bars */}
        {nightScore.series.length > 0 && (
          <div className="spark-chart-block">
            <div className="spark-14-bars" role="group" aria-label="14-night score history">
              {pointsToPlot.map(({ dateKey, pt }) => {
                const selected = selectedScoreKey === dateKey
                return (
                  <button
                    key={dateKey}
                    type="button"
                    className={`spark-bar-col ${selected ? 'selected' : ''}`}
                    onClick={() => pt && setSelectedScoreKey(selected ? null : dateKey)}
                    aria-label={pt ? `${formatFriendlyDate(dateKey, todayKey)}: ${pt.score}/100${pt.isSick ? ' (sick)' : ''}` : `${dateKey}: no score`}
                  >
                    <div className="spark-bar-track">
                      {pt ? (
                        <>
                          <div
                            className={`spark-bar-fill tier-${pt.tier}`}
                            style={{ height: `${Math.max(10, pt.score)}%` }}
                          />
                          {pt.isSick && <span className="spark-sick-dot" aria-hidden="true" />}
                        </>
                      ) : (
                        <div className="spark-bar-empty" />
                      )}
                    </div>
                    <span className="spark-bar-lbl mono-num">{shortDate(dateKey)}</span>
                  </button>
                )
              })}
            </div>

            {selectedScorePt && (
              <div className="inline-callout">
                <div className="inline-callout-main">
                  <strong>{formatFriendlyDate(selectedScorePt.dateKey, todayKey)}</strong> ·{' '}
                  <span className="mono-num">{selectedScorePt.score}/100</span> ·{' '}
                  {fmtDur(selectedScorePt.breakdown.nightSleepMin)} ·{' '}
                  {selectedScorePt.breakdown.wakingCount} wake
                  {selectedScorePt.breakdown.wakingCount === 1 ? '' : 's'}
                  {selectedScorePt.isSick ? ' · Sick' : ''} ·{' '}
                  −{Math.round(selectedScorePt.breakdown.totalPenaltyPts)} pts
                </div>
                {onSelectNight && (
                  <button
                    type="button"
                    className="callout-open-btn"
                    onClick={() => onSelectNight(selectedScorePt.dateKey)}
                  >
                    Open <ArrowUpRight size={13} />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tonight's Live Checklist */}
        {adaptive && adaptive.todayChecklist.length > 0 && (
          <div className="checklist-strip" aria-label="Tonight checklist">
            <span className="checklist-kicker">Tonight’s Top Checklist</span>
            <div className="checklist-grid">
              {adaptive.todayChecklist.map((item) => (
                <div key={item.id} className={`checklist-pill status-${item.status}`}>
                  <span className="chk-dot" aria-hidden="true">
                    {item.status === 'on_track' ? <Check size={10} strokeWidth={3} /> : null}
                  </span>
                  <div className="chk-copy">
                    <span className="chk-lbl">{item.label}</span>
                    <span className="chk-meta mono-num">
                      {item.status === 'pending' ? item.targetLabel : `${item.currentLabel} · ${item.targetLabel}`}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* STAGE 2: What Matters Most Right Now (Adaptive Drivers + Inline Chart) */}
      <section className="band" aria-label="Adaptive sleep drivers">
        <div className="adaptive-head">
          <h2 className="section-kicker">What Matters Most</h2>
          <div className="seg-track cols-2 inline-compact adaptive-window-seg" role="tablist" aria-label="Analysis window">
            <button
              id="adaptive-window-recent"
              type="button"
              role="tab"
              aria-selected={windowMode === 'recent'}
              className={`seg-btn ${windowMode === 'recent' ? 'active' : ''}`}
              onClick={() => handleSwitchWindow('recent')}
            >
              Recent{adaptive && adaptive.totalScoredNights >= 14 ? ` (${adaptive.recentWindowSize}n)` : ''}
            </button>
            <button
              id="adaptive-window-all"
              type="button"
              role="tab"
              aria-selected={windowMode === 'all'}
              className={`seg-btn ${windowMode === 'all' ? 'active' : ''}`}
              onClick={() => handleSwitchWindow('all')}
            >
              All Time
            </button>
          </div>
        </div>

        <div className="tab-pill-strip" role="tablist" aria-label="Sleep outcome selector">
          {OUTCOME_TABS.map((t) => (
            <button
              key={t.id}
              id={`adaptive-outcome-${t.id}`}
              type="button"
              role="tab"
              aria-selected={outcome === t.id}
              className={`tab-pill-btn ${outcome === t.id ? 'active' : ''}`}
              onClick={() => handleSwitchOutcome(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {adaptive?.driftHeadline && outcome === 'night_score' && (
          <p className="adaptive-drift-banner">{adaptive.driftHeadline}</p>
        )}

        {activeIndicators.length === 0 ? (
          <p className="compact-empty-note">
            Keep logging nights to rank what moves {OUTCOME_TABS.find((t) => t.id === outcome)?.label.toLowerCase()} ({nightScore.scoredNights}/5 nights).
          </p>
        ) : (
          <div className="adaptive-list">
            {visibleIndicators.map((ind, idx) => {
              const isSelected = selectedIndicator?.variableKey === ind.variableKey
              const badge = driftBadgeInfo(ind)
              return (
                <div key={ind.id} className={`adaptive-card ${isSelected ? 'is-selected' : ''}`}>
                  <button
                    id={`adaptive-card-${ind.variableKey}`}
                    type="button"
                    className="adaptive-card-head"
                    aria-expanded={isSelected}
                    onClick={() => setSelectedIndKey(ind.variableKey)}
                  >
                    <div className="adaptive-card-top">
                      <span className="adaptive-rank mono-num">{idx + 1}</span>
                      <span className="adaptive-action">{ind.actionHeadline}</span>
                      <span className={`impact-tag mono-num ${ind.controllable ? 'tone-positive' : 'tone-neutral'}`}>
                        {ind.impactBadge}
                      </span>
                    </div>

                    <div className="adaptive-card-sub">
                      <span className="adaptive-var-label">{ind.label}</span>
                      <span className="adaptive-badges">
                        {badge && <span className={`drift-chip ${badge.cls}`}>{badge.text}</span>}
                        <span className="adaptive-sample mono-num">{ind.sampleLabel}</span>
                      </span>
                    </div>

                    <div className="adaptive-strength-track" aria-hidden="true">
                      <div
                        className={`adaptive-strength-fill ${ind.controllable ? '' : 'is-context'}`}
                        style={{ width: `${ind.strengthPct}%` }}
                      />
                    </div>
                  </button>

                  {isSelected && (
                    <div className="adaptive-card-body">
                      {ind.driftNote && <div className="adaptive-drift-note">{ind.driftNote}</div>}
                      <AdaptiveIndicatorChartView
                        indicator={ind}
                        todayKey={todayKey}
                        onSelectNight={onSelectNight}
                      />
                    </div>
                  )}
                </div>
              )
            })}

            {activeIndicators.length > 5 && (
              <button
                type="button"
                className="quiet-link-row"
                onClick={() => setShowAllIndicators((v) => !v)}
              >
                <span>
                  {showAllIndicators
                    ? 'Show top 5 only'
                    : `Show all ${activeIndicators.length} indicators`}
                </span>
                {showAllIndicators ? <ChevronUp size={15} /> : <ChevronRight size={15} />}
              </button>
            )}
          </div>
        )}
      </section>

      {/* STAGE 3: Deeper Tools (Clean Progressive Disclosure) */}
      <section className="band" aria-label="Deeper sleep tools">
        <div className="section-header">
          <h2 className="section-kicker">Deeper Tools</h2>
        </div>
        <div className="seg-track cols-3" role="tablist" aria-label="Deeper tools">
          {(
            [
              { id: 'sim', label: 'What-If Sim' },
              { id: 'wakings', label: 'Wakings & Daily' },
              { id: 'coach', label: 'Coach & Models' },
            ] as { id: DeepToolTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              id={`deep-tool-${t.id}`}
              type="button"
              role="tab"
              aria-selected={deepTool === t.id}
              className={`seg-btn ${deepTool === t.id ? 'active' : ''}`}
              onClick={() => setDeepTool((prev) => (prev === t.id ? null : t.id))}
            >
              {t.label}
            </button>
          ))}
        </div>

        {deepTool === 'sim' && (
          <div className="deep-tool-panel">
            {simFactors.length === 0 ? (
              <p className="compact-empty-note">
                Unlocks once 5+ scored nights reveal controllable levers.
              </p>
            ) : (
              <div className="sim-studio">
                <div className="sim-score-banner">
                  <div className="sim-banner-left">
                    <span className="field-label" style={{ marginBottom: 2 }}>Projected Tonight</span>
                    <span className="sim-base-line tnum">
                      Baseline {Math.round(simBase)}
                      {simDiff !== 0 ? ` · ${simDiff > 0 ? `+${simDiff}` : simDiff} pts` : ' · neutral'}
                    </span>
                    {Object.keys(simOverrides).length > 0 && (
                      <button
                        type="button"
                        className="sim-reset-btn"
                        onClick={() => setSimOverrides({})}
                      >
                        Reset to today
                      </button>
                    )}
                  </div>
                  <span className={`sim-big-score tier-${simTier} tnum`}>{simProjected}</span>
                </div>

                <div className="sim-toggle-list">
                  {simFactors.map((f) => {
                    const isOn = getSimOn(f)
                    return (
                      <button
                        key={f.id}
                        type="button"
                        className={`sim-toggle-row ${isOn ? 'is-on' : ''}`}
                        onClick={() => setSimOverrides((p) => ({ ...p, [f.id]: !isOn }))}
                        aria-pressed={isOn}
                      >
                        <div className="sim-toggle-copy">
                          <span className="sim-toggle-label">{f.label}</span>
                          <span className="sim-toggle-sub">
                            {isOn ? f.optimalLabel : f.offTargetLabel}
                            {f.todayNote ? ` · ${f.todayNote}` : ''}
                          </span>
                        </div>
                        <div className="sim-toggle-right">
                          <span className="mono-num sim-pts">+{f.scoreLiftPts}</span>
                          <span className={`ios-switch ${isOn ? 'on' : ''}`} aria-hidden="true">
                            <span className="ios-switch-thumb" />
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {deepTool === 'wakings' && (
          <div className="deep-tool-panel">{renderWakingsAndDaily()}</div>
        )}

        {deepTool === 'coach' && (
          <div className="deep-tool-panel coach-studio">
            {associationAudit && (associationAudit.napTotal > 0 || associationAudit.bedtimeTotal > 0) && (
              <div className="coach-block">
                <div className="coach-card-head">
                  <span className="coach-kicker">Sleep-Onset Association Gap</span>
                  {associationAudit.hasSkillParadox && (
                    <span className="status-chip status-promising">Skill gap</span>
                  )}
                </div>
                <div className="assoc-bars">
                  {[
                    {
                      label: 'Naps solo',
                      pct: associationAudit.napSoloPct ?? 0,
                      detail: `${associationAudit.napSoloCount}/${associationAudit.napTotal}`,
                      tone: 'good',
                    },
                    {
                      label: 'Bedtime solo',
                      pct: associationAudit.bedtimeSoloPct ?? 0,
                      detail: `${associationAudit.bedtimeSoloCount}/${associationAudit.bedtimeTotal}`,
                      tone: (associationAudit.bedtimeSoloPct ?? 0) >= 50 ? 'good' : 'alert',
                    },
                    {
                      label: 'Night resettles solo',
                      pct: associationAudit.overnightSoloPct ?? 0,
                      detail: `${associationAudit.overnightSoloCount}/${associationAudit.overnightTotal}`,
                      tone: (associationAudit.overnightSoloPct ?? 0) >= 40 ? 'good' : 'alert',
                    },
                  ].map((bar) => (
                    <div key={bar.label} className="assoc-row">
                      <div className="assoc-row-top">
                        <span>{bar.label}</span>
                        <span className="mono-num">
                          {bar.pct}% ({bar.detail})
                        </span>
                      </div>
                      <div className="assoc-track">
                        <div
                          className={`assoc-fill tone-${bar.tone}`}
                          style={{ width: `${Math.max(bar.pct > 0 ? 4 : 0, bar.pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {associationAudit.takeaway && <p className="coach-copy">{associationAudit.takeaway}</p>}
              </div>
            )}

            {coaching.anchors.length > 0 && (
              <div className="coach-block">
                <span className="coach-kicker">Circadian Anchors</span>
                <div className="anchor-grid">
                  {coaching.anchors.map((a) => (
                    <div key={a.id} className="anchor-col">
                      <span className="anchor-lbl-row">
                        <span className={`anchor-status-dot status-${a.status}`} aria-hidden="true" />
                        <span className="anchor-lbl">{a.label}</span>
                      </span>
                      <span className="anchor-time mono-num">{a.medianLabel}</span>
                      <span className="anchor-sd mono-num">±{a.spreadMin}m</span>
                    </div>
                  ))}
                </div>
                {coaching.anchorTakeaway && <p className="coach-copy">{coaching.anchorTakeaway}</p>}
              </div>
            )}

            {coaching.experiment && (
              <div className="coach-block is-experiment">
                <div className="coach-card-head">
                  <span className="coach-kicker">Recommended 5-Night Test</span>
                  <span className="impact-tag tone-positive mono-num">{coaching.experiment.expectedLiftLabel}</span>
                </div>
                <strong className="coach-exp-title">{coaching.experiment.title}</strong>
                <p className="coach-copy">{coaching.experiment.protocol}</p>
                <span className="coach-sub-meta">Track: {coaching.experiment.successMetric}</span>
              </div>
            )}

            <div className="chart-canvas" style={{ padding: 0 }}>
              <Tier2ModelsSection tier2={report.tier2} scope="sleep" />
            </div>
          </div>
        )}

        {deepTool === null && (
          <p className="deep-tool-hint">
            Tap any tool above for the simulator, waking hours, daily totals, or coach models.
          </p>
        )}
      </section>

      {/* Night Score Formula Sheet */}
      <BottomSheet isOpen={formulaOpen} title="How Night Score Works" onClose={() => setFormulaOpen(false)}>
        <div className="sheet-body">
          <p className="sheet-prose">
            Night Score starts at <strong>100</strong> and subtracts simple penalties from sleep timestamps and carrying. 100 means 10h+ of sleep, no wakings, and falling asleep without being carried.
          </p>
          <div className="compare-table" style={{ marginTop: 12 }}>
            <div className="compare-row">
              <span>Start every night at</span>
              <span className="mono-num">100</span>
            </div>
            <div className="compare-row">
              <span>Sleep shortfall (below 10h total sleep)</span>
              <span className="mono-num">−1 per 5 min</span>
            </div>
            <div className="compare-row">
              <span>Each night waking</span>
              <span className="mono-num">−10</span>
            </div>
            <div className="compare-row">
              <span>Awake overnight</span>
              <span className="mono-num">−1 per 4 min</span>
            </div>
            <div className="compare-row">
              <span>Carried to sleep at bedtime</span>
              <span className="mono-num">−15</span>
            </div>
            <div className="compare-row">
              <span>Each carried resettle overnight</span>
              <span className="mono-num">−5</span>
            </div>
          </div>
        </div>
      </BottomSheet>
    </>
  )
}
