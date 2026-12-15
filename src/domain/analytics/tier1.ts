import type { MoodEntry } from '../../types/wellness'
import { addDaysToKey, diffMinutesTruncated, getDateParts } from './preprocess'
import {
  bootstrapGroupDiffCI,
  bootstrapSpearmanCI,
  mean,
  median,
  pearson,
  permutationGroupDiffP,
  permutationSpearmanP,
  quantile,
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
  ConfidenceLevel,
  CrossStreamAnalysis,
  CrossStreamGroupComparison,
  CrossStreamPair,
  NapNightBucket,
  NightlyEffortPoint,
  NormalizedAdultDay,
  SettingComparisonSide,
  SettingComparisonSummary,
  SleepBudgetSummary,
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
          total24hMed !== null ? ` · 24h budget ~${fmtDur(total24hMed)}` : ''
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
  }

  return {
    completeNights: completed.length,
    totalCycles: cycles.length,
    inProgressNightDateKey: inProgress?.dateKey ?? null,
    sleepPressure,
    carryingBreakdown,
    sleepBudget,
    wakingClock,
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
  options?: { seed?: number },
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

  return {
    pairedNights: pairs.length,
    pairs,
    bivariateTests,
    highVsLowWaso,
    insights: [],
  }
}
