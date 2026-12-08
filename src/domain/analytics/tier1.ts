import type { MoodEntry } from '../../types/wellness'
import { addDaysToKey } from './preprocess'
import {
  bootstrapGroupDiffCI,
  bootstrapSpearmanCI,
  mean,
  median,
  permutationGroupDiffP,
  permutationSpearmanP,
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
  BivariateStatResult,
  CanonicalSleepCycle,
  CarryingBreakdown,
  ChildSleepAnalysis,
  ConfidenceLevel,
  CrossStreamAnalysis,
  CrossStreamGroupComparison,
  CrossStreamPair,
  NormalizedAdultDay,
  SleepBudgetSummary,
  SleepPressurePoint,
  SleepPressureSummary,
  StatStream,
  TagFixedEffectResult,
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
  options?: { nowMs?: number; seed?: number },
): ChildSleepAnalysis {
  const seedBase = options?.seed ?? 20261208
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
    total24hSleepSummary: summarizeNumeric(total24hVals),
    total24hOpportunitySummary: summarizeNumeric(opp24hVals),
    wasoSummary: summarizeNumeric(wasoVals),
    splitNightOpportunityThresholdMin,
  }

  // Gate bivariate statistical testing at >= 5 completed cycles (Tier 1+)
  const bivariateTests: BivariateStatResult[] = []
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
        directionLag: 'Same evening (Day D -> Bedtime D)',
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
        directionLag: 'Same evening (Day D -> Bedtime D)',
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
        directionLag: 'Same evening (Nap D -> Bedtime D)',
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
        directionLag: 'Same 24h cycle (Nap D -> Night D)',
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
        directionLag: 'Same day (Nap D -> Bedtime D)',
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
        directionLag: 'Same 24h cycle (Day D -> Night D)',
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
        directionLag: 'Morning D -> Night D',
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
        directionLag: 'Forward lag (Night D -> Morning D+1)',
        extract: (c) =>
          c.isCompleteNight && c.nightSleepMin !== null && c.nextMorningMood !== undefined
            ? { x: c.nightSleepMin, y: c.nextMorningMood }
            : null,
        unitScale: 60,
        effectUnit: 'mood pts per +1h night sleep',
        minMeaningfulScaledEffect: 0.25,
        seed: seedBase + 8,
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

  return {
    completeNights: completed.length,
    totalCycles: cycles.length,
    inProgressNightDateKey: inProgress?.dateKey ?? null,
    sleepPressure,
    carryingBreakdown,
    sleepBudget,
    bivariateTests,
    insights: [],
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
        directionLag: 'Same day (Day D Move vs Rest)',
        predicate: (d) => d.hasMove,
        seed: seedBase + 401,
      },
      {
        id: 'same_day_restore',
        label: 'Stretch or Meditation Days',
        directionLag: 'Same day (Day D Restore vs None)',
        predicate: (d) => d.hasRestore,
        seed: seedBase + 402,
      },
      {
        id: 'move_plus_restore',
        label: 'Move + Restore Combo Days',
        directionLag: 'Same day (Both vs Other)',
        predicate: (d) => d.hasMove && d.hasRestore,
        seed: seedBase + 403,
      },
      {
        id: 'prev_day_move',
        label: 'Next-Day After Exercise',
        directionLag: 'Forward lag (Day D-1 Move -> Day D Mood)',
        predicate: (d) => Boolean(dayByKey.get(addDaysToKey(d.dateKey, -1))?.hasMove),
        seed: seedBase + 404,
      },
      {
        id: 'prev_day_restore',
        label: 'Next-Day After Stretch / Meditation',
        directionLag: 'Forward lag (Day D-1 Restore -> Day D Mood)',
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
        directionLag: 'Cross-stream lag (Night D -> Morning D+1)',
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
        directionLag: 'Cross-stream lag (Night D -> Day D+1)',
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
        directionLag: 'Cross-stream lag (Night D -> Day D+1)',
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
        directionLag: 'Cross-stream lag (Night D -> Day D+1)',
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
        directionLag: 'Cross-stream lag (Night D -> Day D+1)',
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
        directionLag: 'Cross-stream lag (Night D -> Morning D+1)',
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
        directionLag: 'Cross-stream lag (Night D -> Morning D+1)',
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
        directionLag: 'Cross-stream lag (Night D -> Day D+1)',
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
          label: 'Morning energy (05:00–11:59)',
          getVal: (p) => p.adultDay.morningEnergyMean,
          seedOffset: 1,
        },
        {
          id: 'parent_daily_energy',
          label: 'Daily mean energy',
          getVal: (p) => p.adultDay.energyMean,
          seedOffset: 2,
        },
        {
          id: 'parent_daily_mood',
          label: 'Daily mean mood',
          getVal: (p) => p.adultDay.moodMean,
          seedOffset: 3,
        },
        {
          id: 'parent_move_rate',
          label: 'Workout adherence',
          getVal: (p) => (p.adultDay.hasMove ? 1 : 0),
          seedOffset: 4,
        },
        {
          id: 'parent_activity_count',
          label: 'Logged sessions / day',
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
