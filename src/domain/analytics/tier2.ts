import { addDaysToKey } from './preprocess'
import {
  benjaminiHochbergFDR,
  mean,
  median,
  rollingOriginRidgeCV,
  testQuadraticCurvatureP,
} from './stats'
import { classifyConfidence } from './tier1'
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

export const TIER2_REQUIRED_CYCLES = 30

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
      summary: `Locked until ${params.requiredN} complete days (${n}/${params.requiredN}).`,
    }
  }

  const y = validRows.map((r) => params.getY(r)!)
  const X: (number | null)[][] = validRows.map((r, idx) =>
    params.features.map((f) => f.extract(r, idx, validRows)),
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
      summary: `Insufficient valid observations for rolling-origin CV (${n} rows).`,
    }
  }

  const predictors: Tier2PredictorBeta[] = params.features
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
    cv.cvRSquaredPct > 0 && top
      ? `Out-of-sample rolling-origin CV explains ${cv.cvRSquaredPct.toFixed(1)}% variance (RMSE ${cv.cvRmse.toFixed(2)} vs baseline ${cv.baselineRmse.toFixed(2)}, lambda=${cv.bestLambda}). Top driver: ${top.label}.`
      : `Rolling-origin CV out-of-sample R² = ${cv.cvRSquaredPct.toFixed(1)}% (RMSE ${cv.cvRmse.toFixed(2)} vs baseline ${cv.baselineRmse.toFixed(2)}): linear covariates do not yet beat expanding-mean baseline.`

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
  const binCount = sorted.length >= 40 ? 4 : 3
  const bins: SweetSpotBin[] = []

  for (let b = 0; b < binCount; b++) {
    const start = Math.floor((b * sorted.length) / binCount)
    const end = Math.floor(((b + 1) * sorted.length) / binCount)
    const slice = sorted.slice(start, end)
    if (slice.length < 5) continue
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
  for (const bin of bins) {
    if (params.minimizeY ? bin.medianY < bestBin.medianY : bin.medianY > bestBin.medianY) {
      bestBin = bin
    }
  }

  const optimalBinLabel = bestBin.label
  const summary = hasSignificantCurvature
    ? `Significant nonlinear curvature detected (quadratic p=${quad.pValue.toFixed(3)}). Best ${params.yLabel.toLowerCase()} occurs in ${optimalBinLabel} (median ${bestBin.medianY}${params.yUnit}, n=${bestBin.n}).`
    : `No statistically significant nonlinear curvature detected yet (quadratic p=${quad.pValue.toFixed(3)}). Lowest/best bin so far: ${optimalBinLabel} (${bestBin.medianY}${params.yUnit}).`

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
    title: 'Bedtime Sleep-Onset Latency Model',
    outcomeLabel: 'Bedtime latency',
    outcomeUnit: 'min',
    rows: latencyCycles,
    getY: (c) => c.onsetLatencyMin,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 701,
    features: [
      { id: 'ww2_to_room', label: 'WW2 to room (min)', extract: (c) => c.ww2ToRoomMin },
      {
        id: 'total_nap',
        label: 'Daytime nap (min)',
        extract: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      },
      {
        id: 'last_nap_end_clock',
        label: 'Nap end clock (min)',
        extract: (c) => c.lastNapEndClockMin,
      },
      {
        id: 'daycare',
        label: 'Daycare (vs Home)',
        extract: (c) =>
          c.daySetting === undefined ? null : c.daySetting === 'daycare' ? 1 : 0,
      },
      { id: 'weekend', label: 'Weekend', extract: (c) => (c.isWeekend ? 1 : 0) },
      {
        id: 'sick',
        label: 'Sick day',
        extract: (c) => (c.isSick === undefined ? null : c.isSick ? 1 : 0),
      },
      {
        id: 'prior_24h_debt',
        label: 'Prior-day 24h sleep deficit (min)',
        extract: (_c, idx, rows) => {
          if (idx < 2) return 0
          const prevTotals = rows
            .slice(0, idx - 1)
            .map((r) => r.total24hSleepMin)
            .filter((v): v is number => v !== null)
          const prevTot = rows[idx - 1].total24hSleepMin
          if (prevTotals.length === 0 || prevTot === null) return null
          return mean(prevTotals)! - prevTot
        },
      },
      {
        id: 'ar1_latency',
        label: 'Prior-night latency (AR1)',
        extract: (_c, idx, rows) => (idx > 0 ? rows[idx - 1].onsetLatencyMin : null),
      },
    ],
  })

  // 2. Child WASO Model
  const wasoModel = fitTier2Model<CanonicalSleepCycle>({
    id: 'child_waso',
    title: 'Overnight WASO Fragmentation Model',
    outcomeLabel: 'Overnight WASO',
    outcomeUnit: 'min',
    rows: completeCycles,
    getY: (c) => c.wasoMin,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 702,
    features: [
      {
        id: 'total_nap',
        label: 'Daytime nap (min)',
        extract: (c) => (c.napCount > 0 ? c.totalNapMin : null),
      },
      { id: 'ww2_to_room', label: 'WW2 to room (min)', extract: (c) => c.ww2ToRoomMin },
      {
        id: 'am_wake_clock',
        label: 'Morning wake clock (min)',
        extract: (c) => c.morningWakeClockMin,
      },
      {
        id: 'prior_24h_opp',
        label: 'Prior-day 24h sleep opportunity (min)',
        extract: (_c, idx, rows) =>
          idx > 0 ? rows[idx - 1].total24hOpportunityMin : null,
      },
      {
        id: 'daycare',
        label: 'Daycare (vs Home)',
        extract: (c) =>
          c.daySetting === undefined ? null : c.daySetting === 'daycare' ? 1 : 0,
      },
      { id: 'weekend', label: 'Weekend', extract: (c) => (c.isWeekend ? 1 : 0) },
      {
        id: 'sick',
        label: 'Sick day',
        extract: (c) => (c.isSick === undefined ? null : c.isSick ? 1 : 0),
      },
      {
        id: 'ar1_waso',
        label: 'Prior-night WASO (AR1)',
        extract: (_c, idx, rows) => (idx > 0 ? rows[idx - 1].wasoMin : null),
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

  // 3. Adult Energy Model
  const adultEnergyModel = fitTier2Model<AdultModelRow>({
    id: 'adult_energy',
    title: 'Adult Daily Energy Model',
    outcomeLabel: 'Daily mean energy',
    outcomeUnit: 'pts',
    rows: adultRows,
    getY: (r) => r.day.energyMean,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 703,
    features: [
      {
        id: 'prev_child_waso',
        label: 'Prior-night child WASO (min)',
        extract: (r) => r.prevChildWaso,
      },
      {
        id: 'prev_child_wakings',
        label: 'Prior-night child wakings',
        extract: (r) => r.prevChildWakings,
      },
      { id: 'has_move', label: 'Move workout', extract: (r) => (r.day.hasMove ? 1 : 0) },
      { id: 'has_restore', label: 'Restore session', extract: (r) => (r.day.hasRestore ? 1 : 0) },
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
        label: 'Prior-day energy (AR1)',
        extract: (_r, idx, rows) => (idx > 0 ? rows[idx - 1].day.energyMean : null),
      },
    ],
  })

  // 4. Adult Mood Model
  const adultMoodModel = fitTier2Model<AdultModelRow>({
    id: 'adult_mood',
    title: 'Adult Daily Mood Model',
    outcomeLabel: 'Daily mean mood',
    outcomeUnit: 'pts',
    rows: adultRows,
    getY: (r) => r.day.moodMean,
    requiredN: TIER2_REQUIRED_CYCLES,
    seed: seedBase + 704,
    features: [
      {
        id: 'prev_child_waso',
        label: 'Prior-night child WASO (min)',
        extract: (r) => r.prevChildWaso,
      },
      {
        id: 'prev_child_wakings',
        label: 'Prior-night child wakings',
        extract: (r) => r.prevChildWakings,
      },
      { id: 'has_move', label: 'Move workout', extract: (r) => (r.day.hasMove ? 1 : 0) },
      { id: 'has_restore', label: 'Restore session', extract: (r) => (r.day.hasRestore ? 1 : 0) },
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
        label: 'Prior-day mood (AR1)',
        extract: (_r, idx, rows) => (idx > 0 ? rows[idx - 1].day.moodMean : null),
      },
    ],
  })

  const models: Tier2ModelSummary[] = [
    latencyModel,
    wasoModel,
    adultEnergyModel,
    adultMoodModel,
  ]

  // Nonlinear Sweet-Spot Detection (only when completeCycles >= 30)
  const sweetSpots: NonlinearSweetSpotResult[] = []
  if (unlocked) {
    const napWasoPts = completeCycles
      .filter((c) => c.napCount > 0 && c.wasoMin !== null)
      .map((c) => ({ x: c.totalNapMin, y: c.wasoMin! }))
    const napSweet = detectSweetSpot({
      id: 'sweet_spot_nap_waso',
      title: 'Daytime Nap Duration vs. Overnight WASO',
      xLabel: 'Nap duration',
      yLabel: 'Overnight WASO',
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
      title: 'Room-Entry Wake Window vs. Bedtime Latency',
      xLabel: 'Nap end to room',
      yLabel: 'Bedtime latency',
      yUnit: 'm',
      points: ww2LatPts,
      minimizeY: true,
      formatX: (m) => `${(m / 60).toFixed(1)}h`,
      seed: seedBase + 802,
    })
    if (ww2Sweet) sweetSpots.push(ww2Sweet)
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
        if (unlocked) {
          t.confidence = classifyConfidence({
            n: t.n,
            pValue: t.pValue,
            ciLow: t.ciLow,
            ciHigh: t.ciHigh,
            fdrQValue: q,
            tier2Unlocked: true,
            meaningfulEffect: Math.abs(t.rho) >= 0.45,
            strongEffect: Math.abs(t.rho) >= 0.75,
          })
        }
      },
    })
  }

  for (const t of params.crossImpact.bivariateTests) {
    pRegistry.push({
      p: t.pValue,
      assign: (q) => {
        t.fdrQValue = q
        if (unlocked) {
          t.confidence = classifyConfidence({
            n: t.n,
            pValue: t.pValue,
            ciLow: t.ciLow,
            ciHigh: t.ciHigh,
            fdrQValue: q,
            tier2Unlocked: true,
            meaningfulEffect: Math.abs(t.rho) >= 0.45,
            strongEffect: Math.abs(t.rho) >= 0.75,
          })
        }
      },
    })
  }

  for (const tagRes of params.adultMood.tagFixedEffects) {
    if (tagRes.moodFePValue !== null && tagRes.energyFePValue !== null) {
      const useEnergy = tagRes.energyFePValue < tagRes.moodFePValue
      const p = useEnergy ? tagRes.energyFePValue : tagRes.moodFePValue
      const ciL = useEnergy ? tagRes.energyFeCiLow : tagRes.moodFeCiLow
      const ciH = useEnergy ? tagRes.energyFeCiHigh : tagRes.moodFeCiHigh
      const beta = useEnergy ? tagRes.energyFeBeta! : tagRes.moodFeBeta!
      pRegistry.push({
        p,
        assign: (q) => {
          tagRes.fdrQValue = q
          if (unlocked) {
            tagRes.confidence = classifyConfidence({
              n: tagRes.taggedCheckins,
              pValue: p,
              ciLow: ciL,
              ciHigh: ciH,
              fdrQValue: q,
              tier2Unlocked: true,
              meaningfulEffect: Math.abs(beta) >= 0.35,
              strongEffect: Math.abs(beta) >= 0.5 && tagRes.contrastDays >= 4,
            })
          }
        },
      })
    }
  }

  for (const habit of params.adultMood.habitEffects) {
    const useEnergy = habit.energyPValue < habit.moodPValue
    const p = useEnergy ? habit.energyPValue : habit.moodPValue
    const ciL = useEnergy ? habit.energyCiLow : habit.moodCiLow
    const ciH = useEnergy ? habit.energyCiHigh : habit.moodCiHigh
    const delta = useEnergy ? habit.energyDelta : habit.moodDelta
    pRegistry.push({
      p,
      assign: (q) => {
        habit.fdrQValue = q
        if (unlocked) {
          habit.confidence = classifyConfidence({
            n: habit.withDays + habit.withoutDays,
            pValue: p,
            ciLow: ciL,
            ciHigh: ciH,
            fdrQValue: q,
            tier2Unlocked: true,
            meaningfulEffect: Math.abs(delta) >= 0.35,
            strongEffect: Math.abs(delta) >= 0.5,
          })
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
