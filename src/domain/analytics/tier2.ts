import { addDaysToKey } from './preprocess'
import {
  benjaminiHochbergFDR,
  mean,
  median,
  pearson,
  rollingOriginRidgeCV,
  testQuadraticCurvatureP,
} from './stats'
import type {
  AdultMoodAnalysis,
  CanonicalSleepCycle,
  ChildSleepAnalysis,
  CrossStreamAnalysis,
  NonlinearSweetSpotResult,
  NormalizedAdultDay,
  SweetSpotBin,
  Tier2ModelSummary,
  Tier2PredictorBeta,
  Tier2Report,
} from './types'

export const TIER2_REQUIRED_CYCLES = 6

interface FeatureSpec<Row> {
  id: string
  label: string
  extract: (row: Row, idx: number, rows: Row[]) => number | null
}

function fitTier2Model<Row>(params: {
  id: Tier2ModelSummary['id']
  title: string
  outcomeLabel: string
  outcomeUnit: string
  rows: Row[]
  getY: (row: Row) => number | null
  features: FeatureSpec<Row>[]
  requiredN: number
  seed: number
}): Tier2ModelSummary {
  const validRows = params.rows.filter((r) => params.getY(r) !== null)
  const n = validRows.length
  if (n < params.requiredN) {
    return {
      id: params.id,
      title: params.title,
      outcomeLabel: params.outcomeLabel,
      outcomeUnit: params.outcomeUnit,
      unlocked: false,
      sampleN: n,
      requiredN: params.requiredN,
      selectedLambda: null,
      cvRSquaredPct: null,
      cvRmse: null,
      baselineRmse: null,
      predictors: [],
      summary: `Starts at ${params.requiredN} nights (${n}/${params.requiredN}).`,
    }
  }

  const y = validRows.map((r) => params.getY(r)!)
  // Filter to predictors with real variance and sufficient coverage
  const candidateFeatures = params.features.filter((f) => {
    const vals = validRows
      .map((r, idx) => f.extract(r, idx, validRows))
      .filter((v): v is number => v !== null && Number.isFinite(v))
    return vals.length >= Math.min(4, Math.ceil(n * 0.5)) && new Set(vals).size >= 2
  })

  // Deduplicate nearly-collinear columns (|r| >= 0.92), keeping higher-coverage / earlier features
  const candidateInfos = candidateFeatures.map((f, idx) => {
    const vec = validRows.map((r, rIdx) => {
      const v = f.extract(r, rIdx, validRows)
      return v !== null && Number.isFinite(v) ? v : null
    })
    const cov = vec.filter((v) => v !== null).length
    return { f, idx, vec, cov }
  })
  const ordered = [...candidateInfos].sort((a, b) => b.cov - a.cov || a.idx - b.idx)
  const kept: typeof candidateInfos = []
  for (const cand of ordered) {
    const isCollinear = kept.some((prev) => {
      const xs: number[] = []
      const ys: number[] = []
      for (let i = 0; i < validRows.length; i++) {
        const a = prev.vec[i]
        const b = cand.vec[i]
        if (a !== null && b !== null) {
          xs.push(a)
          ys.push(b)
        }
      }
      if (xs.length < 4) return false
      return Math.abs(pearson(xs, ys)) >= 0.92
    })
    if (!isCollinear) kept.push(cand)
  }
  const activeFeatures = kept.sort((a, b) => a.idx - b.idx).map((k) => k.f)

  if (activeFeatures.length === 0) {
    return {
      id: params.id,
      title: params.title,
      outcomeLabel: params.outcomeLabel,
      outcomeUnit: params.outcomeUnit,
      unlocked: false,
      sampleN: n,
      requiredN: params.requiredN,
      selectedLambda: null,
      cvRSquaredPct: null,
      cvRmse: null,
      baselineRmse: null,
      predictors: [],
      summary: `Not enough variation across factors yet (${n} logged).`,
    }
  }

  const X: (number | null)[][] = validRows.map((r, idx) =>
    activeFeatures.map((f) => f.extract(r, idx, validRows)),
  )

  const cv = rollingOriginRidgeCV(X, y, { seed: params.seed })
  if (!cv) {
    return {
      id: params.id,
      title: params.title,
      outcomeLabel: params.outcomeLabel,
      outcomeUnit: params.outcomeUnit,
      unlocked: false,
      sampleN: n,
      requiredN: params.requiredN,
      selectedLambda: null,
      cvRSquaredPct: null,
      cvRmse: null,
      baselineRmse: null,
      predictors: [],
      summary: `Need ${params.requiredN} logged nights to run (${n} so far).`,
    }
  }

  const predictors: Tier2PredictorBeta[] = activeFeatures
    .map((f, j) => ({
      featureId: f.id,
      label: f.label,
      standardizedBeta: Math.round(cv.fit.standardizedBetas[j] * 1000) / 1000,
      rawBeta: Math.round(cv.fit.rawBetas[j] * 10000) / 10000,
      ciLow: Math.round(cv.bootstrapCIs[j].low * 10000) / 10000,
      ciHigh: Math.round(cv.bootstrapCIs[j].high * 10000) / 10000,
      bootstrapSignConsistencyPct: cv.bootstrapCIs[j].signConsistencyPct,
    }))
    .filter((p) => Math.abs(p.standardizedBeta) > 1e-6 || p.bootstrapSignConsistencyPct > 0)
    .sort((a, b) => Math.abs(b.standardizedBeta) - Math.abs(a.standardizedBeta))

  const top = predictors[0]
  const summary =
    cv.cvRSquaredPct > 5 && top
      ? `Top driver: ${top.label} (${cv.cvRSquaredPct.toFixed(0)}% of swings explained).`
      : top
        ? `Early read across ${n} nights — strongest lean: ${top.label}.`
        : `Mostly random swings across ${n} nights so far.`

  return {
    id: params.id,
    title: params.title,
    outcomeLabel: params.outcomeLabel,
    outcomeUnit: params.outcomeUnit,
    unlocked: true,
    sampleN: n,
    requiredN: params.requiredN,
    selectedLambda: cv.bestLambda,
    cvRSquaredPct: cv.cvRSquaredPct,
    cvRmse: Math.round(cv.cvRmse * 100) / 100,
    baselineRmse: Math.round(cv.baselineRmse * 100) / 100,
    predictors,
    summary,
  }
}

function detectSweetSpot(params: {
  id: string
  title: string
  xLabel: string
  yLabel: string
  yUnit: string
  points: { x: number; y: number }[]
  minimizeY: boolean
  formatX: (x: number) => string
  seed: number
}): NonlinearSweetSpotResult | null {
  const { points } = params
  if (points.length < TIER2_REQUIRED_CYCLES) return null

  const sorted = [...points].sort((a, b) => a.x - b.x)
  const binCount = sorted.length >= 32 ? 4 : 3
  const minSlice = sorted.length >= 18 ? 4 : 2
  const bins: SweetSpotBin[] = []

  for (let b = 0; b < binCount; b++) {
    const start = Math.floor((b * sorted.length) / binCount)
    const end = Math.floor(((b + 1) * sorted.length) / binCount)
    const slice = sorted.slice(start, end)
    if (slice.length < minSlice) continue
    const xs = slice.map((p) => p.x)
    const ys = slice.map((p) => p.y)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    bins.push({
      label: `${params.formatX(minX)}–${params.formatX(maxX)}`,
      minX,
      maxX,
      n: slice.length,
      medianY: Math.round((median(ys) ?? 0) * 10) / 10,
      meanY: Math.round((mean(ys) ?? 0) * 10) / 10,
    })
  }

  if (bins.length < 3) return null

  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const quad = testQuadraticCurvatureP(xs, ys, { seed: params.seed })
  const hasSignificantCurvature = quad.pValue < 0.05

  let bestBin = bins[0]
  let worstBin = bins[0]
  for (const bin of bins) {
    if (params.minimizeY ? bin.medianY < bestBin.medianY : bin.medianY > bestBin.medianY) {
      bestBin = bin
    }
    if (params.minimizeY ? bin.medianY > worstBin.medianY : bin.medianY < worstBin.medianY) {
      worstBin = bin
    }
  }

  const optimalBinLabel = bestBin.label
  const diff = Math.round(Math.abs(worstBin.medianY - bestBin.medianY))
  const summary = hasSignificantCurvature
    ? `Sweet spot: ${optimalBinLabel} (${bestBin.medianY}${params.yUnit} vs ${worstBin.medianY}${params.yUnit} in worst range, p=${quad.pValue.toFixed(3)}).`
    : `Best range so far: ${optimalBinLabel} (${bestBin.medianY}${params.yUnit}, saves ~${diff}${params.yUnit} vs ${worstBin.label}).`

  return {
    id: params.id,
    title: params.title,
    xLabel: params.xLabel,
    yLabel: params.yLabel,
    yUnit: params.yUnit,
    n: points.length,
    bins,
    optimalBinLabel,
    quadraticPValue: quad.pValue,
    hasSignificantCurvature,
    summary,
  }
}

export function evaluateTier2AndFDR(params: {
  cycles: CanonicalSleepCycle[]
  adultDays: NormalizedAdultDay[]
  childSleep: ChildSleepAnalysis
  adultMood: AdultMoodAnalysis
  crossImpact: CrossStreamAnalysis
  seed?: number
}): Tier2Report {
  const seedBase = params.seed ?? 20261208
  const completeCycles = params.cycles.filter((c) => c.isCompleteNight)
  const trackedAdultDays = params.adultDays.filter((d) => d.checkinCount > 0)
  const unlocked = completeCycles.length >= TIER2_REQUIRED_CYCLES
  const adultUnlocked = trackedAdultDays.length >= TIER2_REQUIRED_CYCLES

  // 1. Child Latency Model
  const latencyCycles = params.cycles.filter(
    (c) => c.hasBedtimeOnset && c.onsetLatencyMin !== null,
  )
  const latencyModel = fitTier2Model<CanonicalSleepCycle>({
    id: 'child_latency',
    title: 'What Speeds Up Falling Asleep',
    outcomeLabel: 'Time to sleep',
    outcomeUnit: 'min',
    rows: latencyCycles,
    getY: (c) => c.onsetLatencyMin,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 701,
    features: [
      { id: 'ww2_to_room', label: 'Awake time after nap', extract: (c) => c.ww2ToRoomMin },
      { id: 'ww1_min', label: 'Morning wake window', extract: (c) => c.ww1Min },
      { id: 'day_awake', label: 'Total day awake hours', extract: (c) => c.totalDayAwakeMin },
      {
        id: 'total_nap',
        label: 'Daytime nap length',
        extract: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      },
      {
        id: 'last_nap_end_clock',
        label: 'Nap wake-up time',
        extract: (c) => c.lastNapEndClockMin,
      },
      {
        id: 'prior2d_24h_sleep',
        label: 'Prior 2d avg sleep',
        extract: (c) => c.prior2DayAvg24hSleepMin ?? null,
      },
      {
        id: 'daycare',
        label: 'Daycare day',
        extract: (c) =>
          c.daySetting === undefined ? null : c.daySetting === 'daycare' ? 1 : 0,
      },
      {
        id: 'active_day',
        label: 'Active / outdoors day',
        extract: (c) => (c.activeDay === undefined ? null : c.activeDay ? 1 : 0),
      },
      { id: 'weekend', label: 'Weekend', extract: (c) => (c.isWeekend ? 1 : 0) },
      {
        id: 'sick',
        label: 'Sick day',
        extract: (c) => (c.isSick === undefined ? null : c.isSick ? 1 : 0),
      },
      {
        id: 'ar1_latency',
        label: 'Previous night settling',
        extract: (_c, idx, rows) => (idx > 0 ? rows[idx - 1].onsetLatencyMin : null),
      },
    ],
  })

  // 2. Child WASO Model
  const wasoModel = fitTier2Model<CanonicalSleepCycle>({
    id: 'child_waso',
    title: 'What Causes Night Wakings',
    outcomeLabel: 'Night awake time',
    outcomeUnit: 'min',
    rows: completeCycles,
    getY: (c) => c.wasoMin,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 702,
    features: [
      { id: 'ww1_min', label: 'Morning wake window', extract: (c) => c.ww1Min },
      { id: 'ww_ratio', label: 'WW2 / WW1 ratio', extract: (c) => c.wwRatio ?? null },
      {
        id: 'total_nap',
        label: 'Daytime nap length',
        extract: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      },
      { id: 'day_awake', label: 'Total day awake hours', extract: (c) => c.totalDayAwakeMin },
      { id: 'ww2_to_room', label: 'Awake time after nap', extract: (c) => c.ww2ToRoomMin },
      {
        id: 'am_wake_clock',
        label: 'Morning wake time',
        extract: (c) => c.morningWakeClockMin,
      },
      {
        id: 'wake_shift',
        label: 'Morning wake swing',
        extract: (c) => c.wakeShiftMin ?? null,
      },
      {
        id: 'prebed_24h_sleep',
        label: 'Pre-bed 24h sleep',
        extract: (c) => c.preBed24hSleepMin ?? null,
      },
      {
        id: 'daycare',
        label: 'Daycare day',
        extract: (c) =>
          c.daySetting === undefined ? null : c.daySetting === 'daycare' ? 1 : 0,
      },
      {
        id: 'active_day',
        label: 'Active / outdoors day',
        extract: (c) => (c.activeDay === undefined ? null : c.activeDay ? 1 : 0),
      },
      {
        id: 'dinner_ordinal',
        label: 'Dinner intake',
        extract: (c) =>
          c.dinnerIntake === undefined
            ? null
            : c.dinnerIntake === 'well'
              ? 2
              : c.dinnerIntake === 'normal'
                ? 1
                : 0,
      },
      {
        id: 'carried_bedtime',
        label: 'Walked to sleep',
        extract: (c) =>
          c.firstAsleepCarried === null ? null : c.firstAsleepCarried ? 1 : 0,
      },
      { id: 'weekend', label: 'Weekend', extract: (c) => (c.isWeekend ? 1 : 0) },
      {
        id: 'sick',
        label: 'Sick day',
        extract: (c) => (c.isSick === undefined ? null : c.isSick ? 1 : 0),
      },
      {
        id: 'ar1_waso',
        label: 'Previous night awake time',
        extract: (_c, idx, rows) => (idx > 0 ? rows[idx - 1].wasoMin : null),
      },
    ],
  })

  // 3. Child Carrying Effort Model (only meaningful when carrying is actually logged)
  const carryCycles = completeCycles.filter((c) => c.totalCarryMin !== null)
  const hasCarryVariance = new Set(carryCycles.map((c) => c.totalCarryMin)).size >= 2
  const carryModel = hasCarryVariance
    ? fitTier2Model<CanonicalSleepCycle>({
        id: 'child_carry',
        title: 'What Cuts Down Hallway Carrying',
        outcomeLabel: 'Carrying time',
        outcomeUnit: 'min',
        rows: carryCycles,
        getY: (c) => c.totalCarryMin,
        requiredN: TIER2_REQUIRED_CYCLES,
        seed: seedBase + 705,
        features: [
          { id: 'ww1_min', label: 'Morning wake window', extract: (c) => c.ww1Min },
          { id: 'ww2_to_room', label: 'Awake time after nap', extract: (c) => c.ww2ToRoomMin },
          {
            id: 'prior2d_24h_sleep',
            label: 'Prior 2d avg sleep',
            extract: (c) => c.prior2DayAvg24hSleepMin ?? null,
          },
          {
            id: 'total_nap',
            label: 'Daytime nap length',
            extract: (c) => (c.napCount > 0 ? c.totalNapMin : null),
          },
          { id: 'day_awake', label: 'Total day awake hours', extract: (c) => c.totalDayAwakeMin },
          {
            id: 'daycare',
            label: 'Daycare day',
            extract: (c) =>
              c.daySetting === undefined ? null : c.daySetting === 'daycare' ? 1 : 0,
          },
          {
            id: 'active_day',
            label: 'Active / outdoors day',
            extract: (c) => (c.activeDay === undefined ? null : c.activeDay ? 1 : 0),
          },
          {
            id: 'sick',
            label: 'Sick day',
            extract: (c) => (c.isSick === undefined ? null : c.isSick ? 1 : 0),
          },
        ],
      })
    : null

  // 4. Child Night Score Model (pre-night & controllable drivers of 0-100 Night Score)
  const nightScoreModel = fitTier2Model<CanonicalSleepCycle>({
    id: 'child_night_score',
    title: 'What Drives Your Night Score',
    outcomeLabel: 'Night score',
    outcomeUnit: 'pts',
    rows: completeCycles,
    getY: (c) => c.nightScore,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 706,
    features: [
      { id: 'ww1_min', label: 'Morning wake window', extract: (c) => c.ww1Min },
      { id: 'ww_ratio', label: 'WW2 / WW1 ratio', extract: (c) => c.wwRatio ?? null },
      { id: 'day_awake', label: 'Total day awake hours', extract: (c) => c.totalDayAwakeMin },
      { id: 'ww2_to_room', label: 'Awake time after nap', extract: (c) => c.ww2ToRoomMin },
      {
        id: 'total_nap',
        label: 'Daytime nap length',
        extract: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      },
      {
        id: 'am_wake_clock',
        label: 'Morning wake time',
        extract: (c) => c.morningWakeClockMin,
      },
      {
        id: 'last_nap_end_clock',
        label: 'Nap wake-up time',
        extract: (c) => c.lastNapEndClockMin,
      },
      {
        id: 'prebed_24h_sleep',
        label: 'Pre-bed 24h sleep',
        extract: (c) => c.preBed24hSleepMin ?? null,
      },
      {
        id: 'daycare',
        label: 'Daycare day',
        extract: (c) =>
          c.daySetting === undefined ? null : c.daySetting === 'daycare' ? 1 : 0,
      },
      {
        id: 'active_day',
        label: 'Active / outdoors day',
        extract: (c) => (c.activeDay === undefined ? null : c.activeDay ? 1 : 0),
      },
      {
        id: 'dinner_ordinal',
        label: 'Dinner intake',
        extract: (c) =>
          c.dinnerIntake === undefined
            ? null
            : c.dinnerIntake === 'well'
              ? 2
              : c.dinnerIntake === 'normal'
                ? 1
                : 0,
      },
      {
        id: 'bath_afternoon',
        label: 'Afternoon bath',
        extract: (c) =>
          c.bathTime === undefined ? null : c.bathTime === 'afternoon' ? 1 : 0,
      },
      { id: 'weekend', label: 'Weekend', extract: (c) => (c.isWeekend ? 1 : 0) },
      {
        id: 'sick',
        label: 'Sick day',
        extract: (c) => (c.isSick === undefined ? null : c.isSick ? 1 : 0),
      },
      {
        id: 'ar1_score',
        label: 'Previous night score',
        extract: (_c, idx, rows) => (idx > 0 ? rows[idx - 1].nightScore : null),
      },
    ],
  })

  // Build adult modeling table joined with prior-night child sleep
  const cycleByKey = new Map(params.cycles.map((c) => [c.dateKey, c]))
  interface AdultModelRow {
    day: NormalizedAdultDay
    prevChildWaso: number | null
    prevChildWakings: number | null
  }
  const adultRows: AdultModelRow[] = trackedAdultDays.map((d) => {
    const prevKey = addDaysToKey(d.dateKey, -1)
    const prevCycle = cycleByKey.get(prevKey)
    return {
      day: d,
      prevChildWaso: prevCycle?.isCompleteNight ? prevCycle.wasoMin : null,
      prevChildWakings: prevCycle?.isCompleteNight ? prevCycle.wakingCount : null,
    }
  })

  // 5. Adult Energy Model
  const adultEnergyModel = fitTier2Model<AdultModelRow>({
    id: 'adult_energy',
    title: 'What Drives Your Daily Energy',
    outcomeLabel: 'Daily energy',
    outcomeUnit: 'pts',
    rows: adultRows,
    getY: (r) => r.day.energyMean,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 703,
    features: [
      {
        id: 'prev_child_waso',
        label: 'Her night awake time',
        extract: (r) => r.prevChildWaso,
      },
      {
        id: 'prev_child_wakings',
        label: 'Her night wakings',
        extract: (r) => r.prevChildWakings,
      },
      { id: 'has_move', label: 'Workout day', extract: (r) => (r.day.hasMove ? 1 : 0) },
      { id: 'has_restore', label: 'Stretch / meditation', extract: (r) => (r.day.hasRestore ? 1 : 0) },
      {
        id: 'tag_busy_work',
        label: 'Busy day tag',
        extract: (r) => (r.day.uniqueTags.includes('busy_work') ? 1 : 0),
      },
      {
        id: 'tag_social',
        label: 'Good company tag',
        extract: (r) => (r.day.uniqueTags.includes('social') ? 1 : 0),
      },
      { id: 'weekend', label: 'Weekend', extract: (r) => (r.day.isWeekend ? 1 : 0) },
      {
        id: 'ar1_energy',
        label: "Yesterday's energy",
        extract: (_r, idx, rows) => (idx > 0 ? rows[idx - 1].day.energyMean : null),
      },
    ],
  })

  // 6. Adult Mood Model
  const adultMoodModel = fitTier2Model<AdultModelRow>({
    id: 'adult_mood',
    title: 'What Drives Your Daily Mood',
    outcomeLabel: 'Daily mood',
    outcomeUnit: 'pts',
    rows: adultRows,
    getY: (r) => r.day.moodMean,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 704,
    features: [
      {
        id: 'prev_child_waso',
        label: 'Her night awake time',
        extract: (r) => r.prevChildWaso,
      },
      {
        id: 'prev_child_wakings',
        label: 'Her night wakings',
        extract: (r) => r.prevChildWakings,
      },
      { id: 'has_move', label: 'Workout day', extract: (r) => (r.day.hasMove ? 1 : 0) },
      { id: 'has_restore', label: 'Stretch / meditation', extract: (r) => (r.day.hasRestore ? 1 : 0) },
      {
        id: 'tag_busy_work',
        label: 'Busy day tag',
        extract: (r) => (r.day.uniqueTags.includes('busy_work') ? 1 : 0),
      },
      {
        id: 'tag_social',
        label: 'Good company tag',
        extract: (r) => (r.day.uniqueTags.includes('social') ? 1 : 0),
      },
      { id: 'weekend', label: 'Weekend', extract: (r) => (r.day.isWeekend ? 1 : 0) },
      {
        id: 'ar1_mood',
        label: "Yesterday's mood",
        extract: (_r, idx, rows) => (idx > 0 ? rows[idx - 1].day.moodMean : null),
      },
    ],
  })

  const models: Tier2ModelSummary[] = [
    latencyModel,
    wasoModel,
    ...(carryModel ? [carryModel] : []),
    nightScoreModel,
    adultEnergyModel,
    adultMoodModel,
  ]

  // Nonlinear Sweet-Spot Detection (active as soon as 6+ nights are available — no 30-night lock!)
  const sweetSpots: NonlinearSweetSpotResult[] = []
  if (unlocked) {
    const napWasoPts = completeCycles
      .filter((c) => c.napCount > 0 && c.wasoMin !== null)
      .map((c) => ({ x: c.totalNapMin, y: c.wasoMin! }))
    const napSweet = detectSweetSpot({
      id: 'sweet_spot_nap_waso',
      title: 'Best Nap Length for Calm Nights',
      xLabel: 'Nap length',
      yLabel: 'Night awake',
      yUnit: 'm',
      points: napWasoPts,
      minimizeY: true,
      formatX: (m) => `${Math.round(m)}m`,
      seed: seedBase + 801,
    })
    if (napSweet) sweetSpots.push(napSweet)

    const ww2LatPts = params.cycles
      .filter((c) => c.ww2ToRoomMin !== null && c.onsetLatencyMin !== null)
      .map((c) => ({ x: c.ww2ToRoomMin!, y: c.onsetLatencyMin! }))
    const ww2Sweet = detectSweetSpot({
      id: 'sweet_spot_ww2_latency',
      title: 'Best Time Awake Before Bedtime',
      xLabel: 'Nap end to room',
      yLabel: 'Time to sleep',
      yUnit: 'm',
      points: ww2LatPts,
      minimizeY: true,
      formatX: (m) => `${(m / 60).toFixed(1)}h`,
      seed: seedBase + 802,
    })
    if (ww2Sweet) sweetSpots.push(ww2Sweet)

    const dayAwakeWasoPts = completeCycles
      .filter((c) => c.totalDayAwakeMin !== null && c.wasoMin !== null)
      .map((c) => ({ x: c.totalDayAwakeMin!, y: c.wasoMin! }))
    const dayAwakeSweet = detectSweetSpot({
      id: 'sweet_spot_day_awake_waso',
      title: 'Best Total Daytime Awake Hours',
      xLabel: 'Day awake',
      yLabel: 'Night awake',
      yUnit: 'm',
      points: dayAwakeWasoPts,
      minimizeY: true,
      formatX: (m) => `${(m / 60).toFixed(1)}h`,
      seed: seedBase + 803,
    })
    if (dayAwakeSweet) sweetSpots.push(dayAwakeSweet)

    const ww1WasoPts = completeCycles
      .filter((c) => c.ww1Min !== null && c.wasoMin !== null)
      .map((c) => ({ x: c.ww1Min!, y: c.wasoMin! }))
    const ww1Sweet = detectSweetSpot({
      id: 'sweet_spot_ww1_waso',
      title: 'Best Morning Wake Window (to Nap)',
      xLabel: 'Morning WW1',
      yLabel: 'Night awake',
      yUnit: 'm',
      points: ww1WasoPts,
      minimizeY: true,
      formatX: (m) => `${(m / 60).toFixed(1)}h`,
      seed: seedBase + 804,
    })
    if (ww1Sweet) sweetSpots.push(ww1Sweet)
  }

  // Apply Benjamini-Hochberg FDR across all hypothesis tests
  let fdrTestedCount = 0
  let fdrSignificantCount = 0

  const pRegistry: { p: number; assign: (q: number) => void }[] = []

  for (const t of params.childSleep.bivariateTests) {
    pRegistry.push({
      p: t.pValue,
      assign: (q) => {
        t.fdrQValue = q
        if (unlocked && t.confidence === 'high' && q >= 0.05) {
          t.confidence = 'moderate'
        }
      },
    })
  }

  for (const fc of params.childSleep.factorComparisons) {
    pRegistry.push({
      p: fc.pValue,
      assign: (q) => {
        fc.fdrQValue = q
      },
    })
  }

  for (const t of params.crossImpact.bivariateTests) {
    pRegistry.push({
      p: t.pValue,
      assign: (q) => {
        t.fdrQValue = q
        if (unlocked && t.confidence === 'high' && q >= 0.05) {
          t.confidence = 'moderate'
        }
      },
    })
  }

  for (const tagRes of params.adultMood.tagFixedEffects) {
    if (tagRes.moodFePValue !== null && tagRes.energyFePValue !== null) {
      const useEnergy = tagRes.energyFePValue < tagRes.moodFePValue
      const p = useEnergy ? tagRes.energyFePValue : tagRes.moodFePValue
      pRegistry.push({
        p,
        assign: (q) => {
          tagRes.fdrQValue = q
          if (unlocked && tagRes.confidence === 'high' && q >= 0.05) {
            tagRes.confidence = 'moderate'
          }
        },
      })
    }
  }

  for (const habit of params.adultMood.habitEffects) {
    const useEnergy = habit.energyPValue < habit.moodPValue
    const p = useEnergy ? habit.energyPValue : habit.moodPValue
    pRegistry.push({
      p,
      assign: (q) => {
        habit.fdrQValue = q
        if (unlocked && habit.confidence === 'high' && q >= 0.05) {
          habit.confidence = 'moderate'
        }
      },
    })
  }

  for (const s of sweetSpots) {
    if (s.quadraticPValue !== null) {
      pRegistry.push({
        p: s.quadraticPValue,
        assign: (q) => {
          if (q < 0.05) s.hasSignificantCurvature = true
        },
      })
    }
  }

  if (pRegistry.length > 0) {
    fdrTestedCount = pRegistry.length
    const qValues = benjaminiHochbergFDR(pRegistry.map((r) => r.p))
    for (let i = 0; i < pRegistry.length; i++) {
      pRegistry[i].assign(qValues[i])
      if (qValues[i] < 0.05) fdrSignificantCount++
    }
  }

  return {
    unlocked,
    adultUnlocked,
    completeCycles: completeCycles.length,
    adultTrackedDays: trackedAdultDays.length,
    requiredCycles: TIER2_REQUIRED_CYCLES,
    remainingCycles: Math.max(0, TIER2_REQUIRED_CYCLES - completeCycles.length),
    models,
    sweetSpots,
    fdrTestedCount,
    fdrSignificantCount,
  }
}
