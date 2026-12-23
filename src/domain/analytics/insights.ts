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
  SleepRecommendation,
  SleepRecommendationPillar,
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

function pillarForVariable(variableKey: string): SleepRecommendationPillar {
  if (
    variableKey === 'ww2_room_timing' ||
    variableKey === 'bedtime_clock' ||
    variableKey === 'nap_end_clock' ||
    variableKey === 'bedtime_mood' ||
    variableKey === 'bedtime_struggle'
  ) {
    return 'bedtime'
  }
  if (variableKey === 'nap_length') {
    return 'total_sleep'
  }
  if (
    variableKey === 'day_awake_total' ||
    variableKey === 'morning_wake' ||
    variableKey === 'bedtime_solo'
  ) {
    return 'wakings'
  }
  return 'routine'
}

function buildLowPChildRecommendations(childSleep: ChildSleepAnalysis): SleepRecommendation[] {
  const sp = childSleep.sleepPressure
  const budget = childSleep.sleepBudget
  const candidates: SleepRecommendation[] = []
  const minMinority = childSleep.completeNights >= 10 ? 3 : 2

  const optMinStr =
    sp.optimalRoomEntryMin !== null ? formatMinutesAsDuration(sp.optimalRoomEntryMin) : null
  const optMaxStr =
    sp.optimalRoomEntryMax !== null ? formatMinutesAsDuration(sp.optimalRoomEntryMax) : null
  const floorStr =
    sp.ww2ToSleepSummary.median !== null
      ? formatMinutesAsDuration(sp.ww2ToSleepSummary.median)
      : null
  const medNapStr =
    budget.napSummary.median !== null ? formatMinutesAsDuration(budget.napSummary.median) : null
  const med24hStr =
    budget.total24hSleepSummary.median !== null
      ? formatMinutesAsDuration(budget.total24hSleepSummary.median)
      : null
  const wakingThreshStr =
    childSleep.wakingDriverThresholdMin !== null
      ? formatMinutesAsDuration(childSleep.wakingDriverThresholdMin)
      : null
  const medDayAwakeStr =
    budget.totalDayAwakeSummary.median !== null
      ? formatMinutesAsDuration(budget.totalDayAwakeSummary.median)
      : null

  // 1. Convert low-p group comparisons (p < 0.15) into grounded, confounder-filtered recommendations
  for (const fc of childSleep.factorComparisons) {
    const minImpact =
      fc.outcomeId === 'night_sleep' || fc.outcomeId === 'stretch'
        ? 15
        : fc.outcomeId === 'waso'
          ? 12
          : 8
    if (fc.pValue >= 0.15 || fc.minutesSaved < minImpact) continue
    if (Math.min(fc.groupACount, fc.groupBCount) < minMinority) continue
    if (fc.isTimingConfounded || fc.isCollinearConfounded) continue
    if (
      fc.variableKey === 'daycare' &&
      fc.outcomeId === 'night_sleep' &&
      childSleep.settingComparison?.napExplainsNightGap
    ) {
      continue
    }

    const aIsBetter = fc.betterGroupLabel === fc.groupALabel
    const betterVal = Math.round(aIsBetter ? fc.groupAMean : fc.groupBMean)
    const worseVal = Math.round(aIsBetter ? fc.groupBMean : fc.groupAMean)
    const sign = fc.lowerIsBetter ? '-' : '+'
    const impactBadge = `${sign}${fc.minutesSaved}m ${fc.outcomeLabel}`
    const proofLine = `${fc.betterGroupLabel}: ${formatMinutesAsDuration(betterVal)} vs ${fc.worseGroupLabel}: ${formatMinutesAsDuration(worseVal)}`
    const ciStr = `[${fc.ciLow >= 0 ? '+' : ''}${fc.ciLow.toFixed(1)}, ${fc.ciHigh >= 0 ? '+' : ''}${fc.ciHigh.toFixed(1)}]`

    let whyText = `${fc.betterGroupLabel} averaged ${formatMinutesAsDuration(betterVal)} ${fc.outcomeLabel} vs ${formatMinutesAsDuration(worseVal)} (${fc.worseGroupLabel}).`
    if (fc.variableKey === 'ww2_room_timing' && floorStr) {
      whyText = `She rarely falls asleep before ${floorStr} post-nap. Going in ${fc.betterGroupLabel.toLowerCase()} cut ${fc.outcomeLabel} from ${formatMinutesAsDuration(worseVal)} to ${formatMinutesAsDuration(betterVal)}.`
    } else if (fc.variableKey === 'day_awake_total') {
      whyText = `Nights with ${fc.betterGroupLabel.toLowerCase()} averaged ${formatMinutesAsDuration(betterVal)} ${fc.outcomeLabel} vs ${formatMinutesAsDuration(worseVal)} when ${fc.worseGroupLabel.toLowerCase()}.`
    } else if (fc.variableKey === 'nap_length' && med24hStr) {
      whyText = `Around her ${med24hStr} 24h budget, ${fc.betterGroupLabel.toLowerCase()} nights averaged ${formatMinutesAsDuration(betterVal)} ${fc.outcomeLabel} vs ${formatMinutesAsDuration(worseVal)}.`
    }

    candidates.push({
      id: `rec_${fc.id}`,
      variableKey: fc.variableKey,
      pillar: pillarForVariable(fc.variableKey),
      action: fc.actionHint,
      whyText,
      impactBadge,
      proofLine,
      outcomeLabel: fc.outcomeLabel,
      tone: fc.controllable ? 'positive' : 'neutral',
      tier: fc.pValue < 0.05 ? 'solid' : 'promising',
      controllable: fc.controllable,
      pValue: fc.pValue,
      pMethod: fc.pMethod,
      fdrQValue: fc.fdrQValue ?? null,
      sampleSize: fc.groupACount + fc.groupBCount,
      sampleLabel: `${fc.groupACount} vs ${fc.groupBCount}n`,
      minutesImpact: fc.minutesSaved,
      math: {
        testName:
          fc.pMethod === 'exact'
            ? 'Two-group diff + Exact permutation'
            : 'Two-group diff + MC permutation',
        statisticLabel: `Mean diff = ${fc.diffMean >= 0 ? '+' : ''}${fc.diffMean.toFixed(1)}m`,
        pValue: fc.pValue,
        pMethod: fc.pMethod,
        fdrQValue: fc.fdrQValue ?? null,
        ciLabel: `95% boot CI: ${ciStr}m`,
        effectFormula: `${fc.groupALabel} (${fc.groupAMean}m, n=${fc.groupACount}) vs ${fc.groupBLabel} (${fc.groupBMean}m, n=${fc.groupBCount})`,
        caveat: fc.controllable
          ? 'Observational split — test for 4–5 nights to verify.'
          : 'Context factor — useful for expectations and planning.',
      },
    })
  }

  // 2. Convert low-p continuous bivariate tests (p < 0.15) into plain-English actions
  const settingExplain =
    childSleep.settingComparison?.napExplainsNightGap &&
    childSleep.settingComparison.daycare.medianNapMin !== null &&
    childSleep.settingComparison.home.medianNapMin !== null
      ? ` (${formatMinutesAsDuration(childSleep.settingComparison.daycare.medianNapMin)} daycare vs ${formatMinutesAsDuration(childSleep.settingComparison.home.medianNapMin)} home naps)`
      : ''

  interface BivActionMap {
    variableKey: string
    pillar: SleepRecommendationPillar
    outcomeLabel: string
    lowerIsBetter: boolean
    controllable: boolean
    minImpact: number
    buildAction: (b: BivariateStatResult) => string
    buildWhy: (b: BivariateStatResult) => string
    buildProof: (b: BivariateStatResult) => string
    buildBadge?: (b: BivariateStatResult) => string
  }

  const bivMap: Record<string, BivActionMap> = {
    ww2_room_to_latency: {
      variableKey: 'ww2_room_timing',
      pillar: 'bedtime',
      outcomeLabel: 'settling',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 8,
      buildAction: (b) =>
        b.rho < 0 && optMinStr && optMaxStr
          ? `Wait until ${optMinStr}–${optMaxStr} after nap`
          : b.rho < 0
            ? 'Push bedtime slightly later after her nap'
            : 'Start bedtime slightly earlier after her nap',
      buildWhy: (b) =>
        floorStr
          ? `She typically falls asleep around ${floorStr} post-nap; every +30m later room entry trims ~${Math.abs(Math.round(b.scaledEffect))}m of settling.`
          : `Each +30m shift in room entry moves settling by ${Math.round(b.scaledEffect)}m.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m settling per +30m later room entry`,
    },
    ww2_room_to_wait: {
      variableKey: 'ww2_room_timing',
      pillar: 'bedtime',
      outcomeLabel: 'waiting',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 8,
      buildAction: (b) =>
        b.rho < 0 && optMinStr && optMaxStr
          ? `Wait until ${optMinStr}–${optMaxStr} post-nap to cut room wait`
          : 'Wait closer to peak sleepiness before going to the room',
      buildWhy: (b) =>
        `Entering earlier adds awake time in the room (${Math.abs(Math.round(b.scaledEffect))}m saved per +30m later entry).`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m wait per +30m later room entry`,
    },
    ww2_room_to_bed_carry: {
      variableKey: 'ww2_room_timing',
      pillar: 'bedtime',
      outcomeLabel: 'bedtime carry',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 5,
      buildAction: (b) =>
        b.rho < 0 && optMinStr && optMaxStr
          ? `Enter room ${optMinStr}–${optMaxStr} post-nap to cut carrying`
          : 'Time bedtime closer to peak sleep pressure',
      buildWhy: (b) =>
        `Later room entry trims bedtime carrying by ~${Math.abs(Math.round(b.scaledEffect))}m per +30m.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m bedtime carry per +30m later room entry`,
    },
    ww2_room_to_carry: {
      variableKey: 'ww2_room_timing',
      pillar: 'bedtime',
      outcomeLabel: 'carrying',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 8,
      buildAction: (b) =>
        b.rho < 0 && optMinStr && optMaxStr
          ? `Wait until ${optMinStr}–${optMaxStr} post-nap to cut carrying`
          : 'Watch post-nap room timing to reduce carrying',
      buildWhy: (b) =>
        `Total carrying drops ~${Math.abs(Math.round(b.scaledEffect))}m for every +30m later room entry.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m carrying per +30m later room entry`,
    },
    ww2_room_to_waso: {
      variableKey: 'ww2_room_timing',
      pillar: 'bedtime',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 12,
      buildAction: (b) =>
        b.rho < 0
          ? 'Longer post-nap wake window cuts night wakings'
          : 'Don’t stretch post-nap wake window too late',
      buildWhy: (b) =>
        `Night awake time shifts ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m later room entry.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m later room entry`,
    },
    day_awake_sleep_to_waso: {
      variableKey: 'day_awake_total',
      pillar: 'wakings',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 10,
      buildAction: (b) =>
        b.rho < 0
          ? wakingThreshStr
            ? `Build at least ${wakingThreshStr} total day awake`
            : medDayAwakeStr
              ? `Aim for ${medDayAwakeStr}+ total day awake before bed`
              : 'Build enough total daytime awake hours'
          : 'Avoid over-stretching total daytime awake hours',
      buildWhy: (b) =>
        wakingThreshStr
          ? `Days clearing ${wakingThreshStr} awake before bedtime average far calmer nights (~${Math.abs(Math.round(b.scaledEffect))}m less awake per +30m day awake).`
          : `Each +30m of total daytime awake time shifts night awake by ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m day awake`,
    },
    day_awake_to_waso: {
      variableKey: 'day_awake_total',
      pillar: 'wakings',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 12,
      buildAction: (b) =>
        b.rho < 0
          ? wakingThreshStr
            ? `Build at least ${wakingThreshStr} total day awake`
            : medDayAwakeStr
              ? `Build at least ${medDayAwakeStr} total awake time`
              : 'More total daytime awake time cuts night wakings'
          : 'Avoid over-stretching total daytime awake hours',
      buildWhy: (b) =>
        `Total daytime awake hours drive sleep pressure overnight (~${Math.abs(Math.round(b.scaledEffect))}m less night awake per +30m).`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m day awake`,
    },
    day_awake_to_longest_stretch: {
      variableKey: 'day_awake_total',
      pillar: 'wakings',
      outcomeLabel: 'longest stretch',
      lowerIsBetter: false,
      controllable: true,
      minImpact: 15,
      buildAction: () =>
        wakingThreshStr
          ? `Build ${wakingThreshStr}+ day awake for longer stretches`
          : 'More daytime awake time lengthens sleep stretches',
      buildWhy: (b) =>
        `Every +30m of daytime awake time adds ~${Math.abs(Math.round(b.scaledEffect))}m to her longest uninterrupted night stretch.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m longest stretch per +30m day awake`,
    },
    day_awake_to_latency: {
      variableKey: 'day_awake_total',
      pillar: 'bedtime',
      outcomeLabel: 'settling',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 8,
      buildAction: (b) =>
        b.rho < 0
          ? 'More total daytime awake hours speeds up bedtime'
          : 'Too much daytime awake time slows down settling',
      buildWhy: (b) =>
        `Bedtime settling shifts by ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m of total daytime awake time.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m settling per +30m day awake`,
    },
    nap_dur_to_night_sleep: {
      variableKey: 'nap_length',
      pillar: 'total_sleep',
      outcomeLabel: 'night sleep',
      lowerIsBetter: false,
      controllable: true,
      minImpact: 15,
      buildAction: (b) =>
        b.rho < 0
          ? med24hStr
            ? `Balance naps inside her ${med24hStr} 24h sleep budget`
            : medNapStr
              ? `Trim naps past ${medNapStr} for longer nights`
              : 'Shorter naps trade into longer night sleep'
          : 'Longer daytime naps pair with longer night sleep',
      buildWhy: (b) =>
        b.rho < 0 && med24hStr
          ? `Her 24h sleep averages ${med24hStr}${settingExplain}. Every +30m nap trims ~${Math.abs(Math.round(b.scaledEffect))}m from night sleep, so shift bedtime later on big-nap days.`
          : `Night sleep changes by ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m nap.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night sleep per +30m nap`,
      buildBadge: (b) =>
        b.rho < 0
          ? `${Math.round(b.scaledEffect)}m night / +30m nap`
          : `+${Math.round(b.scaledEffect)}m night / +30m nap`,
    },
    nap_dur_to_waso: {
      variableKey: 'nap_length',
      pillar: 'wakings',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 12,
      buildAction: (b) =>
        b.rho > 0
          ? medNapStr
            ? `Cap afternoon nap near ${medNapStr} for calmer nights`
            : 'Keep afternoon nap shorter to cut night wakings'
          : 'Protect a longer daytime nap to reduce night wakings',
      buildWhy: (b) =>
        `Night awake time shifts by ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m change in nap length.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m nap`,
    },
    nap_dur_to_stretch: {
      variableKey: 'nap_length',
      pillar: 'wakings',
      outcomeLabel: 'longest stretch',
      lowerIsBetter: false,
      controllable: true,
      minImpact: 15,
      buildAction: (b) =>
        b.rho < 0
          ? 'Keep nap tighter for a longer uninterrupted stretch'
          : 'A fuller nap builds a longer uninterrupted night stretch',
      buildWhy: (b) =>
        `Longest stretch changes by ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m nap.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m stretch per +30m nap`,
    },
    nap_end_to_latency: {
      variableKey: 'nap_end_clock',
      pillar: 'bedtime',
      outcomeLabel: 'settling',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 8,
      buildAction: (b) =>
        b.rho > 0
          ? 'Wake her from nap earlier (or shift bedtime later)'
          : 'Later nap wake-ups settled faster',
      buildWhy: (b) =>
        `Settling shifts ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m later nap end.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m settling per +30m later nap wake`,
    },
    nap_end_to_waso: {
      variableKey: 'nap_end_clock',
      pillar: 'wakings',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 12,
      buildAction: (b) =>
        b.rho > 0
          ? 'End afternoon nap earlier to cut night wakings'
          : 'Later nap wake-ups linked to calmer nights',
      buildWhy: (b) =>
        `Night awake time shifts ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m later nap wake.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m later nap wake`,
    },
    am_wake_to_waso: {
      variableKey: 'morning_wake',
      pillar: 'wakings',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 12,
      buildAction: (b) =>
        b.rho > 0
          ? 'Keep morning wake consistent & earlier'
          : 'Later morning wake-ups paired with calmer nights',
      buildWhy: (b) =>
        `Sleeping in leaves less room for daytime awake time (${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m later wake).`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m later wake`,
    },
    am_wake_to_latency: {
      variableKey: 'morning_wake',
      pillar: 'wakings',
      outcomeLabel: 'settling',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 8,
      buildAction: (b) =>
        b.rho > 0
          ? 'Keep morning wake steady (earlier starts smooth out bedtime)'
          : 'Later mornings settled faster at bedtime',
      buildWhy: (b) =>
        `Earlier mornings build stronger sleep pressure before bed (~${Math.abs(Math.round(b.scaledEffect))}m settling difference per +30m wake shift).`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m settling per +30m later wake`,
    },
    ww1_to_waso: {
      variableKey: 'morning_wake',
      pillar: 'wakings',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 10,
      buildAction: (b) =>
        b.rho < 0
          ? 'Avoid oversleeping past morning wake time'
          : 'Keep first wake window gentle before nap',
      buildWhy: (b) =>
        `Longer morning wake windows before nap add to total daytime sleep pressure (~${Math.abs(Math.round(b.scaledEffect))}m less night awake per +30m).`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m morning wake window`,
    },
    bedtime_clock_to_waso: {
      variableKey: 'bedtime_clock',
      pillar: 'bedtime',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 12,
      buildAction: (b) =>
        b.rho < 0
          ? 'Slightly later bedtime sleep cuts overnight awake time'
          : 'Earlier bedtime sleep cuts overnight awake time',
      buildWhy: (b) =>
        `Night awake time shifts ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m later sleep onset.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +30m later sleep`,
    },
    bedtime_clock_to_stretch: {
      variableKey: 'bedtime_clock',
      pillar: 'bedtime',
      outcomeLabel: 'first stretch',
      lowerIsBetter: false,
      controllable: true,
      minImpact: 15,
      buildAction: (b) =>
        b.rho > 0
          ? 'Later sleep onset gives a longer first stretch'
          : 'Earlier sleep onset gives a longer first stretch',
      buildWhy: (b) =>
        `First stretch shifts ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m per +30m later sleep onset.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m first stretch per +30m later sleep`,
    },
    latency_to_waso: {
      variableKey: 'bedtime_struggle',
      pillar: 'bedtime',
      outcomeLabel: 'night awake',
      lowerIsBetter: true,
      controllable: false,
      minImpact: 10,
      buildAction: (b) =>
        b.rho > 0
          ? 'Long bedtime battles warn of rougher night wakings'
          : 'Longer bedtimes didn’t worsen overnight wakings',
      buildWhy: (b) =>
        `Each +15m of bedtime struggle tracks with ${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m overnight awake time.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m night awake per +15m settling`,
    },
    dinner_ordinal_to_first_stretch: {
      variableKey: 'dinner_well',
      pillar: 'routine',
      outcomeLabel: 'first stretch',
      lowerIsBetter: false,
      controllable: true,
      minImpact: 20,
      buildAction: () => 'Prioritize a fuller dinner or bedtime snack',
      buildWhy: (b) =>
        `Each step up in dinner intake (little → normal → well) adds ~${Math.abs(Math.round(b.scaledEffect))}m to her first uninterrupted sleep stretch.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m first stretch per dinner tier`,
    },
    prior2d_sleep_to_bed_carry: {
      variableKey: 'sleep_debt',
      pillar: 'bedtime',
      outcomeLabel: 'bedtime carry',
      lowerIsBetter: true,
      controllable: true,
      minImpact: 4,
      buildAction: (b) =>
        b.rho < 0
          ? 'Protect prior-day sleep to trim bedtime carrying'
          : 'Balance prior-day sleep load before bedtime',
      buildWhy: (b) =>
        `Each +30m less sleep averaged over the prior 2 days adds ~${Math.abs(Math.round(b.scaledEffect))}m of bedtime carrying.`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m bedtime carry per +30m prior 2d sleep`,
    },
    ww_ratio_to_first_stretch: {
      variableKey: 'ww_balance',
      pillar: 'wakings',
      outcomeLabel: 'first stretch',
      lowerIsBetter: false,
      controllable: true,
      minImpact: 20,
      buildAction: (b) =>
        b.rho < 0
          ? 'Balance morning WW1 vs post-nap WW2 for longer first stretch'
          : 'Keep post-nap wake window longer than morning wake window',
      buildWhy: (b) =>
        `A steep WW2/WW1 mismatch tracks with shorter first sleep stretches (${Math.round(b.scaledEffect)}m per +0.2 ratio).`,
      buildProof: (b) =>
        `${b.scaledEffect >= 0 ? '+' : ''}${Math.round(b.scaledEffect)}m first stretch per +0.2 WW ratio`,
    },
  }

  for (const b of childSleep.bivariateTests) {
    const spec = bivMap[b.id]
    if (!spec) continue
    const absEff = Math.round(Math.abs(b.scaledEffect))
    if (b.pValue >= 0.15 || absEff < spec.minImpact) continue

    const ciStr = `[${b.ciLow >= 0 ? '+' : ''}${b.ciLow.toFixed(2)}, ${b.ciHigh >= 0 ? '+' : ''}${b.ciHigh.toFixed(2)}]`
    const sign = spec.lowerIsBetter ? '-' : '+'
    const impactBadge = spec.buildBadge
      ? spec.buildBadge(b)
      : `${sign}${absEff}m ${spec.outcomeLabel}`

    candidates.push({
      id: `rec_biv_${b.id}`,
      variableKey: spec.variableKey,
      pillar: spec.pillar,
      action: spec.buildAction(b),
      whyText: spec.buildWhy(b),
      impactBadge,
      proofLine: spec.buildProof(b),
      outcomeLabel: spec.outcomeLabel,
      tone: spec.controllable ? 'positive' : 'neutral',
      tier: b.pValue < 0.05 ? 'solid' : 'promising',
      controllable: spec.controllable,
      pValue: b.pValue,
      pMethod: b.pMethod,
      fdrQValue: b.fdrQValue ?? null,
      sampleSize: b.n,
      sampleLabel: `${b.n} nights`,
      minutesImpact: absEff,
      math: {
        testName:
          b.pMethod === 'exact'
            ? 'Spearman rank + Exact permutation'
            : 'Spearman rank + MC permutation',
        statisticLabel: `rho = ${b.rho >= 0 ? '+' : ''}${b.rho.toFixed(2)}`,
        pValue: b.pValue,
        pMethod: b.pMethod,
        fdrQValue: b.fdrQValue ?? null,
        ciLabel: `95% boot CI on rho: ${ciStr}`,
        effectFormula: `Theil-Sen: ${b.scaledEffect >= 0 ? '+' : ''}${b.scaledEffect.toFixed(1)} ${b.effectUnit}`,
        caveat: 'Observational trend — confirm with a 4–5 night tweak.',
      },
    })
  }

  // Deduplicate by variableKey (keep lowest p-value, then largest minutesImpact)
  const bestByVar = new Map<string, SleepRecommendation>()
  for (const cand of candidates) {
    const prev = bestByVar.get(cand.variableKey)
    if (
      !prev ||
      cand.pValue < prev.pValue - 0.005 ||
      (Math.abs(cand.pValue - prev.pValue) <= 0.005 && cand.minutesImpact > prev.minutesImpact)
    ) {
      bestByVar.set(cand.variableKey, cand)
    }
  }

  return Array.from(bestByVar.values())
    .sort((a, b) => {
      if (Math.abs(a.pValue - b.pValue) > 0.002) return a.pValue - b.pValue
      return b.minutesImpact - a.minutesImpact
    })
    .slice(0, 4)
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
  childRecommendations: SleepRecommendation[]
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
  const childRecommendations: SleepRecommendation[] =
    tier >= 1 ? buildLowPChildRecommendations(childSleep) : []
  const adultInsights: InsightCard[] = []
  const crossInsights: InsightCard[] = []

  if (tier >= 1) {
    // --- 1. Child Sleep Insight Cards (strictly signal-only — ZERO "no link yet" fluff!) ---
    const bMap = new Map(childSleep.bivariateTests.map((t) => [t.id, t]))
    const ww2Lat = bMap.get('ww2_room_to_latency')
    const sp = childSleep.sleepPressure
    if (ww2Lat && sp.ww2ToSleepSummary.median !== null && Math.abs(ww2Lat.rho) >= 0.45 && ww2Lat.pValue < 0.15) {
      const floorStr = formatMinutesAsDuration(sp.ww2ToSleepSummary.median)
      const roomMinStr =
        sp.optimalRoomEntryMin !== null ? formatMinutesAsDuration(sp.optimalRoomEntryMin) : ''
      const roomMaxStr =
        sp.optimalRoomEntryMax !== null ? formatMinutesAsDuration(sp.optimalRoomEntryMax) : ''
      const split = sp.earlyVsLateRoomSplit
      const effectLabel =
        split && Math.abs(split.latencyDiffMin) >= 5
          ? `${split.latencyDiffMin > 0 ? '+' : ''}${Math.round(split.latencyDiffMin)}m settling`
          : `${ww2Lat.scaledEffect >= 0 ? '+' : ''}${Math.round(ww2Lat.scaledEffect)}m / +30m`
      childInsights.push(
        cardFromBivariate(
          ww2Lat,
          roomMinStr && roomMaxStr
            ? `Start bedtime ${roomMinStr}–${roomMaxStr} after nap`
            : `Start bedtime closer to ${floorStr} post-nap`,
          split
            ? `Waiting until after ${formatMinutesAsDuration(split.thresholdMin)} drops settling from ${split.earlyMeanLatencyMin.toFixed(0)}m to ${split.lateMeanLatencyMin.toFixed(0)}m (asleep ~${floorStr} post-nap).`
            : `She typically falls asleep ~${floorStr} after nap (${Math.round(ww2Lat.scaledEffect)}m per +30m later room entry).`,
          effectLabel,
          ww2Lat.rho < 0 ? 'positive' : 'negative',
          split
            ? `${split.lateCount} late vs ${split.earlyCount} early nights (${formatP(split.pValue, split.pMethod)}).`
            : 'Confirm with a 5-night timing shift.',
          9.5,
        ),
      )
    }

    const ww2Wait = bMap.get('ww2_room_to_wait')
    const cb = childSleep.carryingBreakdown
    if (ww2Wait && cb.bedtimeWaitSharePct !== null && Math.abs(ww2Wait.rho) >= 0.45 && ww2Wait.pValue < 0.15) {
      childInsights.push(
        cardFromBivariate(
          ww2Wait,
          `${cb.bedtimeWaitSharePct}% of bedtime is waiting before carrying`,
          `Typical bedtime: ${formatMinutesAsDuration(cb.bedtimeMedianWaitMin ?? 0)} waiting + ${formatMinutesAsDuration(cb.bedtimeMedianCarryMin ?? 0)} carried. Starting later trims ${Math.abs(Math.round(ww2Wait.scaledEffect))}m per +30m.`,
          `${ww2Wait.scaledEffect >= 0 ? '+' : ''}${Math.round(ww2Wait.scaledEffect)}m wait / +30m`,
          ww2Wait.rho < 0 ? 'positive' : 'negative',
          'Excess bedtime duration comes mainly from going to the room before sleep pressure peaks.',
          8.0,
        ),
      )
    }

    const napNight = bMap.get('nap_dur_to_night_sleep')
    const budget = childSleep.sleepBudget
    if (napNight && budget.total24hSleepSummary.median !== null && napNight.rho <= -0.45 && napNight.pValue < 0.15) {
      const med24 = formatMinutesAsDuration(budget.total24hSleepSummary.median)
      childInsights.push(
        cardFromBivariate(
          napNight,
          `Longer naps cut into night sleep (${med24} daily cap)`,
          `Each +30m of nap trades for ~${Math.abs(Math.round(napNight.scaledEffect))}m less night sleep.`,
          `${Math.round(napNight.scaledEffect)}m night / +30m nap`,
          'neutral',
          'Her 24h sleep need stays tightly bounded around her daily average.',
          7.2,
        ),
      )
    }

    const napWaso = bMap.get('nap_dur_to_waso')
    if (napWaso && Math.abs(napWaso.rho) >= 0.45 && napWaso.pValue < 0.15) {
      childInsights.push(
        cardFromBivariate(
          napWaso,
          napWaso.rho > 0
            ? 'Longer naps lead to more night awake time'
            : 'Longer naps lead to calmer nights',
          `Each +30m nap shifts night awake time by ${napWaso.scaledEffect >= 0 ? '+' : ''}${Math.round(napWaso.scaledEffect)}m.`,
          `${napWaso.scaledEffect >= 0 ? '+' : ''}${Math.round(napWaso.scaledEffect)}m awake / +30m nap`,
          napWaso.rho > 0 ? 'negative' : 'positive',
          'Test capping or extending naps by 15–20m for 4 nights.',
          7.8,
        ),
      )
    }

    const dayAwakeWaso =
      [bMap.get('day_awake_sleep_to_waso'), bMap.get('day_awake_to_waso')]
        .filter((v): v is BivariateStatResult => v !== undefined)
        .sort((a, b) => a.pValue - b.pValue)[0]
    if (dayAwakeWaso && Math.abs(dayAwakeWaso.rho) >= 0.45 && dayAwakeWaso.pValue < 0.15) {
      childInsights.push(
        cardFromBivariate(
          dayAwakeWaso,
          dayAwakeWaso.rho < 0
            ? 'More total daytime awake time cuts night wakings'
            : 'Too much daytime awake time increases night wakings',
          `Each +30m awake during the day shifts night awake time by ${dayAwakeWaso.scaledEffect >= 0 ? '+' : ''}${Math.round(dayAwakeWaso.scaledEffect)}m.`,
          `${dayAwakeWaso.scaledEffect >= 0 ? '+' : ''}${Math.round(dayAwakeWaso.scaledEffect)}m awake / +30m`,
          dayAwakeWaso.rho < 0 ? 'positive' : 'negative',
          'Total daytime awake time combines morning wake, nap length, and bedtime.',
          7.6,
        ),
      )
    }

    const napEndLat = bMap.get('nap_end_to_latency')
    if (napEndLat && Math.abs(napEndLat.rho) >= 0.45 && napEndLat.pValue < 0.15) {
      childInsights.push(
        cardFromBivariate(
          napEndLat,
          napEndLat.rho > 0
            ? 'Later nap wake-ups stretch out bedtime'
            : 'Later nap wake-ups settle faster',
          `Each +30m later nap wake shifts settling by ${napEndLat.scaledEffect >= 0 ? '+' : ''}${Math.round(napEndLat.scaledEffect)}m.`,
          `${napEndLat.scaledEffect >= 0 ? '+' : ''}${Math.round(napEndLat.scaledEffect)}m / +30m`,
          napEndLat.rho > 0 ? 'negative' : 'positive',
          'Driven largely by how much awake time remains before bedtime.',
          5.0,
        ),
      )
    }

    const nightMood = bMap.get('night_sleep_to_next_am_mood')
    if (nightMood && Math.abs(nightMood.rho) >= 0.45 && nightMood.pValue < 0.15) {
      childInsights.push(
        cardFromBivariate(
          nightMood,
          'Longer night sleep lifts next-morning mood',
          `Next-morning mood shifts ${nightMood.scaledEffect >= 0 ? '+' : ''}${nightMood.scaledEffect.toFixed(2)} pts per extra hour slept.`,
          `${nightMood.scaledEffect >= 0 ? '+' : ''}${nightMood.scaledEffect.toFixed(2)} mood / +1h`,
          nightMood.rho > 0 ? 'positive' : 'negative',
          'Forward-aligned (Night D → Morning D+1).',
          4.5,
        ),
      )
    }

    // Surface top low-p group comparisons (Daycare, Active day, Sick, Dinner, Bath, Solo) if p < 0.1 and unconfounded
    const minCardMinority = childSleep.completeNights >= 10 ? 3 : 2
    for (const fc of childSleep.factorComparisons) {
      if (
        fc.pValue >= 0.1 ||
        fc.variableKey === 'ww2_room_timing' ||
        fc.variableKey === 'nap_length' ||
        fc.variableKey === 'day_awake_total' ||
        fc.minutesSaved < 10 ||
        Math.min(fc.groupACount, fc.groupBCount) < minCardMinority ||
        fc.isTimingConfounded ||
        fc.isCollinearConfounded ||
        (fc.variableKey === 'daycare' &&
          fc.outcomeId === 'night_sleep' &&
          childSleep.settingComparison?.napExplainsNightGap)
      ) {
        continue
      }
      const aBetter = fc.betterGroupLabel === fc.groupALabel
      const bVal = Math.round(aBetter ? fc.groupAMean : fc.groupBMean)
      const wVal = Math.round(aBetter ? fc.groupBMean : fc.groupAMean)
      const sign = fc.lowerIsBetter ? '-' : '+'
      const ciExcludesZero =
        (fc.ciLow > 0 && fc.ciHigh > 0) || (fc.ciLow < 0 && fc.ciHigh < 0)
      const totalN = fc.groupACount + fc.groupBCount
      const passesFdr = fc.fdrQValue == null || fc.fdrQValue < 0.05
      const conf: ConfidenceLevel =
        ciExcludesZero && passesFdr && fc.pValue < 0.01 && totalN >= 20
          ? 'high'
          : ciExcludesZero &&
              passesFdr &&
              ((fc.pValue < 0.015 && totalN >= 8) || (fc.pValue < 0.03 && totalN >= 14))
            ? 'moderate'
            : 'early'
      childInsights.push({
        id: `card_${fc.id}`,
        stream: 'child_sleep',
        headline: fc.actionHint,
        summary: `${fc.betterGroupLabel}: ${formatMinutesAsDuration(bVal)} ${fc.outcomeLabel} vs ${fc.worseGroupLabel}: ${formatMinutesAsDuration(wVal)}.`,
        effectLabel: `${sign}${fc.minutesSaved}m ${fc.outcomeLabel}`,
        effectDirection: fc.controllable ? 'positive' : 'neutral',
        sampleSize: fc.groupACount + fc.groupBCount,
        sampleLabel: `${fc.groupACount} vs ${fc.groupBCount}n`,
        directionLag: 'Same night',
        confidence: conf,
        leverageScore: (fc.minutesSaved / 6) * confidenceWeight(conf),
        math: {
          testName:
            fc.pMethod === 'exact'
              ? 'Two-group diff + Exact permutation'
              : 'Two-group diff + MC permutation',
          statisticLabel: `Mean diff = ${fc.diffMean >= 0 ? '+' : ''}${fc.diffMean.toFixed(1)}m`,
          pValue: fc.pValue,
          pMethod: fc.pMethod,
          fdrQValue: fc.fdrQValue ?? null,
          ciLabel: `95% boot CI: [${fc.ciLow >= 0 ? '+' : ''}${fc.ciLow.toFixed(1)}, ${fc.ciHigh >= 0 ? '+' : ''}${fc.ciHigh.toFixed(1)}]m`,
          effectFormula: `${fc.groupALabel} vs ${fc.groupBLabel}`,
          caveat: 'Observational comparison across logged nights.',
        },
      })
    }

    childInsights.sort((a, b) => (a.math.pValue ?? 1) - (b.math.pValue ?? 1))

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

  let headline = 'Log 5 completed days to surface patterns.'
  if (tier >= 1) {
    const topRec = childRecommendations[0]
    if (takeaways[0]) {
      headline = `${takeaways[0].headline} (${completeCycles} nights · ${adultDays} mood days).`
    } else if (topRec) {
      headline = `${topRec.action} (${topRec.impactBadge}, p=${topRec.pValue < 0.001 ? '<0.001' : topRec.pValue.toFixed(3)}).`
    } else {
      headline = `${completeCycles} nights & ${adultDays} mood days tracked — no single factor beats noise yet.`
    }
  }

  return {
    tier,
    childInsights,
    childRecommendations,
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
