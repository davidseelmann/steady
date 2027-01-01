import type { ActivityEntry, MoodEntry, SleepNightLog } from '../../types/wellness'
import { buildInsightsAndExecutive } from './insights'
import { buildCrossStreamPairs, normalizeAdultStream, reconstructSleepCycles } from './preprocess'
import {
  analyzeAdultMoodTier1,
  analyzeChildSleepTier1,
  analyzeCrossStreamTier1,
} from './tier1'
import { evaluateTier2AndFDR } from './tier2'
import type { AnalyticsOptions, RigorousAnalyticsReport } from './types'

export * from './types'
export * from './preprocess'
export * from './stats'
export * from './adaptive'
export * from './tier1'
export * from './tier2'
export * from './insights'

export interface AnalyticsEngineInput {
  sleepNights: SleepNightLog[]
  moods: MoodEntry[]
  activities: ActivityEntry[]
}

/**
 * Pure, framework-agnostic analytics entry point.
 * Reconstructs canonical sleep cycles across midnight, normalizes adult mood check-ins
 * to eliminate uneven sampling bias, pairs streams causally (Night D -> Day D+1),
 * and runs sample-size-gated Tier 0 / Tier 1 / Tier 2 statistical inference.
 */
export function runAnalyticsEngine(
  input: AnalyticsEngineInput,
  options?: AnalyticsOptions,
): RigorousAnalyticsReport {
  const tz = options?.timezone ?? 'local'
  const seed = options?.seed ?? 20261208

  const cycles = reconstructSleepCycles(input.sleepNights, tz)
  const { days: adultDays, residuals, moodsByDay } = normalizeAdultStream(
    input.activities,
    input.moods,
    tz,
  )
  const pairs = buildCrossStreamPairs(cycles, adultDays, options?.nowMs, tz)

  const childSleep = analyzeChildSleepTier1(cycles, { nowMs: options?.nowMs, seed, timezone: tz })
  const adultMood = analyzeAdultMoodTier1(adultDays, residuals, moodsByDay, { seed })
  const crossImpact = analyzeCrossStreamTier1(pairs, { seed, cycles, adultDays })

  const tier2 = evaluateTier2AndFDR({
    cycles,
    adultDays,
    childSleep,
    adultMood,
    crossImpact,
    seed,
  })

  const {
    tier,
    childInsights,
    childRecommendations,
    adultInsights,
    crossInsights,
    executive,
    allInsights,
  } = buildInsightsAndExecutive({
    childSleep,
    adultMood,
    crossImpact,
    tier2,
    options,
  })

  childSleep.insights = childInsights
  childSleep.recommendations = childRecommendations
  adultMood.insights = adultInsights
  crossImpact.insights = crossInsights

  const trackedAdultDays = adultDays.filter((d) => d.checkinCount > 0)

  return {
    tier,
    completeSleepCycles: childSleep.completeNights,
    totalSleepCycles: cycles.length,
    adultMoodDays: trackedAdultDays.length,
    adultCheckins: input.moods.length,
    crossStreamPairsCount: pairs.length,
    cycles,
    executive,
    childSleep,
    adultMood,
    crossImpact,
    tier2,
    allInsights,
  }
}
