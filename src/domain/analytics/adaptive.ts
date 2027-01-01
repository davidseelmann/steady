import { getClockMinutes } from './preprocess'
import { mean, median, permutationGroupDiffP, permutationSpearmanP, sampleStd, spearman } from './stats'
import type {
  AdaptiveChecklistItem,
  AdaptiveGroupBar,
  AdaptiveIndicator,
  AdaptiveIndicatorChart,
  AdaptiveOutcomeId,
  AdaptiveSleepSummary,
  AdaptiveTimeWindow,
  AnalyticsTimezone,
  CanonicalSleepCycle,
  IndicatorDrift,
  ScoreLeakBreakdown,
} from './types'

interface OutcomeConfig {
  id: AdaptiveOutcomeId
  yUnit: 'pts' | 'min' | 'wakes'
  lowerIsBetter: boolean
  extract: (c: CanonicalSleepCycle) => number | null
  minMeaningfulDiff: number
  formatVal: (v: number) => string
  formatDiff: (absDiff: number, isGood: boolean) => string
  shortUnitWord: string
}

function fmtDur(minutes: number): string {
  const r = Math.max(0, Math.round(Math.abs(minutes)))
  if (r < 60) return `${r}m`
  const h = Math.floor(r / 60)
  const m = r % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function fmtClock(minFromMidnight: number): string {
  const tot = ((Math.round(minFromMidnight) % 1440) + 1440) % 1440
  return `${String(Math.floor(tot / 60)).padStart(2, '0')}:${String(tot % 60).padStart(2, '0')}`
}

function fmtClockNoon(minFromNoon: number): string {
  return fmtClock(12 * 60 + minFromNoon)
}

function fmtWakes(v: number): string {
  const rounded = Math.round(v * 10) / 10
  return `${rounded}`
}

const OUTCOME_CONFIGS: Record<AdaptiveOutcomeId, OutcomeConfig> = {
  night_score: {
    id: 'night_score',
    yUnit: 'pts',
    lowerIsBetter: false,
    extract: (c) => (c.isCompleteNight ? c.nightScore : null),
    minMeaningfulDiff: 3,
    formatVal: (v) => `${Math.round(v)}`,
    formatDiff: (absDiff, isGood) => `${isGood ? '+' : '−'}${Math.round(absDiff)} pts`,
    shortUnitWord: 'pts',
  },
  wakings: {
    id: 'wakings',
    yUnit: 'wakes',
    lowerIsBetter: true,
    extract: (c) => (c.isCompleteNight ? c.wakingCount : null),
    minMeaningfulDiff: 0.3,
    formatVal: (v) => fmtWakes(v),
    formatDiff: (absDiff, isGood) => `${isGood ? '−' : '+'}${absDiff.toFixed(1)} wake${Math.abs(absDiff - 1) < 0.05 ? '' : 's'}`,
    shortUnitWord: 'wakings',
  },
  night_sleep: {
    id: 'night_sleep',
    yUnit: 'min',
    lowerIsBetter: false,
    extract: (c) => (c.isCompleteNight ? c.nightSleepMin : null),
    minMeaningfulDiff: 12,
    formatVal: (v) => fmtDur(v),
    formatDiff: (absDiff, isGood) => `${isGood ? '+' : '−'}${fmtDur(absDiff)} sleep`,
    shortUnitWord: 'night sleep',
  },
  settling: {
    id: 'settling',
    yUnit: 'min',
    lowerIsBetter: true,
    extract: (c) => (c.hasBedtimeOnset && c.onsetLatencyMin !== null ? c.onsetLatencyMin : null),
    minMeaningfulDiff: 6,
    formatVal: (v) => `${Math.round(v)}m`,
    formatDiff: (absDiff, isGood) => `${isGood ? '−' : '+'}${Math.round(absDiff)}m settle`,
    shortUnitWord: 'settling',
  },
}

interface ContinuousFeatureSpec {
  kind: 'continuous'
  variableKey: string
  label: string
  category: AdaptiveIndicator['category']
  controllable: boolean
  xUnit: 'clock' | 'duration' | 'scale'
  roundStep: number
  minSpread: number
  extract: (c: CanonicalSleepCycle, tz: AnalyticsTimezone) => number | null
  formatX: (v: number) => string
  formatLowGroup: (cut: number) => string
  formatHighGroup: (cut: number) => string
  actionForWinner: (winnerIsHigh: boolean, cut: number) => string
  skipForOutcomes?: AdaptiveOutcomeId[]
}

interface BinaryFeatureSpec {
  kind: 'binary'
  variableKey: string
  label: string
  category: AdaptiveIndicator['category']
  controllable: boolean
  extract: (c: CanonicalSleepCycle) => boolean | null
  trueLabel: string
  falseLabel: string
  actionTrue: string
  actionFalse: string
  skipForOutcomes?: AdaptiveOutcomeId[]
}

type FeatureSpec = ContinuousFeatureSpec | BinaryFeatureSpec

function humanizeTag(tagId: string): string {
  return tagId
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ')
}

function buildFeatureSpecs(cycles: CanonicalSleepCycle[]): FeatureSpec[] {
  const base: FeatureSpec[] = [
    {
      kind: 'continuous',
      variableKey: 'morning_wake',
      label: 'Morning wake time',
      category: 'timing',
      controllable: true,
      xUnit: 'clock',
      roundStep: 5,
      minSpread: 15,
      extract: (c) => c.morningWakeClockMin,
      formatX: fmtClock,
      formatLowGroup: (cut) => `By ${fmtClock(cut)}`,
      formatHighGroup: (cut) => `After ${fmtClock(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Let mornings land past ${fmtClock(cut)}` : `Start mornings by ${fmtClock(cut)}`,
    },
    {
      kind: 'continuous',
      variableKey: 'ww1',
      label: 'Morning wake window',
      category: 'timing',
      controllable: true,
      xUnit: 'duration',
      roundStep: 10,
      minSpread: 20,
      extract: (c) => c.ww1Min,
      formatX: fmtDur,
      formatLowGroup: (cut) => `< ${fmtDur(cut)}`,
      formatHighGroup: (cut) => `≥ ${fmtDur(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Keep WW1 at ${fmtDur(cut)}+ before nap` : `Start nap under ${fmtDur(cut)} awake`,
    },
    {
      kind: 'continuous',
      variableKey: 'nap_length',
      label: 'Nap length',
      category: 'nap',
      controllable: true,
      xUnit: 'duration',
      roundStep: 10,
      minSpread: 15,
      extract: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      formatX: fmtDur,
      formatLowGroup: (cut) => `≤ ${fmtDur(cut)}`,
      formatHighGroup: (cut) => `> ${fmtDur(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Protect a ${fmtDur(cut)}+ nap` : `Cap daytime nap near ${fmtDur(cut)}`,
    },
    {
      kind: 'continuous',
      variableKey: 'nap_end',
      label: 'Nap end time',
      category: 'nap',
      controllable: true,
      xUnit: 'clock',
      roundStep: 10,
      minSpread: 15,
      extract: (c) => c.lastNapEndClockMin,
      formatX: fmtClock,
      formatLowGroup: (cut) => `By ${fmtClock(cut)}`,
      formatHighGroup: (cut) => `After ${fmtClock(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Let nap finish after ${fmtClock(cut)}` : `End nap by ${fmtClock(cut)}`,
    },
    {
      kind: 'continuous',
      variableKey: 'ww2_room',
      label: 'Post-nap to room',
      category: 'timing',
      controllable: true,
      xUnit: 'duration',
      roundStep: 10,
      minSpread: 20,
      extract: (c) => c.ww2ToRoomMin,
      formatX: fmtDur,
      formatLowGroup: (cut) => `< ${fmtDur(cut)}`,
      formatHighGroup: (cut) => `≥ ${fmtDur(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Wait ${fmtDur(cut)}+ after nap` : `Enter room within ${fmtDur(cut)} post-nap`,
    },
    {
      kind: 'continuous',
      variableKey: 'day_awake',
      label: 'Total day awake',
      category: 'timing',
      controllable: true,
      xUnit: 'duration',
      roundStep: 15,
      minSpread: 20,
      extract: (c) => c.totalDayAwakeMin,
      formatX: fmtDur,
      formatLowGroup: (cut) => `< ${fmtDur(cut)}`,
      formatHighGroup: (cut) => `≥ ${fmtDur(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Build ${fmtDur(cut)}+ awake before bed` : `Keep total day awake under ${fmtDur(cut)}`,
    },
    {
      kind: 'continuous',
      variableKey: 'bedtime_clock',
      label: 'Bedtime asleep',
      category: 'timing',
      controllable: true,
      xUnit: 'clock',
      roundStep: 10,
      minSpread: 15,
      extract: (c) => c.firstAsleepMinFromNoon,
      formatX: fmtClockNoon,
      formatLowGroup: (cut) => `By ${fmtClockNoon(cut)}`,
      formatHighGroup: (cut) => `After ${fmtClockNoon(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Aim asleep after ${fmtClockNoon(cut)}` : `Aim asleep by ${fmtClockNoon(cut)}`,
      // Asleep clock shifts TNS mathematically when morning wake is fixed; keep it informative
    },
    {
      kind: 'continuous',
      variableKey: 'bedtime_walk',
      label: 'Bedtime carry time',
      category: 'routine',
      controllable: true,
      xUnit: 'duration',
      roundStep: 5,
      minSpread: 10,
      extract: (c) => (c.hasBedtimeOnset ? c.bedtimeCarryMin : null),
      formatX: fmtDur,
      formatLowGroup: (cut) => `≤ ${fmtDur(cut)}`,
      formatHighGroup: (cut) => `> ${fmtDur(cut)}`,
      actionForWinner: (hi, cut) =>
        hi ? `Longer bedtime settle (>${fmtDur(cut)})` : `Keep bedtime carry ≤ ${fmtDur(cut)}`,
      skipForOutcomes: ['settling'],
    },
    {
      kind: 'continuous',
      variableKey: 'bedtime_mood',
      label: 'Bedtime mood',
      category: 'context',
      controllable: false,
      xUnit: 'scale',
      roundStep: 1,
      minSpread: 1,
      extract: (c) => c.bedtimeMood ?? null,
      formatX: (v) => `${Math.round(v)}/5`,
      formatLowGroup: (cut) => `≤ ${Math.round(cut)}/5`,
      formatHighGroup: (cut) => `> ${Math.round(cut)}/5`,
      actionForWinner: (hi, cut) =>
        hi ? `Calmer mood (>${Math.round(cut)}/5) helps` : `Lower mood (≤${Math.round(cut)}/5) tracked better`,
    },
    {
      kind: 'binary',
      variableKey: 'dinner_well',
      label: 'Dinner: Ate well',
      category: 'routine',
      controllable: true,
      extract: (c) => (c.dinnerIntake === undefined ? null : c.dinnerIntake === 'well'),
      trueLabel: 'Ate well',
      falseLabel: 'Light/normal',
      actionTrue: 'Offer a filling dinner',
      actionFalse: 'Keep dinner light-to-normal',
    },
    {
      kind: 'binary',
      variableKey: 'dinner_little',
      label: 'Dinner: Ate little',
      category: 'routine',
      controllable: true,
      extract: (c) => (c.dinnerIntake === undefined ? null : c.dinnerIntake === 'little'),
      trueLabel: 'Ate little',
      falseLabel: 'Normal/well',
      actionTrue: 'Light dinner days tracked better',
      actionFalse: 'Avoid very light dinners',
    },
    {
      kind: 'binary',
      variableKey: 'bath_afternoon',
      label: 'Afternoon bath',
      category: 'routine',
      controllable: true,
      extract: (c) => (c.bathTime === undefined ? null : c.bathTime === 'afternoon'),
      trueLabel: 'PM bath',
      falseLabel: 'No PM bath',
      actionTrue: 'Include an afternoon bath',
      actionFalse: 'Skip afternoon bath',
    },
    {
      kind: 'binary',
      variableKey: 'is_sick',
      label: 'Health (Sick)',
      category: 'context',
      controllable: false,
      extract: (c) => (c.isSick === undefined ? null : c.isSick),
      trueLabel: 'Sick',
      falseLabel: 'Healthy',
      actionTrue: 'Expect rougher nights while sick',
      actionFalse: 'Healthy nights stay much stronger',
    },
    {
      kind: 'binary',
      variableKey: 'day_setting',
      label: 'Daycare vs Home',
      category: 'context',
      controllable: false,
      extract: (c) => (c.daySetting === undefined ? null : c.daySetting === 'daycare'),
      trueLabel: 'Daycare',
      falseLabel: 'Home',
      actionTrue: 'Daycare days track smoother nights',
      actionFalse: 'Home days track smoother nights',
    },
    {
      kind: 'binary',
      variableKey: 'active_day',
      label: 'Outdoors / active day',
      category: 'routine',
      controllable: true,
      extract: (c) => (c.activeDay === undefined ? null : c.activeDay),
      trueLabel: 'Active / out',
      falseLabel: 'Quiet day',
      actionTrue: 'Get outdoor active play in',
      actionFalse: 'Keep days calmer indoors',
    },
    {
      kind: 'binary',
      variableKey: 'screen_before_bed',
      label: 'Evening screens',
      category: 'routine',
      controllable: true,
      extract: (c) => (c.screenBeforeBed === undefined ? null : c.screenBeforeBed !== 'none'),
      trueLabel: 'Any screens',
      falseLabel: 'No screens',
      actionTrue: 'Early/some screens tracked fine',
      actionFalse: 'Skip evening screens',
    },
    {
      kind: 'binary',
      variableKey: 'bedtime_snack',
      label: 'Bedtime snack / milk',
      category: 'routine',
      controllable: true,
      extract: (c) => (c.bedtimeSnack === undefined ? null : c.bedtimeSnack),
      trueLabel: 'With snack',
      falseLabel: 'No snack',
      actionTrue: 'Offer a bedtime milk or snack',
      actionFalse: 'Skip bedtime snack',
    },
    {
      kind: 'binary',
      variableKey: 'wind_down_calm',
      label: 'Calm wind-down',
      category: 'routine',
      controllable: true,
      extract: (c) =>
        c.windDownStyle === undefined
          ? null
          : c.windDownStyle === 'calm_books' || c.windDownStyle === 'massage',
      trueLabel: 'Books / massage',
      falseLabel: 'Active / other',
      actionTrue: 'Keep wind-down calm (books/massage)',
      actionFalse: 'Calm wind-down didn’t lift scores',
    },
  ]

  // Dynamically include user moodTags that appear on >= 3 and <= N - 3 nights
  const tagCounts = new Map<string, number>()
  for (const c of cycles) {
    for (const t of c.moodTags) {
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
    }
  }
  for (const [tag, count] of tagCounts.entries()) {
    if (count >= 3 && cycles.length - count >= 3) {
      base.push({
        kind: 'binary',
        variableKey: `tag_${tag}`,
        label: `Tag: ${humanizeTag(tag)}`,
        category: 'context',
        controllable: false,
        extract: (c) => c.moodTags.includes(tag),
        trueLabel: humanizeTag(tag),
        falseLabel: `No ${humanizeTag(tag).toLowerCase()}`,
        actionTrue: `${humanizeTag(tag)} nights trend better`,
        actionFalse: `Nights without ${humanizeTag(tag).toLowerCase()} trend better`,
      })
    }
  }

  return base
}

function getSplitHalfRho(
  pairs: { x: number; y: number }[],
  minSide = 5,
): { earlierRho: number | null; recentRho: number | null; earlierCount: number; recentCount: number } {
  const n = pairs.length
  if (n < 12) {
    return { earlierRho: null, recentRho: null, earlierCount: 0, recentCount: 0 }
  }
  const mid = Math.floor(n / 2)
  const earlier = pairs.slice(0, mid)
  const recent = pairs.slice(mid)

  const calc = (slice: { x: number; y: number }[]): number | null => {
    if (slice.length < minSide) return null
    const xs = slice.map((p) => p.x)
    const ys = slice.map((p) => p.y)
    if (new Set(xs).size < 2 || new Set(ys).size < 2) return null
    return spearman(xs, ys)
  }

  return {
    earlierRho: calc(earlier),
    recentRho: calc(recent),
    earlierCount: earlier.length,
    recentCount: recent.length,
  }
}

function classifyDrift(
  allPairs: { x: number; y: number; dateKey: string }[],
  allValidKeys: string[],
  lowerIsBetter: boolean,
): { drift: IndicatorDrift; driftNote: string | null; earlierRho: number | null; recentRho: number | null } {
  if (allValidKeys.length < 12) {
    return { drift: 'steady', driftNote: null, earlierRho: null, recentRho: null }
  }
  const midKey = allValidKeys[Math.floor(allValidKeys.length / 2)]
  const earlierPairs = allPairs.filter((p) => p.dateKey < midKey)
  const recentPairs = allPairs.filter((p) => p.dateKey >= midKey)

  // Check if feature is essentially new (logged mostly in the recent half)
  if (earlierPairs.length < 2 && recentPairs.length >= 4) {
    return {
      drift: 'new',
      driftNote: 'New indicator (mostly logged recently)',
      earlierRho: null,
      recentRho:
        new Set(recentPairs.map((p) => p.x)).size >= 2 &&
        new Set(recentPairs.map((p) => p.y)).size >= 2
          ? spearman(recentPairs.map((p) => p.x), recentPairs.map((p) => p.y))
          : null,
    }
  }

  const { earlierRho, recentRho } = getSplitHalfRho(allPairs)
  if (earlierRho === null || recentRho === null) {
    return { drift: 'steady', driftNote: null, earlierRho, recentRho }
  }

  const absE = Math.abs(earlierRho)
  const absR = Math.abs(recentRho)
  const dirLabel = (rho: number) => {
    const helps = lowerIsBetter ? rho < 0 : rho > 0
    return helps ? '+' : '−'
  }

  if (absR >= 0.25 && absR - absE >= 0.15) {
    return {
      drift: 'rising',
      driftNote: `Stronger recently (ρ ${earlierRho >= 0 ? '+' : ''}${earlierRho.toFixed(2)} → ${recentRho >= 0 ? '+' : ''}${recentRho.toFixed(2)})`,
      earlierRho,
      recentRho,
    }
  }
  if (absE >= 0.25 && absE - absR >= 0.15) {
    return {
      drift: 'fading',
      driftNote: `Faded recently (${dirLabel(earlierRho)} early → weaker now)`,
      earlierRho,
      recentRho,
    }
  }
  return { drift: 'steady', driftNote: null, earlierRho, recentRho }
}

/**
 * Finds the continuous threshold that maximizes outcome separation between low and high groups
 * while keeping at least `minSide` observations on each side.
 */
function findOptimalSplit(
  pairs: { x: number; y: number }[],
  roundStep: number,
  minSide: number,
): { cut: number; highIsStrict: boolean; high: { x: number; y: number }[]; low: { x: number; y: number }[] } | null {
  const xs = pairs.map((p) => p.x).sort((a, b) => a - b)
  if (xs.length < minSide * 2) return null

  const candidateCuts = new Set<number>()
  for (const q of [0.25, 0.35, 0.5, 0.65, 0.75]) {
    const idx = Math.min(xs.length - 1, Math.max(0, Math.floor(q * (xs.length - 1))))
    const raw = xs[idx]
    candidateCuts.add(Math.round(raw / roundStep) * roundStep)
    candidateCuts.add(raw)
  }

  let best: {
    cut: number
    highIsStrict: boolean
    high: { x: number; y: number }[]
    low: { x: number; y: number }[]
    score: number
  } | null = null

  for (const cut of candidateCuts) {
    for (const highIsStrict of [false, true]) {
      const high = pairs.filter((p) => (highIsStrict ? p.x > cut : p.x >= cut))
      const low = pairs.filter((p) => (highIsStrict ? p.x <= cut : p.x < cut))
      if (high.length < minSide || low.length < minSide) continue
      const diff = Math.abs((mean(high.map((p) => p.y)) ?? 0) - (mean(low.map((p) => p.y)) ?? 0))
      const balanceBonus = Math.min(high.length, low.length) / pairs.length
      // Slight balance preference prevents 2-point outlier splits from beating clean 50/50 splits
      const score = diff * (0.7 + 0.6 * balanceBonus)
      if (!best || score > best.score) {
        best = { cut, highIsStrict, high, low, score }
      }
    }
  }

  return best ? { cut: best.cut, highIsStrict: best.highIsStrict, high: best.high, low: best.low } : null
}

function evaluateIndicatorsForWindow(params: {
  allCycles: CanonicalSleepCycle[]
  windowCycles: CanonicalSleepCycle[]
  recentDateCutoff: string
  outcome: OutcomeConfig
  window: AdaptiveTimeWindow
  specs: FeatureSpec[]
  tz: AnalyticsTimezone
  seedBase: number
}): AdaptiveIndicator[] {
  const { allCycles, windowCycles, recentDateCutoff, outcome, window, specs, tz, seedBase } = params
  const allValidKeys = allCycles
    .filter((c) => outcome.extract(c) !== null)
    .map((c) => c.dateKey)
    .sort()

  const outcomeValsAll = windowCycles
    .map((c) => outcome.extract(c))
    .filter((v): v is number => v !== null)
  if (outcomeValsAll.length < 5) return []
  const outcomeStd = sampleStd(outcomeValsAll) ?? 1

  const results: AdaptiveIndicator[] = []
  let seedIdx = 0

  for (const spec of specs) {
    if (spec.skipForOutcomes?.includes(outcome.id)) continue

    const extractNum = (c: CanonicalSleepCycle): number | null => {
      if (spec.kind === 'continuous') return spec.extract(c, tz)
      const b = spec.extract(c)
      return b === null ? null : b ? 1 : 0
    }

    const allPairs = allCycles
      .map((c) => {
        const y = outcome.extract(c)
        const x = extractNum(c)
        if (y === null || x === null || !Number.isFinite(x) || !Number.isFinite(y)) return null
        return { dateKey: c.dateKey, x, y, isSick: c.isSick === true }
      })
      .filter((p): p is NonNullable<typeof p> => p !== null)

    const pairs = windowCycles
      .map((c) => {
        const y = outcome.extract(c)
        const x = extractNum(c)
        if (y === null || x === null || !Number.isFinite(x) || !Number.isFinite(y)) return null
        return { dateKey: c.dateKey, x, y, isSick: c.isSick === true }
      })
      .filter((p): p is NonNullable<typeof p> => p !== null)

    if (pairs.length < 5) continue
    const xs = pairs.map((p) => p.x)
    const ys = pairs.map((p) => p.y)
    if (new Set(xs).size < 2 || new Set(ys).size < 2) continue

    const rho = spearman(xs, ys)
    const { drift, driftNote, earlierRho, recentRho } = classifyDrift(
      allPairs,
      allValidKeys,
      outcome.lowerIsBetter,
    )

    let winningLabel = ''
    let losingLabel = ''
    let winningAvg = 0
    let losingAvg = 0
    let effectSize = 0
    let pValue = 1
    let sampleLabel = ''
    let actionHeadline = ''
    let whyText = ''
    let chart: AdaptiveIndicatorChart
    let healthyOnlyNote: string | null = null

    const minSide = Math.max(2, Math.floor(pairs.length * (spec.kind === 'binary' ? 0.12 : 0.2)))

    if (spec.kind === 'continuous') {
      if (Math.max(...xs) - Math.min(...xs) < spec.minSpread) continue
      const split = findOptimalSplit(pairs, spec.roundStep, minSide)
      if (!split) continue

      const highMean = mean(split.high.map((p) => p.y))!
      const lowMean = mean(split.low.map((p) => p.y))!
      const winnerIsHigh = outcome.lowerIsBetter ? highMean <= lowMean : highMean >= lowMean
      const winGrp = winnerIsHigh ? split.high : split.low
      const loseGrp = winnerIsHigh ? split.low : split.high

      winningAvg = winnerIsHigh ? highMean : lowMean
      losingAvg = winnerIsHigh ? lowMean : highMean
      effectSize = Math.abs(winningAvg - losingAvg)
      winningLabel = winnerIsHigh ? spec.formatHighGroup(split.cut) : spec.formatLowGroup(split.cut)
      losingLabel = winnerIsHigh ? spec.formatLowGroup(split.cut) : spec.formatHighGroup(split.cut)

      const perm = permutationSpearmanP(xs, ys, { permutations: 500, seed: seedBase + seedIdx++ })
      pValue = perm.pValue
      sampleLabel = `${winGrp.length} vs ${loseGrp.length}n`
      actionHeadline = spec.actionForWinner(winnerIsHigh, split.cut)
      whyText = `${winningLabel} averages ${outcome.formatVal(winningAvg)} ${outcome.shortUnitWord} vs ${outcome.formatVal(losingAvg)} (${losingLabel}).`

      // Healthy-only check
      if (spec.variableKey !== 'is_sick' && pairs.some((p) => p.isSick)) {
        const healthyPairs = pairs.filter((p) => !p.isSick)
        const hHigh = healthyPairs.filter((p) => (split.highIsStrict ? p.x > split.cut : p.x >= split.cut))
        const hLow = healthyPairs.filter((p) => (split.highIsStrict ? p.x <= split.cut : p.x < split.cut))
        if (hHigh.length >= 2 && hLow.length >= 2) {
          const hw = mean((winnerIsHigh ? hHigh : hLow).map((p) => p.y))!
          const hl = mean((winnerIsHigh ? hLow : hHigh).map((p) => p.y))!
          const hDiff = outcome.lowerIsBetter ? hl - hw : hw - hl
          if (Math.abs(hDiff - effectSize) >= outcome.minMeaningfulDiff * 0.8) {
            healthyOnlyNote = `Healthy nights only: ${outcome.formatDiff(Math.abs(hDiff), hDiff >= 0)}`
          } else if (hDiff > 0) {
            healthyOnlyNote = 'Holds on healthy nights too'
          }
        }
      }

      const winXs = winGrp.map((p) => p.x)
      chart = {
        kind: 'scatter',
        xUnit: spec.xUnit,
        yUnit: outcome.yUnit,
        cutValue: split.cut,
        cutLabel: spec.formatX(split.cut),
        optimalMin: winnerIsHigh ? split.cut : Math.min(...winXs),
        optimalMax: winnerIsHigh ? Math.max(...winXs) : split.cut,
        points: allPairs.map((p) => ({
          dateKey: p.dateKey,
          x: p.x,
          y: p.y,
          xLabel: spec.formatX(p.x),
          yLabel: outcome.formatVal(p.y),
          isRecent: p.dateKey >= recentDateCutoff,
          isSick: p.isSick,
        })),
      }
    } else {
      const trueGrp = pairs.filter((p) => p.x === 1)
      const falseGrp = pairs.filter((p) => p.x === 0)
      if (trueGrp.length < 2 || falseGrp.length < 2) continue

      const trueMean = mean(trueGrp.map((p) => p.y))!
      const falseMean = mean(falseGrp.map((p) => p.y))!
      const winTrue = outcome.lowerIsBetter ? trueMean <= falseMean : trueMean >= falseMean
      const winGrp = winTrue ? trueGrp : falseGrp
      const loseGrp = winTrue ? falseGrp : trueGrp

      winningAvg = winTrue ? trueMean : falseMean
      losingAvg = winTrue ? falseMean : trueMean
      effectSize = Math.abs(winningAvg - losingAvg)
      winningLabel = winTrue ? spec.trueLabel : spec.falseLabel
      losingLabel = winTrue ? spec.falseLabel : spec.trueLabel

      const perm = permutationGroupDiffP(
        trueGrp.map((p) => p.y),
        falseGrp.map((p) => p.y),
        { permutations: 500, seed: seedBase + seedIdx++ },
      )
      pValue = perm.pValue
      sampleLabel = `${winGrp.length} vs ${loseGrp.length}n`
      actionHeadline = winTrue ? spec.actionTrue : spec.actionFalse
      whyText = `${winningLabel} averages ${outcome.formatVal(winningAvg)} ${outcome.shortUnitWord} vs ${outcome.formatVal(losingAvg)} (${losingLabel}).`

      if (spec.variableKey !== 'is_sick' && pairs.some((p) => p.isSick)) {
        const hTrue = trueGrp.filter((p) => !p.isSick)
        const hFalse = falseGrp.filter((p) => !p.isSick)
        if (hTrue.length >= 2 && hFalse.length >= 2) {
          const hw = mean((winTrue ? hTrue : hFalse).map((p) => p.y))!
          const hl = mean((winTrue ? hFalse : hTrue).map((p) => p.y))!
          const hDiff = outcome.lowerIsBetter ? hl - hw : hw - hl
          if (Math.abs(hDiff - effectSize) >= outcome.minMeaningfulDiff * 0.8) {
            healthyOnlyNote = `Healthy nights only: ${outcome.formatDiff(Math.abs(hDiff), hDiff >= 0)}`
          } else if (hDiff > 0) {
            healthyOnlyNote = 'Holds on healthy nights too'
          }
        }
      }

      // Use allPairs for the chart in 'all' window, or window pairs in 'recent' window
      const chartTrue = window === 'recent' ? trueGrp : allPairs.filter((p) => p.x === 1)
      const chartFalse = window === 'recent' ? falseGrp : allPairs.filter((p) => p.x === 0)
      const groups: AdaptiveGroupBar[] = [
        {
          label: spec.trueLabel,
          count: chartTrue.length,
          avgOutcome: Math.round((mean(chartTrue.map((p) => p.y)) ?? 0) * 10) / 10,
          medianOutcome: Math.round((median(chartTrue.map((p) => p.y)) ?? 0) * 10) / 10,
          isWinner: winTrue,
        },
        {
          label: spec.falseLabel,
          count: chartFalse.length,
          avgOutcome: Math.round((mean(chartFalse.map((p) => p.y)) ?? 0) * 10) / 10,
          medianOutcome: Math.round((median(chartFalse.map((p) => p.y)) ?? 0) * 10) / 10,
          isWinner: !winTrue,
        },
      ]
      chart = {
        kind: 'groups',
        yUnit: outcome.yUnit,
        groups,
      }
    }

    if (effectSize < outcome.minMeaningfulDiff) continue

    const stdEffect = Math.min(2.5, effectSize / Math.max(0.01, outcomeStd))
    const coverageBoost = Math.min(1, pairs.length / 18)
    const sigScore = Math.max(0, 1 - pValue)
    const recencyRhoBoost =
      window === 'recent'
        ? Math.abs(rho) * 0.45
        : (Math.abs(recentRho ?? rho) * 0.25 + Math.abs(rho) * 0.2)
    const controlBoost = spec.controllable ? 1.06 : 0.96
    const driftBoost = drift === 'rising' ? 1.12 : drift === 'fading' ? 0.85 : 1.0
    const adaptiveRankScore =
      (recencyRhoBoost + stdEffect * 0.35 + sigScore * 0.3) *
      (0.65 + 0.35 * coverageBoost) *
      controlBoost *
      driftBoost

    results.push({
      id: `${outcome.id}_${window}_${spec.variableKey}`,
      variableKey: spec.variableKey,
      label: spec.label,
      actionHeadline,
      category: spec.category,
      controllable: spec.controllable,
      impactBadge: outcome.formatDiff(effectSize, true),
      winningLabel,
      losingLabel,
      winningAvg: Math.round(winningAvg * 10) / 10,
      losingAvg: Math.round(losingAvg * 10) / 10,
      effectSize: Math.round(effectSize * 10) / 10,
      rho: Math.round(rho * 100) / 100,
      recentRho: recentRho !== null ? Math.round(recentRho * 100) / 100 : null,
      earlierRho: earlierRho !== null ? Math.round(earlierRho * 100) / 100 : null,
      pValue: Math.round(pValue * 1000) / 1000,
      sampleSize: pairs.length,
      sampleLabel,
      drift,
      driftNote,
      strengthPct: 0, // normalized after sorting
      adaptiveRankScore: Math.round(adaptiveRankScore * 1000) / 1000,
      whyText,
      healthyOnlyNote,
      chart,
    })
  }

  results.sort((a, b) => b.adaptiveRankScore - a.adaptiveRankScore)
  const maxRank = results[0]?.adaptiveRankScore ?? 1
  return results.map((r) => ({
    ...r,
    strengthPct: Math.max(12, Math.min(100, Math.round((r.adaptiveRankScore / maxRank) * 100))),
  }))
}

function buildTodayChecklist(
  topIndicators: AdaptiveIndicator[],
  latestCycle: CanonicalSleepCycle | null,
  tz: AnalyticsTimezone,
): AdaptiveChecklistItem[] {
  const controllable = topIndicators.filter((i) => i.controllable).slice(0, 4)
  const items: AdaptiveChecklistItem[] = []

  for (const ind of controllable) {
    let status: AdaptiveChecklistItem['status'] = 'pending'
    let currentLabel = 'Not logged'

    if (latestCycle && !latestCycle.isCompleteNight) {
      const checkCut = (val: number | null | undefined, fmt: (v: number) => string) => {
        if (val === null || val === undefined || ind.chart.kind !== 'scatter') return
        currentLabel = fmt(val)
        const optMin = ind.chart.optimalMin
        const optMax = ind.chart.optimalMax
        const isGood =
          (optMin === null || val >= optMin - 0.001) &&
          (optMax === null || val <= optMax + 0.001)
        status = isGood ? 'on_track' : 'watch'
      }

      switch (ind.variableKey) {
        case 'morning_wake':
          checkCut(latestCycle.morningWakeClockMin, fmtClock)
          break
        case 'ww1':
          checkCut(latestCycle.ww1Min, fmtDur)
          break
        case 'nap_length':
          if (latestCycle.napCount > 0) checkCut(latestCycle.totalNapMin, fmtDur)
          break
        case 'nap_end':
          checkCut(latestCycle.lastNapEndClockMin, fmtClock)
          break
        case 'ww2_room':
          checkCut(latestCycle.ww2ToRoomMin, fmtDur)
          break
        case 'day_awake':
          checkCut(latestCycle.totalDayAwakeMin, fmtDur)
          break
        case 'bedtime_clock':
          checkCut(latestCycle.firstAsleepMinFromNoon, fmtClockNoon)
          break
        case 'bedtime_walk':
          if (latestCycle.hasBedtimeOnset) checkCut(latestCycle.bedtimeCarryMin, fmtDur)
          break
        case 'dinner_well':
          if (latestCycle.dinnerIntake !== undefined) {
            const isWell = latestCycle.dinnerIntake === 'well'
            const winIsTrue = ind.winningLabel === 'Ate well'
            currentLabel = isWell ? 'Ate well' : latestCycle.dinnerIntake === 'little' ? 'Ate little' : 'Normal'
            status = isWell === winIsTrue ? 'on_track' : 'watch'
          }
          break
        case 'dinner_little':
          if (latestCycle.dinnerIntake !== undefined) {
            const isLittle = latestCycle.dinnerIntake === 'little'
            const winIsTrue = ind.winningLabel === 'Ate little'
            currentLabel = isLittle ? 'Ate little' : 'Normal/well'
            status = isLittle === winIsTrue ? 'on_track' : 'watch'
          }
          break
        case 'bath_afternoon':
          if (latestCycle.bathTime !== undefined) {
            const isPm = latestCycle.bathTime === 'afternoon'
            const winIsTrue = ind.winningLabel === 'PM bath'
            currentLabel = isPm ? 'PM bath' : latestCycle.bathTime === 'morning' ? 'AM bath' : 'No bath'
            status = isPm === winIsTrue ? 'on_track' : 'watch'
          }
          break
        case 'active_day':
          if (latestCycle.activeDay !== undefined) {
            const winIsTrue = ind.winningLabel === 'Active / out'
            currentLabel = latestCycle.activeDay ? 'Outdoors' : 'Quiet'
            status = latestCycle.activeDay === winIsTrue ? 'on_track' : 'watch'
          }
          break
        case 'screen_before_bed':
          if (latestCycle.screenBeforeBed !== undefined) {
            const anyScr = latestCycle.screenBeforeBed !== 'none'
            const winIsTrue = ind.winningLabel === 'Any screens'
            currentLabel = anyScr ? latestCycle.screenBeforeBed : 'None'
            status = anyScr === winIsTrue ? 'on_track' : 'watch'
          }
          break
        case 'bedtime_snack':
          if (latestCycle.bedtimeSnack !== undefined) {
            const winIsTrue = ind.winningLabel === 'With snack'
            currentLabel = latestCycle.bedtimeSnack ? 'Yes' : 'No'
            status = latestCycle.bedtimeSnack === winIsTrue ? 'on_track' : 'watch'
          }
          break
        case 'wind_down_calm':
          if (latestCycle.windDownStyle !== undefined) {
            const calm = latestCycle.windDownStyle === 'calm_books' || latestCycle.windDownStyle === 'massage'
            const winIsTrue = ind.winningLabel === 'Books / massage'
            currentLabel = calm ? 'Calm' : 'Active'
            status = calm === winIsTrue ? 'on_track' : 'watch'
          }
          break
        default: {
          // ignore unmapped
          void getClockMinutes
          void tz
        }
      }
    }

    items.push({
      id: `chk_${ind.variableKey}`,
      label: ind.label,
      status,
      currentLabel,
      targetLabel: ind.winningLabel,
      impactBadge: ind.impactBadge,
    })
  }

  return items
}

function buildScoreLeak(scoredCycles: CanonicalSleepCycle[]): ScoreLeakBreakdown {
  if (scoredCycles.length === 0) {
    return {
      avgSleepPtsLost: 0,
      avgWakePtsLost: 0,
      avgCarryPtsLost: 0,
      dominantLeak: 'balanced',
      recent7dAvg: null,
      healthy7dAvg: null,
      recentSickCount: 0,
      allTimeAvg: null,
      trendDelta: null,
    }
  }

  const recent7 = scoredCycles.slice(-Math.min(7, scoredCycles.length))
  const r1 = (v: number) => Math.round(v * 10) / 10
  const avgSleepPtsLost = r1(
    mean(recent7.map((c) => c.nightScoreBreakdown?.sleepPenalty ?? 0)) ?? 0,
  )
  const avgWakePtsLost = r1(
    mean(recent7.map((c) => c.nightScoreBreakdown?.wakePenalty ?? 0)) ?? 0,
  )
  const avgCarryPtsLost = r1(
    mean(recent7.map((c) => c.nightScoreBreakdown?.carryPenalty ?? 0)) ?? 0,
  )

  const maxLoss = Math.max(avgSleepPtsLost, avgWakePtsLost, avgCarryPtsLost)
  const dominantLeak: ScoreLeakBreakdown['dominantLeak'] =
    maxLoss < 3
      ? 'balanced'
      : avgWakePtsLost >= avgSleepPtsLost && avgWakePtsLost >= avgCarryPtsLost
        ? 'wakings'
        : avgCarryPtsLost >= avgSleepPtsLost && avgCarryPtsLost >= avgWakePtsLost
          ? 'carrying'
          : 'sleep'

  const allTimeAvg = Math.round(mean(scoredCycles.map((c) => c.nightScore ?? 0)) ?? 0)
  const recent7dAvg = Math.round(mean(recent7.map((c) => c.nightScore ?? 0)) ?? 0)
  const sickRecent = recent7.filter((c) => c.isSick === true)
  const healthyRecent = recent7.filter((c) => c.isSick !== true)
  const healthy7dAvg =
    sickRecent.length > 0 && healthyRecent.length >= 2
      ? Math.round(mean(healthyRecent.map((c) => c.nightScore ?? 0)) ?? 0)
      : null

  let trendDelta: number | null = null
  if (scoredCycles.length >= 8) {
    const rc = scoredCycles.length >= 10 ? 7 : 5
    const rec = mean(scoredCycles.slice(-rc).map((c) => c.nightScore ?? 0))!
    const pri = mean(scoredCycles.slice(0, -rc).map((c) => c.nightScore ?? 0))!
    trendDelta = Math.round(rec - pri)
  }

  return {
    avgSleepPtsLost,
    avgWakePtsLost,
    avgCarryPtsLost,
    dominantLeak,
    recent7dAvg,
    healthy7dAvg,
    recentSickCount: sickRecent.length,
    allTimeAvg,
    trendDelta,
  }
}

export function computeAdaptiveSleepSummary(
  cycles: CanonicalSleepCycle[],
  options?: { timezone?: AnalyticsTimezone; seed?: number },
): AdaptiveSleepSummary {
  const tz = options?.timezone ?? 'local'
  const seedBase = (options?.seed ?? 20261208) + 9000

  const scoredCycles = cycles.filter(
    (c) => c.isCompleteNight && c.nightScore !== null && c.nightScoreBreakdown !== null,
  )
  const totalScoredNights = scoredCycles.length
  const recentWindowSize =
    totalScoredNights >= 14
      ? Math.min(16, Math.max(10, Math.ceil(totalScoredNights / 2)))
      : totalScoredNights

  const recentDateCutoff =
    totalScoredNights > recentWindowSize
      ? scoredCycles[totalScoredNights - recentWindowSize].dateKey
      : (cycles[0]?.dateKey ?? '')

  const windowCyclesAll = cycles
  const windowCyclesRecent =
    totalScoredNights >= 14
      ? cycles.filter((c) => c.dateKey >= recentDateCutoff)
      : cycles

  const specs = buildFeatureSpecs(cycles)

  const byOutcome: AdaptiveSleepSummary['byOutcome'] = {
    night_score: { recent: [], all: [] },
    wakings: { recent: [], all: [] },
    night_sleep: { recent: [], all: [] },
    settling: { recent: [], all: [] },
  }

  let outcomeSeed = 0
  for (const outcomeId of Object.keys(OUTCOME_CONFIGS) as AdaptiveOutcomeId[]) {
    const outcome = OUTCOME_CONFIGS[outcomeId]
    byOutcome[outcomeId].recent = evaluateIndicatorsForWindow({
      allCycles: cycles,
      windowCycles: windowCyclesRecent,
      recentDateCutoff,
      outcome,
      window: 'recent',
      specs,
      tz,
      seedBase: seedBase + outcomeSeed * 100,
    })
    byOutcome[outcomeId].all = evaluateIndicatorsForWindow({
      allCycles: cycles,
      windowCycles: windowCyclesAll,
      recentDateCutoff,
      outcome,
      window: 'all',
      specs,
      tz,
      seedBase: seedBase + outcomeSeed * 100 + 50,
    })
    outcomeSeed++
  }

  // Synthesize crisp drift headline from night_score indicators
  const allScoreInds = byOutcome.night_score.all
  const rising = allScoreInds.filter((i) => i.drift === 'rising').slice(0, 2)
  const fading = allScoreInds.filter((i) => i.drift === 'fading').slice(0, 2)
  let driftHeadline: string | null = null
  if (rising.length > 0 && fading.length > 0) {
    driftHeadline = `${rising.map((i) => i.label).join(' & ')} grew stronger recently · ${fading.map((i) => i.label).join(' & ')} faded.`
  } else if (rising.length > 0) {
    driftHeadline = `${rising.map((i) => i.label).join(' & ')} gained predictive strength in recent nights.`
  } else if (fading.length > 0) {
    driftHeadline = `${fading.map((i) => i.label).join(' & ')} faded recently — focus on the top active drivers.`
  }

  const latestCycle = cycles.length > 0 ? cycles[cycles.length - 1] : null
  const primaryList =
    byOutcome.night_score.recent.length > 0
      ? byOutcome.night_score.recent
      : byOutcome.night_score.all

  return {
    recentWindowSize,
    totalScoredNights,
    scoreLeak: buildScoreLeak(scoredCycles),
    todayChecklist: buildTodayChecklist(primaryList, latestCycle, tz),
    driftHeadline,
    byOutcome,
  }
}
