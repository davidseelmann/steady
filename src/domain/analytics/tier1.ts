import type { MoodEntry } from '../../types/wellness'
import { computeAdaptiveSleepSummary } from './adaptive'
import { addDaysToKey, diffMinutesTruncated, getClockMinutes, getDateParts } from './preprocess'
import {
  bootstrapGroupDiffCI,
  bootstrapSpearmanCI,
  mean,
  median,
  pearson,
  permutationGroupDiffP,
  permutationSpearmanP,
  quantile,
  sampleStd,
  spearman,
  summarizeNumeric,
  theilSenSlope,
  withinDayFixedEffectsTag,
} from './stats'
import type {
  AdultBaselineSummary,
  AdultHabitEffectResult,
  AdultMoodAnalysis,
  AdultTimeOfDay,
  AdultTimeOfDaySummary,
  AnalyticsTimezone,
  BivariateStatResult,
  CanonicalSleepCycle,
  CarryingBreakdown,
  ChildSleepAnalysis,
  ChildSleepTrend,
  CircadianDayTypeStats,
  CircadianSplitSummary,
  ConfidenceLevel,
  CrossStreamAnalysis,
  CrossStreamGroupComparison,
  CrossStreamPair,
  NapNightBucket,
  NightlyEffortPoint,
  NightScoreAnalysis,
  NightScoreBlueprint,
  NightScoreBlueprintRow,
  NightScoreMaximizer,
  NightScorePoint,
  NightScoreSimulatorFactor,
  NormalizedAdultDay,
  ParentDayToChildNightSummary,
  ScheduleStabilityAnchor,
  SettingComparisonSide,
  SettingComparisonSummary,
  SleepAssociationAudit,
  SleepBudgetSummary,
  SleepCoachingSummary,
  SleepDebtSummary,
  SleepExperimentCard,
  SleepFactorComparison,
  SleepPressurePoint,
  SleepPressureSummary,
  StatStream,
  TagFixedEffectResult,
  TonightSleepPlan,
  TrackedFactorStatus,
  WakingClockBucket,
  WakingClockDot,
  WakingClockSummary,
  WakingPhenotypeBucket,
  WakingPhenotypeSummary,
  WithinDayMoodResidual,
} from './types'

export const ADULT_TAG_LABELS: Record<string, string> = {
  slept_well: 'Slept well',
  poor_sleep: 'Short sleep',
  outdoors: 'Fresh air',
  busy_work: 'Busy day',
  calm_morning: 'Calm start',
  sore: 'Muscle soreness',
  social: 'Good company',
}

export function classifyConfidence(params: {
  n: number
  pValue: number | null
  ciLow: number | null
  ciHigh: number | null
  fdrQValue?: number | null
  tier2Unlocked?: boolean
  meaningfulEffect: boolean
  strongEffect: boolean
}): ConfidenceLevel {
  const {
    n,
    pValue,
    ciLow,
    ciHigh,
    fdrQValue,
    tier2Unlocked = false,
    meaningfulEffect,
    strongEffect,
  } = params
  if (pValue === null || ciLow === null || ciHigh === null) return 'early'
  const ciExcludesZero = (ciLow > 0 && ciHigh > 0) || (ciLow < 0 && ciHigh < 0)
  const passesFdrIfActive = !tier2Unlocked || fdrQValue == null || fdrQValue < 0.05

  if (n >= 20 && pValue < 0.01 && ciExcludesZero && passesFdrIfActive && meaningfulEffect) {
    return 'high'
  }
  if (
    ((n >= 8 && pValue < 0.025 && strongEffect) ||
      (n >= 12 && pValue < 0.05 && meaningfulEffect)) &&
    ciExcludesZero
  ) {
    return 'moderate'
  }
  return 'early'
}

function runBivariateTest(params: {
  id: string
  stream: StatStream
  label: string
  xLabel: string
  yLabel: string
  directionLag: string
  pairs: { x: number; y: number }[]
  unitScale: number
  effectUnit: string
  minMeaningfulScaledEffect: number
  seed: number
}): BivariateStatResult | null {
  const { pairs } = params
  if (pairs.length < 5) return null
  const xs = pairs.map((p) => p.x)
  const ys = pairs.map((p) => p.y)
  // Guard zero variance
  if (new Set(xs).size < 2 || new Set(ys).size < 2) return null

  const rho = spearman(xs, ys)
  const { slope, intercept } = theilSenSlope(xs, ys)
  const { pValue, pMethod } = permutationSpearmanP(xs, ys, { seed: params.seed })
  const ci = bootstrapSpearmanCI(xs, ys, { seed: params.seed + 100 })
  const scaledEffect = slope * params.unitScale

  const confidence = classifyConfidence({
    n: pairs.length,
    pValue,
    ciLow: ci.low,
    ciHigh: ci.high,
    meaningfulEffect:
      Math.abs(rho) >= 0.45 && Math.abs(scaledEffect) >= params.minMeaningfulScaledEffect,
    strongEffect:
      Math.abs(rho) >= 0.75 && Math.abs(scaledEffect) >= params.minMeaningfulScaledEffect,
  })

  return {
    id: params.id,
    stream: params.stream,
    label: params.label,
    xLabel: params.xLabel,
    yLabel: params.yLabel,
    directionLag: params.directionLag,
    n: pairs.length,
    rho,
    ciLow: ci.low,
    ciHigh: ci.high,
    pValue,
    pMethod,
    theilSenSlope: slope,
    theilSenIntercept: intercept,
    unitScale: params.unitScale,
    scaledEffect,
    effectUnit: params.effectUnit,
    confidence,
  }
}

export function analyzeChildSleepTier1(
  cycles: CanonicalSleepCycle[],
  options?: { nowMs?: number; seed?: number; timezone?: AnalyticsTimezone },
): ChildSleepAnalysis {
  const seedBase = options?.seed ?? 20261208
  const tz = options?.timezone ?? 'local'
  const completed = cycles.filter((c) => c.isCompleteNight)
  const inProgress = cycles.find((c) => c.incompleteReason === 'in_progress') ?? null

  // Descriptive baselines (valid even in Tier 0)
  const ww1Vals = cycles.map((c) => c.ww1Min).filter((v): v is number => v !== null)
  const napVals = cycles.filter((c) => c.napCount > 0).map((c) => c.totalNapMin)
  const ww2RoomVals = cycles.map((c) => c.ww2ToRoomMin).filter((v): v is number => v !== null)
  const ww2SleepVals = cycles.map((c) => c.ww2ToSleepMin).filter((v): v is number => v !== null)
  const latencyVals = cycles
    .map((c) => c.onsetLatencyMin)
    .filter((v): v is number => v !== null)
  const nightSleepVals = completed
    .map((c) => c.nightSleepMin)
    .filter((v): v is number => v !== null)
  const firstStretchVals = completed
    .map((c) => c.firstStretchMin)
    .filter((v): v is number => v !== null)
  const longestStretchVals = completed
    .map((c) => c.longestStretchMin)
    .filter((v): v is number => v !== null)
  const totalDayAwakeVals = cycles
    .map((c) => c.totalDayAwakeMin)
    .filter((v): v is number => v !== null)
  const totalCarryVals = completed
    .map((c) => c.totalCarryMin)
    .filter((v): v is number => v !== null)
  const totalEffortVals = completed
    .map((c) => c.totalParentEffortMin)
    .filter((v): v is number => v !== null)
  const wasoVals = completed.map((c) => c.wasoMin).filter((v): v is number => v !== null)
  const total24hVals = completed
    .map((c) => c.total24hSleepMin)
    .filter((v): v is number => v !== null)
  const opp24hVals = completed
    .map((c) => c.total24hOpportunityMin)
    .filter((v): v is number => v !== null)

  const ww2ToSleepSummary = summarizeNumeric(ww2SleepVals)
  const ww2ToRoomSummary = summarizeNumeric(ww2RoomVals)
  const onsetLatencySummary = summarizeNumeric(latencyVals)

  const recommendedLeadMin = 15
  const floorMedian = ww2ToSleepSummary.median
  const optimalRoomEntryMin =
    floorMedian !== null ? Math.max(60, Math.round(floorMedian - 25)) : null
  const optimalRoomEntryMax =
    floorMedian !== null ? Math.max(60, Math.round(floorMedian - 10)) : null

  const pressurePoints: SleepPressurePoint[] = cycles
    .filter(
      (c) =>
        c.ww2ToRoomMin !== null &&
        c.ww2ToSleepMin !== null &&
        c.onsetLatencyMin !== null,
    )
    .map((c) => ({
      dateKey: c.dateKey,
      ww2ToRoomMin: c.ww2ToRoomMin!,
      ww2ToSleepMin: c.ww2ToSleepMin!,
      onsetLatencyMin: c.onsetLatencyMin!,
      waitBeforeCarryMin: c.bedtimeWaitBeforeCarryMin,
      bedtimeCarryMin: c.bedtimeCarryMin,
      wasoMin: c.wasoMin,
      isCompleteNight: c.isCompleteNight,
      isSplitNight: c.isSplitNight,
    }))

  let earlyVsLateRoomSplit: SleepPressureSummary['earlyVsLateRoomSplit'] = null
  if (completed.length >= 5 && pressurePoints.length >= 5 && floorMedian !== null) {
    // Principled threshold: floor - 50m (or median if one side < 2)
    let threshold = Math.round(floorMedian - 50)
    let early = pressurePoints.filter((p) => p.ww2ToRoomMin <= threshold)
    let late = pressurePoints.filter((p) => p.ww2ToRoomMin > threshold)
    if (early.length < 2 || late.length < 2) {
      threshold = Math.round(ww2ToRoomSummary.median ?? threshold)
      early = pressurePoints.filter((p) => p.ww2ToRoomMin <= threshold)
      late = pressurePoints.filter((p) => p.ww2ToRoomMin > threshold)
    }
    if (early.length >= 2 && late.length >= 2) {
      const earlyLat = early.map((p) => p.onsetLatencyMin)
      const lateLat = late.map((p) => p.onsetLatencyMin)
      const earlyWaits = early
        .map((p) => p.waitBeforeCarryMin)
        .filter((v): v is number => v !== null)
      const lateWaits = late
        .map((p) => p.waitBeforeCarryMin)
        .filter((v): v is number => v !== null)
      const { pValue, pMethod } = permutationGroupDiffP(lateLat, earlyLat, {
        seed: seedBase + 11,
      })
      const ci = bootstrapGroupDiffCI(lateLat, earlyLat, { seed: seedBase + 12 })
      const earlyMean = mean(earlyLat)!
      const lateMean = mean(lateLat)!
      earlyVsLateRoomSplit = {
        thresholdMin: threshold,
        earlyCount: early.length,
        lateCount: late.length,
        earlyMedianLatencyMin: Math.round(median(earlyLat)!),
        lateMedianLatencyMin: Math.round(median(lateLat)!),
        earlyMeanLatencyMin: Math.round(earlyMean * 10) / 10,
        lateMeanLatencyMin: Math.round(lateMean * 10) / 10,
        latencyDiffMin: Math.round((lateMean - earlyMean) * 10) / 10,
        earlyMeanWaitMin: earlyWaits.length > 0 ? Math.round(mean(earlyWaits)! * 10) / 10 : null,
        lateMeanWaitMin: lateWaits.length > 0 ? Math.round(mean(lateWaits)! * 10) / 10 : null,
        pValue,
        pMethod,
        ciLow: ci.low,
        ciHigh: ci.high,
      }
    }
  }

  let tonightTarget: SleepPressureSummary['tonightTarget'] = null
  if (
    floorMedian !== null &&
    optimalRoomEntryMin !== null &&
    optimalRoomEntryMax !== null
  ) {
    const latestWithNap = [...cycles].reverse().find((c) => c.lastNapEndTs !== null)
    if (latestWithNap && latestWithNap.lastNapEndTs !== null) {
      const refNow = options?.nowMs ?? latestWithNap.lastNapEndTs
      const hoursSinceNap = (refNow - latestWithNap.lastNapEndTs) / 3_600_000
      if (hoursSinceNap <= 18) {
        tonightTarget = {
          dateKey: latestWithNap.dateKey,
          lastNapEndTs: latestWithNap.lastNapEndTs,
          targetRoomStartTs: latestWithNap.lastNapEndTs + optimalRoomEntryMin * 60_000,
          targetRoomEndTs: latestWithNap.lastNapEndTs + optimalRoomEntryMax * 60_000,
          predictedSleepFloorTs: latestWithNap.lastNapEndTs + Math.round(floorMedian) * 60_000,
          alreadyAsleep: latestWithNap.firstAsleepTs !== null,
        }
      }
    }
  }

  const sleepPressure: SleepPressureSummary = {
    ww2ToSleepSummary,
    ww2ToRoomSummary,
    onsetLatencySummary,
    optimalRoomEntryMin,
    optimalRoomEntryMax,
    recommendedLeadMin,
    earlyVsLateRoomSplit,
    tonightTarget,
    points: pressurePoints,
  }

  // Carrying breakdown
  const bedtimeWithCarry = cycles.filter(
    (c) => c.onsetLatencyMin !== null && c.bedtimeWaitBeforeCarryMin !== null,
  )
  const sumBedLat = bedtimeWithCarry.reduce((s, c) => s + c.onsetLatencyMin!, 0)
  const sumBedWait = bedtimeWithCarry.reduce((s, c) => s + c.bedtimeWaitBeforeCarryMin!, 0)

  const sumWaso = completed.reduce((s, c) => s + (c.wasoMin ?? 0), 0)
  const overnightCarries = completed.map((c) => c.overnightCarryMin ?? 0)
  const sumOvernightCarry = overnightCarries.reduce((s, v) => s + v, 0)
  const splitNights = completed.filter((c) => c.isSplitNight === true)
  const nonSplitNights = completed.filter((c) => c.isSplitNight === false)

  const carryingBreakdown: CarryingBreakdown = {
    bedtimeSampleCount: bedtimeWithCarry.length,
    bedtimeMedianLatencyMin: median(bedtimeWithCarry.map((c) => c.onsetLatencyMin!)),
    bedtimeMedianWaitMin: median(bedtimeWithCarry.map((c) => c.bedtimeWaitBeforeCarryMin!)),
    bedtimeMedianCarryMin: median(bedtimeWithCarry.map((c) => c.bedtimeCarryMin)),
    bedtimeWaitSharePct: sumBedLat > 0 ? Math.round((sumBedWait / sumBedLat) * 100) : null,
    overnightSampleCount: completed.length,
    overnightMedianWasoMin: median(wasoVals),
    overnightMeanWasoMin: mean(wasoVals),
    overnightMedianCarryMin: median(overnightCarries),
    overnightMeanCarryMin: mean(overnightCarries),
    overnightCarrySharePct: sumWaso > 0 ? Math.round((sumOvernightCarry / sumWaso) * 100) : null,
    splitNightCount: splitNights.length,
    splitNightRatePct:
      completed.length > 0 ? Math.round((splitNights.length / completed.length) * 100) : null,
  }

  let splitNightOpportunityThresholdMin: number | null = null
  const splitOpps = splitNights
    .map((c) => c.total24hOpportunityMin)
    .filter((v): v is number => v !== null)
  const nonSplitOpps = nonSplitNights
    .map((c) => c.total24hOpportunityMin)
    .filter((v): v is number => v !== null)
  if (splitOpps.length > 0 && nonSplitOpps.length > 0) {
    const minSplit = Math.min(...splitOpps)
    const maxNonSplit = Math.max(...nonSplitOpps)
    if (minSplit > maxNonSplit) {
      splitNightOpportunityThresholdMin = Math.round((minSplit + maxNonSplit) / 2)
    }
  }

  const sleepBudget: SleepBudgetSummary = {
    ww1Summary: summarizeNumeric(ww1Vals),
    napSummary: summarizeNumeric(napVals),
    nightSleepSummary: summarizeNumeric(nightSleepVals),
    firstStretchSummary: summarizeNumeric(firstStretchVals),
    longestStretchSummary: summarizeNumeric(longestStretchVals),
    totalDayAwakeSummary: summarizeNumeric(totalDayAwakeVals),
    totalCarrySummary: summarizeNumeric(totalCarryVals),
    totalParentEffortSummary: summarizeNumeric(totalEffortVals),
    total24hSleepSummary: summarizeNumeric(total24hVals),
    total24hOpportunitySummary: summarizeNumeric(opp24hVals),
    wasoSummary: summarizeNumeric(wasoVals),
    splitNightOpportunityThresholdMin,
  }

  // Night waking clock distribution (20:00 -> 06:59, hourFromNoon 8..18)
  const formatHourFromNoon = (h: number) => {
    const clk = (12 + h) % 24
    return `${String(clk).padStart(2, '0')}:00`
  }
  const formatMinFromNoon = (m: number) => {
    const total = (((12 * 60 + Math.round(m)) % 1440) + 1440) % 1440
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  }

  const wakingBuckets: WakingClockBucket[] = Array.from({ length: 11 }, (_, idx) => {
    const hourFromNoon = 8 + idx // 8 = 20:00 .. 18 = 06:00
    return {
      hourLabel: formatHourFromNoon(hourFromNoon),
      hourFromNoon,
      count: 0,
      splitCount: 0,
      totalWasoMin: 0,
      avgWasoMin: 0,
    }
  })

  const wakingDots: WakingClockDot[] = []
  let nightsWithWakings = 0
  for (const c of completed) {
    if (c.wakings.length > 0) nightsWithWakings++
    for (const w of c.wakings) {
      wakingDots.push({
        dateKey: c.dateKey,
        wokeMinFromNoon: w.wokeMinFromNoon,
        clockLabel: formatMinFromNoon(w.wokeMinFromNoon),
        wasoMin: w.wasoMin,
        carryMin: w.carryMin,
        solo: w.solo,
        isSplit: w.isSplitWaking,
      })
      const hrIdx = Math.floor(w.wokeMinFromNoon / 60) - 8
      const clampedIdx = Math.max(0, Math.min(wakingBuckets.length - 1, hrIdx))
      const bucket = wakingBuckets[clampedIdx]
      bucket.count++
      if (w.isSplitWaking) bucket.splitCount++
      bucket.totalWasoMin += w.wasoMin
    }
  }
  for (const b of wakingBuckets) {
    b.avgWasoMin = b.count > 0 ? Math.round(b.totalWasoMin / b.count) : 0
  }

  // Peak 3-hour danger window by total waking minutes
  let peakWindowLabel: string | null = null
  let peakWindowSharePct: number | null = null
  const totalWakingMinAll = wakingBuckets.reduce((s, b) => s + b.totalWasoMin, 0)
  if (wakingDots.length > 0 && totalWakingMinAll > 0) {
    let bestStartIdx = 0
    let bestSum = -1
    for (let i = 0; i <= wakingBuckets.length - 3; i++) {
      const sum3 =
        wakingBuckets[i].totalWasoMin +
        wakingBuckets[i + 1].totalWasoMin +
        wakingBuckets[i + 2].totalWasoMin
      if (sum3 > bestSum) {
        bestSum = sum3
        bestStartIdx = i
      }
    }
    const startH = wakingBuckets[bestStartIdx].hourFromNoon
    const endH = startH + 3
    peakWindowLabel = `${formatHourFromNoon(startH)}–${formatHourFromNoon(endH)}`
    peakWindowSharePct = Math.round((bestSum / totalWakingMinAll) * 100)
  }

  const wakingClock: WakingClockSummary = {
    totalWakings: wakingDots.length,
    nightsWithWakings,
    completeNights: completed.length,
    zeroWakingNights: Math.max(0, completed.length - nightsWithWakings),
    peakWindowLabel,
    peakWindowSharePct,
    buckets: wakingBuckets,
    dots: wakingDots,
  }

  // Nightly parent effort & sleep architecture series (for new interactive charts)
  const effortSeries: NightlyEffortPoint[] = cycles
    .filter((c) => c.hasBedtimeOnset || c.isCompleteNight)
    .map((c) => {
      const lat = c.onsetLatencyMin ?? 0
      const wait = c.bedtimeWaitBeforeCarryMin !== null ? Math.min(lat, c.bedtimeWaitBeforeCarryMin) : 0
      const carryBed = Math.min(Math.max(0, lat - wait), c.bedtimeCarryMin)
      const otherBed = Math.max(0, lat - wait - carryBed)
      const nightAwake = c.wasoMin ?? 0
      const nightCarry = c.overnightCarryMin ?? 0
      return {
        dateKey: c.dateKey,
        bedtimeWaitMin: wait,
        bedtimeCarryMin: carryBed,
        bedtimeOtherMin: otherBed,
        overnightAwakeMin: nightAwake,
        overnightCarryMin: nightCarry,
        totalEffortMin: lat + nightAwake,
        totalNapMin: c.totalNapMin,
        totalDayAwakeMin: c.totalDayAwakeMin,
        totalDayAwakeToSleepMin: c.totalDayAwakeToSleepMin,
        nightSleepMin: c.nightSleepMin,
        firstStretchMin: c.firstStretchMin,
        longestStretchMin: c.longestStretchMin,
        ww2ToRoomMin: c.ww2ToRoomMin,
        firstAsleepMinFromNoon: c.firstAsleepMinFromNoon,
        isCompleteNight: c.isCompleteNight,
        isSplitNight: c.isSplitNight,
        isSick: c.isSick,
        daySetting: c.daySetting,
      }
    })

  const fmtDur = (m: number) => {
    const r = Math.round(Math.abs(m))
    const sign = m < 0 ? '-' : ''
    if (r < 60) return `${sign}${r}m`
    const h = Math.floor(r / 60)
    const rem = r % 60
    return rem === 0 ? `${sign}${h}h` : `${sign}${h}h ${rem}m`
  }
  const fmtClockTs = (ts: number) => {
    const p = getDateParts(ts, tz)
    return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
  }
  const fmtMinFromNoonClock = (m: number) => {
    const total = (((12 * 60 + Math.round(m)) % 1440) + 1440) % 1440
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
  }

  const wakingCounts = completed
    .map((c) => c.wakingCount)
    .filter((v): v is number => v !== null)
  const avgWakingsPerNight =
    wakingCounts.length > 0 ? Math.round(mean(wakingCounts)! * 10) / 10 : null

  // Week-over-week / Recent vs Earlier trend (>= 8 completed nights)
  let recentTrend: ChildSleepTrend | null = null
  if (completed.length >= 8) {
    const recentCount = completed.length >= 10 ? 7 : 5
    const recent = completed.slice(-recentCount)
    const prior = completed.slice(0, -recentCount)
    const medRound = (arr: (number | null)[]) => {
      const clean = arr.filter((v): v is number => v !== null)
      const m = median(clean)
      return m !== null ? Math.round(m) : null
    }
    const rLat = medRound(recent.map((c) => c.onsetLatencyMin))
    const pLat = medRound(prior.map((c) => c.onsetLatencyMin))
    const rWaso = medRound(recent.map((c) => c.wasoMin))
    const pWaso = medRound(prior.map((c) => c.wasoMin))
    const rCarry = medRound(recent.map((c) => c.bedtimeCarryMin))
    const pCarry = medRound(prior.map((c) => c.bedtimeCarryMin))
    const r24 = medRound(recent.map((c) => c.total24hSleepMin))
    const p24 = medRound(prior.map((c) => c.total24hSleepMin))
    const rNight = medRound(recent.map((c) => c.nightSleepMin))
    const pNight = medRound(prior.map((c) => c.nightSleepMin))
    const rWakeCounts = recent.map((c) => c.wakingCount).filter((v): v is number => v !== null)

    recentTrend = {
      recentCount: recent.length,
      priorCount: prior.length,
      recentLabel: `Last ${recent.length}n`,
      priorLabel: `Earlier ${prior.length}n`,
      recentLatencyMin: rLat,
      priorLatencyMin: pLat,
      latencyDeltaMin: rLat !== null && pLat !== null ? rLat - pLat : null,
      recentWasoMin: rWaso,
      priorWasoMin: pWaso,
      wasoDeltaMin: rWaso !== null && pWaso !== null ? rWaso - pWaso : null,
      recentBedtimeCarryMin: rCarry,
      priorBedtimeCarryMin: pCarry,
      bedtimeCarryDeltaMin: rCarry !== null && pCarry !== null ? rCarry - pCarry : null,
      recent24hSleepMin: r24,
      prior24hSleepMin: p24,
      total24hDeltaMin: r24 !== null && p24 !== null ? r24 - p24 : null,
      recentNightSleepMin: rNight,
      priorNightSleepMin: pNight,
      nightSleepDeltaMin: rNight !== null && pNight !== null ? rNight - pNight : null,
      recentSplitCount: recent.filter((c) => c.isSplitNight === true).length,
      priorSplitCount: prior.filter((c) => c.isSplitNight === true).length,
      recentAvgWakings: rWakeCounts.length > 0 ? Math.round(mean(rWakeCounts)! * 10) / 10 : null,
    }
  }

  // Nap-to-Night Tradeoff Buckets (>= 4 completed nights with naps)
  const napNightBuckets: NapNightBucket[] = []
  const napCompleted = completed.filter(
    (c) => c.napCount > 0 && c.nightSleepMin !== null && c.total24hSleepMin !== null,
  )
  if (napCompleted.length >= 4) {
    const buildBucket = (id: string, label: string, rows: CanonicalSleepCycle[]): NapNightBucket | null => {
      if (rows.length === 0) return null
      return {
        id,
        label,
        count: rows.length,
        medianNapMin: Math.round(median(rows.map((r) => r.totalNapMin)) ?? 0),
        medianNightSleepMin: Math.round(median(rows.map((r) => r.nightSleepMin!)) ?? 0),
        median24hSleepMin: Math.round(median(rows.map((r) => r.total24hSleepMin!)) ?? 0),
        medianWasoMin: Math.round(median(rows.map((r) => r.wasoMin ?? 0)) ?? 0),
      }
    }

    const triBuckets = [
      buildBucket('short', 'Short (<45m)', napCompleted.filter((c) => c.totalNapMin < 45)),
      buildBucket(
        'medium',
        'Medium (45m–1h 45m)',
        napCompleted.filter((c) => c.totalNapMin >= 45 && c.totalNapMin <= 105),
      ),
      buildBucket('long', 'Long (>1h 45m)', napCompleted.filter((c) => c.totalNapMin > 105)),
    ].filter((b): b is NapNightBucket => b !== null)

    if (triBuckets.length >= 2) {
      napNightBuckets.push(...triBuckets)
    } else {
      const medNapVal = median(napCompleted.map((c) => c.totalNapMin)) ?? 90
      const cut = Math.round(medNapVal / 15) * 15
      const biBuckets = [
        buildBucket('shorter', `≤${fmtDur(cut)} nap`, napCompleted.filter((c) => c.totalNapMin <= cut)),
        buildBucket('longer', `>${fmtDur(cut)} nap`, napCompleted.filter((c) => c.totalNapMin > cut)),
      ].filter((b): b is NapNightBucket => b !== null)
      if (biBuckets.length >= 2) {
        napNightBuckets.push(...biBuckets)
      }
    }
  }

  // Daycare vs. Home Side-by-Side (confounder-aware!)
  let settingComparison: SettingComparisonSummary | null = null
  const daycareCompleted = completed.filter((c) => c.daySetting === 'daycare')
  const homeCompleted = completed.filter((c) => c.daySetting === 'home')
  if (daycareCompleted.length >= 2 && homeCompleted.length >= 2) {
    const buildSettingSide = (rows: CanonicalSleepCycle[]): SettingComparisonSide => {
      const napRows = rows.filter((c) => c.napCount > 0 || c.morningWakeTs !== null)
      const napList = (napRows.length > 0 ? napRows : rows).map((c) => c.totalNapMin)
      const nightList = rows.map((c) => c.nightSleepMin).filter((v): v is number => v !== null)
      const total24List = rows.map((c) => c.total24hSleepMin).filter((v): v is number => v !== null)
      const wasoList = rows.map((c) => c.wasoMin).filter((v): v is number => v !== null)
      const asleepList = rows
        .map((c) => c.firstAsleepMinFromNoon)
        .filter((v): v is number => v !== null)
      return {
        count: rows.length,
        medianNapMin: napList.length > 0 ? Math.round(median(napList)!) : null,
        medianNightSleepMin: nightList.length > 0 ? Math.round(median(nightList)!) : null,
        median24hSleepMin: total24List.length > 0 ? Math.round(median(total24List)!) : null,
        medianWasoMin: wasoList.length > 0 ? Math.round(median(wasoList)!) : null,
        medianAsleepMinFromNoon: asleepList.length > 0 ? Math.round(median(asleepList)!) : null,
      }
    }

    const dcSide = buildSettingSide(daycareCompleted)
    const hmSide = buildSettingSide(homeCompleted)
    const med24Diff =
      dcSide.median24hSleepMin !== null && hmSide.median24hSleepMin !== null
        ? Math.abs(dcSide.median24hSleepMin - hmSide.median24hSleepMin)
        : null
    const napDiff =
      dcSide.medianNapMin !== null && hmSide.medianNapMin !== null
        ? Math.abs(dcSide.medianNapMin - hmSide.medianNapMin)
        : null
    const nightDiff =
      dcSide.medianNightSleepMin !== null && hmSide.medianNightSleepMin !== null
        ? Math.abs(dcSide.medianNightSleepMin - hmSide.medianNightSleepMin)
        : null
    const napExplainsNightGap =
      med24Diff !== null &&
      napDiff !== null &&
      nightDiff !== null &&
      med24Diff <= 25 &&
      napDiff >= 25 &&
      nightDiff >= 20

    let takeaway = ''
    if (napExplainsNightGap) {
      const dcLonger = (dcSide.medianNapMin ?? 0) > (hmSide.medianNapMin ?? 0)
      const longerName = dcLonger ? 'Daycare' : 'Home'
      takeaway = `24h sleep is identical (${fmtDur(dcSide.median24hSleepMin!)} vs ${fmtDur(hmSide.median24hSleepMin!)}). ${longerName} days just have +${Math.round(napDiff!)}m longer naps, shifting sleep from night into the afternoon.`
    } else if (
      dcSide.medianWasoMin !== null &&
      hmSide.medianWasoMin !== null &&
      Math.abs(dcSide.medianWasoMin - hmSide.medianWasoMin) >= 15
    ) {
      const calmerName = dcSide.medianWasoMin < hmSide.medianWasoMin ? 'Daycare' : 'Home'
      takeaway = `${calmerName} nights average less night awake time (${fmtDur(Math.min(dcSide.medianWasoMin, hmSide.medianWasoMin))} vs ${fmtDur(Math.max(dcSide.medianWasoMin, hmSide.medianWasoMin))}).`
    } else if (
      dcSide.median24hSleepMin !== null &&
      hmSide.median24hSleepMin !== null
    ) {
      takeaway = `Total 24h sleep stays similar (${fmtDur(dcSide.median24hSleepMin)} daycare vs ${fmtDur(hmSide.median24hSleepMin)} home).`
    } else {
      takeaway = 'Comparing sleep patterns between daycare and home days.'
    }

    settingComparison = {
      daycare: dcSide,
      home: hmSide,
      napExplainsNightGap,
      takeaway,
    }
  }

  // Gate statistical inference at >= 5 completed cycles (Tier 1+)
  const bivariateTests: BivariateStatResult[] = []
  const factorComparisons: SleepFactorComparison[] = []

  if (completed.length >= 5) {
    const specs: {
      id: string
      label: string
      xLabel: string
      yLabel: string
      directionLag: string
      extract: (c: CanonicalSleepCycle) => { x: number; y: number } | null
      unitScale: number
      effectUnit: string
      minMeaningfulScaledEffect: number
      seed: number
    }[] = [
      {
        id: 'ww2_room_to_latency',
        label: 'Room-entry timing vs. bedtime latency',
        xLabel: 'Nap end to went-to-room (min)',
        yLabel: 'Bedtime latency (min)',
        directionLag: 'Same evening',
        extract: (c) =>
          c.ww2ToRoomMin !== null && c.onsetLatencyMin !== null
            ? { x: c.ww2ToRoomMin, y: c.onsetLatencyMin }
            : null,
        unitScale: 30,
        effectUnit: 'min latency per +30m later room entry',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 1,
      },
      {
        id: 'ww2_room_to_wait',
        label: 'Room-entry timing vs. wait before carrying',
        xLabel: 'Nap end to went-to-room (min)',
        yLabel: 'Wait in room before carry (min)',
        directionLag: 'Same evening',
        extract: (c) =>
          c.ww2ToRoomMin !== null && c.bedtimeWaitBeforeCarryMin !== null
            ? { x: c.ww2ToRoomMin, y: c.bedtimeWaitBeforeCarryMin }
            : null,
        unitScale: 30,
        effectUnit: 'min wait per +30m later room entry',
        minMeaningfulScaledEffect: 8,
        seed: seedBase + 2,
      },
      {
        id: 'nap_end_to_latency',
        label: 'Nap wake clock time vs. bedtime latency',
        xLabel: 'Last nap end clock (min from 00:00)',
        yLabel: 'Bedtime latency (min)',
        directionLag: 'Same evening',
        extract: (c) =>
          c.lastNapEndClockMin !== null && c.onsetLatencyMin !== null
            ? { x: c.lastNapEndClockMin, y: c.onsetLatencyMin }
            : null,
        unitScale: 30,
        effectUnit: 'min latency per +30m later nap end',
        minMeaningfulScaledEffect: 8,
        seed: seedBase + 3,
      },
      {
        id: 'nap_dur_to_night_sleep',
        label: 'Daytime nap duration vs. night sleep (24h budget)',
        xLabel: 'Nap duration (min)',
        yLabel: 'Completed night sleep (min)',
        directionLag: 'Same 24h',
        extract: (c) =>
          c.isCompleteNight && c.napCount > 0 && c.nightSleepMin !== null
            ? { x: c.totalNapMin, y: c.nightSleepMin }
            : null,
        unitScale: 30,
        effectUnit: 'min night sleep per +30m nap',
        minMeaningfulScaledEffect: 15,
        seed: seedBase + 4,
      },
      {
        id: 'nap_dur_to_latency',
        label: 'Daytime nap duration vs. bedtime latency',
        xLabel: 'Nap duration (min)',
        yLabel: 'Bedtime latency (min)',
        directionLag: 'Same day',
        extract: (c) =>
          c.napCount > 0 && c.onsetLatencyMin !== null
            ? { x: c.totalNapMin, y: c.onsetLatencyMin }
            : null,
        unitScale: 30,
        effectUnit: 'min latency per +30m nap',
        minMeaningfulScaledEffect: 8,
        seed: seedBase + 5,
      },
      {
        id: 'opp24h_to_waso',
        label: '24h sleep opportunity vs. overnight WASO',
        xLabel: '24h time in bed + nap (min)',
        yLabel: 'Overnight WASO (min)',
        directionLag: 'Same 24h',
        extract: (c) =>
          c.isCompleteNight && c.total24hOpportunityMin !== null && c.wasoMin !== null
            ? { x: c.total24hOpportunityMin, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min WASO per +30m 24h opportunity',
        minMeaningfulScaledEffect: 12,
        seed: seedBase + 6,
      },
      {
        id: 'am_wake_to_waso',
        label: 'Morning wake clock vs. subsequent night WASO',
        xLabel: 'Morning wake clock (min from 00:00)',
        yLabel: 'Overnight WASO (min)',
        directionLag: 'Morning to night',
        extract: (c) =>
          c.isCompleteNight && c.morningWakeClockMin !== null && c.wasoMin !== null
            ? { x: c.morningWakeClockMin, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min WASO per +30m later morning wake',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 7,
      },
      {
        id: 'night_sleep_to_next_am_mood',
        label: 'Night sleep duration vs. next-morning child mood',
        xLabel: 'Night sleep (min)',
        yLabel: 'Next-morning mood (1-5)',
        directionLag: 'Next morning',
        extract: (c) =>
          c.isCompleteNight && c.nightSleepMin !== null && c.nextMorningMood !== undefined
            ? { x: c.nightSleepMin, y: c.nextMorningMood }
            : null,
        unitScale: 60,
        effectUnit: 'mood pts per +1h night sleep',
        minMeaningfulScaledEffect: 0.25,
        seed: seedBase + 8,
      },
      {
        id: 'nap_dur_to_waso',
        label: 'Daytime nap length vs. night awake time',
        xLabel: 'Nap length (min)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.napCount > 0 && c.wasoMin !== null
            ? { x: c.totalNapMin, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min awake per +30m nap',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 21,
      },
      {
        id: 'nap_end_to_waso',
        label: 'Nap wake-up time vs. night awake time',
        xLabel: 'Last nap end clock (min from 00:00)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.lastNapEndClockMin !== null && c.wasoMin !== null
            ? { x: c.lastNapEndClockMin, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min awake per +30m later nap wake',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 22,
      },
      {
        id: 'day_awake_to_waso',
        label: 'Total day awake hours vs. night awake time',
        xLabel: 'Total daytime awake (min)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.totalDayAwakeMin !== null && c.wasoMin !== null
            ? { x: c.totalDayAwakeMin, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min awake per +30m awake in day',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 23,
      },
      {
        id: 'day_awake_to_latency',
        label: 'Total day awake hours vs. time to fall asleep',
        xLabel: 'Total daytime awake (min)',
        yLabel: 'Time to fall asleep (min)',
        directionLag: 'Same evening',
        extract: (c) =>
          c.totalDayAwakeMin !== null && c.onsetLatencyMin !== null
            ? { x: c.totalDayAwakeMin, y: c.onsetLatencyMin }
            : null,
        unitScale: 30,
        effectUnit: 'min settling per +30m awake in day',
        minMeaningfulScaledEffect: 8,
        seed: seedBase + 24,
      },
      {
        id: 'ww2_room_to_carry',
        label: 'Room-entry timing vs. total carrying time',
        xLabel: 'Nap end to went-to-room (min)',
        yLabel: 'Total carrying time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.ww2ToRoomMin !== null && c.totalCarryMin !== null
            ? { x: c.ww2ToRoomMin, y: c.totalCarryMin }
            : null,
        unitScale: 30,
        effectUnit: 'min carried per +30m later room entry',
        minMeaningfulScaledEffect: 8,
        seed: seedBase + 25,
      },
      {
        id: 'ww2_room_to_waso',
        label: 'Room-entry timing vs. night awake time',
        xLabel: 'Nap end to went-to-room (min)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.ww2ToRoomMin !== null && c.wasoMin !== null
            ? { x: c.ww2ToRoomMin, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min awake per +30m later room entry',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 26,
      },
      {
        id: 'bedtime_clock_to_waso',
        label: 'Asleep clock time vs. night awake time',
        xLabel: 'Fell asleep time (min from noon)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.firstAsleepMinFromNoon !== null && c.wasoMin !== null
            ? { x: c.firstAsleepMinFromNoon, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min awake per +30m later sleep',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 27,
      },
      {
        id: 'bedtime_clock_to_stretch',
        label: 'Asleep clock time vs. first uninterrupted stretch',
        xLabel: 'Fell asleep time (min from noon)',
        yLabel: 'First sleep stretch (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.firstAsleepMinFromNoon !== null && c.firstStretchMin !== null
            ? { x: c.firstAsleepMinFromNoon, y: c.firstStretchMin }
            : null,
        unitScale: 30,
        effectUnit: 'min stretch per +30m later sleep',
        minMeaningfulScaledEffect: 15,
        seed: seedBase + 28,
      },
      {
        id: 'nap_dur_to_stretch',
        label: 'Daytime nap length vs. longest uninterrupted stretch',
        xLabel: 'Nap length (min)',
        yLabel: 'Longest stretch (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.napCount > 0 && c.longestStretchMin !== null
            ? { x: c.totalNapMin, y: c.longestStretchMin }
            : null,
        unitScale: 30,
        effectUnit: 'min stretch per +30m nap',
        minMeaningfulScaledEffect: 15,
        seed: seedBase + 29,
      },
      {
        id: 'latency_to_waso',
        label: 'Bedtime settling time vs. night awake time',
        xLabel: 'Bedtime settling (min)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.onsetLatencyMin !== null && c.wasoMin !== null
            ? { x: c.onsetLatencyMin, y: c.wasoMin }
            : null,
        unitScale: 15,
        effectUnit: 'min awake per +15m longer bedtime',
        minMeaningfulScaledEffect: 8,
        seed: seedBase + 30,
      },
      // --- Additional high-signal waking & timing drivers ---
      {
        id: 'day_awake_sleep_to_waso',
        label: 'Daytime awake until sleep vs. night awake time',
        xLabel: 'Total daytime awake until sleep (min)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.totalDayAwakeToSleepMin !== null && c.wasoMin !== null
            ? { x: c.totalDayAwakeToSleepMin, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min awake per +30m day awake',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 31,
      },
      {
        id: 'ww1_to_waso',
        label: 'Morning wake window vs. night awake time',
        xLabel: 'Morning wake to nap (min)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.ww1Min !== null && c.wasoMin !== null
            ? { x: c.ww1Min, y: c.wasoMin }
            : null,
        unitScale: 30,
        effectUnit: 'min awake per +30m morning wake window',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 32,
      },
      {
        id: 'ww2_room_to_bed_carry',
        label: 'Room-entry timing vs. bedtime carrying',
        xLabel: 'Nap end to went-to-room (min)',
        yLabel: 'Bedtime carrying (min)',
        directionLag: 'Same evening',
        extract: (c) =>
          c.ww2ToRoomMin !== null && c.onsetLatencyMin !== null
            ? { x: c.ww2ToRoomMin, y: c.bedtimeCarryMin }
            : null,
        unitScale: 30,
        effectUnit: 'min bedtime carry per +30m later room entry',
        minMeaningfulScaledEffect: 5,
        seed: seedBase + 33,
      },
      {
        id: 'day_awake_to_longest_stretch',
        label: 'Total day awake hours vs. longest stretch',
        xLabel: 'Total daytime awake (min)',
        yLabel: 'Longest sleep stretch (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.totalDayAwakeMin !== null && c.longestStretchMin !== null
            ? { x: c.totalDayAwakeMin, y: c.longestStretchMin }
            : null,
        unitScale: 30,
        effectUnit: 'min stretch per +30m day awake',
        minMeaningfulScaledEffect: 15,
        seed: seedBase + 34,
      },
      {
        id: 'am_wake_to_latency',
        label: 'Morning wake time vs. bedtime settling',
        xLabel: 'Morning wake clock (min from 00:00)',
        yLabel: 'Time to fall asleep (min)',
        directionLag: 'Same day',
        extract: (c) =>
          c.morningWakeClockMin !== null && c.onsetLatencyMin !== null
            ? { x: c.morningWakeClockMin, y: c.onsetLatencyMin }
            : null,
        unitScale: 30,
        effectUnit: 'min settling per +30m later morning wake',
        minMeaningfulScaledEffect: 8,
        seed: seedBase + 35,
      },
      {
        id: 'am_wake_to_24h_sleep',
        label: 'Morning wake time vs. 24h total sleep',
        xLabel: 'Morning wake clock (min from 00:00)',
        yLabel: '24h sleep total (min)',
        directionLag: 'Same 24h',
        extract: (c) =>
          c.isCompleteNight && c.morningWakeClockMin !== null && c.total24hSleepMin !== null
            ? { x: c.morningWakeClockMin, y: c.total24hSleepMin }
            : null,
        unitScale: 30,
        effectUnit: 'min 24h sleep per +30m later morning wake',
        minMeaningfulScaledEffect: 12,
        seed: seedBase + 36,
      },
      {
        id: 'ww1_to_score',
        label: 'Morning wake window vs. Night Score',
        xLabel: 'Morning wake to nap (min)',
        yLabel: 'Night Score (0-100)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.ww1Min !== null && c.nightScore !== null
            ? { x: c.ww1Min, y: c.nightScore }
            : null,
        unitScale: 30,
        effectUnit: 'score pts per +30m morning wake window',
        minMeaningfulScaledEffect: 5,
        seed: seedBase + 37,
      },
      {
        id: 'ww_ratio_to_first_stretch',
        label: 'WW2 / WW1 ratio vs. first uninterrupted stretch',
        xLabel: 'Post-nap / morning wake ratio',
        yLabel: 'First sleep stretch (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.wwRatio !== null && c.wwRatio !== undefined && c.firstStretchMin !== null
            ? { x: c.wwRatio, y: c.firstStretchMin }
            : null,
        unitScale: 0.2,
        effectUnit: 'min first stretch per +0.2 ratio',
        minMeaningfulScaledEffect: 20,
        seed: seedBase + 38,
      },
      {
        id: 'dinner_ordinal_to_waso',
        label: 'Dinner intake (little→normal→well) vs. night awake time',
        xLabel: 'Dinner intake (0=little, 1=normal, 2=well)',
        yLabel: 'Night awake time (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.dinnerIntake !== undefined && c.wasoMin !== null
            ? {
                x: c.dinnerIntake === 'well' ? 2 : c.dinnerIntake === 'normal' ? 1 : 0,
                y: c.wasoMin,
              }
            : null,
        unitScale: 1,
        effectUnit: 'min awake per +1 dinner level',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 39,
      },
      {
        id: 'dinner_ordinal_to_first_stretch',
        label: 'Dinner intake (little→normal→well) vs. first stretch',
        xLabel: 'Dinner intake (0=little, 1=normal, 2=well)',
        yLabel: 'First sleep stretch (min)',
        directionLag: 'Same night',
        extract: (c) =>
          c.isCompleteNight && c.dinnerIntake !== undefined && c.firstStretchMin !== null
            ? {
                x: c.dinnerIntake === 'well' ? 2 : c.dinnerIntake === 'normal' ? 1 : 0,
                y: c.firstStretchMin,
              }
            : null,
        unitScale: 1,
        effectUnit: 'min first stretch per +1 dinner level',
        minMeaningfulScaledEffect: 20,
        seed: seedBase + 40,
      },
      {
        id: 'prior2d_sleep_to_bed_carry',
        label: 'Prior 2-day avg 24h sleep vs. bedtime walking',
        xLabel: 'Prior 2-day avg 24h sleep (min)',
        yLabel: 'Bedtime walking (min)',
        directionLag: '2-day carryover',
        extract: (c) =>
          c.prior2DayAvg24hSleepMin !== null &&
          c.prior2DayAvg24hSleepMin !== undefined &&
          c.firstAsleepTs !== null
            ? { x: c.prior2DayAvg24hSleepMin, y: c.bedtimeCarryMin }
            : null,
        unitScale: 30,
        effectUnit: 'min bedtime walk per +30m prior 2d sleep',
        minMeaningfulScaledEffect: 4,
        seed: seedBase + 41,
      },
      {
        id: 'prebed_24h_to_night_sleep',
        label: 'Pre-bed 24h sleep load vs. night sleep',
        xLabel: 'Prev night + today nap (min)',
        yLabel: 'Completed night sleep (min)',
        directionLag: 'Same 24h',
        extract: (c) =>
          c.isCompleteNight &&
          c.preBed24hSleepMin !== null &&
          c.preBed24hSleepMin !== undefined &&
          c.nightSleepMin !== null
            ? { x: c.preBed24hSleepMin, y: c.nightSleepMin }
            : null,
        unitScale: 30,
        effectUnit: 'min night sleep per +30m prior sleep load',
        minMeaningfulScaledEffect: 10,
        seed: seedBase + 42,
      },
    ]

    for (const spec of specs) {
      const extracted = cycles
        .map(spec.extract)
        .filter((v): v is { x: number; y: number } => v !== null)
      const res = runBivariateTest({
        ...spec,
        stream: 'child_sleep',
        pairs: extracted,
      })
      if (res) bivariateTests.push(res)
    }
  }

  // Data-derived calm-night daytime awake threshold (used for charts & tonight guardrails)
  let wakingDriverThresholdMin: number | null = null
  const dayAwakeWasoPairs = completed
    .filter((c) => c.totalDayAwakeMin !== null && c.wasoMin !== null)
    .map((c) => ({ x: c.totalDayAwakeMin!, y: c.wasoMin! }))
  const dayAwakeSleepTest = bivariateTests.find((t) => t.id === 'day_awake_sleep_to_waso')
  const dayAwakeRoomTest = bivariateTests.find((t) => t.id === 'day_awake_to_waso')
  const hasDayAwakeSignal =
    dayAwakeWasoPairs.length >= 5 &&
    ((dayAwakeSleepTest !== undefined && dayAwakeSleepTest.rho <= -0.35) ||
      (dayAwakeRoomTest !== undefined && dayAwakeRoomTest.rho <= -0.35) ||
      spearman(
        dayAwakeWasoPairs.map((p) => p.x),
        dayAwakeWasoPairs.map((p) => p.y),
      ) <= -0.35)

  if (hasDayAwakeSignal) {
    const xs = dayAwakeWasoPairs.map((p) => p.x)
    const q25 = quantile(xs, 0.25)
    const q75 = quantile(xs, 0.75)
    if (q25 !== null && q75 !== null) {
      const startCand = Math.floor(q25 / 15) * 15
      const endCand = Math.ceil(q75 / 15) * 15
      const minSide = dayAwakeWasoPairs.length >= 10 ? 3 : 2
      let bestCand: number | null = null
      let bestDiff = 10
      for (let cand = startCand; cand <= endCand; cand += 15) {
        const below = dayAwakeWasoPairs.filter((p) => p.x < cand).map((p) => p.y)
        const above = dayAwakeWasoPairs.filter((p) => p.x >= cand).map((p) => p.y)
        if (below.length < minSide || above.length < minSide) continue
        const diff = (mean(below) ?? 0) - (mean(above) ?? 0)
        if (diff >= bestDiff - 1) {
          if (diff > bestDiff + 1 || bestCand === null || cand > bestCand) {
            bestDiff = diff
            bestCand = cand
          }
        }
      }
      wakingDriverThresholdMin = bestCand
    }
  }

  // Detect collinearity between activeDay and daySetting ('daycare')
  let activeDayCollinearWithDaycare = false
  let daycareCollinearWithActiveDay = false
  const settingActivePairs = cycles.filter(
    (c) => c.daySetting !== undefined && c.activeDay !== undefined,
  )
  if (settingActivePairs.length >= 5) {
    const dcVec = settingActivePairs.map((c) => (c.daySetting === 'daycare' ? 1 : 0))
    const actVec = settingActivePairs.map((c) => (c.activeDay ? 1 : 0))
    if (new Set(dcVec).size >= 2 && new Set(actVec).size >= 2) {
      const phi = pearson(dcVec, actVec)
      if (Math.abs(phi) >= 0.85) {
        const dcCov = cycles.filter((c) => c.daySetting !== undefined).length
        const actCov = cycles.filter((c) => c.activeDay !== undefined).length
        if (dcCov >= actCov) activeDayCollinearWithDaycare = true
        else daycareCollinearWithActiveDay = true
      }
    }
  }

  if (completed.length >= 5) {
    interface OutcomeDef {
      id: SleepFactorComparison['outcomeId']
      label: string
      unit: string
      lowerIsBetter: boolean
      getVal: (c: CanonicalSleepCycle) => number | null
    }
    const OUTCOMES: Record<SleepFactorComparison['outcomeId'], OutcomeDef> = {
      latency: {
        id: 'latency',
        label: 'settling',
        unit: 'm',
        lowerIsBetter: true,
        getVal: (c) => c.onsetLatencyMin,
      },
      waso: {
        id: 'waso',
        label: 'night awake',
        unit: 'm',
        lowerIsBetter: true,
        getVal: (c) => (c.isCompleteNight ? c.wasoMin : null),
      },
      carry: {
        id: 'carry',
        label: 'carrying',
        unit: 'm',
        lowerIsBetter: true,
        getVal: (c) => (c.isCompleteNight ? c.totalCarryMin : null),
      },
      night_sleep: {
        id: 'night_sleep',
        label: 'night sleep',
        unit: 'm',
        lowerIsBetter: false,
        getVal: (c) => (c.isCompleteNight ? c.nightSleepMin : null),
      },
      stretch: {
        id: 'stretch',
        label: 'first stretch',
        unit: 'm',
        lowerIsBetter: false,
        getVal: (c) => (c.isCompleteNight ? c.firstStretchMin : null),
      },
    }

    const medianNap = sleepBudget.napSummary.median
    const dayAwakeSplitTarget = wakingDriverThresholdMin ?? sleepBudget.totalDayAwakeSummary.median
    const roomThresh = earlyVsLateRoomSplit?.thresholdMin ?? ww2ToRoomSummary.median
    const dcLongerNap =
      settingComparison !== null &&
      (settingComparison.daycare.medianNapMin ?? 0) > (settingComparison.home.medianNapMin ?? 0)

    interface GroupSpec {
      variableKey: string
      label: string
      category: SleepFactorComparison['category']
      controllable: boolean
      groupALabel: string
      groupBLabel: string
      isGroupA: (c: CanonicalSleepCycle) => boolean | null
      outcomes: SleepFactorComparison['outcomeId'][]
      actionForA: string
      actionForB: string
      seedOffset: number
    }

    const groupSpecs: GroupSpec[] = [
      ...(roomThresh !== null
        ? [
            {
              variableKey: 'ww2_room_timing',
              label: 'Post-nap bedtime window',
              category: 'timing' as const,
              controllable: true,
              groupALabel: `>${fmtDur(roomThresh)} after nap`,
              groupBLabel: `≤${fmtDur(roomThresh)} after nap`,
              isGroupA: (c: CanonicalSleepCycle) =>
                c.ww2ToRoomMin !== null ? c.ww2ToRoomMin > roomThresh : null,
              outcomes: ['latency', 'carry', 'waso'] as SleepFactorComparison['outcomeId'][],
              actionForA:
                optimalRoomEntryMin !== null && optimalRoomEntryMax !== null
                  ? `Wait until ${fmtDur(optimalRoomEntryMin)}–${fmtDur(optimalRoomEntryMax)} after nap`
                  : `Start bedtime after ${fmtDur(roomThresh)} post-nap`,
              actionForB: `Start bedtime before ${fmtDur(roomThresh)} post-nap`,
              seedOffset: 101,
            },
          ]
        : []),
      ...(medianNap !== null
        ? [
            {
              variableKey: 'nap_length',
              label: 'Daytime nap length',
              category: 'nap' as const,
              controllable: true,
              groupALabel: `Nap ≤${fmtDur(medianNap)}`,
              groupBLabel: `Nap >${fmtDur(medianNap)}`,
              isGroupA: (c: CanonicalSleepCycle) =>
                c.napCount > 0 ? c.totalNapMin <= medianNap : null,
              outcomes: ['waso', 'night_sleep', 'stretch'] as SleepFactorComparison['outcomeId'][],
              actionForA: `Cap afternoon nap at ~${fmtDur(medianNap)}`,
              actionForB: `Protect a longer nap (>${fmtDur(medianNap)})`,
              seedOffset: 111,
            },
          ]
        : []),
      ...(dayAwakeSplitTarget !== null
        ? [
            {
              variableKey: 'day_awake_total',
              label: 'Total daytime awake hours',
              category: 'timing' as const,
              controllable: true,
              groupALabel: `≥${fmtDur(dayAwakeSplitTarget)} awake`,
              groupBLabel: `<${fmtDur(dayAwakeSplitTarget)} awake`,
              isGroupA: (c: CanonicalSleepCycle) =>
                c.totalDayAwakeMin !== null ? c.totalDayAwakeMin >= dayAwakeSplitTarget : null,
              outcomes: ['waso', 'latency'] as SleepFactorComparison['outcomeId'][],
              actionForA: `Build at least ${fmtDur(dayAwakeSplitTarget)} total awake time before bed`,
              actionForB: `Keep total day awake under ${fmtDur(dayAwakeSplitTarget)}`,
              seedOffset: 121,
            },
          ]
        : []),
      {
        variableKey: 'daycare',
        label: 'Daycare vs. Home',
        category: 'context',
        controllable: false,
        groupALabel: 'Daycare',
        groupBLabel: 'Home',
        isGroupA: (c) => (c.daySetting === undefined ? null : c.daySetting === 'daycare'),
        outcomes: ['waso', 'latency', 'carry', 'night_sleep'],
        actionForA: settingComparison?.napExplainsNightGap && !dcLongerNap
          ? 'Longer home naps shift sleep from night into the afternoon'
          : 'Daycare days run smoother — use that schedule on weekends',
        actionForB: settingComparison?.napExplainsNightGap && dcLongerNap
          ? 'Longer daycare naps trade 1-for-1 into shorter nights (same 24h total)'
          : 'Home days run calmer — watch post-nap timing after daycare',
        seedOffset: 131,
      },
      {
        variableKey: 'active_day',
        label: 'Active / outdoors day',
        category: 'routine',
        controllable: true,
        groupALabel: 'Active day',
        groupBLabel: 'Quiet day',
        isGroupA: (c) => (c.activeDay === undefined ? null : c.activeDay),
        outcomes: ['waso', 'latency', 'night_sleep'],
        actionForA: 'Prioritize outdoor/active play during the day',
        actionForB: 'Keep late afternoon calmer on busy days',
        seedOffset: 141,
      },
      {
        variableKey: 'dinner_well',
        label: 'Full dinner',
        category: 'routine',
        controllable: true,
        groupALabel: 'Ate well',
        groupBLabel: 'Light/normal dinner',
        isGroupA: (c) =>
          c.dinnerIntake === undefined ? null : c.dinnerIntake === 'well',
        outcomes: ['waso', 'night_sleep', 'stretch'],
        actionForA: 'Aim for a fuller dinner before bedtime',
        actionForB: 'Heavy dinners didn’t beat normal dinners',
        seedOffset: 151,
      },
      {
        variableKey: 'dinner_little',
        label: 'Light dinner',
        category: 'routine',
        controllable: true,
        groupALabel: 'Ate little',
        groupBLabel: 'Normal/well dinner',
        isGroupA: (c) =>
          c.dinnerIntake === undefined ? null : c.dinnerIntake === 'little',
        outcomes: ['waso', 'night_sleep', 'stretch'],
        actionForA: 'Lighter dinner linked to calmer nights',
        actionForB: 'Offer a bedtime snack when dinner is light',
        seedOffset: 161,
      },
      {
        variableKey: 'bath_afternoon',
        label: 'Afternoon bath',
        category: 'routine',
        controllable: true,
        groupALabel: 'Afternoon bath',
        groupBLabel: 'No PM bath',
        isGroupA: (c) =>
          c.bathTime === undefined ? null : c.bathTime === 'afternoon',
        outcomes: ['latency', 'waso'],
        actionForA: 'Keep an afternoon bath in the wind-down routine',
        actionForB: 'Skip afternoon bath — it isn’t helping sleep yet',
        seedOffset: 171,
      },
      {
        variableKey: 'sick',
        label: 'Sick vs. Healthy',
        category: 'context',
        controllable: false,
        groupALabel: 'Sick',
        groupBLabel: 'Healthy',
        isGroupA: (c) => (c.isSick === undefined ? null : c.isSick),
        outcomes: ['waso', 'latency', 'carry'],
        actionForA: 'Sick days surprisingly slept okay',
        actionForB: 'Expect rougher nights when sick — don’t change schedule for it',
        seedOffset: 181,
      },
      {
        variableKey: 'weekend',
        label: 'Weekend vs. Weekday',
        category: 'context',
        controllable: false,
        groupALabel: 'Weekend',
        groupBLabel: 'Weekday',
        isGroupA: (c) => c.isWeekend,
        outcomes: ['waso', 'latency'],
        actionForA: 'Weekends sleep better — copy weekend nap/bed timing on weekdays',
        actionForB: 'Weekdays run smoother — keep the weekday rhythm on weekends',
        seedOffset: 191,
      },
      {
        variableKey: 'bedtime_solo',
        label: 'Solo vs. Walked at bedtime',
        category: 'method',
        controllable: true,
        groupALabel: 'Fell asleep solo',
        groupBLabel: 'Walked to sleep',
        isGroupA: (c) =>
          c.firstAsleepCarried === null ? null : !c.firstAsleepCarried,
        outcomes: ['waso', 'stretch'],
        actionForA: 'Solo bedtime onset leads to calmer overnight sleep',
        actionForB: 'Walking at bedtime didn’t worsen overnight wakings',
        seedOffset: 201,
      },
      {
        variableKey: 'bedtime_mood',
        label: 'Happy vs. Fussy at bedtime',
        category: 'context',
        controllable: false,
        groupALabel: 'Happy bed (4–5)',
        groupBLabel: 'Tired/fussy (1–3)',
        isGroupA: (c) =>
          c.bedtimeMood === undefined ? null : c.bedtimeMood >= 4,
        outcomes: ['latency', 'waso'],
        actionForA: 'Calm/happy bedtime mood pairs with faster sleep',
        actionForB: 'Fussy bedtime mood still settled faster (higher sleep pressure)',
        seedOffset: 211,
      },
      {
        variableKey: 'screen_before_bed',
        label: 'Screens before bed',
        category: 'routine',
        controllable: true,
        groupALabel: 'No late screen',
        groupBLabel: 'Late screen (<1h)',
        isGroupA: (c) =>
          c.screenBeforeBed === undefined ? null : c.screenBeforeBed !== 'late',
        outcomes: ['latency', 'waso'],
        actionForA: 'Keep screens off in the final hour before bed',
        actionForB: 'Late screens haven’t hurt settling yet',
        seedOffset: 221,
      },
      {
        variableKey: 'bedtime_snack',
        label: 'Bedtime snack / milk',
        category: 'routine',
        controllable: true,
        groupALabel: 'Bedtime snack',
        groupBLabel: 'No snack',
        isGroupA: (c) =>
          c.bedtimeSnack === undefined ? null : c.bedtimeSnack,
        outcomes: ['waso', 'stretch'],
        actionForA: 'Offer a small milk/protein snack before bed',
        actionForB: 'Skipping bedtime snack kept nights calm',
        seedOffset: 231,
      },
      {
        variableKey: 'nap_location_motion',
        label: 'Crib vs. motion nap',
        category: 'nap',
        controllable: true,
        groupALabel: 'Crib / daycare nap',
        groupBLabel: 'Car / stroller nap',
        isGroupA: (c) =>
          c.napLocation === undefined ? null : c.napLocation === 'crib' || c.napLocation === 'daycare',
        outcomes: ['waso', 'night_sleep'],
        actionForA: 'Stationary crib/daycare naps link to steadier nights',
        actionForB: 'Motion naps didn’t disrupt overnight sleep',
        seedOffset: 241,
      },
      {
        variableKey: 'wind_down_calm',
        label: 'Calm wind-down (books / massage)',
        category: 'routine',
        controllable: true,
        groupALabel: 'Calm / massage',
        groupBLabel: 'Active / rushed',
        isGroupA: (c) =>
          c.windDownStyle === undefined
            ? null
            : c.windDownStyle === 'calm_books' || c.windDownStyle === 'massage',
        outcomes: ['latency', 'waso'],
        actionForA: 'End the evening with books or a short massage',
        actionForB: 'Wind-down style hasn’t strongly shifted sleep yet',
        seedOffset: 251,
      },
    ]

    const ww2LatTest = bivariateTests.find((t) => t.id === 'ww2_room_to_latency')

    for (const gSpec of groupSpecs) {
      let bestComparison: SleepFactorComparison | null = null

      for (let oIdx = 0; oIdx < gSpec.outcomes.length; oIdx++) {
        const outcome = OUTCOMES[gSpec.outcomes[oIdx]]
        const valsA: number[] = []
        const valsB: number[] = []
        const resA: number[] = []
        const resB: number[] = []

        for (const c of cycles) {
          const flag = gSpec.isGroupA(c)
          if (flag === null) continue
          const y = outcome.getVal(c)
          if (y === null) continue
          if (flag) valsA.push(y)
          else valsB.push(y)

          if (
            outcome.id === 'latency' &&
            gSpec.variableKey !== 'ww2_room_timing' &&
            ww2LatTest &&
            ww2LatTest.rho <= -0.5 &&
            ww2LatTest.pValue < 0.05 &&
            c.ww2ToRoomMin !== null
          ) {
            const residual =
              y - (ww2LatTest.theilSenIntercept + ww2LatTest.theilSenSlope * c.ww2ToRoomMin)
            if (flag) resA.push(residual)
            else resB.push(residual)
          }
        }
        if (valsA.length < 2 || valsB.length < 2) continue
        // Skip zero-variance outcome
        if (new Set([...valsA, ...valsB]).size < 2) continue

        const meanA = mean(valsA)!
        const meanB = mean(valsB)!
        const medA = median(valsA)!
        const medB = median(valsB)!
        const diffMean = meanA - meanB
        const perm = permutationGroupDiffP(valsA, valsB, {
          seed: seedBase + gSpec.seedOffset + oIdx * 2,
        })
        const ci = bootstrapGroupDiffCI(valsA, valsB, {
          seed: seedBase + gSpec.seedOffset + oIdx * 2 + 1,
        })

        let isTimingConfounded = false
        if (
          outcome.id === 'latency' &&
          gSpec.variableKey !== 'ww2_room_timing' &&
          ww2LatTest &&
          ww2LatTest.rho <= -0.5 &&
          ww2LatTest.pValue < 0.05
        ) {
          if (resA.length < 2 || resB.length < 2) {
            isTimingConfounded = true
          } else {
            const resDiff = (mean(resA) ?? 0) - (mean(resB) ?? 0)
            const resPerm = permutationGroupDiffP(resA, resB, {
              seed: seedBase + gSpec.seedOffset + oIdx * 2 + 50,
            })
            if (
              Math.abs(resDiff) < 10 ||
              Math.sign(resDiff) !== Math.sign(diffMean) ||
              resPerm.pValue >= 0.15
            ) {
              isTimingConfounded = true
            }
          }
        }

        const isCollinearConfounded =
          (gSpec.variableKey === 'active_day' && activeDayCollinearWithDaycare) ||
          (gSpec.variableKey === 'daycare' && daycareCollinearWithActiveDay)

        const aIsBetter = outcome.lowerIsBetter ? meanA < meanB : meanA > meanB
        const minutesSaved = Math.round(Math.abs(diffMean))
        const candidate: SleepFactorComparison = {
          id: `cmp_${gSpec.variableKey}_${outcome.id}`,
          variableKey: gSpec.variableKey,
          label: gSpec.label,
          category: gSpec.category,
          controllable: gSpec.controllable,
          outcomeId: outcome.id,
          outcomeLabel: outcome.label,
          outcomeUnit: outcome.unit,
          lowerIsBetter: outcome.lowerIsBetter,
          groupALabel: gSpec.groupALabel,
          groupBLabel: gSpec.groupBLabel,
          groupACount: valsA.length,
          groupBCount: valsB.length,
          groupAMean: Math.round(meanA * 10) / 10,
          groupBMean: Math.round(meanB * 10) / 10,
          groupAMedian: Math.round(medA),
          groupBMedian: Math.round(medB),
          diffMean: Math.round(diffMean * 10) / 10,
          ciLow: Math.round(ci.low * 10) / 10,
          ciHigh: Math.round(ci.high * 10) / 10,
          pValue: perm.pValue,
          pMethod: perm.pMethod,
          betterGroupLabel: aIsBetter ? gSpec.groupALabel : gSpec.groupBLabel,
          worseGroupLabel: aIsBetter ? gSpec.groupBLabel : gSpec.groupALabel,
          minutesSaved,
          actionHint: aIsBetter ? gSpec.actionForA : gSpec.actionForB,
          isTimingConfounded,
          isCollinearConfounded,
        }

        if (
          !bestComparison ||
          candidate.pValue < bestComparison.pValue - 0.005 ||
          (Math.abs(candidate.pValue - bestComparison.pValue) <= 0.005 &&
            candidate.minutesSaved > bestComparison.minutesSaved)
        ) {
          bestComparison = candidate
        }
      }

      if (bestComparison) {
        factorComparisons.push(bestComparison)
      }
    }

    factorComparisons.sort((a, b) => {
      if (Math.abs(a.pValue - b.pValue) > 0.005) return a.pValue - b.pValue
      return b.minutesSaved - a.minutesSaved
    })
  }

  // Tonight's Concrete Plan (adapts to today's nap / wake / sleep state)
  let tonightPlan: TonightSleepPlan | null = null
  const latestWithEvents =
    [...cycles]
      .reverse()
      .find(
        (c) =>
          c.events.length > 0 ||
          c.naps.length > 0 ||
          c.morningWakeTs !== null ||
          c.firstAsleepTs !== null,
      ) ?? null

  const total24hMed = sleepBudget.total24hSleepSummary.median
  const nightMed = sleepBudget.nightSleepSummary.median
  const nightMinObs = sleepBudget.nightSleepSummary.min
  const nightMaxObs = sleepBudget.nightSleepSummary.max
  const napNightTest = bivariateTests.find((t) => t.id === 'nap_dur_to_night_sleep')
  const napNightStrongNeg =
    napNightTest !== undefined && napNightTest.rho <= -0.35 && total24hMed !== null

  const estimateNightMinForNap = (napMin: number | null): number | null => {
    if (napMin !== null && napNightStrongNeg && total24hMed !== null) {
      const rawEst = Math.round(total24hMed - napMin)
      const lo = nightMinObs !== null ? nightMinObs - 30 : 360
      const hi = nightMaxObs !== null ? nightMaxObs + 30 : 780
      return Math.max(lo, Math.min(hi, rawEst))
    }
    return nightMed !== null ? Math.round(nightMed) : null
  }

  if (cycles.length > 0) {
    const lastEvTs =
      latestWithEvents && latestWithEvents.events.length > 0
        ? latestWithEvents.events[latestWithEvents.events.length - 1].timestamp
        : latestWithEvents?.firstAsleepTs ??
          latestWithEvents?.lastNapEndTs ??
          latestWithEvents?.morningWakeTs ??
          null
    const isFreshIncomplete =
      latestWithEvents !== null &&
      !latestWithEvents.isCompleteNight &&
      (options?.nowMs === undefined ||
        lastEvTs === null ||
        (options.nowMs - lastEvTs) / 3_600_000 <= 20)

    if (isFreshIncomplete && latestWithEvents && latestWithEvents.firstAsleepTs !== null) {
      // Subcase A: Already fell asleep tonight
      const asleepTs = latestWithEvents.firstAsleepTs
      const todayNapMin = latestWithEvents.napCount > 0 ? latestWithEvents.totalNapMin : null
      const estNight = estimateNightMinForNap(todayNapMin)
      const awakeMin = latestWithEvents.totalDayAwakeMin
      let statusTone: TonightSleepPlan['statusTone'] = 'neutral'
      let statusNote: string | null = null
      if (awakeMin !== null && wakingDriverThresholdMin !== null) {
        if (awakeMin >= wakingDriverThresholdMin) {
          statusTone = 'good'
          statusNote = `${fmtDur(awakeMin)} day awake — clears her ${fmtDur(wakingDriverThresholdMin)} calm-night mark.`
        } else {
          statusTone = 'caution'
          statusNote = `${fmtDur(awakeMin)} day awake (under ${fmtDur(wakingDriverThresholdMin)}) — higher chance of a night waking.`
        }
      }
      tonightPlan = {
        mode: 'already_asleep',
        dateKey: latestWithEvents.dateKey,
        headline: `Asleep ${fmtClockTs(asleepTs)}`,
        subline: `${
          latestWithEvents.onsetLatencyMin !== null
            ? `Settled in ${latestWithEvents.onsetLatencyMin}m`
            : 'Night sleep started'
        }${todayNapMin !== null ? ` · ${fmtDur(todayNapMin)} nap today` : ''}`,
        targetRoomStartTs: null,
        targetRoomEndTs: null,
        expectedAsleepTs: asleepTs,
        expectedNightSleepMin: estNight,
        expectedMorningWakeStartTs:
          estNight !== null ? asleepTs + (estNight - 15) * 60_000 : null,
        expectedMorningWakeEndTs:
          estNight !== null ? asleepTs + (estNight + 15) * 60_000 : null,
        todayNapMin,
        todayMorningWakeTs: latestWithEvents.morningWakeTs,
        projectedDayAwakeMin: awakeMin,
        calmDayAwakeThresholdMin: wakingDriverThresholdMin,
        statusTone,
        statusNote,
        contextBadge:
          todayNapMin !== null
            ? `${fmtDur(todayNapMin)}${latestWithEvents.daySetting ? ` ${latestWithEvents.daySetting}` : ''} nap`
            : latestWithEvents.daySetting === 'daycare'
              ? 'Daycare day'
              : latestWithEvents.daySetting === 'home'
                ? 'Home day'
                : null,
      }
    } else if (
      isFreshIncomplete &&
      latestWithEvents &&
      latestWithEvents.lastNapEndTs !== null &&
      floorMedian !== null &&
      optimalRoomEntryMin !== null &&
      optimalRoomEntryMax !== null
    ) {
      // Subcase B: Nap ended today, planning bedtime tonight
      const napEndTs = latestWithEvents.lastNapEndTs
      const targetRoomStartTs = napEndTs + optimalRoomEntryMin * 60_000
      const targetRoomEndTs = napEndTs + optimalRoomEntryMax * 60_000
      const expectedAsleepTs = napEndTs + Math.round(floorMedian) * 60_000
      const todayNapMin = latestWithEvents.totalNapMin
      const estNight = estimateNightMinForNap(todayNapMin)
      const midRoomTs = Math.round((targetRoomStartTs + targetRoomEndTs) / 2)
      const projectedDayAwakeMin =
        latestWithEvents.morningWakeTs !== null
          ? diffMinutesTruncated(latestWithEvents.morningWakeTs, midRoomTs) - todayNapMin
          : null

      let statusTone: TonightSleepPlan['statusTone'] = 'good'
      let statusNote: string | null = null
      if (projectedDayAwakeMin !== null && wakingDriverThresholdMin !== null) {
        if (projectedDayAwakeMin < wakingDriverThresholdMin) {
          statusTone = 'caution'
          statusNote = `Day awake hits ${fmtDur(projectedDayAwakeMin)} at room time — push toward ${fmtClockTs(targetRoomEndTs)} to clear ${fmtDur(wakingDriverThresholdMin)}+.`
        } else if (estNight !== null && nightMed !== null && estNight <= nightMed - 20) {
          statusTone = 'good'
          statusNote = `${fmtDur(projectedDayAwakeMin)} day awake by room time (on track) · Long nap usually means ~${fmtDur(estNight)} night.`
        } else if (estNight !== null && nightMed !== null && estNight >= nightMed + 25) {
          statusTone = 'good'
          statusNote = `Short nap boosts sleep pressure — expect an earlier bedtime & longer night (~${fmtDur(estNight)}).`
        } else {
          statusTone = 'good'
          statusNote = `${fmtDur(projectedDayAwakeMin)} day awake by room time — clears her ${fmtDur(wakingDriverThresholdMin)} calm-night threshold.`
        }
      } else if (estNight !== null && nightMed !== null && estNight <= nightMed - 20) {
        statusTone = 'neutral'
        statusNote = `After a ${fmtDur(todayNapMin)} nap, expect ~${fmtDur(estNight)} night sleep.`
      } else {
        statusNote = `Usually falls asleep ~${fmtDur(floorMedian)} after her nap.`
      }

      tonightPlan = {
        mode: 'live_post_nap',
        dateKey: latestWithEvents.dateKey,
        headline: `Room ${fmtClockTs(targetRoomStartTs)}–${fmtClockTs(targetRoomEndTs)}`,
        subline: `Nap ended ${fmtClockTs(napEndTs)} · Expected asleep ~${fmtClockTs(expectedAsleepTs)}`,
        targetRoomStartTs,
        targetRoomEndTs,
        expectedAsleepTs,
        expectedNightSleepMin: estNight,
        expectedMorningWakeStartTs:
          estNight !== null ? expectedAsleepTs + (estNight - 15) * 60_000 : null,
        expectedMorningWakeEndTs:
          estNight !== null ? expectedAsleepTs + (estNight + 15) * 60_000 : null,
        todayNapMin,
        todayMorningWakeTs: latestWithEvents.morningWakeTs,
        projectedDayAwakeMin,
        calmDayAwakeThresholdMin: wakingDriverThresholdMin,
        statusTone,
        statusNote,
        contextBadge: `${fmtDur(todayNapMin)}${latestWithEvents.daySetting ? ` ${latestWithEvents.daySetting}` : ''} nap`,
      }
    } else if (
      isFreshIncomplete &&
      latestWithEvents &&
      latestWithEvents.morningWakeTs !== null
    ) {
      // Subcase C: Morning wake logged today, nap not finished yet
      const estNight = nightMed !== null ? Math.round(nightMed) : null
      const dayAwakeTarget = wakingDriverThresholdMin ?? sleepBudget.totalDayAwakeSummary.median
      const medRoomFromNoon = median(
        completed
          .map(
            (c) =>
              c.wentToRoomMinFromNoon ??
              (c.firstAsleepMinFromNoon !== null ? c.firstAsleepMinFromNoon - 15 : null),
          )
          .filter((v): v is number => v !== null),
      )
      const medRoomClockMin = medRoomFromNoon !== null ? 12 * 60 + medRoomFromNoon : null
      let openNapStartTs: number | null = null
      for (const ev of latestWithEvents.events) {
        if (ev.type === 'nap_start') openNapStartTs = ev.timestamp
        else if (ev.type === 'nap_end') openNapStartTs = null
      }

      let recommendedNapCapMin: number | null = null
      let recommendedNapWakeByTs: number | null = null
      let napCapGuidance: string | null = null

      if (
        dayAwakeTarget !== null &&
        medRoomClockMin !== null &&
        latestWithEvents.morningWakeClockMin !== null
      ) {
        const rawCap =
          medRoomClockMin - latestWithEvents.morningWakeClockMin - dayAwakeTarget
        const clampedCap = Math.max(45, Math.min(150, Math.round(rawCap / 5) * 5))
        recommendedNapCapMin = clampedCap
        if (openNapStartTs !== null) {
          recommendedNapWakeByTs = openNapStartTs + clampedCap * 60_000
          napCapGuidance = `Nap running — wake by ${fmtClockTs(recommendedNapWakeByTs)} (~${fmtDur(clampedCap)} cap) to hit ${fmtDur(dayAwakeTarget)}+ day awake`
        } else {
          napCapGuidance = `Aim for ≤${fmtDur(clampedCap)} nap today so she clears ${fmtDur(dayAwakeTarget)}+ awake before bed`
        }
      }

      const medWw1 = sleepBudget.ww1Summary.median
      const ww1FloorMin = medWw1 !== null ? Math.round(medWw1 / 5) * 5 : null
      tonightPlan = {
        mode: 'live_no_nap_yet',
        dateKey: latestWithEvents.dateKey,
        headline:
          optimalRoomEntryMin !== null && optimalRoomEntryMax !== null
            ? `Aim ${fmtDur(optimalRoomEntryMin)}–${fmtDur(optimalRoomEntryMax)} after nap`
            : wakingDriverThresholdMin !== null
              ? `Build ${fmtDur(wakingDriverThresholdMin)}+ day awake`
              : 'Tracking today’s sleep',
        subline: `Up at ${fmtClockTs(latestWithEvents.morningWakeTs)}${
          ww1FloorMin !== null && openNapStartTs === null
            ? ` · Nap ~${fmtClockTs(latestWithEvents.morningWakeTs + ww1FloorMin * 60_000)}+`
            : total24hMed !== null
              ? ` · 24h budget ~${fmtDur(total24hMed)}`
              : ''
        }`,
        targetRoomStartTs: null,
        targetRoomEndTs: null,
        expectedAsleepTs: null,
        expectedNightSleepMin: estNight,
        expectedMorningWakeStartTs: null,
        expectedMorningWakeEndTs: null,
        todayNapMin: null,
        todayMorningWakeTs: latestWithEvents.morningWakeTs,
        projectedDayAwakeMin: null,
        calmDayAwakeThresholdMin: wakingDriverThresholdMin,
        statusTone: 'neutral',
        statusNote:
          wakingDriverThresholdMin !== null
            ? `Target ${fmtDur(wakingDriverThresholdMin)}+ total day awake before bedtime for calm nights.`
            : null,
        contextBadge:
          latestWithEvents.daySetting === 'daycare'
            ? 'Daycare day'
            : latestWithEvents.daySetting === 'home'
              ? 'Home day'
              : null,
        napCapGuidance,
        recommendedNapCapMin,
        recommendedNapWakeByTs,
      }
    } else {
      // Subcase D: General rule of thumb (no live incomplete cycle)
      const estNight = nightMed !== null ? Math.round(nightMed) : null
      tonightPlan = {
        mode: 'general_guide',
        dateKey: latestWithEvents?.dateKey ?? cycles[cycles.length - 1].dateKey,
        headline:
          optimalRoomEntryMin !== null && optimalRoomEntryMax !== null
            ? `Aim ${fmtDur(optimalRoomEntryMin)}–${fmtDur(optimalRoomEntryMax)} after nap`
            : wakingDriverThresholdMin !== null
              ? `Build ${fmtDur(wakingDriverThresholdMin)}+ day awake`
              : 'Building bedtime guide',
        subline:
          floorMedian !== null
            ? `Usually asleep ~${fmtDur(floorMedian)} after nap${total24hMed !== null ? ` · 24h budget ~${fmtDur(total24hMed)}` : ''}`
            : total24hMed !== null
              ? `24h sleep averages ${fmtDur(total24hMed)}`
              : null,
        targetRoomStartTs: null,
        targetRoomEndTs: null,
        expectedAsleepTs: null,
        expectedNightSleepMin: estNight,
        expectedMorningWakeStartTs: null,
        expectedMorningWakeEndTs: null,
        todayNapMin: null,
        todayMorningWakeTs: null,
        projectedDayAwakeMin: null,
        calmDayAwakeThresholdMin: wakingDriverThresholdMin,
        statusTone: 'neutral',
        statusNote:
          wakingDriverThresholdMin !== null
            ? `Calmest nights hit ${fmtDur(wakingDriverThresholdMin)}+ total day awake before bed.`
            : null,
        contextBadge: completed.length > 0 ? `${completed.length} nights` : null,
      }
    }
  }

  // Honest inventory of EVERY tracked sleep & day-state factor
  const trackedFactors: TrackedFactorStatus[] = []
  if (completed.length >= 5) {
    const minMinority = completed.length >= 10 ? 3 : 2
    const bivById = new Map(bivariateTests.map((t) => [t.id, t]))
    const cmpByVar = new Map(factorComparisons.map((f) => [f.variableKey, f]))

    // 1. Post-nap bedtime window
    const ww2Lat = bivById.get('ww2_room_to_latency')
    if (ww2Lat) {
      trackedFactors.push({
        id: 'ww2_room_timing',
        label: 'Post-nap wake window',
        status: ww2Lat.pValue < 0.05 ? 'strong' : ww2Lat.pValue < 0.15 ? 'promising' : 'steady',
        badge:
          ww2Lat.pValue < 0.15
            ? `${ww2Lat.scaledEffect >= 0 ? '+' : ''}${Math.round(ww2Lat.scaledEffect)}m / +30m`
            : 'Steady',
        detail:
          ww2Lat.pValue < 0.15 && optimalRoomEntryMin !== null && optimalRoomEntryMax !== null
            ? `Typically falls asleep ~${fmtDur(floorMedian ?? 0)} post-nap. Entering ${fmtDur(optimalRoomEntryMin)}–${fmtDur(optimalRoomEntryMax)} post-nap speeds settling.`
            : 'Room timing hasn’t strongly shifted bedtime settling speed.',
      })
    }

    // 2. Daytime awake hours
    const daBest =
      [bivById.get('day_awake_sleep_to_waso'), bivById.get('day_awake_to_waso'), bivById.get('day_awake_to_longest_stretch')]
        .filter((v): v is BivariateStatResult => v !== undefined)
        .sort((a, b) => a.pValue - b.pValue)[0] ?? null
    if (daBest) {
      trackedFactors.push({
        id: 'day_awake_total',
        label: 'Total day awake hours',
        status: daBest.pValue < 0.05 ? 'strong' : daBest.pValue < 0.15 ? 'promising' : 'steady',
        badge:
          daBest.pValue < 0.15
            ? wakingDriverThresholdMin !== null
              ? `${fmtDur(wakingDriverThresholdMin)}+ mark`
              : `${daBest.scaledEffect >= 0 ? '+' : ''}${Math.round(daBest.scaledEffect)}m / +30m`
            : 'Steady',
        detail:
          daBest.pValue < 0.15
            ? wakingDriverThresholdMin !== null
              ? `Nights with ≥${fmtDur(wakingDriverThresholdMin)} day awake average far calmer overnight sleep.`
              : `More daytime awake time tracks with ${daBest.id === 'day_awake_to_longest_stretch' ? 'longer stretches' : 'less night awake time'}.`
            : 'Daytime awake duration looks balanced across logged nights.',
      })
    }

    // 3. Nap length & 24h budget
    const napBest =
      [bivById.get('nap_dur_to_night_sleep'), bivById.get('nap_dur_to_waso')]
        .filter((v): v is BivariateStatResult => v !== undefined)
        .sort((a, b) => a.pValue - b.pValue)[0] ?? null
    if (napBest) {
      trackedFactors.push({
        id: 'nap_length',
        label: 'Nap length & 24h budget',
        status: napBest.pValue < 0.05 ? 'strong' : napBest.pValue < 0.15 ? 'promising' : 'steady',
        badge:
          napBest.pValue < 0.15 && total24hMed !== null
            ? `~${fmtDur(total24hMed)} cap`
            : 'Steady',
        detail:
          napBest.id === 'nap_dur_to_night_sleep' && napBest.pValue < 0.15 && total24hMed !== null
            ? `Each +30m nap trades for ~${Math.abs(Math.round(napBest.scaledEffect))}m less night sleep around her ${fmtDur(total24hMed)} 24h total.`
            : napBest.pValue < 0.15
              ? `Nap duration shifts overnight awake time by ${napBest.scaledEffect >= 0 ? '+' : ''}${Math.round(napBest.scaledEffect)}m per +30m.`
              : 'Nap duration hasn’t shifted night sleep duration yet.',
      })
    }

    // 4. Morning wake time
    const amBest =
      [bivById.get('am_wake_to_waso'), bivById.get('am_wake_to_latency'), bivById.get('am_wake_to_24h_sleep')]
        .filter((v): v is BivariateStatResult => v !== undefined)
        .sort((a, b) => a.pValue - b.pValue)[0] ?? null
    if (amBest) {
      const amWakeMed = median(
        completed.map((c) => c.morningWakeClockMin).filter((v): v is number => v !== null),
      )
      trackedFactors.push({
        id: 'morning_wake',
        label: 'Morning wake time',
        status: amBest.pValue < 0.05 ? 'strong' : amBest.pValue < 0.15 ? 'promising' : 'steady',
        badge:
          amBest.pValue < 0.15 && amWakeMed !== null
            ? `~${fmtMinFromNoonClock(amWakeMed - 12 * 60)}`
            : 'Steady',
        detail:
          amBest.pValue < 0.15
            ? 'Earlier/consistent morning wake-ups give her room to build enough daytime awake hours.'
            : 'Morning wake shifts haven’t shown a clear sleep difference yet.',
      })
    }

    // 5. Daycare vs. Home
    const dcCmp = cmpByVar.get('daycare')
    if (settingComparison) {
      trackedFactors.push({
        id: 'daycare',
        label: 'Daycare vs. Home',
        status: settingComparison.napExplainsNightGap
          ? 'confounded'
          : dcCmp && dcCmp.pValue < 0.05
            ? 'strong'
            : dcCmp && dcCmp.pValue < 0.15
              ? 'promising'
              : 'steady',
        badge: settingComparison.napExplainsNightGap
          ? 'Same 24h total'
          : dcCmp && dcCmp.pValue < 0.15
            ? `${dcCmp.lowerIsBetter ? '-' : '+'}${dcCmp.minutesSaved}m`
            : 'Even',
        detail: settingComparison.takeaway,
      })
    }

    // 6. Active / outdoors day
    const activeYes = cycles.filter((c) => c.activeDay === true).length
    const activeNo = cycles.filter((c) => c.activeDay === false).length
    const activeCmp = cmpByVar.get('active_day')
    if (activeDayCollinearWithDaycare) {
      trackedFactors.push({
        id: 'active_day',
        label: 'Outdoors / active day',
        status: 'confounded',
        badge: 'Matches setting',
        detail: `Every logged outdoors day was Home and quiet day was Daycare (${activeYes} vs ${activeNo}n) — can’t separate from daycare naps yet.`,
      })
    } else if (Math.min(activeYes, activeNo) < minMinority) {
      trackedFactors.push({
        id: 'active_day',
        label: 'Outdoors / active day',
        status: 'needs_data',
        badge: `${activeYes}y / ${activeNo}n`,
        detail: `Need at least ${minMinority} nights of each (${activeYes} active, ${activeNo} quiet logged).`,
      })
    } else {
      trackedFactors.push({
        id: 'active_day',
        label: 'Outdoors / active day',
        status: activeCmp && activeCmp.pValue < 0.05 ? 'strong' : activeCmp && activeCmp.pValue < 0.15 ? 'promising' : 'steady',
        badge: activeCmp && activeCmp.pValue < 0.15 ? `${activeCmp.lowerIsBetter ? '-' : '+'}${activeCmp.minutesSaved}m` : 'No link yet',
        detail: activeCmp && activeCmp.pValue < 0.15
          ? `${activeCmp.betterGroupLabel}: ${fmtDur(activeCmp.betterGroupLabel === activeCmp.groupALabel ? activeCmp.groupAMean : activeCmp.groupBMean)} ${activeCmp.outcomeLabel}.`
          : `No consistent difference across ${activeYes} active vs ${activeNo} quiet days.`,
      })
    }

    // 7. Dinner intake
    const dinCounts = {
      little: cycles.filter((c) => c.dinnerIntake === 'little').length,
      normal: cycles.filter((c) => c.dinnerIntake === 'normal').length,
      well: cycles.filter((c) => c.dinnerIntake === 'well').length,
    }
    const populatedDinLevels = Object.values(dinCounts).filter((cnt) => cnt >= minMinority).length
    const dinCmp = cmpByVar.get('dinner_well') ?? cmpByVar.get('dinner_little')
    if (populatedDinLevels < 2) {
      trackedFactors.push({
        id: 'dinner',
        label: 'Dinner intake',
        status: 'needs_data',
        badge: 'Needs variety',
        detail: `${dinCounts.normal} normal, ${dinCounts.well} ate well, ${dinCounts.little} little — need ${minMinority}+ nights in at least 2 levels.`,
      })
    } else {
      trackedFactors.push({
        id: 'dinner',
        label: 'Dinner intake',
        status: dinCmp && dinCmp.pValue < 0.05 ? 'strong' : dinCmp && dinCmp.pValue < 0.15 ? 'promising' : 'steady',
        badge: dinCmp && dinCmp.pValue < 0.15 ? `${dinCmp.lowerIsBetter ? '-' : '+'}${dinCmp.minutesSaved}m` : 'No link yet',
        detail: dinCmp && dinCmp.pValue < 0.15
          ? `${dinCmp.betterGroupLabel} averaged ${fmtDur(dinCmp.betterGroupLabel === dinCmp.groupALabel ? dinCmp.groupAMean : dinCmp.groupBMean)} ${dinCmp.outcomeLabel}.`
          : 'Dinner intake hasn’t separated good vs rough nights yet.',
      })
    }

    // 8. Afternoon bath
    const bathAft = cycles.filter((c) => c.bathTime === 'afternoon').length
    const bathOther = cycles.filter((c) => c.bathTime === 'morning' || c.bathTime === 'none').length
    const bathCmp = cmpByVar.get('bath_afternoon')
    if (Math.min(bathAft, bathOther) < minMinority) {
      trackedFactors.push({
        id: 'bath_afternoon',
        label: 'Afternoon bath',
        status: 'needs_data',
        badge: `${bathAft} PM bath${bathAft === 1 ? '' : 's'}`,
        detail: `Only ${bathAft} afternoon bath${bathAft === 1 ? '' : 's'} logged vs ${bathOther} morning/none — need ${minMinority}+ to test.`,
      })
    } else {
      trackedFactors.push({
        id: 'bath_afternoon',
        label: 'Afternoon bath',
        status: bathCmp && bathCmp.pValue < 0.05 ? 'strong' : bathCmp && bathCmp.pValue < 0.15 ? 'promising' : 'steady',
        badge: bathCmp && bathCmp.pValue < 0.15 ? `${bathCmp.lowerIsBetter ? '-' : '+'}${bathCmp.minutesSaved}m` : 'No link yet',
        detail: bathCmp && bathCmp.pValue < 0.15
          ? `${bathCmp.betterGroupLabel} shifted ${bathCmp.outcomeLabel} by ${bathCmp.minutesSaved}m.`
          : 'No clear difference from afternoon baths yet.',
      })
    }

    // 9. Solo vs Walked bedtime
    const soloCycles = cycles.filter((c) => c.firstAsleepCarried === false)
    const walkedCycles = cycles.filter((c) => c.firstAsleepCarried === true)
    const soloCmp = cmpByVar.get('bedtime_solo')
    if (Math.min(soloCycles.length, walkedCycles.length) < minMinority) {
      const soloLat = soloCycles[0]?.onsetLatencyMin
      trackedFactors.push({
        id: 'bedtime_solo',
        label: 'Solo vs. walked bedtime',
        status: 'needs_data',
        badge: `${soloCycles.length} solo`,
        detail:
          soloCycles.length === 1 && soloLat !== null && soloLat !== undefined
            ? `1 solo bedtime logged so far (fell asleep in ${soloLat}m) — need ${minMinority}+ solo nights to compare.`
            : `${soloCycles.length} solo vs ${walkedCycles.length} walked nights logged — need ${minMinority}+ of each.`,
      })
    } else {
      trackedFactors.push({
        id: 'bedtime_solo',
        label: 'Solo vs. walked bedtime',
        status: soloCmp && soloCmp.pValue < 0.05 ? 'strong' : soloCmp && soloCmp.pValue < 0.15 ? 'promising' : 'steady',
        badge: soloCmp && soloCmp.pValue < 0.15 ? `${soloCmp.lowerIsBetter ? '-' : '+'}${soloCmp.minutesSaved}m` : 'No link yet',
        detail: soloCmp && soloCmp.pValue < 0.15
          ? `${soloCmp.betterGroupLabel} shifted ${soloCmp.outcomeLabel} by ${soloCmp.minutesSaved}m.`
          : 'Solo vs walked onset looks similar overnight so far.',
      })
    }

    // 10. Sick vs. Healthy
    const sickCnt = cycles.filter((c) => c.isSick === true).length
    const healthyCnt = cycles.filter((c) => c.isSick === false).length
    const sickCmp = cmpByVar.get('sick')
    if (Math.min(sickCnt, healthyCnt) < minMinority) {
      trackedFactors.push({
        id: 'sick',
        label: 'Sick vs. Healthy',
        status: 'needs_data',
        badge: `${sickCnt} sick`,
        detail:
          sickCnt === 0
            ? `All ${healthyCnt} logged nights marked healthy — no sick nights to compare.`
            : `${sickCnt} sick vs ${healthyCnt} healthy nights — need ${minMinority}+ sick nights to compare.`,
      })
    } else {
      trackedFactors.push({
        id: 'sick',
        label: 'Sick vs. Healthy',
        status: sickCmp && sickCmp.pValue < 0.05 ? 'strong' : sickCmp && sickCmp.pValue < 0.15 ? 'promising' : 'steady',
        badge: sickCmp && sickCmp.pValue < 0.15 ? `${sickCmp.lowerIsBetter ? '-' : '+'}${sickCmp.minutesSaved}m` : 'Steady',
        detail: sickCmp && sickCmp.pValue < 0.15
          ? `${sickCmp.betterGroupLabel} vs ${sickCmp.worseGroupLabel}: ${sickCmp.minutesSaved}m ${sickCmp.outcomeLabel} difference.`
          : 'No clear illness shift logged.',
      })
    }

    // 11. Bedtime mood
    const happyMoodCnt = cycles.filter((c) => c.bedtimeMood !== undefined && c.bedtimeMood >= 4).length
    const fussyMoodCnt = cycles.filter((c) => c.bedtimeMood !== undefined && c.bedtimeMood <= 3).length
    const moodCmp = cmpByVar.get('bedtime_mood')
    if (Math.min(happyMoodCnt, fussyMoodCnt) < minMinority) {
      trackedFactors.push({
        id: 'bedtime_mood',
        label: 'Bedtime mood',
        status: 'needs_data',
        badge: `${happyMoodCnt} happy (4–5)`,
        detail: `Only ${happyMoodCnt} happy vs ${fussyMoodCnt} tired/calm bedtimes logged — need ${minMinority}+ of each.`,
      })
    } else if (moodCmp?.isTimingConfounded) {
      trackedFactors.push({
        id: 'bedtime_mood',
        label: 'Bedtime mood',
        status: 'confounded',
        badge: 'Timing overlap',
        detail: 'Difference disappeared once post-nap room timing was accounted for.',
      })
    } else {
      trackedFactors.push({
        id: 'bedtime_mood',
        label: 'Bedtime mood',
        status: moodCmp && moodCmp.pValue < 0.05 ? 'strong' : moodCmp && moodCmp.pValue < 0.15 ? 'promising' : 'steady',
        badge: moodCmp && moodCmp.pValue < 0.15 ? `${moodCmp.lowerIsBetter ? '-' : '+'}${moodCmp.minutesSaved}m` : 'Steady',
        detail: moodCmp && moodCmp.pValue < 0.15
          ? `${moodCmp.betterGroupLabel} shifted ${moodCmp.outcomeLabel} by ${moodCmp.minutesSaved}m.`
          : 'Bedtime mood hasn’t reliably shifted settling or night wakings.',
      })
    }

    // 12. Morning wake window (WW1)
    const ww1Test = bivById.get('ww1_to_waso') ?? bivById.get('ww1_to_score')
    if (ww1Test) {
      const ww1Med = sleepBudget.ww1Summary.median
      trackedFactors.push({
        id: 'morning_ww1',
        label: 'Morning wake window (WW1)',
        status: ww1Test.pValue < 0.05 ? 'strong' : ww1Test.pValue < 0.15 ? 'promising' : 'steady',
        badge: ww1Test.pValue < 0.15 && ww1Med !== null ? `~${fmtDur(ww1Med)}` : 'Steady',
        detail:
          ww1Test.pValue < 0.15
            ? `Longer morning wake before nap drives stronger sleep pressure (${ww1Test.scaledEffect >= 0 ? '+' : ''}${Math.round(ww1Test.scaledEffect)} ${ww1Test.id === 'ww1_to_score' ? 'pts' : 'm'} per +30m).`
            : 'Morning wake window hasn’t strongly shifted overnight sleep yet.',
      })
    }

    // 13–16. Optional 2yo explanatory factors (gracefully show needs_data until logged)
    const pushOptionalFactor = (
      id: string,
      label: string,
      loggedCount: number,
      cmpKey: string,
      emptyHint: string,
    ) => {
      const cmp = cmpByVar.get(cmpKey)
      if (loggedCount < minMinority * 2 || !cmp) {
        trackedFactors.push({
          id,
          label,
          status: 'needs_data',
          badge: loggedCount === 0 ? 'Not logged' : `${loggedCount} logged`,
          detail: emptyHint,
        })
      } else {
        trackedFactors.push({
          id,
          label,
          status: cmp.pValue < 0.05 ? 'strong' : cmp.pValue < 0.15 ? 'promising' : 'steady',
          badge: cmp.pValue < 0.15 ? `${cmp.lowerIsBetter ? '-' : '+'}${cmp.minutesSaved}m` : 'Steady',
          detail:
            cmp.pValue < 0.15
              ? `${cmp.betterGroupLabel} shifted ${cmp.outcomeLabel} by ${cmp.minutesSaved}m.`
              : `No clear sleep difference yet across ${loggedCount} tagged days.`,
        })
      }
    }

    pushOptionalFactor(
      'screen_before_bed',
      'Evening screens',
      cycles.filter((c) => c.screenBeforeBed !== undefined).length,
      'screen_before_bed',
      'Tag evening screens inside Day State to test melatonin/settling effects.',
    )
    pushOptionalFactor(
      'bedtime_snack',
      'Bedtime milk / snack',
      cycles.filter((c) => c.bedtimeSnack !== undefined).length,
      'bedtime_snack',
      'Tag bedtime snack inside Day State to see if it prevents hungry wakings.',
    )
    pushOptionalFactor(
      'nap_location_motion',
      'Nap location',
      cycles.filter((c) => c.napLocation !== undefined).length,
      'nap_location_motion',
      'Tag crib vs car/stroller naps to measure restorative nap quality.',
    )
    pushOptionalFactor(
      'wind_down_calm',
      'Wind-down style',
      cycles.filter((c) => c.windDownStyle !== undefined).length,
      'wind_down_calm',
      'Tag books/massage vs active/rushed evenings to track settling ease.',
    )
  }

  // ========================================================================
  // Night Score (0-100), How to Maximize It & Sleep Improvement Coaching
  // ========================================================================
  type ScoredCycle = CanonicalSleepCycle & {
    nightScore: number
    nightScoreTier: NonNullable<CanonicalSleepCycle['nightScoreTier']>
    nightScoreBreakdown: NonNullable<CanonicalSleepCycle['nightScoreBreakdown']>
  }
  const scoredCycles = completed.filter(
    (c): c is ScoredCycle =>
      c.nightScore !== null && c.nightScoreTier !== null && c.nightScoreBreakdown !== null,
  )

  const fmtClockMin = (m: number) => {
    const tot = ((Math.round(m) % 1440) + 1440) % 1440
    return `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`
  }

  const scoreSeries: NightScorePoint[] = scoredCycles.map((c) => ({
    dateKey: c.dateKey,
    score: c.nightScore,
    tier: c.nightScoreTier,
    breakdown: c.nightScoreBreakdown,
    totalNapMin: c.totalNapMin,
    totalDayAwakeMin: c.totalDayAwakeMin,
    ww2ToRoomMin: c.ww2ToRoomMin,
    morningWakeClockMin: c.morningWakeClockMin,
    daySetting: c.daySetting,
    isSick: c.isSick,
  }))

  const scoredNightsCount = scoredCycles.length
  const latestScoreNight = scoreSeries[scoreSeries.length - 1] ?? null
  const avgScore =
    scoredNightsCount > 0 ? Math.round(mean(scoredCycles.map((c) => c.nightScore))!) : null
  const medianScore =
    scoredNightsCount > 0 ? Math.round(median(scoredCycles.map((c) => c.nightScore))!) : null
  const bestScore =
    scoredNightsCount > 0 ? Math.max(...scoredCycles.map((c) => c.nightScore)) : null
  const greatNightCount = scoredCycles.filter((c) => c.nightScore >= 85).length
  const straightThroughCount = scoredCycles.filter(
    (c) => c.nightScoreBreakdown.wakingCount === 0,
  ).length

  let recent7dAvg: number | null = null
  let priorAvg: number | null = null
  let trendDelta: number | null = null
  if (scoredNightsCount >= 2) {
    recent7dAvg = Math.round(
      mean(scoredCycles.slice(-Math.min(7, scoredNightsCount)).map((c) => c.nightScore))!,
    )
  }
  if (scoredNightsCount >= 8) {
    const recentCount = scoredNightsCount >= 10 ? 7 : 5
    const recentSlice = scoredCycles.slice(-recentCount)
    const priorSlice = scoredCycles.slice(0, -recentCount)
    const recentTrendAvg = Math.round(mean(recentSlice.map((c) => c.nightScore))!)
    priorAvg = Math.round(mean(priorSlice.map((c) => c.nightScore))!)
    trendDelta = recentTrendAvg - priorAvg
  }

  const avgBedtimePtsLost =
    scoredNightsCount > 0
      ? Math.round(
          mean(scoredCycles.map((c) => c.nightScoreBreakdown.bedtimeWalkPtsLost))! * 10,
        ) / 10
      : null
  const avgWakingPtsLost =
    scoredNightsCount > 0
      ? Math.round(
          mean(scoredCycles.map((c) => c.nightScoreBreakdown.walkedWakePtsLost))! * 10,
        ) / 10
      : null

  let wakingLeakSharePct: number | null = null
  let bedtimeLeakSharePct: number | null = null
  let biggestPointLeak: NightScoreAnalysis['biggestPointLeak'] = null
  if (avgBedtimePtsLost !== null && avgWakingPtsLost !== null) {
    const totalLost = avgBedtimePtsLost + avgWakingPtsLost
    if (totalLost > 0.05) {
      wakingLeakSharePct = Math.round((avgWakingPtsLost / totalLost) * 100)
      bedtimeLeakSharePct = Math.max(0, 100 - wakingLeakSharePct)
      biggestPointLeak =
        wakingLeakSharePct >= 60 ? 'wakings' : bedtimeLeakSharePct >= 60 ? 'bedtime' : 'balanced'
    } else {
      wakingLeakSharePct = 0
      bedtimeLeakSharePct = 0
      biggestPointLeak = 'balanced'
    }
  }

  const baselineWalkedWakes =
    scoredNightsCount > 0
      ? Math.round(
          mean(scoredCycles.map((c) => c.nightScoreBreakdown.walkedWakingCount))! * 10,
        ) / 10
      : null
  const baselineBedtimeWalkMin =
    scoredNightsCount > 0
      ? Math.round(mean(scoredCycles.map((c) => c.nightScoreBreakdown.bedtimeWalkMin))!)
      : null

  // Best-vs-Rough Blueprint (>= 4 scored nights)
  let blueprint: NightScoreBlueprint | null = null
  if (scoredNightsCount >= 4) {
    const byScoreDesc = [...scoredCycles].sort(
      (a, b) =>
        b.nightScore - a.nightScore ||
        b.nightScoreBreakdown.nightSleepMin - a.nightScoreBreakdown.nightSleepMin ||
        a.nightScoreBreakdown.wakingCount - b.nightScoreBreakdown.wakingCount,
    )
    const k = Math.max(
      2,
      Math.min(Math.floor(scoredNightsCount / 2), Math.round(scoredNightsCount * 0.35)),
    )
    const bestGroup = byScoreDesc.slice(0, k)
    const roughGroup = byScoreDesc.slice(-k)
    const bestAvgScore = Math.round(mean(bestGroup.map((c) => c.nightScore))!)
    const roughAvgScore = Math.round(mean(roughGroup.map((c) => c.nightScore))!)

    const rows: NightScoreBlueprintRow[] = []
    const medOf = (arr: ScoredCycle[], fn: (c: ScoredCycle) => number | null): number | null => {
      const clean = arr.map(fn).filter((v): v is number => v !== null && Number.isFinite(v))
      return clean.length > 0 ? Math.round(median(clean)!) : null
    }
    const pushBpRow = (
      id: string,
      label: string,
      extract: (c: ScoredCycle) => number | null,
      formatVal: (v: number) => string,
      minDeltaForHint: number,
      formatDelta: (diff: number) => string,
    ) => {
      const bVal = medOf(bestGroup, extract)
      const rVal = medOf(roughGroup, extract)
      if (bVal === null || rVal === null) return
      const diff = bVal - rVal
      rows.push({
        id,
        label,
        bestValue: formatVal(bVal),
        roughValue: formatVal(rVal),
        deltaHint: Math.abs(diff) >= minDeltaForHint ? formatDelta(diff) : null,
      })
    }

    pushBpRow(
      'bp_day_awake',
      'Total daytime awake',
      (c) => c.totalDayAwakeMin,
      (v) => fmtDur(v),
      15,
      (d) => `${d >= 0 ? '+' : '-'}${fmtDur(Math.abs(d))}`,
    )
    pushBpRow(
      'bp_ww2_room',
      'Post-nap room window',
      (c) => c.ww2ToRoomMin,
      (v) => fmtDur(v),
      10,
      (d) => `${d >= 0 ? '+' : '-'}${fmtDur(Math.abs(d))}`,
    )
    pushBpRow(
      'bp_am_wake',
      'Morning wake-up',
      (c) => c.morningWakeClockMin,
      (v) => fmtClockMin(v),
      10,
      (d) => `${d >= 0 ? '+' : '-'}${Math.abs(d)}m`,
    )
    pushBpRow(
      'bp_nap_dur',
      'Daytime nap',
      (c) => (c.napCount > 0 ? c.totalNapMin : null),
      (v) => fmtDur(v),
      10,
      (d) => `${d >= 0 ? '+' : '-'}${fmtDur(Math.abs(d))}`,
    )
    pushBpRow(
      'bp_nap_end',
      'Last nap ends',
      (c) => c.lastNapEndClockMin,
      (v) => fmtClockMin(v),
      10,
      (d) => `${d >= 0 ? '+' : '-'}${Math.abs(d)}m`,
    )
    pushBpRow(
      'bp_bed_walk',
      'Bedtime walking',
      (c) => c.nightScoreBreakdown.bedtimeWalkMin,
      (v) => (v === 0 ? '0m (solo)' : fmtDur(v)),
      5,
      (d) => `${d >= 0 ? '+' : '-'}${fmtDur(Math.abs(d))}`,
    )
    pushBpRow(
      'bp_ww1',
      'Morning WW1 (to nap)',
      (c) => c.ww1Min,
      (v) => fmtDur(v),
      10,
      (d) => `${d >= 0 ? '+' : '-'}${fmtDur(Math.abs(d))}`,
    )
    pushBpRow(
      'bp_efficiency',
      'Sleep efficiency',
      (c) => c.sleepEfficiencyPct ?? null,
      (v) => `${Math.round(v)}%`,
      3,
      (d) => `${d >= 0 ? '+' : ''}${Math.round(d)}%`,
    )

    blueprint = {
      bestAvgScore,
      roughAvgScore,
      bestCount: bestGroup.length,
      roughCount: roughGroup.length,
      rows,
    }
  }

  // Live today state for pre-populating the What-If Tonight Simulator
  const lastLatestEvTs =
    latestWithEvents && latestWithEvents.events.length > 0
      ? latestWithEvents.events[latestWithEvents.events.length - 1].timestamp
      : latestWithEvents?.firstAsleepTs ??
        latestWithEvents?.lastNapEndTs ??
        latestWithEvents?.morningWakeTs ??
        null
  const liveTodayCycle =
    latestWithEvents &&
    !latestWithEvents.isCompleteNight &&
    (options?.nowMs === undefined ||
      lastLatestEvTs === null ||
      (options.nowMs - lastLatestEvTs) / 3_600_000 <= 20)
      ? latestWithEvents
      : null

  const maximizerCandidates: NightScoreMaximizer[] = []
  const simulatorCandidates: NightScoreSimulatorFactor[] = []

  if (scoredNightsCount >= 4) {
    const minContSide = scoredNightsCount >= 6 ? 2 : 1
    const minCatSide = scoredNightsCount >= 10 ? 3 : 2
    let leverSeedIdx = 0

    const registerNightScoreSplit = (opts: {
      id: string
      variableKey: string
      label: string
      winGroup: ScoredCycle[]
      loseGroup: ScoredCycle[]
      winningLabel: string
      losingLabel: string
      action: string
      whyText: string
      proofFormula: string
      todayObservedState: boolean | null
      todayNote: string | null
    }) => {
      const winScores = opts.winGroup.map((c) => c.nightScore)
      const loseScores = opts.loseGroup.map((c) => c.nightScore)
      const winAvg = mean(winScores)!
      const loseAvg = mean(loseScores)!
      const scoreDiff = winAvg - loseAvg
      const scoreLiftPts = Math.round(scoreDiff)
      if (scoreLiftPts < 2) return

      const winWakes = mean(opts.winGroup.map((c) => c.nightScoreBreakdown.walkedWakingCount)) ?? 0
      const loseWakes = mean(opts.loseGroup.map((c) => c.nightScoreBreakdown.walkedWakingCount)) ?? 0
      const wakingsSaved = Math.round((loseWakes - winWakes) * 10) / 10

      const winWalk = mean(opts.winGroup.map((c) => c.nightScoreBreakdown.bedtimeWalkMin)) ?? 0
      const loseWalk = mean(opts.loseGroup.map((c) => c.nightScoreBreakdown.bedtimeWalkMin)) ?? 0
      const bedtimeWalkSavedMin = Math.round(loseWalk - winWalk)

      const seedOffset = leverSeedIdx * 3
      leverSeedIdx++
      const perm = permutationGroupDiffP(winScores, loseScores, {
        seed: seedBase + 500 + seedOffset,
      })
      const ci = bootstrapGroupDiffCI(winScores, loseScores, {
        seed: seedBase + 500 + seedOffset + 1,
      })

      const tier: NightScoreMaximizer['tier'] =
        perm.pValue < 0.05 && scoredNightsCount >= 5
          ? 'solid'
          : perm.pValue < 0.15 && scoredNightsCount >= 5
            ? 'promising'
            : 'directional'

      if (scoreLiftPts >= 2) {
        const ciStr = `[${ci.low >= 0 ? '+' : ''}${ci.low.toFixed(1)}, ${ci.high >= 0 ? '+' : ''}${ci.high.toFixed(1)}]`
        maximizerCandidates.push({
          id: opts.id,
          variableKey: opts.variableKey,
          label: opts.label,
          action: opts.action,
          whyText: opts.whyText,
          scoreLiftPts,
          winningLabel: opts.winningLabel,
          losingLabel: opts.losingLabel,
          winningAvgScore: Math.round(winAvg),
          losingAvgScore: Math.round(loseAvg),
          wakingsSaved,
          bedtimeWalkSavedMin,
          controllable: true,
          tier,
          pValue: perm.pValue,
          pMethod: perm.pMethod,
          sampleSize: opts.winGroup.length + opts.loseGroup.length,
          sampleLabel: `${opts.winGroup.length} vs ${opts.loseGroup.length}n`,
          math: {
            testName:
              perm.pMethod === 'exact'
                ? 'Two-group score diff + Exact permutation'
                : 'Two-group score diff + MC permutation',
            statisticLabel: `Mean diff = +${scoreDiff.toFixed(1)} pts`,
            pValue: perm.pValue,
            pMethod: perm.pMethod,
            ciLabel: `95% boot CI: ${ciStr} pts`,
            effectFormula: opts.proofFormula,
            caveat: 'Observational comparison across completed nights.',
          },
        })
      }

      const shrunkLift = Math.max(
        1,
        Math.round(scoreDiff * (scoredNightsCount / (scoredNightsCount + 4)) * 0.7),
      )
      const optimalShare = Math.max(
        0.25,
        Math.min(0.75, opts.winGroup.length / (opts.winGroup.length + opts.loseGroup.length)),
      )
      simulatorCandidates.push({
        id: `sim_${opts.id}`,
        variableKey: opts.variableKey,
        label: opts.label,
        optimalLabel: opts.winningLabel,
        offTargetLabel: opts.losingLabel,
        scoreLiftPts: shrunkLift,
        optimalShare,
        wakingsDelta: Math.round(-wakingsSaved * 0.65 * 10) / 10,
        bedtimeWalkDeltaMin: Math.round(-bedtimeWalkSavedMin * 0.65),
        todayObservedState: opts.todayObservedState,
        todayNote: opts.todayNote,
      })
    }

    const buildContinuousNightLever = (opts: {
      id: string
      variableKey: string
      label: string
      getValue: (c: CanonicalSleepCycle) => number | null
      getTodayValue?: (c: CanonicalSleepCycle) => number | null
      preferredCut?: number | null
      roundStep?: number
      minSpread?: number
      formatLow: (cut: number) => string
      formatHigh: (cut: number) => string
      formatTodayVal: (v: number) => string
      buildCopy: (ctx: {
        winnerIsHigh: boolean
        cut: number
        winAvg: number
        loseAvg: number
        winGroup: ScoredCycle[]
        loseGroup: ScoredCycle[]
        wakingsSaved: number
        walkSavedMin: number
      }) => { action: string; whyText: string }
    }) => {
      const pairs = scoredCycles
        .map((c) => ({ c, v: opts.getValue(c) }))
        .filter((x): x is { c: ScoredCycle; v: number } => x.v !== null && Number.isFinite(x.v))
      if (pairs.length < Math.max(3, minContSide * 2)) return
      const vals = pairs.map((p) => p.v).sort((a, b) => a - b)
      if (vals[vals.length - 1] - vals[0] < (opts.minSpread ?? 10)) return

      let cut: number | null = null
      let highIsStrict = false // default >= cut vs < cut
      let highGrp: ScoredCycle[] = []
      let lowGrp: ScoredCycle[] = []

      if (opts.preferredCut !== null && opts.preferredCut !== undefined) {
        const gte = pairs.filter((p) => p.v >= opts.preferredCut!).map((p) => p.c)
        const lt = pairs.filter((p) => p.v < opts.preferredCut!).map((p) => p.c)
        if (gte.length >= minContSide && lt.length >= minContSide) {
          cut = opts.preferredCut
          highGrp = gte
          lowGrp = lt
          highIsStrict = false
        }
      }

      if (cut === null) {
        const med = median(vals)!
        const step = opts.roundStep ?? 5
        const roundedMed = Math.round(med / step) * step
        const trySplits: { cVal: number; strict: boolean }[] = [
          { cVal: roundedMed, strict: true },
          { cVal: roundedMed, strict: false },
          { cVal: med, strict: true },
          { cVal: med, strict: false },
          { cVal: Math.round(((vals[0] + vals[vals.length - 1]) / 2) / step) * step, strict: true },
        ]
        for (const cand of trySplits) {
          const h = pairs.filter((p) => (cand.strict ? p.v > cand.cVal : p.v >= cand.cVal)).map((p) => p.c)
          const l = pairs.filter((p) => (cand.strict ? p.v <= cand.cVal : p.v < cand.cVal)).map((p) => p.c)
          if (h.length >= minContSide && l.length >= minContSide) {
            cut = cand.cVal
            highIsStrict = cand.strict
            highGrp = h
            lowGrp = l
            break
          }
        }
      }

      if (cut === null) return

      const highAvg = mean(highGrp.map((c) => c.nightScore))!
      const lowAvg = mean(lowGrp.map((c) => c.nightScore))!
      const winnerIsHigh = highAvg >= lowAvg
      const winGroup = winnerIsHigh ? highGrp : lowGrp
      const loseGroup = winnerIsHigh ? lowGrp : highGrp

      const wakingsSaved =
        Math.round(
          ((mean(loseGroup.map((c) => c.nightScoreBreakdown.walkedWakingCount)) ?? 0) -
            (mean(winGroup.map((c) => c.nightScoreBreakdown.walkedWakingCount)) ?? 0)) *
            10,
        ) / 10
      const walkSavedMin = Math.round(
        (mean(loseGroup.map((c) => c.nightScoreBreakdown.bedtimeWalkMin)) ?? 0) -
          (mean(winGroup.map((c) => c.nightScoreBreakdown.bedtimeWalkMin)) ?? 0),
      )

      const copy = opts.buildCopy({
        winnerIsHigh,
        cut,
        winAvg: Math.round(winnerIsHigh ? highAvg : lowAvg),
        loseAvg: Math.round(winnerIsHigh ? lowAvg : highAvg),
        winGroup,
        loseGroup,
        wakingsSaved,
        walkSavedMin,
      })

      let todayObservedState: boolean | null = null
      let todayNote: string | null = null
      if (liveTodayCycle) {
        const tv = opts.getTodayValue ? opts.getTodayValue(liveTodayCycle) : opts.getValue(liveTodayCycle)
        if (tv !== null && Number.isFinite(tv)) {
          const isHigh = highIsStrict ? tv > cut : tv >= cut
          todayObservedState = winnerIsHigh ? isHigh : !isHigh
          todayNote = `Today: ${opts.formatTodayVal(tv)}`
        }
      }

      const winningLabel = winnerIsHigh ? opts.formatHigh(cut) : opts.formatLow(cut)
      const losingLabel = winnerIsHigh ? opts.formatLow(cut) : opts.formatHigh(cut)

      registerNightScoreSplit({
        id: opts.id,
        variableKey: opts.variableKey,
        label: opts.label,
        winGroup,
        loseGroup,
        winningLabel,
        losingLabel,
        action: copy.action,
        whyText: copy.whyText,
        proofFormula: `${winningLabel} (avg ${Math.round(winnerIsHigh ? highAvg : lowAvg)}/100, n=${winGroup.length}) vs ${losingLabel} (avg ${Math.round(winnerIsHigh ? lowAvg : highAvg)}/100, n=${loseGroup.length})`,
        todayObservedState,
        todayNote,
      })
    }

    // 1. Total daytime awake hours
    buildContinuousNightLever({
      id: 'ns_day_awake',
      variableKey: 'day_awake_total',
      label: 'Total daytime awake',
      getValue: (c) => c.totalDayAwakeMin,
      getTodayValue: (c) => c.totalDayAwakeMin ?? tonightPlan?.projectedDayAwakeMin ?? null,
      preferredCut: wakingDriverThresholdMin,
      roundStep: 15,
      minSpread: 20,
      formatLow: (cut) => `< ${fmtDur(cut)}`,
      formatHigh: (cut) => `≥ ${fmtDur(cut)}`,
      formatTodayVal: (v) => fmtDur(v),
      buildCopy: ({ winnerIsHigh, cut, winAvg, loseAvg, wakingsSaved }) => ({
        action: winnerIsHigh
          ? `Build ${fmtDur(cut)}+ daytime awake before bed`
          : `Keep daytime awake under ${fmtDur(cut)}`,
        whyText: `${winnerIsHigh ? `≥${fmtDur(cut)}` : `<${fmtDur(cut)}`} day awake nights average ${winAvg}/100 vs ${loseAvg}/100${wakingsSaved >= 0.3 ? ` (${wakingsSaved.toFixed(1)} fewer walked wakes/night)` : ''}.`,
      }),
    })

    // 2. Post-nap bedtime window
    buildContinuousNightLever({
      id: 'ns_ww2_room',
      variableKey: 'ww2_room_timing',
      label: 'Post-nap bedtime window',
      getValue: (c) => c.ww2ToRoomMin,
      preferredCut: sleepPressure.earlyVsLateRoomSplit?.thresholdMin ?? sleepPressure.ww2ToRoomSummary.median,
      roundStep: 5,
      minSpread: 15,
      formatLow: (cut) => `< ${fmtDur(cut)}`,
      formatHigh: (cut) => `≥ ${fmtDur(cut)}`,
      formatTodayVal: (v) => fmtDur(v),
      buildCopy: ({ winnerIsHigh, cut, winAvg, loseAvg, walkSavedMin }) => {
        const optMin = sleepPressure.optimalRoomEntryMin
        const optMax = sleepPressure.optimalRoomEntryMax
        return {
          action:
            winnerIsHigh && optMin !== null && optMax !== null
              ? `Enter room ${fmtDur(optMin)}–${fmtDur(optMax)} after nap`
              : winnerIsHigh
                ? `Wait ≥${fmtDur(cut)} after nap before room`
                : `Start bedtime under ${fmtDur(cut)} after nap`,
          whyText: `${winnerIsHigh ? `≥${fmtDur(cut)}` : `<${fmtDur(cut)}`} post-nap entries score ${winAvg}/100 vs ${loseAvg}/100${walkSavedMin >= 5 ? ` and save ~${walkSavedMin}m bedtime walking` : ''}.`,
        }
      },
    })

    // 3. Morning wake time
    buildContinuousNightLever({
      id: 'ns_morning_wake',
      variableKey: 'morning_wake',
      label: 'Morning wake time',
      getValue: (c) => c.morningWakeClockMin,
      roundStep: 5,
      minSpread: 15,
      formatLow: (cut) => `≤ ${fmtClockMin(cut)}`,
      formatHigh: (cut) => `> ${fmtClockMin(cut)}`,
      formatTodayVal: (v) => fmtClockMin(v),
      buildCopy: ({ winnerIsHigh, cut, winGroup, winAvg, loseAvg }) => {
        const target = Math.round(median(winGroup.map((c) => c.morningWakeClockMin!)) ?? cut)
        return {
          action: winnerIsHigh
            ? `Let mornings land around ${fmtClockMin(target)}+`
            : `Anchor morning wake by ~${fmtClockMin(target)}`,
          whyText: `${winnerIsHigh ? `After ${fmtClockMin(cut)}` : `By ${fmtClockMin(cut)}`} wake-ups score ${winAvg}/100 vs ${loseAvg}/100.`,
        }
      },
    })

    // 3b. Morning wake window (WW1: wake -> nap start)
    buildContinuousNightLever({
      id: 'ns_ww1',
      variableKey: 'morning_ww1',
      label: 'Morning wake window (WW1)',
      getValue: (c) => c.ww1Min,
      roundStep: 15,
      minSpread: 20,
      formatLow: (cut) => `< ${fmtDur(cut)}`,
      formatHigh: (cut) => `≥ ${fmtDur(cut)}`,
      formatTodayVal: (v) => fmtDur(v),
      buildCopy: ({ winnerIsHigh, cut, winAvg, loseAvg, wakingsSaved }) => ({
        action: winnerIsHigh
          ? `Build ≥${fmtDur(cut)} awake before nap`
          : `Start nap before ${fmtDur(cut)} awake`,
        whyText: `${winnerIsHigh ? `≥${fmtDur(cut)}` : `<${fmtDur(cut)}`} morning wake windows score ${winAvg}/100 vs ${loseAvg}/100${wakingsSaved >= 0.3 ? ` (${wakingsSaved.toFixed(1)} fewer walked wakes/night)` : ''}.`,
      }),
    })

    // 4. Daytime nap length
    buildContinuousNightLever({
      id: 'ns_nap_length',
      variableKey: 'nap_length',
      label: 'Daytime nap length',
      getValue: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      getTodayValue: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      roundStep: 10,
      minSpread: 15,
      formatLow: (cut) => `≤ ${fmtDur(cut)}`,
      formatHigh: (cut) => `> ${fmtDur(cut)}`,
      formatTodayVal: (v) => fmtDur(v),
      buildCopy: ({ winnerIsHigh, cut, winGroup, winAvg, loseAvg }) => {
        const target = Math.round(median(winGroup.map((c) => c.totalNapMin)) ?? cut)
        return {
          action: winnerIsHigh
            ? `Protect a ~${fmtDur(target)} daytime nap`
            : `Cap daytime nap near ${fmtDur(target)}`,
          whyText: `${winnerIsHigh ? `>${fmtDur(cut)}` : `≤${fmtDur(cut)}`} nap days average ${winAvg}/100 vs ${loseAvg}/100.`,
        }
      },
    })

    // 5. Last nap end clock
    buildContinuousNightLever({
      id: 'ns_nap_end',
      variableKey: 'nap_end_clock',
      label: 'Last nap end time',
      getValue: (c) => c.lastNapEndClockMin,
      roundStep: 10,
      minSpread: 15,
      formatLow: (cut) => `By ${fmtClockMin(cut)}`,
      formatHigh: (cut) => `After ${fmtClockMin(cut)}`,
      formatTodayVal: (v) => fmtClockMin(v),
      buildCopy: ({ winnerIsHigh, cut, winAvg, loseAvg }) => ({
        action: winnerIsHigh
          ? `Let afternoon nap run past ${fmtClockMin(cut)}`
          : `End last nap by ${fmtClockMin(cut)}`,
        whyText: `Ending nap ${winnerIsHigh ? `after ${fmtClockMin(cut)}` : `by ${fmtClockMin(cut)}`} scores ${winAvg}/100 vs ${loseAvg}/100.`,
      }),
    })

    // 6. Direct bedtime walking vs solo settling (only when not strictly collinear with ww2_room_timing)
    const soloBedGroup = scoredCycles.filter((c) => c.nightScoreBreakdown.bedtimeWalkMin === 0)
    const walkedBedGroup = scoredCycles.filter((c) => c.nightScoreBreakdown.bedtimeWalkMin > 0)
    if (soloBedGroup.length >= minContSide && walkedBedGroup.length >= minContSide) {
      const soloAvg = mean(soloBedGroup.map((c) => c.nightScore))!
      const walkAvg = mean(walkedBedGroup.map((c) => c.nightScore))!
      const winSolo = soloAvg >= walkAvg
      registerNightScoreSplit({
        id: 'ns_bedtime_walk',
        variableKey: 'bedtime_walk',
        label: 'Solo vs walked bedtime',
        winGroup: winSolo ? soloBedGroup : walkedBedGroup,
        loseGroup: winSolo ? walkedBedGroup : soloBedGroup,
        winningLabel: winSolo ? 'Solo bedtime' : 'Walked bedtime',
        losingLabel: winSolo ? 'Walked bedtime' : 'Solo bedtime',
        action: winSolo
          ? 'Put down awake and let her settle without walking'
          : 'Brief bedtime walking paired with steadier nights',
        whyText: `Solo bedtimes average ${Math.round(soloAvg)}/100 vs ${Math.round(walkAvg)}/100 when walked (${soloBedGroup.length} vs ${walkedBedGroup.length}n).`,
        proofFormula: `Solo (${Math.round(soloAvg)}/100, n=${soloBedGroup.length}) vs Walked (${Math.round(walkAvg)}/100, n=${walkedBedGroup.length})`,
        todayObservedState:
          liveTodayCycle && liveTodayCycle.firstAsleepTs !== null
            ? winSolo
              ? liveTodayCycle.bedtimeCarryMin === 0 && liveTodayCycle.firstAsleepCarried === false
              : liveTodayCycle.bedtimeCarryMin > 0 || liveTodayCycle.firstAsleepCarried === true
            : null,
        todayNote:
          liveTodayCycle && liveTodayCycle.firstAsleepTs !== null
            ? liveTodayCycle.bedtimeCarryMin > 0
              ? `Tonight: ${liveTodayCycle.bedtimeCarryMin}m bed walk`
              : 'Tonight: solo settle'
            : null,
      })
    } else if (avgBedtimePtsLost !== null && avgBedtimePtsLost >= 6) {
      const pairedWalkWw = scoredCycles.filter((c) => c.ww2ToRoomMin !== null)
      const walkWwCorr =
        pairedWalkWw.length >= 4
          ? Math.abs(
              pearson(
                pairedWalkWw.map((c) => c.nightScoreBreakdown.bedtimeWalkMin),
                pairedWalkWw.map((c) => c.ww2ToRoomMin!),
              ),
            )
          : 0
      if (walkWwCorr < 0.88) {
        buildContinuousNightLever({
          id: 'ns_bedtime_walk',
          variableKey: 'bedtime_walk',
          label: 'Bedtime walking duration',
          getValue: (c) =>
            c.nightScoreBreakdown?.bedtimeWalkMin ??
            (c.firstAsleepTs !== null ? c.bedtimeCarryMin : null),
          roundStep: 5,
          minSpread: 10,
          formatLow: (cut) => `≤ ${fmtDur(cut)}`,
          formatHigh: (cut) => `> ${fmtDur(cut)}`,
          formatTodayVal: (v) => fmtDur(v),
          buildCopy: ({ winnerIsHigh, cut, winAvg, loseAvg }) => ({
            action: winnerIsHigh
              ? `Bedtime walk >${fmtDur(cut)}`
              : `Fade bedtime walking to ≤${fmtDur(cut)}`,
            whyText: `${winnerIsHigh ? 'Longer' : 'Shorter'} bedtime walks (${winnerIsHigh ? '>' : '≤'}${fmtDur(cut)}) score ${winAvg}/100 vs ${loseAvg}/100.`,
          }),
        })
      }
    }

    // 7. Categorical controllable routine levers (excluding active_day when collinear with daycare)
    const addBinaryRoutineLever = (opts: {
      id: string
      variableKey: string
      label: string
      extract: (c: ScoredCycle) => boolean | null
      labelTrue: string
      labelFalse: string
      actionTrue: string
      actionFalse: string
      whyBuilder: (winLabel: string, loseLabel: string, winAvg: number, loseAvg: number) => string
    }) => {
      const gTrue = scoredCycles.filter((c) => opts.extract(c) === true)
      const gFalse = scoredCycles.filter((c) => opts.extract(c) === false)
      if (gTrue.length < minCatSide || gFalse.length < minCatSide) return
      const avgT = mean(gTrue.map((c) => c.nightScore))!
      const avgF = mean(gFalse.map((c) => c.nightScore))!
      const winTrue = avgT >= avgF
      const winGroup = winTrue ? gTrue : gFalse
      const loseGroup = winTrue ? gFalse : gTrue
      const winLbl = winTrue ? opts.labelTrue : opts.labelFalse
      const loseLbl = winTrue ? opts.labelFalse : opts.labelTrue
      const winAvg = Math.round(winTrue ? avgT : avgF)
      const loseAvg = Math.round(winTrue ? avgF : avgT)

      let todayObservedState: boolean | null = null
      let todayNote: string | null = null
      if (liveTodayCycle) {
        const tv = opts.extract(liveTodayCycle as ScoredCycle)
        if (tv !== null) {
          todayObservedState = winTrue ? tv : !tv
          todayNote = `Today: ${tv ? opts.labelTrue : opts.labelFalse}`
        }
      }

      registerNightScoreSplit({
        id: opts.id,
        variableKey: opts.variableKey,
        label: opts.label,
        winGroup,
        loseGroup,
        winningLabel: winLbl,
        losingLabel: loseLbl,
        action: winTrue ? opts.actionTrue : opts.actionFalse,
        whyText: opts.whyBuilder(winLbl, loseLbl, winAvg, loseAvg),
        proofFormula: `${winLbl} (${winAvg}/100, n=${winGroup.length}) vs ${loseLbl} (${loseAvg}/100, n=${loseGroup.length})`,
        todayObservedState,
        todayNote,
      })
    }

    if (!activeDayCollinearWithDaycare) {
      addBinaryRoutineLever({
        id: 'ns_active_day',
        variableKey: 'active_day',
        label: 'Outdoors / active day',
        extract: (c) => (c.activeDay === undefined ? null : c.activeDay),
        labelTrue: 'Active day',
        labelFalse: 'Quiet day',
        actionTrue: 'Prioritize outdoor active play during the day',
        actionFalse: 'Keep stimulation calmer before evening',
        whyBuilder: (w, l, wa, la) => `${w} nights score ${wa}/100 vs ${la}/100 on ${l.toLowerCase()}s.`,
      })
    }

    addBinaryRoutineLever({
      id: 'ns_dinner_well',
      variableKey: 'dinner_well',
      label: 'Dinner intake',
      extract: (c) => (c.dinnerIntake === undefined ? null : c.dinnerIntake === 'well'),
      labelTrue: 'Ate well',
      labelFalse: 'Light/normal',
      actionTrue: 'Aim for a filling dinner or bedtime snack',
      actionFalse: 'Keep dinner light-to-normal before bed',
      whyBuilder: (w, l, wa, la) => `${w} dinners score ${wa}/100 vs ${la}/100 (${l}).`,
    })

    addBinaryRoutineLever({
      id: 'ns_bath_afternoon',
      variableKey: 'bath_afternoon',
      label: 'Afternoon bath',
      extract: (c) => (c.bathTime === undefined ? null : c.bathTime === 'afternoon'),
      labelTrue: 'Afternoon bath',
      labelFalse: 'No PM bath',
      actionTrue: 'Include a warm afternoon bath in wind-down',
      actionFalse: 'Skip afternoon bath on high-energy evenings',
      whyBuilder: (w, l, wa, la) => `${w} nights score ${wa}/100 vs ${la}/100 (${l}).`,
    })
  }

  const tierRank = (t: NightScoreMaximizer['tier']) =>
    t === 'solid' ? 0 : t === 'promising' ? 1 : 2

  const dedupedMaximizers: NightScoreMaximizer[] = []
  const seenMaxVars = new Set<string>()
  for (const m of [...maximizerCandidates].sort((a, b) => {
    const tr = tierRank(a.tier) - tierRank(b.tier)
    if (tr !== 0) return tr
    if (Math.abs(a.pValue - b.pValue) > 0.005) return a.pValue - b.pValue
    return b.scoreLiftPts - a.scoreLiftPts
  })) {
    if (seenMaxVars.has(m.variableKey)) continue
    seenMaxVars.add(m.variableKey)
    dedupedMaximizers.push(m)
    if (dedupedMaximizers.length >= 4) break
  }

  const dedupedSimulatorFactors: NightScoreSimulatorFactor[] = []
  const seenSimVars = new Set<string>()
  for (const sf of [...simulatorCandidates].sort((a, b) => b.scoreLiftPts - a.scoreLiftPts)) {
    if (seenSimVars.has(sf.variableKey)) continue
    seenSimVars.add(sf.variableKey)
    dedupedSimulatorFactors.push(sf)
    if (dedupedSimulatorFactors.length >= 6) break
  }

  const nightScore: NightScoreAnalysis = {
    scoredNights: scoredNightsCount,
    latestNight: latestScoreNight,
    avgScore,
    medianScore,
    recent7dAvg,
    priorAvg,
    trendDelta,
    bestScore,
    greatNightCount,
    straightThroughCount,
    avgBedtimePtsLost,
    avgWakingPtsLost,
    wakingLeakSharePct,
    bedtimeLeakSharePct,
    biggestPointLeak,
    series: scoreSeries,
    maximizers: dedupedMaximizers,
    blueprint,
    simulatorFactors: dedupedSimulatorFactors,
    baselineScore: avgScore,
    baselineWalkedWakes,
    baselineBedtimeWalkMin,
  }

  // Sleep Improvement Coaching (Anchors, Walking-to-Solo Progress, 5-Night Experiment)
  const recentAnchorWindow = cycles.slice(-14)
  const anchors: ScheduleStabilityAnchor[] = []
  const buildAnchor = (
    id: ScheduleStabilityAnchor['id'],
    label: string,
    vals: number[],
    fmt: (v: number) => string,
  ) => {
    if (vals.length < 3) return
    const med = Math.round(median(vals)!)
    const sd = sampleStd(vals)
    const q25 = quantile(vals, 0.25)
    const q75 = quantile(vals, 0.75)
    const spreadMin = Math.round(sd ?? (q75 !== null && q25 !== null ? (q75 - q25) / 2 : 0))
    const status: ScheduleStabilityAnchor['status'] =
      spreadMin <= 25 ? 'steady' : spreadMin <= 45 ? 'moderate' : 'shifting'
    anchors.push({
      id,
      label,
      medianLabel: fmt(med),
      spreadMin,
      status,
      sampleCount: vals.length,
    })
  }

  buildAnchor(
    'morning_wake',
    'Morning wake',
    recentAnchorWindow.map((c) => c.morningWakeClockMin).filter((v): v is number => v !== null),
    fmtClockMin,
  )
  buildAnchor(
    'nap_start',
    'Nap start',
    recentAnchorWindow
      .filter((c) => c.naps.length > 0)
      .map((c) => getClockMinutes(c.naps[0].startTs, tz)),
    fmtClockMin,
  )
  buildAnchor(
    'bedtime_asleep',
    'Fell asleep',
    recentAnchorWindow.map((c) => c.firstAsleepMinFromNoon).filter((v): v is number => v !== null),
    fmtMinFromNoonClock,
  )

  let anchorTakeaway: string | null = null
  if (anchors.length > 0) {
    const widest = [...anchors].sort((a, b) => b.spreadMin - a.spreadMin)[0]
    anchorTakeaway =
      widest.spreadMin > 30
        ? `${widest.label} swings ±${widest.spreadMin}m — anchoring it within ±20m makes daytime sleep pressure far more predictable.`
        : `Wake, nap, and sleep times stay steady (±${widest.spreadMin}m max swing) — strong circadian foundation.`
  }

  const soloWakingsTotal = scoredCycles.reduce(
    (sum, c) => sum + c.nightScoreBreakdown.soloWakingCount,
    0,
  )
  const soloBedtimesTotal = scoredCycles.filter(
    (c) => c.nightScoreBreakdown.bedtimeWalkMin === 0 && c.firstAsleepCarried === false,
  ).length

  let recentBedtimeWalkMin: number | null = null
  let priorBedtimeWalkMin: number | null = null
  let bedtimeWalkDeltaMin: number | null = null
  let recentWalkedWakesPerNight: number | null = null
  let priorWalkedWakesPerNight: number | null = null

  if (scoredNightsCount >= 8) {
    const rc = scoredNightsCount >= 10 ? 7 : 5
    const rec = scoredCycles.slice(-rc)
    const pri = scoredCycles.slice(0, -rc)
    recentBedtimeWalkMin = Math.round(mean(rec.map((c) => c.nightScoreBreakdown.bedtimeWalkMin))!)
    priorBedtimeWalkMin = Math.round(mean(pri.map((c) => c.nightScoreBreakdown.bedtimeWalkMin))!)
    bedtimeWalkDeltaMin = recentBedtimeWalkMin - priorBedtimeWalkMin
    recentWalkedWakesPerNight =
      Math.round(mean(rec.map((c) => c.nightScoreBreakdown.walkedWakingCount))! * 10) / 10
    priorWalkedWakesPerNight =
      Math.round(mean(pri.map((c) => c.nightScoreBreakdown.walkedWakingCount))! * 10) / 10
  } else if (scoredNightsCount >= 1) {
    recentBedtimeWalkMin = Math.round(
      mean(scoredCycles.map((c) => c.nightScoreBreakdown.bedtimeWalkMin))!,
    )
    recentWalkedWakesPerNight =
      Math.round(mean(scoredCycles.map((c) => c.nightScoreBreakdown.walkedWakingCount))! * 10) / 10
  }

  let weaningTakeaway: string | null = null
  if (bedtimeWalkDeltaMin !== null && bedtimeWalkDeltaMin <= -5) {
    weaningTakeaway = `Bedtime walking dropped ${Math.abs(bedtimeWalkDeltaMin)}m (${priorBedtimeWalkMin}m → ${recentBedtimeWalkMin}m) — great momentum toward solo settling.`
  } else if (soloWakingsTotal > 0) {
    weaningTakeaway = `${soloWakingsTotal} solo night resettle${soloWakingsTotal === 1 ? '' : 's'} logged (0 score cost). Waiting 5–10m before picking up protects her self-settling.`
  } else if (recentBedtimeWalkMin !== null && recentBedtimeWalkMin >= 15) {
    weaningTakeaway = `Bedtime walking averages ${recentBedtimeWalkMin}m. Pausing 3–5m earlier so she finishes falling asleep in bed protects both bedtime and overnight score.`
  } else if (recentBedtimeWalkMin === 0 && scoredNightsCount >= 2) {
    weaningTakeaway = `She is settling at bedtime without walking — protecting calm wind-downs keeps straight-through nights steady.`
  }

  let experiment: SleepExperimentCard | null = null
  if (scoredNightsCount >= 4) {
    const topMax = dedupedMaximizers[0]
    if (topMax) {
      const focusArea: SleepExperimentCard['focusArea'] =
        topMax.bedtimeWalkSavedMin > topMax.wakingsSaved * 20
          ? 'bedtime'
          : topMax.variableKey === 'morning_wake' || topMax.variableKey === 'nap_length'
            ? 'schedule'
            : 'wakings'
      experiment = {
        title: `5-Night Test: ${topMax.action}`,
        focusArea,
        protocol: `${topMax.action} for 5 consecutive nights (${topMax.winningLabel} vs ${topMax.losingLabel}). Keep other habits unchanged.`,
        expectedLiftLabel: `+${topMax.scoreLiftPts} pts/night`,
        successMetric: `Night Score avg (currently ${avgScore ?? '—'}/100) & walked wakes`,
      }
    } else if (biggestPointLeak === 'wakings') {
      experiment = {
        title: '5-Night Test: Wait 5–10m on Brief Stirrings',
        focusArea: 'wakings',
        protocol:
          'When she wakes overnight, pause 5–10m before picking up to walk so brief resettles stay solo (0 score penalty).',
        expectedLiftLabel: '+15 pts per solo settle',
        successMetric: 'Walked wakes/night & Night Score avg',
      }
    } else if (biggestPointLeak === 'bedtime') {
      experiment = {
        title: '5-Night Test: Fade Bedtime Walking Earlier',
        focusArea: 'bedtime',
        protocol:
          'Wait closer to her sleepy window before entering the room, then put down drowsy-but-awake before she is fully out.',
        expectedLiftLabel: '+5 to +10 pts/night',
        successMetric: 'Bedtime walking minutes & Night Score avg',
      }
    }
  }

  const coaching: SleepCoachingSummary = {
    anchors,
    anchorTakeaway,
    recentBedtimeWalkMin,
    priorBedtimeWalkMin,
    bedtimeWalkDeltaMin,
    recentWalkedWakesPerNight,
    priorWalkedWakesPerNight,
    soloWakingsTotal,
    soloBedtimesTotal,
    weaningTakeaway,
    experiment,
  }

  // ========================================================================
  // 2yo Pediatric Sleep Intelligence: Phenotypes, Association Audit, Debt, Circadian Split
  // ========================================================================
  const phenotypeBucketsRaw: Record<
    'early_cycle' | 'mid_night' | 'early_morning',
    { wasos: number[]; carries: number[] }
  > = {
    early_cycle: { wasos: [], carries: [] },
    mid_night: { wasos: [], carries: [] },
    early_morning: { wasos: [], carries: [] },
  }
  for (const c of completed) {
    for (const w of c.wakings) {
      const ph = w.phenotype ?? 'mid_night'
      phenotypeBucketsRaw[ph].wasos.push(w.wasoMin)
      phenotypeBucketsRaw[ph].carries.push(w.carryMin)
    }
  }
  const totalPhenoWaso =
    phenotypeBucketsRaw.early_cycle.wasos.reduce((a, b) => a + b, 0) +
    phenotypeBucketsRaw.mid_night.wasos.reduce((a, b) => a + b, 0) +
    phenotypeBucketsRaw.early_morning.wasos.reduce((a, b) => a + b, 0)
  const totalPhenoCount =
    phenotypeBucketsRaw.early_cycle.wasos.length +
    phenotypeBucketsRaw.mid_night.wasos.length +
    phenotypeBucketsRaw.early_morning.wasos.length

  const makePhenoBucket = (
    id: WakingPhenotypeBucket['id'],
    label: string,
    windowLabel: string,
    causeHint: string,
  ): WakingPhenotypeBucket => {
    const raw = phenotypeBucketsRaw[id]
    const sumWaso = raw.wasos.reduce((a, b) => a + b, 0)
    return {
      id,
      label,
      windowLabel,
      count: raw.wasos.length,
      totalWasoMin: sumWaso,
      sharePct: totalPhenoWaso > 0 ? Math.round((sumWaso / totalPhenoWaso) * 100) : 0,
      medianWasoMin: raw.wasos.length > 0 ? Math.round(median(raw.wasos)!) : null,
      medianCarryMin: raw.carries.length > 0 ? Math.round(median(raw.carries)!) : null,
      causeHint,
    }
  }

  const phenoBuckets: WakingPhenotypeBucket[] = [
    makePhenoBucket(
      'early_cycle',
      'Early-cycle',
      '2–3.7h post-onset',
      'Overtiredness, discomfort, or habit check-in between first deep-sleep cycles.',
    ),
    makePhenoBucket(
      'mid_night',
      'Mid-night split',
      '01:00–04:00',
      'Classic 2yo under-tiredness / sleep-pressure mismatch (long awake window).',
    ),
    makePhenoBucket(
      'early_morning',
      'Early morning',
      '04:00–06:30',
      'Light REM sleep pressure drop, hunger, cold room, or dawn noise.',
    ),
  ]

  let dominantPhenotype: WakingPhenotypeSummary['dominantPhenotype'] = null
  let prescriptionTitle: string | null = null
  let prescriptionBody: string | null = null
  if (totalPhenoCount > 0) {
    const sortedPh = [...phenoBuckets].sort((a, b) => b.totalWasoMin - a.totalWasoMin)
    dominantPhenotype = sortedPh[0].id
    if (dominantPhenotype === 'mid_night') {
      prescriptionTitle = `Mid-night split nights drive ${sortedPh[0].sharePct}% of awake time`
      prescriptionBody =
        'Protect a longer morning wake window (WW1), cap long daycare naps, or trim total time in bed so sleep pressure stays strong past 02:00.'
    } else if (dominantPhenotype === 'early_cycle') {
      prescriptionTitle = `Early-cycle wakes drive ${sortedPh[0].sharePct}% of awake time`
      prescriptionBody =
        'Check for overtiredness, teething/discomfort, or bedtime sleep associations (walking to sleep → expecting walking at the first cycle transition).'
    } else {
      prescriptionTitle = `Early-morning wakes drive ${sortedPh[0].sharePct}% of awake time`
      prescriptionBody =
        'Try a slightly fuller dinner or bedtime snack, verify blackout/temperature, and keep the room dark until target wake time.'
    }
  }
  const wakingPhenotypes: WakingPhenotypeSummary = {
    totalWakings: totalPhenoCount,
    buckets: phenoBuckets,
    dominantPhenotype,
    prescriptionTitle,
    prescriptionBody,
  }

  // Sleep-onset association audit (Naps vs Bedtime vs Overnight)
  const allNaps = cycles.flatMap((c) => c.naps)
  const napTotal = allNaps.length
  const napSoloCount = allNaps.filter((n) => !n.carried).length
  const napSoloPct = napTotal > 0 ? Math.round((napSoloCount / napTotal) * 100) : null

  const bedCycles = completed.filter((c) => c.firstAsleepCarried !== null)
  const bedtimeTotal = bedCycles.length
  const bedtimeSoloCount = bedCycles.filter((c) => c.firstAsleepCarried === false).length
  const bedtimeSoloPct =
    bedtimeTotal > 0 ? Math.round((bedtimeSoloCount / bedtimeTotal) * 100) : null

  const allCompletedWakings = completed.flatMap((c) => c.wakings)
  const overnightTotal = allCompletedWakings.length
  const overnightSoloCount = allCompletedWakings.filter((w) => w.solo).length
  const overnightSoloPct =
    overnightTotal > 0 ? Math.round((overnightSoloCount / overnightTotal) * 100) : null

  const overnightWaits = allCompletedWakings
    .map((w) => w.waitBeforeCarryMin)
    .filter((v): v is number => v !== null)
  const recentWakings = completed.slice(-7).flatMap((c) => c.wakings)
  const priorWakings = completed.slice(0, Math.max(0, completed.length - 7)).flatMap((c) => c.wakings)
  const recentOvernightWaitMin = (() => {
    const arr = recentWakings.map((w) => w.waitBeforeCarryMin).filter((v): v is number => v !== null)
    return arr.length > 0 ? Math.round(median(arr)!) : null
  })()
  const priorOvernightWaitMin = (() => {
    const arr = priorWakings.map((w) => w.waitBeforeCarryMin).filter((v): v is number => v !== null)
    return arr.length > 0 ? Math.round(median(arr)!) : null
  })()

  const hasSkillParadox =
    napSoloPct !== null &&
    bedtimeSoloPct !== null &&
    napTotal >= 3 &&
    bedtimeTotal >= 3 &&
    napSoloPct - bedtimeSoloPct >= 40

  let assocTakeaway: string | null = null
  if (hasSkillParadox) {
    assocTakeaway = `She already falls asleep solo for ${napSoloPct}% of naps (${napSoloCount}/${napTotal}), but only ${bedtimeSoloPct}% of bedtimes (${bedtimeSoloCount}/${bedtimeTotal}). The skill is already there — bedtime is a fading opportunity.`
  } else if (bedtimeSoloPct !== null && overnightSoloPct !== null && bedtimeTotal >= 3) {
    assocTakeaway = `${bedtimeSoloPct}% of bedtimes and ${overnightSoloPct}% of night resettles happen solo. Pausing 3–5 min before picking up builds self-settling.`
  }

  const associationAudit: SleepAssociationAudit = {
    napSoloPct,
    napTotal,
    napSoloCount,
    bedtimeSoloPct,
    bedtimeTotal,
    bedtimeSoloCount,
    overnightSoloPct,
    overnightTotal,
    overnightSoloCount,
    bedtimeMedianWaitMin:
      carryingBreakdown.bedtimeMedianWaitMin !== null
        ? Math.round(carryingBreakdown.bedtimeMedianWaitMin)
        : null,
    bedtimeMedianCarryMin:
      carryingBreakdown.bedtimeMedianCarryMin !== null
        ? Math.round(carryingBreakdown.bedtimeMedianCarryMin)
        : null,
    overnightMedianWaitMin:
      overnightWaits.length > 0 ? Math.round(median(overnightWaits)!) : null,
    recentOvernightWaitMin,
    priorOvernightWaitMin,
    hasSkillParadox,
    takeaway: assocTakeaway,
  }

  // Rolling 2-day Sleep Debt & Pre-Bed 24h Sleep Load
  const debtCycles = [...cycles].reverse()
  const latestWithDebt = debtCycles.find(
    (c) => c.rolling2DaySleepDebtMin !== null && c.rolling2DaySleepDebtMin !== undefined,
  )
  const latestWithPreBed = debtCycles.find(
    (c) => c.preBed24hSleepMin !== null && c.preBed24hSleepMin !== undefined,
  )
  const debtCarryTest = bivariateTests.find((t) => t.id === 'prior2d_sleep_to_bed_carry')
  const latest2DayDebtMin = latestWithDebt?.rolling2DaySleepDebtMin ?? null
  const latestPreBed24hLoadMin = latestWithPreBed?.preBed24hSleepMin ?? null
  const debtWasoPairs = completed.filter(
    (c) => c.rolling2DaySleepDebtMin !== null && c.rolling2DaySleepDebtMin !== undefined && c.wasoMin !== null,
  )
  const debtToWasoRho =
    debtWasoPairs.length >= 5
      ? Math.round(
          spearman(
            debtWasoPairs.map((c) => c.rolling2DaySleepDebtMin!),
            debtWasoPairs.map((c) => c.wasoMin!),
          ) * 100,
        ) / 100
      : null

  let debtStatusLabel = 'Balanced'
  let debtTakeaway: string | null = null
  if (latest2DayDebtMin !== null) {
    if (latest2DayDebtMin >= 45) {
      debtStatusLabel = `${fmtDur(latest2DayDebtMin)} deficit`
      debtTakeaway = `Running ~${fmtDur(latest2DayDebtMin)} below her typical 2-day sleep (${total24hMed !== null ? fmtDur(total24hMed) : '11h'}/day). Watch for overtired bedtime resistance tonight.`
    } else if (latest2DayDebtMin <= -45) {
      debtStatusLabel = `${fmtDur(Math.abs(latest2DayDebtMin))} surplus`
      debtTakeaway = `Well-rested (+${fmtDur(Math.abs(latest2DayDebtMin))} over 2 days). Prioritize full wake windows today to avoid mid-night split wakes.`
    } else {
      debtStatusLabel = 'Balanced'
      debtTakeaway = `Recent 2-day sleep sits right on her ~${total24hMed !== null ? fmtDur(total24hMed) : '11h'}/day baseline.`
    }
  }
  const sleepDebt: SleepDebtSummary = {
    personal24hBudgetMin: total24hMed !== null ? Math.round(total24hMed) : null,
    latest2DayDebtMin,
    latestPreBed24hLoadMin,
    debtToBedCarryRho: debtCarryTest ? Math.round(debtCarryTest.rho * 100) / 100 : null,
    debtToWasoRho,
    statusLabel: debtStatusLabel,
    takeaway: debtTakeaway,
  }

  // Circadian Split: Weekday vs Weekend + Wake/Bedtime Regularity SD
  const buildDayTypeStats = (rows: CanonicalSleepCycle[]): CircadianDayTypeStats => {
    const scoresList = rows.map((c) => c.nightScore).filter((v): v is number => v !== null)
    const wasoList = rows.map((c) => c.wasoMin).filter((v): v is number => v !== null)
    const napList = rows.filter((c) => c.napCount > 0).map((c) => c.totalNapMin)
    const wakeList = rows.map((c) => c.morningWakeClockMin).filter((v): v is number => v !== null)
    const daList = rows.map((c) => c.totalDayAwakeMin).filter((v): v is number => v !== null)
    return {
      count: rows.length,
      avgScore: scoresList.length > 0 ? Math.round(mean(scoresList)! * 10) / 10 : null,
      medianWasoMin: wasoList.length > 0 ? Math.round(median(wasoList)!) : null,
      medianNapMin: napList.length > 0 ? Math.round(median(napList)!) : null,
      medianWakeClockMin: wakeList.length > 0 ? Math.round(median(wakeList)!) : null,
      medianDayAwakeMin: daList.length > 0 ? Math.round(median(daList)!) : null,
    }
  }
  const weekdayRows = completed.filter((c) => !c.isWeekend)
  const weekendRows = completed.filter((c) => c.isWeekend)
  const wdStats = buildDayTypeStats(weekdayRows)
  const weStats = buildDayTypeStats(weekendRows)
  const scoreGapPts =
    weStats.avgScore !== null && wdStats.avgScore !== null
      ? Math.round((weStats.avgScore - wdStats.avgScore) * 10) / 10
      : null
  const wasoGapMin =
    weStats.medianWasoMin !== null && wdStats.medianWasoMin !== null
      ? Math.round(weStats.medianWasoMin - wdStats.medianWasoMin)
      : null
  const allWakeClocks = completed
    .map((c) => c.morningWakeClockMin)
    .filter((v): v is number => v !== null)
  const allAsleepClocks = completed
    .map((c) => c.firstAsleepMinFromNoon)
    .filter((v): v is number => v !== null)
  const wakeRegularitySdMin = allWakeClocks.length >= 3 ? Math.round(sampleStd(allWakeClocks) ?? 0) : null
  const bedtimeRegularitySdMin =
    allAsleepClocks.length >= 3 ? Math.round(sampleStd(allAsleepClocks) ?? 0) : null

  let circTakeaway: string | null = null
  if (scoreGapPts !== null && Math.abs(scoreGapPts) >= 10 && weStats.count >= 2 && wdStats.count >= 2) {
    const better = scoreGapPts > 0 ? 'Weekends' : 'Weekdays'
    const gapAbs = Math.abs(Math.round(scoreGapPts))
    circTakeaway = `${better} average +${gapAbs} Night Score pts higher (${weStats.avgScore} vs ${wdStats.avgScore}) — likely driven by shorter naps and steadier morning wake pressure.`
  } else if (wakeRegularitySdMin !== null) {
    circTakeaway =
      wakeRegularitySdMin <= 25
        ? `Morning wakes stay tight (±${wakeRegularitySdMin}m SD) — great circadian anchor.`
        : `Morning wake varies ±${wakeRegularitySdMin}m — holding a 30-min wake window stabilizes nap and night timing.`
  }
  const circadianSplit: CircadianSplitSummary = {
    weekday: wdStats,
    weekend: weStats,
    scoreGapPts,
    wasoGapMin,
    wakeRegularitySdMin,
    bedtimeRegularitySdMin,
    takeaway: circTakeaway,
  }

  const adaptive = computeAdaptiveSleepSummary(cycles, { timezone: tz, seed: seedBase })

  return {
    completeNights: completed.length,
    totalCycles: cycles.length,
    inProgressNightDateKey: inProgress?.dateKey ?? null,
    sleepPressure,
    carryingBreakdown,
    sleepBudget,
    wakingClock,
    wakingPhenotypes,
    associationAudit,
    sleepDebt,
    circadianSplit,
    effortSeries,
    bivariateTests,
    factorComparisons,
    recommendations: [],
    insights: [],
    recentTrend,
    tonightPlan,
    napNightBuckets,
    settingComparison,
    trackedFactors,
    wakingDriverThresholdMin,
    avgWakingsPerNight,
    nightScore,
    coaching,
    adaptive,
  }
}

export function analyzeAdultMoodTier1(
  days: NormalizedAdultDay[],
  residuals: WithinDayMoodResidual[],
  moodsByDay: Map<string, MoodEntry[]>,
  options?: { seed?: number },
): AdultMoodAnalysis {
  const seedBase = options?.seed ?? 20261208
  const trackedDays = days.filter((d) => d.checkinCount > 0)
  const counts = trackedDays.map((d) => d.checkinCount)

  const dayWeightedMoodMean = mean(trackedDays.map((d) => d.moodMean!))
  const dayWeightedEnergyMean = mean(trackedDays.map((d) => d.energyMean!))
  const rawCheckinMoodMean = mean(residuals.map((r) => r.entry.mood))
  const rawCheckinEnergyMean = mean(residuals.map((r) => r.entry.energy))

  const amPmMoodDeltas = trackedDays
    .map((d) => d.morningToEveningMoodDelta)
    .filter((v): v is number => v !== null)
  const amPmEnergyDeltas = trackedDays
    .map((d) => d.morningToEveningEnergyDelta)
    .filter((v): v is number => v !== null)

  const todSpecs: { bucket: AdultTimeOfDay; label: string; windowLabel: string }[] = [
    { bucket: 'morning', label: 'Morning', windowLabel: '05:00–11:59' },
    { bucket: 'afternoon', label: 'Afternoon', windowLabel: '12:00–16:59' },
    { bucket: 'evening', label: 'Evening', windowLabel: '17:00–23:59' },
    { bucket: 'late_night', label: 'Late night', windowLabel: '00:00–04:59' },
  ]

  // Equal weight per day within each time-of-day window so 9-checkin days do not dominate!
  const timeOfDay: AdultTimeOfDaySummary[] = todSpecs.map((spec) => {
    const matchingResiduals = residuals.filter((r) => r.timeOfDay === spec.bucket)
    const byDay = new Map<string, WithinDayMoodResidual[]>()
    for (const r of matchingResiduals) {
      const list = byDay.get(r.dateKey)
      if (list) list.push(r)
      else byDay.set(r.dateKey, [r])
    }
    const dayMoods = Array.from(byDay.values()).map(
      (arr) => arr.reduce((s, x) => s + x.entry.mood, 0) / arr.length,
    )
    const dayEnergies = Array.from(byDay.values()).map(
      (arr) => arr.reduce((s, x) => s + x.entry.energy, 0) / arr.length,
    )
    return {
      bucket: spec.bucket,
      label: spec.label,
      windowLabel: spec.windowLabel,
      checkinCount: matchingResiduals.length,
      dayCount: byDay.size,
      moodMean: mean(dayMoods),
      energyMean: mean(dayEnergies),
    }
  })

  // Explicit exercise pre/post shift (ONLY check-ins explicitly marked before/after or linkedActivityId!)
  const explicitPairs: { beforeM: number; afterM: number; beforeE: number; afterE: number; hourDiff: number }[] = []
  for (const dk of Array.from(moodsByDay.keys()).sort()) {
    const ms = moodsByDay.get(dk) ?? []
    const before = ms.filter((m) => m.exerciseContext === 'before_exercise')
    const after = ms.filter(
      (m) => m.exerciseContext === 'after_exercise' || Boolean(m.linkedActivityId),
    )
    if (before.length > 0 && after.length > 0) {
      const beforeHour =
        before.reduce((s, m) => s + new Date(m.timestamp).getHours(), 0) / before.length
      const afterHour =
        after.reduce((s, m) => s + new Date(m.timestamp).getHours(), 0) / after.length
      explicitPairs.push({
        beforeM: before.reduce((s, m) => s + m.mood, 0) / before.length,
        afterM: after.reduce((s, m) => s + m.mood, 0) / after.length,
        beforeE: before.reduce((s, m) => s + m.energy, 0) / before.length,
        afterE: after.reduce((s, m) => s + m.energy, 0) / after.length,
        hourDiff: Math.abs(afterHour - beforeHour),
      })
    }
  }

  const explicitExerciseShift =
    explicitPairs.length > 0
      ? {
          pairedDays: explicitPairs.length,
          beforeMood: mean(explicitPairs.map((p) => p.beforeM))!,
          afterMood: mean(explicitPairs.map((p) => p.afterM))!,
          moodLift: mean(explicitPairs.map((p) => p.afterM - p.beforeM))!,
          beforeEnergy: mean(explicitPairs.map((p) => p.beforeE))!,
          afterEnergy: mean(explicitPairs.map((p) => p.afterE))!,
          energyLift: mean(explicitPairs.map((p) => p.afterE - p.beforeE))!,
          confoundedByTimeOfDay: explicitPairs.some((p) => p.hourDiff >= 3),
        }
      : null

  const baselines: AdultBaselineSummary = {
    trackedDays: trackedDays.length,
    totalCheckins: residuals.length,
    multiCheckinDays: trackedDays.filter((d) => d.checkinCount >= 2).length,
    minCheckinsPerDay: counts.length > 0 ? Math.min(...counts) : 0,
    maxCheckinsPerDay: counts.length > 0 ? Math.max(...counts) : 0,
    dayWeightedMoodMean,
    dayWeightedEnergyMean,
    rawCheckinMoodMean,
    rawCheckinEnergyMean,
    morningToEveningMoodDelta: mean(amPmMoodDeltas),
    morningToEveningEnergyDelta: mean(amPmEnergyDeltas),
    timeOfDay,
    explicitExerciseShift,
  }

  const tagFixedEffects: TagFixedEffectResult[] = []
  const habitEffects: AdultHabitEffectResult[] = []

  // Gate statistical inference at >= 5 tracked mood days (Tier 1+)
  if (trackedDays.length >= 5) {
    const allTags = Array.from(new Set(trackedDays.flatMap((d) => d.uniqueTags))).sort()

    for (let tIdx = 0; tIdx < allTags.length; tIdx++) {
      const tag = allTags[tIdx]
      const feMood = withinDayFixedEffectsTag(moodsByDay, tag, 'mood', {
        seed: seedBase + 200 + tIdx,
      })
      const feEnergy = withinDayFixedEffectsTag(moodsByDay, tag, 'energy', {
        seed: seedBase + 300 + tIdx,
      })

      const daysWith = trackedDays.filter((d) => d.uniqueTags.includes(tag))
      const daysWithout = trackedDays.filter((d) => !d.uniqueTags.includes(tag))
      const hasDayContrast = daysWith.length >= 2 && daysWithout.length >= 2

      if (feMood.contrastDays === 0 && !hasDayContrast) continue

      const dayLevelMoodDelta = hasDayContrast
        ? mean(daysWith.map((d) => d.moodMean!))! - mean(daysWithout.map((d) => d.moodMean!))!
        : null
      const dayLevelEnergyDelta = hasDayContrast
        ? mean(daysWith.map((d) => d.energyMean!))! - mean(daysWithout.map((d) => d.energyMean!))!
        : null

      const dissociationDelta =
        feMood.beta !== null && feEnergy.beta !== null ? feMood.beta - feEnergy.beta : null

      // Pick strongest p-value between mood FE and energy FE for confidence classification
      const bestP =
        feMood.pValue !== null && feEnergy.pValue !== null
          ? feMood.pValue <= feEnergy.pValue
            ? {
                p: feMood.pValue,
                ciL: feMood.ciLow,
                ciH: feMood.ciHigh,
                beta: feMood.beta!,
              }
            : {
                p: feEnergy.pValue,
                ciL: feEnergy.ciLow,
                ciH: feEnergy.ciHigh,
                beta: feEnergy.beta!,
              }
          : null

      const confidence = bestP
        ? classifyConfidence({
            n: feMood.taggedCheckins,
            pValue: bestP.p,
            ciLow: bestP.ciL,
            ciHigh: bestP.ciH,
            meaningfulEffect: Math.abs(bestP.beta) >= 0.35,
            strongEffect: Math.abs(bestP.beta) >= 0.5 && feMood.contrastDays >= 4,
          })
        : 'early'

      tagFixedEffects.push({
        tagId: tag,
        tagLabel: ADULT_TAG_LABELS[tag] ?? tag.replace(/_/g, ' '),
        contrastDays: feMood.contrastDays,
        taggedCheckins: feMood.taggedCheckins,
        totalDaysPresent: daysWith.length,
        moodFeBeta: feMood.beta,
        moodFeCiLow: feMood.ciLow,
        moodFeCiHigh: feMood.ciHigh,
        moodFePValue: feMood.pValue,
        moodFePMethod: feMood.pMethod,
        energyFeBeta: feEnergy.beta,
        energyFeCiLow: feEnergy.ciLow,
        energyFeCiHigh: feEnergy.ciHigh,
        energyFePValue: feEnergy.pValue,
        energyFePMethod: feEnergy.pMethod,
        dissociationDelta,
        dayLevelMoodDelta,
        dayLevelEnergyDelta,
        dayLevelWithCount: daysWith.length,
        dayLevelWithoutCount: daysWithout.length,
        confidence,
      })
    }

    // Prioritize multi-day evidence (contrastDays >= 2) and signal-to-p strength over n=1 flukes
    tagFixedEffects.sort((a, b) => {
      const aMulti = a.contrastDays >= 2 ? 1 : 0
      const bMulti = b.contrastDays >= 2 ? 1 : 0
      if (aMulti !== bMulti) return bMulti - aMulti
      const minPA = Math.min(a.moodFePValue ?? 1, a.energyFePValue ?? 1)
      const minPB = Math.min(b.moodFePValue ?? 1, b.energyFePValue ?? 1)
      const magA = Math.max(
        Math.abs(a.moodFeBeta ?? a.dayLevelMoodDelta ?? 0),
        Math.abs(a.energyFeBeta ?? a.dayLevelEnergyDelta ?? 0),
      )
      const magB = Math.max(
        Math.abs(b.moodFeBeta ?? b.dayLevelMoodDelta ?? 0),
        Math.abs(b.energyFeBeta ?? b.dayLevelEnergyDelta ?? 0),
      )
      return magB / (minPB + 0.15) - magA / (minPA + 0.15)
    })

    // Day-level habit comparisons (equal day weights)
    const dayByKey = new Map(days.map((d) => [d.dateKey, d]))
    const habitSpecs: {
      id: string
      label: string
      directionLag: string
      predicate: (d: NormalizedAdultDay) => boolean
      seed: number
    }[] = [
      {
        id: 'same_day_move',
        label: 'Strength or Run Days',
        directionLag: 'Same day',
        predicate: (d) => d.hasMove,
        seed: seedBase + 401,
      },
      {
        id: 'same_day_restore',
        label: 'Stretch or Meditation Days',
        directionLag: 'Same day',
        predicate: (d) => d.hasRestore,
        seed: seedBase + 402,
      },
      {
        id: 'move_plus_restore',
        label: 'Move + Restore Combo Days',
        directionLag: 'Same day',
        predicate: (d) => d.hasMove && d.hasRestore,
        seed: seedBase + 403,
      },
      {
        id: 'prev_day_move',
        label: 'Next-Day After Exercise',
        directionLag: 'Next day',
        predicate: (d) => Boolean(dayByKey.get(addDaysToKey(d.dateKey, -1))?.hasMove),
        seed: seedBase + 404,
      },
      {
        id: 'prev_day_restore',
        label: 'Next-Day After Stretch / Meditation',
        directionLag: 'Next day',
        predicate: (d) => Boolean(dayByKey.get(addDaysToKey(d.dateKey, -1))?.hasRestore),
        seed: seedBase + 405,
      },
    ]

    for (const spec of habitSpecs) {
      const withGrp = trackedDays.filter(spec.predicate)
      const withoutGrp = trackedDays.filter((d) => !spec.predicate(d))
      if (withGrp.length < 2 || withoutGrp.length < 2) continue

      const wm = withGrp.map((d) => d.moodMean!)
      const wom = withoutGrp.map((d) => d.moodMean!)
      const we = withGrp.map((d) => d.energyMean!)
      const woe = withoutGrp.map((d) => d.energyMean!)

      const withMoodMean = mean(wm)!
      const withoutMoodMean = mean(wom)!
      const moodDelta = withMoodMean - withoutMoodMean
      const moodPerm = permutationGroupDiffP(wm, wom, { seed: spec.seed })
      const moodCi = bootstrapGroupDiffCI(wm, wom, { seed: spec.seed + 20 })

      const withEnergyMean = mean(we)!
      const withoutEnergyMean = mean(woe)!
      const energyDelta = withEnergyMean - withoutEnergyMean
      const energyPerm = permutationGroupDiffP(we, woe, { seed: spec.seed + 40 })
      const energyCi = bootstrapGroupDiffCI(we, woe, { seed: spec.seed + 60 })

      const useEnergy = energyPerm.pValue < moodPerm.pValue
      const confidence = classifyConfidence({
        n: trackedDays.length,
        pValue: useEnergy ? energyPerm.pValue : moodPerm.pValue,
        ciLow: useEnergy ? energyCi.low : moodCi.low,
        ciHigh: useEnergy ? energyCi.high : moodCi.high,
        meaningfulEffect: Math.abs(useEnergy ? energyDelta : moodDelta) >= 0.35,
        strongEffect: Math.abs(useEnergy ? energyDelta : moodDelta) >= 0.5,
      })

      habitEffects.push({
        id: spec.id,
        label: spec.label,
        directionLag: spec.directionLag,
        withDays: withGrp.length,
        withoutDays: withoutGrp.length,
        withMoodMean,
        withoutMoodMean,
        moodDelta,
        moodCiLow: moodCi.low,
        moodCiHigh: moodCi.high,
        moodPValue: moodPerm.pValue,
        moodPMethod: moodPerm.pMethod,
        withEnergyMean,
        withoutEnergyMean,
        energyDelta,
        energyCiLow: energyCi.low,
        energyCiHigh: energyCi.high,
        energyPValue: energyPerm.pValue,
        energyPMethod: energyPerm.pMethod,
        confidence,
      })
    }

    habitEffects.sort(
      (a, b) =>
        Math.max(Math.abs(b.moodDelta), Math.abs(b.energyDelta)) -
        Math.max(Math.abs(a.moodDelta), Math.abs(a.energyDelta)),
    )
  }

  return {
    baselines,
    days,
    residuals,
    tagFixedEffects,
    habitEffects,
    insights: [],
  }
}

export function analyzeCrossStreamTier1(
  pairs: CrossStreamPair[],
  options?: {
    seed?: number
    cycles?: CanonicalSleepCycle[]
    adultDays?: NormalizedAdultDay[]
  },
): CrossStreamAnalysis {
  const seedBase = options?.seed ?? 20261208
  const bivariateTests: BivariateStatResult[] = []
  let highVsLowWaso: CrossStreamGroupComparison | null = null

  if (pairs.length >= 5) {
    const specs: {
      id: string
      label: string
      xLabel: string
      yLabel: string
      directionLag: string
      extract: (p: CrossStreamPair) => { x: number; y: number } | null
      unitScale: number
      effectUnit: string
      minMeaningfulScaledEffect: number
      seed: number
    }[] = [
      {
        id: 'waso_to_parent_am_energy',
        label: 'Child WASO vs. parent next-morning energy',
        xLabel: 'Child WASO (min)',
        yLabel: 'Parent morning energy (1-5)',
        directionLag: 'Next morning',
        extract: (p) =>
          p.childCycle.wasoMin !== null && p.adultDay.morningEnergyMean !== null
            ? { x: p.childCycle.wasoMin, y: p.adultDay.morningEnergyMean }
            : null,
        unitScale: 60,
        effectUnit: 'energy pts per +60m WASO',
        minMeaningfulScaledEffect: 0.3,
        seed: seedBase + 501,
      },
      {
        id: 'waso_to_parent_daily_energy',
        label: 'Child WASO vs. parent next-day daily energy',
        xLabel: 'Child WASO (min)',
        yLabel: 'Parent daily mean energy (1-5)',
        directionLag: 'Next day',
        extract: (p) =>
          p.childCycle.wasoMin !== null && p.adultDay.energyMean !== null
            ? { x: p.childCycle.wasoMin, y: p.adultDay.energyMean }
            : null,
        unitScale: 60,
        effectUnit: 'energy pts per +60m WASO',
        minMeaningfulScaledEffect: 0.25,
        seed: seedBase + 502,
      },
      {
        id: 'waso_to_parent_daily_mood',
        label: 'Child WASO vs. parent next-day daily mood',
        xLabel: 'Child WASO (min)',
        yLabel: 'Parent daily mean mood (1-5)',
        directionLag: 'Next day',
        extract: (p) =>
          p.childCycle.wasoMin !== null && p.adultDay.moodMean !== null
            ? { x: p.childCycle.wasoMin, y: p.adultDay.moodMean }
            : null,
        unitScale: 60,
        effectUnit: 'mood pts per +60m WASO',
        minMeaningfulScaledEffect: 0.25,
        seed: seedBase + 503,
      },
      {
        id: 'waso_to_parent_activity_count',
        label: 'Child WASO vs. parent next-day activity volume',
        xLabel: 'Child WASO (min)',
        yLabel: 'Parent logged activities (count)',
        directionLag: 'Next day',
        extract: (p) =>
          p.childCycle.wasoMin !== null
            ? { x: p.childCycle.wasoMin, y: p.adultDay.activityCount }
            : null,
        unitScale: 60,
        effectUnit: 'sessions per +60m WASO',
        minMeaningfulScaledEffect: 0.5,
        seed: seedBase + 504,
      },
      {
        id: 'waso_to_parent_move',
        label: 'Child WASO vs. parent next-day workout adherence',
        xLabel: 'Child WASO (min)',
        yLabel: 'Completed Move session (0/1)',
        directionLag: 'Next day',
        extract: (p) =>
          p.childCycle.wasoMin !== null
            ? { x: p.childCycle.wasoMin, y: p.adultDay.hasMove ? 1 : 0 }
            : null,
        unitScale: 60,
        effectUnit: 'Move adherence per +60m WASO',
        minMeaningfulScaledEffect: 0.15,
        seed: seedBase + 505,
      },
      {
        id: 'overnight_carry_to_parent_am_energy',
        label: 'Overnight carrying duration vs. parent morning energy',
        xLabel: 'Child overnight carry (min)',
        yLabel: 'Parent morning energy (1-5)',
        directionLag: 'Next morning',
        extract: (p) =>
          p.childCycle.overnightCarryMin !== null && p.adultDay.morningEnergyMean !== null
            ? { x: p.childCycle.overnightCarryMin, y: p.adultDay.morningEnergyMean }
            : null,
        unitScale: 30,
        effectUnit: 'energy pts per +30m carry',
        minMeaningfulScaledEffect: 0.2,
        seed: seedBase + 506,
      },
      {
        id: 'wakings_to_parent_am_energy',
        label: 'Child waking count vs. parent morning energy',
        xLabel: 'Child night wakings (count)',
        yLabel: 'Parent morning energy (1-5)',
        directionLag: 'Next morning',
        extract: (p) =>
          p.childCycle.wakingCount !== null && p.adultDay.morningEnergyMean !== null
            ? { x: p.childCycle.wakingCount, y: p.adultDay.morningEnergyMean }
            : null,
        unitScale: 1,
        effectUnit: 'energy pts per +1 waking',
        minMeaningfulScaledEffect: 0.15,
        seed: seedBase + 507,
      },
      {
        id: 'night_sleep_to_parent_daily_energy',
        label: 'Child night sleep vs. parent next-day daily energy',
        xLabel: 'Child night sleep (min)',
        yLabel: 'Parent daily mean energy (1-5)',
        directionLag: 'Next day',
        extract: (p) =>
          p.childCycle.nightSleepMin !== null && p.adultDay.energyMean !== null
            ? { x: p.childCycle.nightSleepMin, y: p.adultDay.energyMean }
            : null,
        unitScale: 60,
        effectUnit: 'energy pts per +1h child sleep',
        minMeaningfulScaledEffect: 0.2,
        seed: seedBase + 508,
      },
    ]

    for (const spec of specs) {
      const extracted = pairs
        .map(spec.extract)
        .filter((v): v is { x: number; y: number } => v !== null)
      const res = runBivariateTest({
        ...spec,
        stream: 'cross_stream',
        pairs: extracted,
      })
      if (res) bivariateTests.push(res)
    }

    // Group comparison: Disrupted nights (WASO >= 45m) vs Calmer nights (WASO < 45m)
    const thresholdWasoMin = 45
    const highGrp = pairs.filter((p) => (p.childCycle.wasoMin ?? 0) >= thresholdWasoMin)
    const lowGrp = pairs.filter((p) => (p.childCycle.wasoMin ?? 0) < thresholdWasoMin)
    if (highGrp.length >= 2 && lowGrp.length >= 2) {
      const metricSpecs: {
        id: string
        label: string
        getVal: (p: CrossStreamPair) => number | null
        seedOffset: number
      }[] = [
        {
          id: 'parent_am_energy',
          label: 'Morning energy',
          getVal: (p) => p.adultDay.morningEnergyMean,
          seedOffset: 1,
        },
        {
          id: 'parent_daily_energy',
          label: 'Daily energy',
          getVal: (p) => p.adultDay.energyMean,
          seedOffset: 2,
        },
        {
          id: 'parent_daily_mood',
          label: 'Daily mood',
          getVal: (p) => p.adultDay.moodMean,
          seedOffset: 3,
        },
        {
          id: 'parent_move_rate',
          label: 'Worked out',
          getVal: (p) => (p.adultDay.hasMove ? 1 : 0),
          seedOffset: 4,
        },
        {
          id: 'parent_activity_count',
          label: 'Activities / day',
          getVal: (p) => p.adultDay.activityCount,
          seedOffset: 5,
        },
      ]

      const metrics = metricSpecs.map((mSpec) => {
        const hv = highGrp.map(mSpec.getVal).filter((v): v is number => v !== null)
        const lv = lowGrp.map(mSpec.getVal).filter((v): v is number => v !== null)
        if (hv.length < 2 || lv.length < 2) {
          return {
            id: mSpec.id,
            label: mSpec.label,
            highMean: mean(hv),
            lowMean: mean(lv),
            diff: hv.length > 0 && lv.length > 0 ? mean(hv)! - mean(lv)! : null,
            pValue: null,
            pMethod: 'none' as const,
            ciLow: null,
            ciHigh: null,
          }
        }
        const { pValue, pMethod } = permutationGroupDiffP(hv, lv, {
          seed: seedBase + 600 + mSpec.seedOffset,
        })
        const ci = bootstrapGroupDiffCI(hv, lv, {
          seed: seedBase + 620 + mSpec.seedOffset,
        })
        return {
          id: mSpec.id,
          label: mSpec.label,
          highMean: mean(hv)!,
          lowMean: mean(lv)!,
          diff: mean(hv)! - mean(lv)!,
          pValue,
          pMethod,
          ciLow: ci.low,
          ciHigh: ci.high,
        }
      })

      highVsLowWaso = {
        thresholdWasoMin,
        highWasoCount: highGrp.length,
        lowWasoCount: lowGrp.length,
        metrics,
      }
    }
  }

  let parentDayToChildNight: ParentDayToChildNightSummary | null = null
  if (options?.cycles && options?.adultDays) {
    const adultByKey = new Map(options.adultDays.map((d) => [d.dateKey, d]))
    const sameDayPairs = options.cycles
      .filter((c) => c.isCompleteNight)
      .map((c) => ({ cycle: c, adult: adultByKey.get(c.dateKey) ?? null }))
      .filter(
        (x): x is { cycle: CanonicalSleepCycle; adult: NormalizedAdultDay } =>
          x.adult !== null && (x.adult.checkinCount > 0 || x.adult.hasAnyActivity),
      )

    if (sameDayPairs.length >= 4) {
      const moodWaso = sameDayPairs.filter(
        (x) => x.adult.moodMean !== null && x.cycle.wasoMin !== null,
      )
      const moodScore = sameDayPairs.filter(
        (x) => x.adult.moodMean !== null && x.cycle.nightScore !== null,
      )
      const energyWaso = sameDayPairs.filter(
        (x) => x.adult.energyMean !== null && x.cycle.wasoMin !== null,
      )
      const energyScore = sameDayPairs.filter(
        (x) => x.adult.energyMean !== null && x.cycle.nightScore !== null,
      )
      const round2 = (v: number) => Math.round(v * 100) / 100

      const moodToWasoRho =
        moodWaso.length >= 5
          ? round2(
              spearman(
                moodWaso.map((x) => x.adult.moodMean!),
                moodWaso.map((x) => x.cycle.wasoMin!),
              ),
            )
          : null
      const moodToScoreRho =
        moodScore.length >= 5
          ? round2(
              spearman(
                moodScore.map((x) => x.adult.moodMean!),
                moodScore.map((x) => x.cycle.nightScore!),
              ),
            )
          : null
      const energyToWasoRho =
        energyWaso.length >= 5
          ? round2(
              spearman(
                energyWaso.map((x) => x.adult.energyMean!),
                energyWaso.map((x) => x.cycle.wasoMin!),
              ),
            )
          : null
      const energyToScoreRho =
        energyScore.length >= 5
          ? round2(
              spearman(
                energyScore.map((x) => x.adult.energyMean!),
                energyScore.map((x) => x.cycle.nightScore!),
              ),
            )
          : null

      const completedAll = options.cycles.filter((c) => c.isCompleteNight)
      const activeRows = completedAll.filter((c) => adultByKey.get(c.dateKey)?.hasAnyActivity)
      const restRows = completedAll.filter((c) => !adultByKey.get(c.dateKey)?.hasAnyActivity)
      const activeScores = activeRows.map((c) => c.nightScore).filter((v): v is number => v !== null)
      const restScores = restRows.map((c) => c.nightScore).filter((v): v is number => v !== null)
      const activeWasos = activeRows.map((c) => c.wasoMin).filter((v): v is number => v !== null)
      const restWasos = restRows.map((c) => c.wasoMin).filter((v): v is number => v !== null)
      const activeDayAvgScore = activeScores.length > 0 ? Math.round(mean(activeScores)!) : null
      const restDayAvgScore = restScores.length > 0 ? Math.round(mean(restScores)!) : null
      const activeDayAvgWaso = activeWasos.length > 0 ? Math.round(mean(activeWasos)!) : null
      const restDayAvgWaso = restWasos.length > 0 ? Math.round(mean(restWasos)!) : null

      let takeaway: string | null = null
      if (
        moodToScoreRho !== null &&
        Math.abs(moodToScoreRho) >= 0.35
      ) {
        takeaway =
          moodToScoreRho > 0
            ? `Higher parent mood on Day D leans toward higher child Night Scores that evening (rho ${moodToScoreRho >= 0 ? '+' : ''}${moodToScoreRho.toFixed(2)}).`
            : `No calm-parent boost yet — child nights vary independently of your same-day mood.`
      } else if (
        activeDayAvgScore !== null &&
        restDayAvgScore !== null &&
        activeRows.length >= 3 &&
        restRows.length >= 3
      ) {
        const diff = activeDayAvgScore - restDayAvgScore
        takeaway =
          Math.abs(diff) >= 8
            ? `On days you worked out/stretched, her Night Score averaged ${activeDayAvgScore} vs ${restDayAvgScore} on rest days.`
            : `Her Night Score looks steady whether you worked out (${activeDayAvgScore}) or rested (${restDayAvgScore}).`
      } else {
        takeaway = `Tracking ${sameDayPairs.length} same-day pairs to see if your energy/mood shapes bedtime.`
      }

      parentDayToChildNight = {
        pairedDays: sameDayPairs.length,
        moodToWasoRho,
        moodToScoreRho,
        energyToWasoRho,
        energyToScoreRho,
        activeDayCount: activeRows.length,
        restDayCount: restRows.length,
        activeDayAvgScore,
        restDayAvgScore,
        activeDayAvgWaso,
        restDayAvgWaso,
        takeaway,
      }
    }
  }

  return {
    pairedNights: pairs.length,
    pairs,
    bivariateTests,
    highVsLowWaso,
    parentDayToChildNight,
    insights: [],
  }
}
