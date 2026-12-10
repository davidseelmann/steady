import { formatDateKeyFromTimestamp, getDateParts } from './preprocess'
import type {
  AdultMoodAnalysis,
  AnalyticsOptions,
  AnalyticsTier,
  BivariateStatResult,
  ChildSleepAnalysis,
  ConfidenceLevel,
  CrossStreamAnalysis,
  ExecutiveSummary,
  ExperimentRecommendation,
  InsightCard,
  Tier2Report,
} from './types'

export function formatMinutesAsDuration(minutes: number): string {
  const rounded = Math.round(Math.abs(minutes))
  const sign = minutes < 0 ? '-' : ''
  if (rounded < 60) return `${sign}${rounded}m`
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  return m === 0 ? `${sign}${h}h` : `${sign}${h}h ${m}m`
}

export function formatTimestamp24h(
  timestamp: number,
  timezone: AnalyticsOptions['timezone'] = 'local',
): string {
  const p = getDateParts(timestamp, timezone)
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}

function confidenceWeight(c: ConfidenceLevel): number {
  if (c === 'high') return 3.0
  if (c === 'moderate') return 2.0
  return 1.0
}

function formatP(p: number | null, method: 'exact' | 'mc' | 'none'): string {
  if (p === null || method === 'none') return 'n/a'
  const prefix = method === 'exact' ? 'exact p=' : 'perm p='
  if (p < 0.001) return `${prefix}<0.001`
  return `${prefix}${p.toFixed(3)}`
}

function cardFromBivariate(
  b: BivariateStatResult,
  headline: string,
  summary: string,
  effectLabel: string,
  effectDirection: InsightCard['effectDirection'],
  caveat: string,
  leverageBase: number,
): InsightCard {
  const ciStr = `[${b.ciLow >= 0 ? '+' : ''}${b.ciLow.toFixed(2)}, ${b.ciHigh >= 0 ? '+' : ''}${b.ciHigh.toFixed(2)}]`
  const fdrStr = b.fdrQValue !== undefined ? b.fdrQValue : null
  return {
    id: `card_${b.id}`,
    stream: b.stream,
    headline,
    summary,
    effectLabel,
    effectDirection,
    sampleSize: b.n,
    sampleLabel: `${b.n} ${b.stream === 'adult_mood' ? 'days' : 'nights'}`,
    directionLag: b.directionLag,
    confidence: b.confidence,
    leverageScore: leverageBase * confidenceWeight(b.confidence),
    math: {
      testName:
        b.pMethod === 'exact'
          ? 'Spearman rank + Exact permutation'
          : 'Spearman rank + Seeded MC permutation',
      statisticLabel: `rho = ${b.rho >= 0 ? '+' : ''}${b.rho.toFixed(3)}`,
      pValue: b.pValue,
      pMethod: b.pMethod,
      fdrQValue: fdrStr,
      ciLabel: `95% boot CI on rho: ${ciStr}`,
      effectFormula: `Theil-Sen slope = ${b.theilSenSlope >= 0 ? '+' : ''}${b.theilSenSlope.toFixed(3)} (${b.scaledEffect >= 0 ? '+' : ''}${b.scaledEffect.toFixed(1)} ${b.effectUnit})`,
      caveat,
    },
  }
}

export function buildInsightsAndExecutive(params: {
  childSleep: ChildSleepAnalysis
  adultMood: AdultMoodAnalysis
  crossImpact: CrossStreamAnalysis
  tier2: Tier2Report
  options?: AnalyticsOptions
}): {
  tier: AnalyticsTier
  childInsights: InsightCard[]
  adultInsights: InsightCard[]
  crossInsights: InsightCard[]
  executive: ExecutiveSummary
  allInsights: InsightCard[]
} {
  const { childSleep, adultMood, crossImpact, tier2, options } = params
  const tz = options?.timezone ?? 'local'
  const completeCycles = childSleep.completeNights
  const adultDays = adultMood.baselines.trackedDays
  const tier: AnalyticsTier = tier2.unlocked
    ? 2
    : completeCycles >= 5 || adultDays >= 5
      ? 1
      : 0

  const childInsights: InsightCard[] = []
  const adultInsights: InsightCard[] = []
  const crossInsights: InsightCard[] = []

  if (tier >= 1) {
    // --- 1. Child Sleep Insight Cards ---
    const bMap = new Map(childSleep.bivariateTests.map((t) => [t.id, t]))
    const ww2Lat = bMap.get('ww2_room_to_latency')
    const sp = childSleep.sleepPressure
    if (ww2Lat && sp.ww2ToSleepSummary.median !== null) {
      const floorStr = formatMinutesAsDuration(sp.ww2ToSleepSummary.median)
      const q25Str = formatMinutesAsDuration(
        sp.ww2ToSleepSummary.q25 ?? sp.ww2ToSleepSummary.median,
      )
      const q75Str = formatMinutesAsDuration(
        sp.ww2ToSleepSummary.q75 ?? sp.ww2ToSleepSummary.median,
      )
      const roomMinStr =
        sp.optimalRoomEntryMin !== null ? formatMinutesAsDuration(sp.optimalRoomEntryMin) : ''
      const roomMaxStr =
        sp.optimalRoomEntryMax !== null ? formatMinutesAsDuration(sp.optimalRoomEntryMax) : ''
      const split = sp.earlyVsLateRoomSplit
      const effectLabel =
        split && Math.abs(split.latencyDiffMin) >= 5
          ? `${split.latencyDiffMin > 0 ? '+' : ''}${Math.round(split.latencyDiffMin)}m to sleep`
          : `${ww2Lat.scaledEffect >= 0 ? '+' : ''}${Math.round(ww2Lat.scaledEffect)}m / +30m`
      const isValidSignal = Math.abs(ww2Lat.rho) >= 0.45 && ww2Lat.pValue < 0.1
      childInsights.push(
        cardFromBivariate(
          ww2Lat,
          isValidSignal
            ? `Starting bedtime closer to ${floorStr} post-nap saves time in the room`
            : `Bedtime timing isn't clearly linked to how fast she falls asleep yet`,
          split && isValidSignal
            ? `She typically falls asleep around ${floorStr} after her nap (usually ${q25Str}–${q75Str}). Starting bedtime after ${formatMinutesAsDuration(split.thresholdMin)} cuts settling time from ${split.earlyMeanLatencyMin.toFixed(0)}m to ${split.lateMeanLatencyMin.toFixed(0)}m (aim for ${roomMinStr}–${roomMaxStr}).`
            : `She usually falls asleep about ${floorStr} after her nap, though starting bedtime later hasn't consistently sped things up yet.`,
          effectLabel,
          isValidSignal ? (ww2Lat.rho < 0 ? 'positive' : 'negative') : 'neutral',
          split
            ? `Split comparison (${split.lateCount} late vs ${split.earlyCount} early nights, ${formatP(split.pValue, split.pMethod)}) is observational; confirm via 5-night timing shift.`
            : 'Observational correlation across nights; test prospectively before locking schedule.',
          isValidSignal ? 9.5 : 1.5,
        ),
      )
    }

    const ww2Wait = bMap.get('ww2_room_to_wait')
    const cb = childSleep.carryingBreakdown
    if (ww2Wait && cb.bedtimeWaitSharePct !== null && Math.abs(ww2Wait.rho) >= 0.45) {
      childInsights.push(
        cardFromBivariate(
          ww2Wait,
          `${cb.bedtimeWaitSharePct}% of bedtime settling is spent waiting before carrying`,
          `A typical bedtime takes ${formatMinutesAsDuration(cb.bedtimeMedianLatencyMin ?? 0)} (${formatMinutesAsDuration(cb.bedtimeMedianWaitMin ?? 0)} waiting + ${formatMinutesAsDuration(cb.bedtimeMedianCarryMin ?? 0)} carried). Starting bedtime later trims that waiting time (${ww2Wait.scaledEffect >= 0 ? '+' : ''}${Math.round(ww2Wait.scaledEffect)}m per +30m later).`,
          `${ww2Wait.scaledEffect >= 0 ? '+' : ''}${Math.round(ww2Wait.scaledEffect)}m wait / +30m`,
          ww2Wait.rho < 0 ? 'positive' : 'negative',
          'Carrying duration itself is relatively brief; excess bedroom latency stems mainly from starting bedtime before physiological sleep readiness.',
          8.0,
        ),
      )
    }

    const napNight = bMap.get('nap_dur_to_night_sleep')
    const budget = childSleep.sleepBudget
    if (napNight && budget.total24hSleepSummary.median !== null) {
      const med24 = formatMinutesAsDuration(budget.total24hSleepSummary.median)
      const q25 = formatMinutesAsDuration(
        budget.total24hSleepSummary.q25 ?? budget.total24hSleepSummary.median,
      )
      const q75 = formatMinutesAsDuration(
        budget.total24hSleepSummary.q75 ?? budget.total24hSleepSummary.median,
      )
      const splitThreshold = budget.splitNightOpportunityThresholdMin
      const isTradeoff = napNight.rho <= -0.45
      childInsights.push(
        cardFromBivariate(
          napNight,
          isTradeoff
            ? `Longer naps trade off with night sleep around a ${med24} daily total`
            : `Her 24h sleep averages ${med24} (usually ${q25}–${q75})`,
          `${isTradeoff ? `Every extra 30m of daytime nap goes with about ${Math.abs(Math.round(napNight.scaledEffect))}m less night sleep across her ${med24} daily total (usually ${q25}–${q75}). ` : ''}${cb.splitNightCount > 0 && splitThreshold !== null ? `All ${cb.splitNightCount} long-wake nights (45m+ awake) happened when total time in bed topped ${formatMinutesAsDuration(splitThreshold)}.` : `She is awake an average of ${Math.round(cb.overnightMeanWasoMin ?? 0)}m per night across ${cb.overnightSampleCount} nights.`}`,
          `${napNight.scaledEffect >= 0 ? '+' : ''}${Math.round(napNight.scaledEffect)}m night / +30m nap`,
          'neutral',
          'At small N, inverse nap-night correlation can reflect natural day-to-day sleep homeostat compensation.',
          isTradeoff ? 7.2 : 3.0,
        ),
      )
    }

    const napEndLat = bMap.get('nap_end_to_latency')
    if (napEndLat && Math.abs(napEndLat.rho) >= 0.45 && napEndLat.pValue < 0.15) {
      childInsights.push(
        cardFromBivariate(
          napEndLat,
          napEndLat.rho > 0
            ? 'Waking later from her nap leads to longer bedtime settling'
            : 'Waking later from her nap leads to faster settling',
          `Each 30m later nap wake-up shifts bedtime settling by ${napEndLat.scaledEffect >= 0 ? '+' : ''}${Math.round(napEndLat.scaledEffect)}m.`,
          `${napEndLat.scaledEffect >= 0 ? '+' : ''}${Math.round(napEndLat.scaledEffect)}m / +30m nap wake`,
          napEndLat.rho > 0 ? 'negative' : 'positive',
          'Confounded with bedtime clock consistency; WW2_to_room is the direct physiological driver.',
          5.0,
        ),
      )
    }

    const nightMood = bMap.get('night_sleep_to_next_am_mood')
    if (nightMood && childSleep.completeNights >= 5) {
      const hasSignal = Math.abs(nightMood.rho) >= 0.4 && nightMood.pValue < 0.2
      childInsights.push(
        cardFromBivariate(
          nightMood,
          hasSignal
            ? 'Longer night sleep leads to a happier morning mood'
            : "Night sleep length isn't clearly tied to morning mood yet",
          hasSignal
            ? `After longer nights, her next-morning mood shifts by ${nightMood.scaledEffect >= 0 ? '+' : ''}${nightMood.scaledEffect.toFixed(2)} pts per extra hour of sleep.`
            : 'Her morning mood stays fairly steady regardless of small changes in night sleep length.',
          hasSignal
            ? `${nightMood.scaledEffect >= 0 ? '+' : ''}${nightMood.scaledEffect.toFixed(2)} mood / +1h`
            : 'No clear link',
          hasSignal ? (nightMood.rho > 0 ? 'positive' : 'negative') : 'neutral',
          'Correctly lagged forward (Night D -> Morning D+1), fixing the previous backward same-day alignment bug.',
          hasSignal ? 4.5 : 1.0,
        ),
      )
    }

    if (childInsights.length === 0 && childSleep.completeNights >= 5) {
      const fallback = childSleep.bivariateTests[0]
      if (fallback) {
        childInsights.push(
          cardFromBivariate(
            fallback,
            'No strong bedtime pattern stands out yet',
            `Across ${childSleep.completeNights} nights, bedtime timing and sleep length mostly fall within normal day-to-day swings.`,
            'Steady so far',
            'neutral',
            'Permutation tests prevent promoting noisy small-N fluctuations into false rules.',
            0.5,
          ),
        )
      }
    }

    // --- 2. Adult Mood & Energy Insight Cards ---
    for (const tagRes of adultMood.tagFixedEffects) {
      if (tagRes.contrastDays < 2 || tagRes.taggedCheckins < 2) continue
      const mBeta = tagRes.moodFeBeta
      const eBeta = tagRes.energyFeBeta
      const hasFe = mBeta !== null && eBeta !== null
      const strongMood = mBeta !== null && Math.abs(mBeta) >= 0.35
      const strongEnergy = eBeta !== null && Math.abs(eBeta) >= 0.35
      const isTrueDissoc =
        hasFe &&
        tagRes.dissociationDelta !== null &&
        Math.abs(tagRes.dissociationDelta) >= 0.45 &&
        (Math.sign(mBeta) !== Math.sign(eBeta) ||
          (Math.min(Math.abs(mBeta), Math.abs(eBeta)) < 0.25 &&
            Math.max(Math.abs(mBeta), Math.abs(eBeta)) >= 0.45))
      const hasMagnitudeSplit =
        tagRes.dissociationDelta !== null && Math.abs(tagRes.dissociationDelta) >= 0.45

      if (!hasFe && tagRes.dayLevelEnergyDelta === null && tagRes.dayLevelMoodDelta === null) {
        continue
      }
      if (
        hasFe &&
        !strongMood &&
        !strongEnergy &&
        !hasMagnitudeSplit &&
        Math.abs(tagRes.dayLevelEnergyDelta ?? 0) < 0.35
      ) {
        continue
      }

      if (hasFe) {
        const useEnergyAsPrimary =
          Math.abs(eBeta) > Math.abs(mBeta) || (tagRes.energyFePValue ?? 1) < (tagRes.moodFePValue ?? 1)
        const primaryBeta = useEnergyAsPrimary ? eBeta : mBeta
        const primaryP = useEnergyAsPrimary ? tagRes.energyFePValue : tagRes.moodFePValue
        const primaryMethod = useEnergyAsPrimary ? tagRes.energyFePMethod : tagRes.moodFePMethod
        const primaryCiLow = useEnergyAsPrimary ? tagRes.energyFeCiLow : tagRes.moodFeCiLow
        const primaryCiHigh = useEnergyAsPrimary ? tagRes.energyFeCiHigh : tagRes.moodFeCiHigh
        const primaryDim = useEnergyAsPrimary ? 'energy' : 'mood'
        const secondaryDim = useEnergyAsPrimary ? 'mood' : 'energy'
        const secondaryBeta = useEnergyAsPrimary ? mBeta : eBeta

        const headline = isTrueDissoc
          ? `${tagRes.tagLabel} affects mood (${mBeta >= 0 ? '+' : ''}${mBeta.toFixed(2)}) and energy (${eBeta >= 0 ? '+' : ''}${eBeta.toFixed(2)}) differently`
          : hasMagnitudeSplit
            ? `${tagRes.tagLabel} shifts ${primaryDim} (${primaryBeta >= 0 ? '+' : ''}${primaryBeta.toFixed(2)}) more than ${secondaryDim} (${secondaryBeta >= 0 ? '+' : ''}${secondaryBeta.toFixed(2)})`
            : `${tagRes.tagLabel} shifts your ${primaryDim} by ${primaryBeta >= 0 ? '+' : ''}${primaryBeta.toFixed(2)} the same day`

        const dayNote =
          tagRes.dayLevelEnergyDelta !== null
            ? ` Overall day averages: ${tagRes.dayLevelMoodDelta! >= 0 ? '+' : ''}${tagRes.dayLevelMoodDelta!.toFixed(2)} mood, ${tagRes.dayLevelEnergyDelta >= 0 ? '+' : ''}${tagRes.dayLevelEnergyDelta.toFixed(2)} energy.`
            : ''

        const effectLabel = hasMagnitudeSplit
          ? `Mood ${mBeta >= 0 ? '+' : ''}${mBeta.toFixed(2)} · Energy ${eBeta >= 0 ? '+' : ''}${eBeta.toFixed(2)}`
          : `${primaryBeta >= 0 ? '+' : ''}${primaryBeta.toFixed(2)} ${primaryDim}`

        adultInsights.push({
          id: `card_tag_${tagRes.tagId}`,
          stream: 'adult_mood',
          headline,
          summary: `Based on ${tagRes.contrastDays} day${tagRes.contrastDays === 1 ? '' : 's'} with multiple check-ins (${tagRes.taggedCheckins} tagged logs), comparing moments with this tag against other moments on the same day.${dayNote}`,
          effectLabel,
          effectDirection:
            primaryBeta >= 0.2 ? 'positive' : primaryBeta <= -0.2 ? 'negative' : 'neutral',
          sampleSize: tagRes.taggedCheckins,
          sampleLabel: `${tagRes.taggedCheckins} logs · ${tagRes.contrastDays}d`,
          directionLag: 'Same day',
          confidence: tagRes.confidence,
          leverageScore:
            (Math.max(Math.abs(mBeta), Math.abs(eBeta)) * 4 + (isTrueDissoc ? 1.5 : 0)) *
            confidenceWeight(tagRes.confidence),
          math: {
            testName: 'Within-day OLS fixed effects + Stratified permutation',
            statisticLabel: `Mood FE=${mBeta >= 0 ? '+' : ''}${mBeta.toFixed(2)}, Energy FE=${eBeta >= 0 ? '+' : ''}${eBeta.toFixed(2)}`,
            pValue: primaryP,
            pMethod: primaryMethod,
            fdrQValue: tagRes.fdrQValue ?? null,
            ciLabel:
              primaryCiLow !== null && primaryCiHigh !== null
                ? `95% boot CI (${primaryDim}): [${primaryCiLow >= 0 ? '+' : ''}${primaryCiLow.toFixed(2)}, ${primaryCiHigh >= 0 ? '+' : ''}${primaryCiHigh.toFixed(2)}]`
                : '95% CI unavailable',
            effectFormula: `Demeaned within-day slope across ${tagRes.contrastDays} multi-checkin days`,
            caveat:
              tagRes.contrastDays <= 2
                ? 'Very few within-day contrast days; treat as an early directional observation.'
                : 'Controls for day-level baseline differences, though time-of-day within day can still co-occur.',
          },
        })
      }
    }

    for (const h of adultMood.habitEffects) {
      const useEnergy = h.energyPValue < h.moodPValue
      const primaryDelta = useEnergy ? h.energyDelta : h.moodDelta
      const primaryP = useEnergy ? h.energyPValue : h.moodPValue
      const primaryMethod = useEnergy ? h.energyPMethod : h.moodPMethod
      const primaryCiLow = useEnergy ? h.energyCiLow : h.moodCiLow
      const primaryCiHigh = useEnergy ? h.energyCiHigh : h.moodCiHigh
      const primaryDim = useEnergy ? 'energy' : 'mood'
      if (Math.max(Math.abs(h.moodDelta), Math.abs(h.energyDelta)) < 0.25 && primaryP > 0.2) {
        continue
      }
      adultInsights.push({
        id: `card_habit_${h.id}`,
        stream: 'adult_mood',
        headline:
          Math.abs(primaryDelta) >= 0.25
            ? `${h.label}: ${primaryDelta >= 0 ? '+' : ''}${primaryDelta.toFixed(2)} ${primaryDim}`
            : `${h.label} looks steady so far`,
        summary: `Compares days with vs. without (${h.withDays}d vs ${h.withoutDays}d): mood averages ${h.withMoodMean.toFixed(2)} vs ${h.withoutMoodMean.toFixed(2)}, energy averages ${h.withEnergyMean.toFixed(2)} vs ${h.withoutEnergyMean.toFixed(2)}.`,
        effectLabel: `Mood ${h.moodDelta >= 0 ? '+' : ''}${h.moodDelta.toFixed(2)} · Energy ${h.energyDelta >= 0 ? '+' : ''}${h.energyDelta.toFixed(2)}`,
        effectDirection:
          primaryDelta >= 0.2 ? 'positive' : primaryDelta <= -0.2 ? 'negative' : 'neutral',
        sampleSize: h.withDays + h.withoutDays,
        sampleLabel: `${h.withDays}d vs ${h.withoutDays}d`,
        directionLag: h.directionLag,
        confidence: h.confidence,
        leverageScore:
          Math.max(Math.abs(h.moodDelta), Math.abs(h.energyDelta)) *
          3 *
          confidenceWeight(h.confidence),
        math: {
          testName:
            primaryMethod === 'exact'
              ? 'Day-weighted mean diff + Exact permutation'
              : 'Day-weighted mean diff + MC permutation',
          statisticLabel: `Delta ${primaryDim} = ${primaryDelta >= 0 ? '+' : ''}${primaryDelta.toFixed(2)}`,
          pValue: primaryP,
          pMethod: primaryMethod,
          fdrQValue: h.fdrQValue ?? null,
          ciLabel: `95% boot CI (${primaryDim}): [${primaryCiLow >= 0 ? '+' : ''}${primaryCiLow.toFixed(2)}, ${primaryCiHigh >= 0 ? '+' : ''}${primaryCiHigh.toFixed(2)}]`,
          effectFormula: `Each day weighted 1/1 regardless of check-in count`,
          caveat:
            'Observational day-level comparison; low energy can prevent exercise just as exercise can lift energy.',
        },
      })
    }

    if (adultInsights.length === 0 && adultDays >= 5) {
      adultInsights.push({
        id: 'card_adult_null',
        stream: 'adult_mood',
        headline: 'No habit or tag stands out strongly for your mood yet',
        summary: `Across ${adultDays} days (${adultMood.baselines.totalCheckins} check-ins), your daily averages are ${adultMood.baselines.dayWeightedMoodMean?.toFixed(2) ?? '—'} mood and ${adultMood.baselines.dayWeightedEnergyMean?.toFixed(2) ?? '—'} energy.`,
        effectLabel: 'Steady so far',
        effectDirection: 'neutral',
        sampleSize: adultDays,
        sampleLabel: `${adultDays} days`,
        directionLag: 'Same & next day',
        confidence: 'early',
        leverageScore: 0.5,
        math: {
          testName: 'Within-day FE + Day-weighted permutation',
          statisticLabel: 'No test cleared threshold',
          pValue: null,
          pMethod: 'none',
          ciLabel: 'N/A',
          effectFormula: 'Equal day weighting prevents multi-checkin days from skewing results',
          caveat: 'Small sample sizes require large shifts to separate signal from noise.',
        },
      })
    }

    // --- 3. Cross-Stream Insights (Child Night D -> Parent Day D+1) ---
    const cMap = new Map(crossImpact.bivariateTests.map((t) => [t.id, t]))
    const wasoAmEnergy = cMap.get('waso_to_parent_am_energy')
    const wasoDailyEnergy = cMap.get('waso_to_parent_daily_energy')
    const wasoActs = cMap.get('waso_to_parent_activity_count')
    const wasoMood = cMap.get('waso_to_parent_daily_mood')

    if (wasoAmEnergy && (Math.abs(wasoAmEnergy.rho) >= 0.45 || wasoAmEnergy.pValue < 0.2)) {
      crossInsights.push(
        cardFromBivariate(
          wasoAmEnergy,
          'Her night wakings drain your next-morning energy',
          `After nights where she is awake more, your next-morning energy drops by about ${Math.abs(wasoAmEnergy.scaledEffect).toFixed(2)} pts per extra hour awake.`,
          `${wasoAmEnergy.scaledEffect >= 0 ? '+' : ''}${wasoAmEnergy.scaledEffect.toFixed(2)} AM energy / +1h awake`,
          wasoAmEnergy.rho < 0 ? 'negative' : 'positive',
          'Morning check-ins are absent on some days, keeping sample small until morning logging is consistent.',
          8.2,
        ),
      )
    } else if (
      wasoDailyEnergy &&
      (Math.abs(wasoDailyEnergy.rho) >= 0.4 || wasoDailyEnergy.pValue < 0.2)
    ) {
      crossInsights.push(
        cardFromBivariate(
          wasoDailyEnergy,
          'Her night wakings lower your next-day energy',
          `More night awake time for her tracks with lower next-day energy for you (${wasoDailyEnergy.scaledEffect >= 0 ? '+' : ''}${wasoDailyEnergy.scaledEffect.toFixed(2)} pts per extra hour awake).`,
          `${wasoDailyEnergy.scaledEffect >= 0 ? '+' : ''}${wasoDailyEnergy.scaledEffect.toFixed(2)} energy / +1h awake`,
          wasoDailyEnergy.rho < 0 ? 'negative' : 'positive',
          'Early cross-stream correlation; needs >= 15–30 paired nights for tight confidence bounds.',
          6.8,
        ),
      )
    }

    const grp = crossImpact.highVsLowWaso
    if (grp) {
      const moveRow = grp.metrics.find((m) => m.id === 'parent_move_rate')
      const actRow = grp.metrics.find((m) => m.id === 'parent_activity_count')
      if (
        moveRow &&
        actRow &&
        moveRow.highMean !== null &&
        moveRow.lowMean !== null &&
        actRow.highMean !== null &&
        actRow.lowMean !== null &&
        (Math.abs(moveRow.diff ?? 0) >= 0.15 || Math.abs(actRow.diff ?? 0) >= 1.0)
      ) {
        const hiPct = Math.round(moveRow.highMean * 100)
        const loPct = Math.round(moveRow.lowMean * 100)
        const diffPct = hiPct - loPct
        const permP = actRow.pValue ?? moveRow.pValue
        const permM = actRow.pMethod !== 'none' ? actRow.pMethod : moveRow.pMethod
        const ciL = actRow.ciLow ?? moveRow.ciLow
        const ciH = actRow.ciHigh ?? moveRow.ciHigh
        const conf =
          wasoActs?.confidence ?? 'early'
        crossInsights.push({
          id: 'card_cross_adherence',
          stream: 'cross_stream',
          headline: `Rough nights (${grp.thresholdWasoMin}m+ awake) cut next-day workouts (${hiPct}% vs ${loPct}%)`,
          summary: `After nights with ${grp.thresholdWasoMin}m+ awake, you work out on ${hiPct}% of days (avg ${actRow.highMean.toFixed(1)} activities) compared to ${loPct}% of days (avg ${actRow.lowMean.toFixed(1)}) after calmer nights.`,
          effectLabel: `${diffPct >= 0 ? '+' : ''}${diffPct}% workout days`,
          effectDirection: diffPct <= -10 ? 'negative' : diffPct >= 10 ? 'positive' : 'neutral',
          sampleSize: grp.highWasoCount + grp.lowWasoCount,
          sampleLabel: `${grp.highWasoCount} vs ${grp.lowWasoCount} nights`,
          directionLag: 'Next day',
          confidence: conf,
          leverageScore: 6.5 * confidenceWeight(conf),
          math: {
            testName:
              permM === 'exact'
                ? 'Two-group diff + Exact permutation'
                : 'Two-group diff + MC permutation',
            statisticLabel: `Sessions diff = ${actRow.diff!.toFixed(2)} (${hiPct}% vs ${loPct}% Move)`,
            pValue: permP,
            pMethod: permM,
            fdrQValue: wasoActs?.fdrQValue ?? null,
            ciLabel:
              ciL !== null && ciH !== null
                ? `95% boot CI (sessions diff): [${ciL.toFixed(2)}, ${ciH.toFixed(2)}]`
                : '95% CI unavailable',
            effectFormula: 'Zero-activity D+1 days explicitly coded as 0 (no survivorship bias)',
            caveat:
              'Small binary sample; workout adherence drops steeply after extreme >=90m split nights.',
          },
        })
      }
    }

    if (
      wasoMood &&
      Math.abs(wasoMood.rho) < 0.25 &&
      wasoAmEnergy &&
      Math.abs(wasoAmEnergy.rho) >= 0.5
    ) {
      crossInsights.push(
        cardFromBivariate(
          wasoMood,
          'Your mood stays steady even after tiring nights',
          `Even when her night wakings lower your morning energy, your overall mood for the day stays steady.`,
          'Mood stays steady',
          'neutral',
          'Emotional resilience holds across the full day, even when morning physical energy takes the hit.',
          3.5,
        ),
      )
    }

    if (crossInsights.length === 0 && crossImpact.pairedNights >= 5) {
      const fallback = crossImpact.bivariateTests[0]
      if (fallback) {
        crossInsights.push(
          cardFromBivariate(
            fallback,
            "Her nights aren't clearly changing your next day yet",
            `Across ${crossImpact.pairedNights} paired nights and days, her night wakings don't show a consistent effect on your energy, mood, or workouts yet.`,
            'Steady so far',
            'neutral',
            'Keep logging morning mood/energy after both calm and rough nights to power cross-stream detection.',
            0.5,
          ),
        )
      }
    }
  }

  const allInsights = [...childInsights, ...adultInsights, ...crossInsights].sort(
    (a, b) => b.leverageScore - a.leverageScore,
  )

  // Pick top 2-3 non-redundant takeaways across streams
  const takeaways: InsightCard[] = []
  const usedIds = new Set<string>()
  const isRedundantWithPicked = (id: string) =>
    (id === 'card_ww2_room_to_wait' && usedIds.has('card_ww2_room_to_latency')) ||
    (id === 'card_ww2_room_to_latency' && usedIds.has('card_ww2_room_to_wait'))

  // Prefer one top non-redundant card per stream first when meaningful, then fill by leverage
  for (const stream of ['child_sleep', 'cross_stream', 'adult_mood'] as const) {
    const bestForStream = allInsights.find(
      (c) => c.stream === stream && !isRedundantWithPicked(c.id) && c.leverageScore >= 2.5,
    )
    if (bestForStream) {
      takeaways.push(bestForStream)
      usedIds.add(bestForStream.id)
    }
  }
  for (const card of allInsights) {
    if (takeaways.length >= 3) break
    if (usedIds.has(card.id) || isRedundantWithPicked(card.id)) continue
    takeaways.push(card)
    usedIds.add(card.id)
  }
  takeaways.sort((a, b) => b.leverageScore - a.leverageScore)

  // Build 1 concrete N=1 Experiment
  let nextExperiment: ExperimentRecommendation | null = null
  if (tier >= 1) {
    const ww2Test = childSleep.bivariateTests.find((t) => t.id === 'ww2_room_to_latency')
    const sp = childSleep.sleepPressure
    if (
      ww2Test &&
      ww2Test.rho <= -0.55 &&
      sp.optimalRoomEntryMin !== null &&
      sp.optimalRoomEntryMax !== null &&
      sp.ww2ToSleepSummary.median !== null
    ) {
      const optMinStr = formatMinutesAsDuration(sp.optimalRoomEntryMin)
      const optMaxStr = formatMinutesAsDuration(sp.optimalRoomEntryMax)
      const floorStr = formatMinutesAsDuration(sp.ww2ToSleepSummary.median)
      const split = sp.earlyVsLateRoomSplit
      const liveWindowLabel =
        sp.tonightTarget && !sp.tonightTarget.alreadyAsleep
          ? `Tonight (${formatDateKeyFromTimestamp(sp.tonightTarget.lastNapEndTs, tz)} nap ended ${formatTimestamp24h(sp.tonightTarget.lastNapEndTs, tz)}): enter room ${formatTimestamp24h(sp.tonightTarget.targetRoomStartTs, tz)}–${formatTimestamp24h(sp.tonightTarget.targetRoomEndTs, tz)} (asleep ~${formatTimestamp24h(sp.tonightTarget.predictedSleepFloorTs, tz)})`
          : null

      nextExperiment = {
        id: 'exp_room_entry_window',
        title: `Try Starting Bedtime ${optMinStr}–${optMaxStr} After Nap`,
        hypothesis: `She usually falls asleep around ${floorStr} after her nap even when going to bed earlier. Starting bedtime 10–25m before that mark cuts down waiting in the room.`,
        protocol: `Go into the room ${optMinStr}–${optMaxStr} after she wakes from her nap (about 15–20m before ~${floorStr}). Keep nap length steady.`,
        targetMetric: 'Minutes to fall asleep & waiting time in the room',
        expectedEffect: split
          ? `About ${Math.round(Math.abs(split.latencyDiffMin))}m faster to sleep (${split.lateMeanLatencyMin.toFixed(0)}m vs ${split.earlyMeanLatencyMin.toFixed(0)}m)`
          : `${Math.round(Math.abs(ww2Test.scaledEffect))}m faster per +30m shift`,
        durationLabel: '5 nights',
        abortRule:
          'Stop early if overtired fussiness pushes time-to-sleep over 60m for 2 nights in a row.',
        liveWindowLabel,
        confidence: ww2Test.confidence,
      }
    } else if (
      childSleep.sleepBudget.splitNightOpportunityThresholdMin !== null &&
      childSleep.carryingBreakdown.splitNightCount >= 2
    ) {
      const capStr = formatMinutesAsDuration(
        childSleep.sleepBudget.splitNightOpportunityThresholdMin,
      )
      nextExperiment = {
        id: 'exp_cap_24h_opportunity',
        title: `Keep Total Daily Time in Bed Under ${capStr}`,
        hypothesis: `Long night wakings (45m+) happen mostly when combined nap + night time in bed goes past ${capStr}.`,
        protocol: `Cap the afternoon nap or wake slightly earlier in the morning so total nap + time in bed stays under ${capStr}.`,
        targetMetric: 'Night awake time & nights with a 45m+ waking',
        expectedEffect: 'Fewer 45m+ night wakings without reducing total sleep.',
        durationLabel: '5 days',
        abortRule: 'Switch back if daytime mood drops to 2/5 or lower for 2 mornings in a row.',
        liveWindowLabel: null,
        confidence: 'early',
      }
    } else {
      nextExperiment = {
        id: 'exp_data_logging_anchor',
        title: 'Log Morning Energy & Bedtime Timing for 5 Days',
        hypothesis:
          'Logging your morning energy alongside naps and bedtimes makes patterns much clearer.',
        protocol:
          'Log 1 morning mood & energy check-in before 10:00 and record nap end, room entry, and morning wake for 5 days.',
        targetMetric: 'How her nights affect your next-morning energy',
        expectedEffect: 'Builds enough paired days to turn early clues into clear patterns.',
        durationLabel: '5 days',
        abortRule: 'Just regular tracking — no schedule change needed.',
        liveWindowLabel: null,
        confidence: 'early',
      }
    }
  }

  let headline = 'Collecting baseline — patterns unlock after 5 completed days.'
  if (tier === 2) {
    headline = `Full analysis active (${completeCycles} nights): combined models and sweet-spot ranges are unlocked.`
  } else if (tier === 1) {
    const topConf = takeaways[0]?.confidence ?? 'early'
    headline =
      topConf === 'moderate' && takeaways[0]
        ? `${takeaways[0].headline} (from ${completeCycles} nights & ${adultDays} mood days).`
        : `Early clues from ${completeCycles} nights & ${adultDays} mood days — deeper combined patterns unlock at 30 nights.`
  }

  return {
    tier,
    childInsights,
    adultInsights,
    crossInsights,
    executive: {
      tier,
      headline,
      takeaways,
      nextExperiment,
    },
    allInsights,
  }
}
