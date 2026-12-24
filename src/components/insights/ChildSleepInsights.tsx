import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  HelpCircle,
} from 'lucide-react'
import {
  formatMinutesAsDuration,
  type CanonicalSleepCycle,
  type NightScorePoint,
  type NightScoreSimulatorFactor,
  type NightScoreTier,
  type RigorousAnalyticsReport,
  type SleepPressurePoint,
  type TrackedFactorStatus,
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

type LabTab = 'levers' | 'simulator' | 'blueprint' | 'coach'
type ChartTab = 'bedtime' | 'wakings' | 'daily' | 'setting' | 'models'

function fmtDur(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return '—'
  return formatMinutesAsDuration(Math.round(min))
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

function factorBadge(status: TrackedFactorStatus['status']): string {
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

function shortDate(dateKey: string): string {
  return dateKey.slice(8)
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
    sleepPressure,
    wakingClock,
    wakingPhenotypes,
    associationAudit,
    sleepDebt,
    circadianSplit,
    coaching,
    napNightBuckets,
    settingComparison,
    recommendations,
    trackedFactors,
    wakingDriverThresholdMin,
  } = childSleep

  const [labTab, setLabTab] = useState<LabTab>('levers')
  const [chartTab, setChartTab] = useState<ChartTab>('bedtime')
  const [selectedScoreKey, setSelectedScoreKey] = useState<string | null>(null)
  const [selectedBedtimeKey, setSelectedBedtimeKey] = useState<string | null>(null)
  const [selectedDailyKey, setSelectedDailyKey] = useState<string | null>(null)
  const [openLeverId, setOpenLeverId] = useState<string | null>(null)
  const [simOverrides, setSimOverrides] = useState<Record<string, boolean>>({})
  const [formulaOpen, setFormulaOpen] = useState(false)
  const [factorsOpen, setFactorsOpen] = useState(false)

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

  if (childSleep.totalCycles === 0) {
    return (
      <section className="band" aria-label="Sleep insights empty state">
        <div className="empty-state">
          <span className="section-kicker tnum">0 / 5 nights</span>
          <h2 className="empty-state-title">Sleep patterns unlock at 5 nights</h2>
          <p className="empty-state-text">
            Log wake times, naps, bedtime, and night wakings to reveal her best bedtime window and top Night Score levers.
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
  const heroScore = nightScore.avgScore ?? latestScore?.score ?? null
  const heroTier: NightScoreTier =
    heroScore === null
      ? 'good'
      : heroScore >= 85
        ? 'great'
        : heroScore >= 65
          ? 'good'
          : heroScore >= 45
            ? 'fair'
            : 'rough'

  const dialR = 38
  const dialC = 2 * Math.PI * dialR
  const dialOffset = heroScore !== null ? dialC * (1 - Math.min(100, Math.max(0, heroScore)) / 100) : dialC

  const selectedScorePt = selectedScoreKey ? scoreByKey.get(selectedScoreKey) ?? null : null
  const selectedBedtimePt: SleepPressurePoint | null =
    sleepPressure.points.find((p) => p.dateKey === selectedBedtimeKey) ?? null
  const selectedDailyCycle = selectedDailyKey ? cycleByKey.get(selectedDailyKey) ?? null : null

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
  const simTier: NightScoreTier =
    simProjected >= 85 ? 'great' : simProjected >= 65 ? 'good' : simProjected >= 45 ? 'fair' : 'rough'

  // Top actionable levers (combine maximizers + non-overlapping recommendations, max 5)
  const topLevers = useMemo(() => {
    const items: {
      id: string
      title: string
      badge: string
      tone: 'positive' | 'negative' | 'neutral'
      why: string
      proof: string
      sample: string
    }[] = []

    for (const m of nightScore.maximizers.slice(0, 4)) {
      items.push({
        id: `max_${m.id}`,
        title: m.action,
        badge: `+${m.scoreLiftPts} pts`,
        tone: 'positive',
        why: m.whyText,
        proof: `${m.winningLabel} (${m.winningAvgScore}) vs ${m.losingLabel} (${m.losingAvgScore})`,
        sample: m.sampleLabel,
      })
    }

    if (items.length < 4) {
      for (const rec of recommendations) {
        if (items.some((i) => i.title.toLowerCase() === rec.action.toLowerCase())) continue
        items.push({
          id: `rec_${rec.id}`,
          title: rec.action,
          badge: rec.impactBadge,
          tone: rec.tone,
          why: rec.whyText || rec.proofLine,
          proof: rec.proofLine,
          sample: rec.sampleLabel,
        })
        if (items.length >= 4) break
      }
    }
    return items
  }, [nightScore.maximizers, recommendations])

  const pointsToPlot = recentKeys14.some((k) => scoreByKey.has(k))
    ? recentKeys14.map((k) => ({ dateKey: k, pt: scoreByKey.get(k) ?? null }))
    : nightScore.series.slice(-14).map((pt) => ({ dateKey: pt.dateKey, pt }))

  const renderBedtimeChart = () => {
    const pts = sleepPressure.points
    if (pts.length === 0) {
      return <p className="compact-empty-note">Log nap end and bedtime room entry to plot settling latency.</p>
    }
    const left = 36
    const right = 326
    const top = 20
    const bottom = 148
    const plotW = right - left
    const plotH = bottom - top

    const optMin = sleepPressure.optimalRoomEntryMin
    const optMax = sleepPressure.optimalRoomEntryMax
    const xs = pts.map((p) => p.ww2ToRoomMin)
    if (optMin !== null) xs.push(optMin)
    if (optMax !== null) xs.push(optMax)
    const xMin = Math.floor((Math.min(...xs) - 15) / 30) * 30
    const xMax = Math.max(xMin + 60, Math.ceil((Math.max(...xs) + 15) / 30) * 30)
    const yMax = Math.max(60, Math.ceil((Math.max(30, ...pts.map((p) => p.onsetLatencyMin)) + 10) / 30) * 30)

    const toX = (v: number) => left + ((v - xMin) / (xMax - xMin)) * plotW
    const toY = (v: number) => bottom - (Math.max(0, Math.min(v, yMax)) / yMax) * plotH
    const zoneX1 = optMin !== null ? Math.max(left, Math.min(right, toX(optMin))) : null
    const zoneX2 = optMax !== null ? Math.max(left, Math.min(right, toX(optMax))) : null

    return (
      <>
        <svg className="chart-svg" viewBox="0 0 340 176" role="img" aria-label="Post-nap wake vs bedtime settling latency">
          {zoneX1 !== null && zoneX2 !== null && (
            <>
              <rect x={zoneX1} y={top} width={Math.max(4, zoneX2 - zoneX1)} height={plotH} fill="var(--restore-soft)" rx="4" />
              <text x={(zoneX1 + zoneX2) / 2} y={top - 6} textAnchor="middle" fontSize="9" fontWeight="600" fill="var(--restore-text)">
                Sweet spot
              </text>
            </>
          )}
          {[0, Math.round(yMax / 2), yMax].map((tick) => (
            <g key={tick}>
              <line x1={left} y1={toY(tick)} x2={right} y2={toY(tick)} stroke={tick === 0 ? 'var(--rule-strong)' : 'var(--rule)'} strokeWidth="1" />
              <text x={left - 6} y={toY(tick) + 3} textAnchor="end" fontSize="9" fontFamily="var(--font-mono)" fill="var(--ink-muted)">
                {tick}m
              </text>
            </g>
          ))}
          {[xMin, Math.round((xMin + xMax) / 2), xMax].map((tick) => (
            <text key={tick} x={toX(tick)} y={bottom + 16} textAnchor="middle" fontSize="9" fontFamily="var(--font-mono)" fill="var(--ink-muted)">
              {(tick / 60).toFixed(1)}h
            </text>
          ))}
          {pts.map((pt) => {
            const cx = toX(pt.ww2ToRoomMin)
            const cy = toY(pt.onsetLatencyMin)
            const sel = selectedBedtimeKey === pt.dateKey
            const fill = pt.onsetLatencyMin <= 30 ? 'var(--restore-solid)' : pt.onsetLatencyMin >= 55 ? 'var(--danger-solid)' : 'var(--sleep-solid)'
            return (
              <g key={pt.dateKey} style={{ cursor: 'pointer' }} onClick={() => setSelectedBedtimeKey(sel ? null : pt.dateKey)}>
                {sel && <circle cx={cx} cy={cy} r="9" fill="none" stroke="var(--ink-primary)" strokeWidth="1.8" />}
                <circle cx={cx} cy={cy} r={sel ? 6 : 5} fill={fill} opacity={0.92} stroke="var(--bg-canvas)" strokeWidth="1.5" />
                <circle cx={cx} cy={cy} r="14" fill="transparent" />
              </g>
            )
          })}
        </svg>
        <p className="chart-caption">
          Hours awake after nap (horizontal) vs. minutes to fall asleep (vertical).
        </p>
        {selectedBedtimePt && (
          <div className="inline-callout">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedBedtimePt.dateKey, todayKey)}</strong> · {fmtDur(selectedBedtimePt.ww2ToRoomMin)} after nap · settled in {fmtDur(selectedBedtimePt.onsetLatencyMin)}
            </div>
            {onSelectNight && (
              <button type="button" className="callout-open-btn" onClick={() => onSelectNight(selectedBedtimePt.dateKey)}>
                Open <ArrowUpRight size={13} />
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  const renderWakingsChart = () => {
    if (wakingClock.buckets.length === 0) {
      return <p className="compact-empty-note">Overnight waking times will cluster here once logged.</p>
    }
    const maxCount = Math.max(1, ...wakingClock.buckets.map((b) => b.count))
    return (
      <>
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
            : `${wakingClock.zeroWakingNights} straight-through nights logged out of ${wakingClock.completeNights}.`}
          {wakingDriverThresholdMin !== null ? ` Calmest nights clear ${fmtDur(wakingDriverThresholdMin)}+ day awake.` : ''}
        </p>
      </>
    )
  }

  const renderDailyChart = () => {
    const recent = recentKeys14.map((k) => ({ dateKey: k, cycle: cycleByKey.get(k) ?? null }))
    const hasAny = recent.some((r) => r.cycle && ((r.cycle.nightSleepMin ?? 0) > 0 || r.cycle.totalNapMin > 0))
    if (!hasAny) {
      return <p className="compact-empty-note">Complete nights and naps will appear as stacked bars.</p>
    }
    const maxH = 14 * 60
    const budgetMin = sleepDebt?.personal24hBudgetMin ?? null
    const budgetPct = budgetMin !== null ? Math.min(96, Math.max(20, (budgetMin / maxH) * 100)) : null
    return (
      <>
        {sleepDebt && (sleepDebt.latest2DayDebtMin !== null || sleepDebt.latestPreBed24hLoadMin !== null) && (
          <div className="debt-strip">
            <div className="debt-strip-main">
              <span className="debt-kicker">2-Day Sleep Balance</span>
              <span className={`debt-badge mono-num ${sleepDebt.latest2DayDebtMin !== null && sleepDebt.latest2DayDebtMin >= 45 ? 'is-deficit' : ''}`}>
                {sleepDebt.statusLabel}
              </span>
            </div>
            {sleepDebt.takeaway && <p className="debt-copy">{sleepDebt.takeaway}</p>}
          </div>
        )}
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
          {budgetMin !== null && (
            <span><i className="legend-dash" /> 24h avg</span>
          )}
        </div>
        {selectedDailyCycle && (
          <div className="inline-callout">
            <div className="inline-callout-main">
              <strong>{formatFriendlyDate(selectedDailyCycle.dateKey, todayKey)}</strong> · Night {fmtDur(selectedDailyCycle.nightSleepMin)} · Nap {fmtDur(selectedDailyCycle.totalNapMin)}
              {selectedDailyCycle.sleepEfficiencyPct ? ` · ${selectedDailyCycle.sleepEfficiencyPct}% eff` : ''}
            </div>
            {onSelectNight && (
              <button type="button" className="callout-open-btn" onClick={() => onSelectNight(selectedDailyCycle.dateKey)}>
                Open <ArrowUpRight size={13} />
              </button>
            )}
          </div>
        )}
      </>
    )
  }

  const renderSettingChart = () => {
    const dc = settingComparison?.daycare
    const hm = settingComparison?.home
    const hasSetting = dc && hm && (dc.count > 0 || hm.count > 0)
    const hasCirc = circadianSplit && circadianSplit.weekday.count > 0 && circadianSplit.weekend.count > 0
    const hasBuckets = napNightBuckets.length > 0
    if (!hasSetting && !hasCirc && !hasBuckets) {
      return <p className="compact-empty-note">Tag days as Home or Daycare inside Day State to compare their sleep impact.</p>
    }
    return (
      <div className="setting-explorer">
        {hasSetting && dc && hm && (
          <div className="compare-table">
            <div className="compare-head">
              <span>Daycare vs Home</span>
              <span>Home ({hm.count})</span>
              <span>Daycare ({dc.count})</span>
            </div>
            <div className="compare-row">
              <span>Nap</span>
              <span className="mono-num">{fmtDur(hm.medianNapMin)}</span>
              <span className="mono-num">{fmtDur(dc.medianNapMin)}</span>
            </div>
            <div className="compare-row">
              <span>Night sleep</span>
              <span className="mono-num">{fmtDur(hm.medianNightSleepMin)}</span>
              <span className="mono-num">{fmtDur(dc.medianNightSleepMin)}</span>
            </div>
            <div className="compare-row">
              <span>Night awake</span>
              <span className="mono-num">{fmtDur(hm.medianWasoMin)}</span>
              <span className="mono-num">{fmtDur(dc.medianWasoMin)}</span>
            </div>
          </div>
        )}
        {settingComparison?.takeaway && <p className="chart-caption">{settingComparison.takeaway}</p>}

        {hasCirc && circadianSplit && (
          <div className="compare-table" style={{ marginTop: 12 }}>
            <div className="compare-head">
              <span>Weekday vs Weekend</span>
              <span>Wkday ({circadianSplit.weekday.count})</span>
              <span>Wkend ({circadianSplit.weekend.count})</span>
            </div>
            <div className="compare-row">
              <span>Night Score</span>
              <span className="mono-num">{circadianSplit.weekday.avgScore ?? '—'}</span>
              <span className="mono-num" style={{ color: 'var(--restore-text)' }}>
                {circadianSplit.weekend.avgScore ?? '—'}
              </span>
            </div>
            <div className="compare-row">
              <span>Night awake</span>
              <span className="mono-num">{fmtDur(circadianSplit.weekday.medianWasoMin)}</span>
              <span className="mono-num">{fmtDur(circadianSplit.weekend.medianWasoMin)}</span>
            </div>
            <div className="compare-row">
              <span>Daytime nap</span>
              <span className="mono-num">{fmtDur(circadianSplit.weekday.medianNapMin)}</span>
              <span className="mono-num">{fmtDur(circadianSplit.weekend.medianNapMin)}</span>
            </div>
          </div>
        )}
        {circadianSplit?.takeaway && <p className="chart-caption">{circadianSplit.takeaway}</p>}

        {hasBuckets && (
          <div className="bucket-rows">
            {napNightBuckets.map((b) => (
              <div key={b.id} className="bucket-row">
                <span className="bucket-lbl">{b.label}</span>
                <span className="mono-num bucket-val">
                  {fmtDur(b.medianNightSleepMin)} night · {fmtDur(b.medianWasoMin)} awake
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      {/* STAGE 1: Unified Night Score Dial + Tonight + 14-Night Sparkline */}
      <section className="insight-hero-stage" aria-label="Night score and tonight target">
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
              <span className="section-kicker">Night Score · Avg</span>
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
            <div className="score-hero-headline">
              {tonightPlan ? tonightPlan.headline : 'Building tonight’s target'}
            </div>
            <div className="score-hero-meta tnum">
              {nightScore.recent7dAvg !== null ? `7d avg ${nightScore.recent7dAvg}` : `${nightScore.scoredNights} scored`}
              {nightScore.trendDelta !== null && nightScore.trendDelta !== 0 && (
                <span className={`hero-delta ${nightScore.trendDelta > 0 ? 'pos' : 'neg'}`}>
                  {' '}
                  ({nightScore.trendDelta > 0 ? `+${nightScore.trendDelta}` : nightScore.trendDelta} vs prior)
                </span>
              )}
              {nightScore.straightThroughCount > 0 ? ` · ${nightScore.straightThroughCount} zero-wake` : ''}
            </div>
            {sleepDebt && (sleepDebt.latestPreBed24hLoadMin !== null || sleepDebt.latest2DayDebtMin !== null) && (
              <div className="hero-budget-note mono-num">
                {sleepDebt.personal24hBudgetMin !== null ? `24h budget ~${fmtDur(sleepDebt.personal24hBudgetMin)}` : ''}
                {sleepDebt.latest2DayDebtMin !== null ? ` · ${sleepDebt.statusLabel}` : ''}
              </div>
            )}
          </div>
        </div>

        {/* Embedded 14-night spark-bars */}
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
                    aria-label={pt ? `${formatFriendlyDate(dateKey, todayKey)}: ${pt.score}/100` : `${dateKey}: no score`}
                  >
                    <div className="spark-bar-track">
                      {pt ? (
                        <div
                          className={`spark-bar-fill tier-${pt.tier}`}
                          style={{ height: `${Math.max(10, pt.score)}%` }}
                        />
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
                  {fmtDur(selectedScorePt.breakdown.nightSleepMin)} sleep ·{' '}
                  {selectedScorePt.breakdown.wakingCount} wake
                  {selectedScorePt.breakdown.wakingCount === 1 ? '' : 's'} ·{' '}
                  {fmtDur(selectedScorePt.breakdown.effectiveSleepMin)} net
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
      </section>

      {/* STAGE 2: Interactive Sleep Lab (4-tab studio: Levers | Sim | Plan | Coach) */}
      <section className="band" aria-label="Sleep optimization lab">
        <div className="section-header">
          <h2 className="section-kicker">Sleep Lab</h2>
        </div>
        <div className="seg-track cols-4" role="tablist" aria-label="Sleep lab mode" style={{ marginBottom: 14 }}>
          {(
            [
              { id: 'levers', label: 'Levers' },
              { id: 'simulator', label: 'Sim' },
              { id: 'blueprint', label: 'Plan' },
              { id: 'coach', label: 'Coach' },
            ] as { id: LabTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              id={`lab-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={labTab === t.id}
              className={`seg-btn ${labTab === t.id ? 'active' : ''}`}
              onClick={() => setLabTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {labTab === 'levers' && (
          topLevers.length === 0 ? (
            <p className="compact-empty-note">
              Keep logging nights to surface high-impact bedtime and waking levers ({nightScore.scoredNights}/5 nights).
            </p>
          ) : (
            <div className="accordion-list">
              {topLevers.map((lev) => {
                const open = openLeverId === lev.id
                return (
                  <div key={lev.id} className="accordion-row">
                    <button
                      type="button"
                      className="accordion-head"
                      onClick={() => setOpenLeverId(open ? null : lev.id)}
                      aria-expanded={open}
                    >
                      <span className="accordion-title">{lev.title}</span>
                      <span className="accordion-right">
                        <span className={`impact-tag tone-${lev.tone} mono-num`}>{lev.badge}</span>
                        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </span>
                    </button>
                    {open && (
                      <div className="accordion-body">
                        <p>{lev.why}</p>
                        <div className="accordion-proof mono-num">
                          <span>{lev.proof}</span>
                          <span>{lev.sample}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )
        )}

        {labTab === 'simulator' && (
          simFactors.length === 0 ? (
            <p className="compact-empty-note">
              The interactive What-If Simulator unlocks once 5+ scored nights reveal controllable levers.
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
          )
        )}

        {labTab === 'blueprint' && (
          !nightScore.blueprint || nightScore.blueprint.rows.length === 0 ? (
            <p className="compact-empty-note">
              More scored nights needed to compare your best vs. toughest nights.
            </p>
          ) : (
            <div className="compare-table">
              <div className="compare-head">
                <span>Pattern</span>
                <span style={{ color: 'var(--restore-text)' }}>Best ({nightScore.blueprint.bestAvgScore})</span>
                <span>Tough ({nightScore.blueprint.roughAvgScore})</span>
              </div>
              {nightScore.blueprint.rows.map((row) => (
                <div key={row.id} className="compare-row">
                  <span>{row.label}</span>
                  <span className="mono-num" style={{ color: 'var(--restore-text)' }}>{row.bestValue}</span>
                  <span className="mono-num">{row.roughValue}</span>
                </div>
              ))}
            </div>
          )
        )}

        {labTab === 'coach' && (
          <div className="coach-studio">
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
                {associationAudit.overnightMedianWaitMin !== null && (
                  <p className="coach-sub-meta mono-num">
                    Median pause before walking: {associationAudit.bedtimeMedianWaitMin ?? '—'}m bedtime · {associationAudit.overnightMedianWaitMin}m overnight
                  </p>
                )}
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

            {!associationAudit && coaching.anchors.length === 0 && !coaching.experiment && (
              <p className="compact-empty-note">Log 4+ complete nights to unlock Sleep Coach diagnostics and your 5-night test.</p>
            )}
          </div>
        )}
      </section>

      {/* STAGE 3: Unified Deep Chart Explorer (scrollable pills prevent mobile squeezing) */}
      <section className="band" aria-label="Deep sleep explorer">
        <div className="section-header">
          <h2 className="section-kicker">Explore Data</h2>
        </div>
        <div className="tab-pill-strip" role="tablist" aria-label="Sleep chart selector">
          {(
            [
              { id: 'bedtime', label: 'Bedtime' },
              { id: 'wakings', label: 'Wakings' },
              { id: 'daily', label: 'Daily' },
              { id: 'setting', label: 'Setting' },
              { id: 'models', label: 'Models' },
            ] as { id: ChartTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              id={`sleep-chart-${t.id}`}
              type="button"
              role="tab"
              aria-selected={chartTab === t.id}
              className={`tab-pill-btn ${chartTab === t.id ? 'active' : ''}`}
              onClick={() => setChartTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="chart-canvas">
          {chartTab === 'bedtime' && renderBedtimeChart()}
          {chartTab === 'wakings' && renderWakingsChart()}
          {chartTab === 'daily' && renderDailyChart()}
          {chartTab === 'setting' && renderSettingChart()}
          {chartTab === 'models' && <Tier2ModelsSection tier2={report.tier2} scope="sleep" />}
        </div>

        {trackedFactors.length > 0 && (
          <button
            id="open-tracked-factors-btn"
            type="button"
            className="quiet-link-row"
            onClick={() => setFactorsOpen(true)}
          >
            <span>All tracked factors ({trackedFactors.length})</span>
            <ChevronRight size={15} />
          </button>
        )}
      </section>

      {/* Night Score Formula Sheet */}
      <BottomSheet isOpen={formulaOpen} title="How Night Score Works" onClose={() => setFormulaOpen(false)}>
        <div className="sheet-body">
          <p className="sheet-prose">
            Night Score maps net nightly sleep linearly from <strong>5h (0)</strong> to <strong>9h+ (100)</strong>, recalibrated across all logs and impact models with every entry:
          </p>
          <div className="compare-table" style={{ marginTop: 12 }}>
            <div className="compare-row">
              <span>9h+ net sleep</span>
              <span className="mono-num" style={{ color: 'var(--restore-text)' }}>100</span>
            </div>
            <div className="compare-row">
              <span>5h or less net</span>
              <span className="mono-num">0</span>
            </div>
            <div className="compare-row">
              <span>Between 5h and 9h</span>
              <span className="mono-num">Linear scale</span>
            </div>
            <div className="compare-row">
              <span>First time asleep</span>
              <span className="mono-num">−1h</span>
            </div>
            <div className="compare-row">
              <span>Each nightly wake-up</span>
              <span className="mono-num">−30m</span>
            </div>
            <div className="compare-row">
              <span>Wake-up for the day</span>
              <span className="mono-num" style={{ color: 'var(--restore-text)' }}>0m (excluded)</span>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* All Tracked Factors Sheet */}
      <BottomSheet isOpen={factorsOpen} title="All Tracked Factors" onClose={() => setFactorsOpen(false)}>
        <div className="sheet-body">
          <div className="factor-status-list">
            {trackedFactors.map((f) => (
              <div key={f.id} className="factor-status-row">
                <div className="factor-status-main">
                  <span className="factor-status-name">{f.label}</span>
                  <span className="factor-status-detail">{f.detail}</span>
                </div>
                <span className={`status-chip status-${f.status}`}>{factorBadge(f.status)}</span>
              </div>
            ))}
          </div>
        </div>
      </BottomSheet>
    </>
  )
}
