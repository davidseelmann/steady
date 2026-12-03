import type {
  BestNightBlueprintItem,
  SleepActionRecommendation,
  SleepAnalyticsReport,
  SleepEvent,
  SleepFactorEffect,
  SleepFactorModelSummary,
  SleepNightLog,
  SleepNightMetrics,
  SleepNightScoreBreakdown,
  SleepNightScoreTier,
} from '../types/wellness'
import { toLocalDateKey, truncateToMinute } from './dateUtils'
import type { LiveSleepState } from './sleepAnalytics'

/**
 * Formats minutes-since-noon as 24-hour HH:MM (e.g., 450 -> "19:30", 720 -> "00:00", 1125 -> "06:45").
 */
export function formatNightMinutes24h(minFromNoon: number): string {
  const rounded = Math.round(minFromNoon)
  const totalDayMin = (((12 * 60 + rounded) % 1440) + 1440) % 1440
  const hh = Math.floor(totalDayMin / 60)
  const mm = totalDayMin % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

/**
 * Formats minutes-since-midnight (0..1440) as 24-hour HH:MM (e.g., 410 -> "06:50").
 */
export function formatClockMinutes24h(minFromMidnight: number): string {
  const total = ((Math.round(minFromMidnight) % 1440) + 1440) % 1440
  const hh = Math.floor(total / 60)
  const mm = total % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

function fmtDur(minutes: number): string {
  const r = Math.max(0, Math.round(minutes))
  if (r < 60) return `${r}m`
  const h = Math.floor(r / 60)
  const m = r % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((a, b) => a + b, 0) / values.length
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

export function scoreTierFor(score: number): SleepNightScoreTier {
  if (score >= 80) return 'great'
  if (score >= 65) return 'good'
  if (score >= 45) return 'fair'
  return 'rough'
}

/**
 * Computes a transparent, decomposable 0-100 Night Quality Score for a completed night:
 * - Total night sleep (35 pts)
 * - Number of night wakings (25 pts)
 * - Total minutes awake overnight (15 pts)
 * - Longest uninterrupted stretch (15 pts)
 * - Settling ease & independence (10 pts)
 */
export function computeNightQualityScore(input: {
  totalSleepMin: number
  nightWakings: number
  totalAwakeNightMin: number
  longestStretchMin: number
  onsetLatencyMin: number | null
  carriedFirstSleep: boolean | null
  totalWalkingMin: number
}): {
  score: number | null
  tier: SleepNightScoreTier | null
  breakdown: SleepNightScoreBreakdown | null
} {
  if (input.totalSleepMin < 180) {
    return { score: null, tier: null, breakdown: null }
  }

  // 1. Night sleep duration (max 35): 7h -> 0, 9h -> 17.5, 11h+ -> 35
  const sleepPts = clamp(((input.totalSleepMin - 420) / 240) * 35, 0, 35)

  // 2. Waking count (max 25): 0 -> 25, 1 -> 16, 2 -> 8, 3 -> 3, 4+ -> 0
  const wakingPts =
    input.nightWakings === 0
      ? 25
      : input.nightWakings === 1
        ? 16
        : input.nightWakings === 2
          ? 8
          : input.nightWakings === 3
            ? 3
            : 0

  // 3. Time awake overnight (max 15): 0m -> 15, penalizes split nights (-0.34 pts/min)
  const awakePts = clamp(15 - input.totalAwakeNightMin * 0.34, 0, 15)

  // 4. Longest uninterrupted stretch (max 15): 2h -> 0, 8h+ -> 15
  const stretchPts = clamp(((input.longestStretchMin - 120) / 360) * 15, 0, 15)

  // 5. Settling ease & independence (max 10)
  const onsetPts =
    input.onsetLatencyMin === null
      ? 4
      : input.onsetLatencyMin <= 15
        ? 6
        : input.onsetLatencyMin <= 22
          ? 4.5
          : input.onsetLatencyMin <= 30
            ? 2.5
            : 1
  const indepPts =
    input.carriedFirstSleep === false && input.totalWalkingMin === 0
      ? 4
      : input.carriedFirstSleep === false || input.totalWalkingMin <= 10
        ? 2.5
        : 1
  const settlingPts = clamp(onsetPts + indepPts, 0, 10)

  const total = Math.round(clamp(sleepPts + wakingPts + awakePts + stretchPts + settlingPts, 0, 100))

  return {
    score: total,
    tier: scoreTierFor(total),
    breakdown: {
      sleepPts: Math.round(sleepPts * 10) / 10,
      wakingPts: Math.round(wakingPts * 10) / 10,
      awakePts: Math.round(awakePts * 10) / 10,
      stretchPts: Math.round(stretchPts * 10) / 10,
      settlingPts: Math.round(settlingPts * 10) / 10,
    },
  }
}

/**
 * Solves Ax = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((row, i) => [...row, b[i]])

  for (let col = 0; col < n; col++) {
    let pivotRow = col
    let maxVal = Math.abs(M[col][col])
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col])
      if (v > maxVal) {
        maxVal = v
        pivotRow = r
      }
    }
    if (maxVal < 1e-10) return null
    if (pivotRow !== col) {
      const tmp = M[col]
      M[col] = M[pivotRow]
      M[pivotRow] = tmp
    }
    const pivot = M[col][col]
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c]
      }
    }
  }

  const x = Array.from({ length: n }, () => 0)
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n]
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j]
    }
    x[i] = sum / M[i][i]
  }
  return x
}

function zeros(len: number): number[] {
  return Array.from({ length: len }, () => 0)
}

/**
 * Standardized Ridge Regression: solves (Z^T Z + lambda * I) w = Z^T (y - yBar).
 * Handles collinear day variables (e.g., sick + poor dinner + late bedtime) cleanly even for small n.
 */
export function fitRidgeRegression(
  X: number[][],
  y: number[],
  lambda: number,
): { betas: number[]; intercept: number; rSquaredPct: number } {
  const n = y.length
  const p = X[0]?.length ?? 0
  if (n < 3 || p === 0) {
    return { betas: zeros(p), intercept: mean(y) ?? 0, rSquaredPct: 0 }
  }

  const yMean = mean(y) ?? 0
  const yCentered = y.map((v) => v - yMean)

  const colMeans = zeros(p)
  const colStds = zeros(p)

  for (let j = 0; j < p; j++) {
    let s = 0
    for (let i = 0; i < n; i++) s += X[i][j]
    colMeans[j] = s / n
    let sq = 0
    for (let i = 0; i < n; i++) {
      const d = X[i][j] - colMeans[j]
      sq += d * d
    }
    colStds[j] = Math.sqrt(sq / n)
  }

  const activeIdx: number[] = []
  for (let j = 0; j < p; j++) {
    if (colStds[j] > 1e-6) activeIdx.push(j)
  }
  const m = activeIdx.length
  if (m === 0) {
    return { betas: zeros(p), intercept: yMean, rSquaredPct: 0 }
  }

  const Z: number[][] = Array.from({ length: n }, (_, i) =>
    activeIdx.map((j) => (X[i][j] - colMeans[j]) / colStds[j]),
  )

  // Normal equations: (Z^T Z + lambda I) w = Z^T yCentered
  const XtX: number[][] = Array.from({ length: m }, () => zeros(m))
  const Xty: number[] = zeros(m)

  for (let a = 0; a < m; a++) {
    for (let b = a; b < m; b++) {
      let s = 0
      for (let i = 0; i < n; i++) s += Z[i][a] * Z[i][b]
      XtX[a][b] = s
      XtX[b][a] = s
    }
    XtX[a][a] += lambda
    let sy = 0
    for (let i = 0; i < n; i++) sy += Z[i][a] * yCentered[i]
    Xty[a] = sy
  }

  const w = solveLinearSystem(XtX, Xty)
  if (!w) {
    return { betas: zeros(p), intercept: yMean, rSquaredPct: 0 }
  }

  const betas = zeros(p)
  for (let a = 0; a < m; a++) {
    const j = activeIdx[a]
    betas[j] = w[a] / colStds[j]
  }

  let intercept = yMean
  for (let j = 0; j < p; j++) {
    intercept -= betas[j] * colMeans[j]
  }

  // Compute R^2 (shrinkage-aware, capped at 95% to stay honest on small datasets)
  let ssTot = 0
  let ssRes = 0
  for (let i = 0; i < n; i++) {
    let pred = intercept
    for (let j = 0; j < p; j++) pred += betas[j] * X[i][j]
    ssTot += (y[i] - yMean) ** 2
    ssRes += (y[i] - pred) ** 2
  }
  const rawR2 = ssTot > 1e-6 ? Math.max(0, 1 - ssRes / ssTot) : 0
  const rSquaredPct = Math.round(clamp(rawR2 * 100, 0, 95))

  return { betas, intercept, rSquaredPct }
}

interface FactorSpec {
  id: string
  label: string
  category: SleepFactorEffect['category']
  controllable: boolean
  /** Extracts raw feature value for Ridge regression, or null if missing for this night */
  extract: (m: SleepNightMetrics) => number | null
  /** How many units represent the headline contrast (default 1) */
  contrastScale?: number
  /** Formats prescriptive actionHint + detail given direction & empirical groups */
  describe: (ctx: {
    scoreDelta: number
    posGroup: SleepNightMetrics[]
    negGroup: SleepNightMetrics[]
  }) => { actionHint: string; detail: string }
}

/**
 * Fits the Multivariate Sleep Factor Model & Best-Nights Blueprint across all scored nights.
 */
export function computeSleepFactorModel(
  metrics: SleepNightMetrics[],
  optimalPreBedWindow: SleepAnalyticsReport['optimalPreBedWindow'],
): SleepFactorModelSummary {
  const scored = metrics.filter((m): m is SleepNightMetrics & { nightScore: number } => m.nightScore !== null)
  const scores = scored.map((m) => m.nightScore)
  const avgScoreVal = mean(scores)
  const recent7 = scored.slice(-7)
  const recent7dAvg = mean(recent7.map((m) => m.nightScore))
  const bestNightScore = scores.length > 0 ? Math.max(...scores) : null

  const baselineScore = Math.round(avgScoreVal ?? 70)
  const baselineSleepMin = Math.round(median(scored.map((m) => m.totalSleepMin)) ?? 630)
  const baselineWakings = Math.round((mean(scored.map((m) => m.nightWakings)) ?? 1) * 10) / 10

  if (scored.length < 4) {
    return {
      ready: false,
      sampleNights: scored.length,
      avgScore: avgScoreVal !== null ? Math.round(avgScoreVal) : null,
      recent7dAvgScore: recent7dAvg !== null ? Math.round(recent7dAvg) : null,
      bestNightScore,
      varianceExplainedPct: null,
      confidence: 'early',
      baselineScore,
      baselineSleepMin,
      baselineWakings,
      factors: [],
      blueprint: [],
      optimalBedtimeMin: null,
      optimalWakeTimeMin: null,
      optimalNapTotalMin: null,
      optimalLastNapEndMin: null,
      optimalPreBedWwMin: null,
    }
  }

  // Split into Top ~35% Best Nights vs Bottom ~35% Toughest Nights for Optimal Blueprint
  const byScoreDesc = [...scored].sort((a, b) => b.nightScore - a.nightScore)
  const k = Math.max(2, Math.round(scored.length * 0.35))
  const bestNights = byScoreDesc.slice(0, k)
  const roughNights = byScoreDesc.slice(-k)

  const bestBedtime = median(
    bestNights.map((m) => m.wentToRoomMin).filter((v): v is number => v !== null),
  )
  const roughBedtime = median(
    roughNights.map((m) => m.wentToRoomMin).filter((v): v is number => v !== null),
  )
  const bestWakeTime = median(
    bestNights.map((m) => m.prevMorningWakeMin).filter((v): v is number => v !== null),
  )
  const roughWakeTime = median(
    roughNights.map((m) => m.prevMorningWakeMin).filter((v): v is number => v !== null),
  )
  const bestNapTotal = median(bestNights.map((m) => m.totalNapMin).filter((v) => v > 0))
  const roughNapTotal = median(roughNights.map((m) => m.totalNapMin).filter((v) => v > 0))
  const bestNapEnd = median(
    bestNights.map((m) => m.lastNapEndMin).filter((v): v is number => v !== null),
  )
  const roughNapEnd = median(
    roughNights.map((m) => m.lastNapEndMin).filter((v): v is number => v !== null),
  )
  const bestPreBedWw =
    optimalPreBedWindow !== null
      ? Math.round((optimalPreBedWindow.minMinutes + optimalPreBedWindow.maxMinutes) / 2)
      : median(bestNights.map((m) => m.preBedWakeWindowMin).filter((v): v is number => v !== null))
  const roughPreBedWw = median(
    roughNights.map((m) => m.preBedWakeWindowMin).filter((v): v is number => v !== null),
  )

  const allMedBedtime = median(
    scored.map((m) => m.wentToRoomMin).filter((v): v is number => v !== null),
  )
  const allMedWakeTime = median(
    scored.map((m) => m.prevMorningWakeMin).filter((v): v is number => v !== null),
  )
  const allMedNapEnd = median(
    scored.map((m) => m.lastNapEndMin).filter((v): v is number => v !== null),
  )
  const allMedNapTotal = median(scored.map((m) => m.totalNapMin).filter((v) => v > 0))

  // Build Best-Nights Blueprint items
  const blueprint: BestNightBlueprintItem[] = []
  const bestAvg = mean(bestNights.map((m) => m.nightScore)) ?? 0
  const roughAvg = mean(roughNights.map((m) => m.nightScore)) ?? 0
  const tierSpread = Math.round(bestAvg - roughAvg)

  if (bestBedtime !== null && roughBedtime !== null) {
    blueprint.push({
      id: 'bp_bedtime',
      label: 'In room bedtime',
      bestTarget: `${formatNightMinutes24h(bestBedtime - 10)}–${formatNightMinutes24h(bestBedtime + 10)}`,
      roughTypical: formatNightMinutes24h(roughBedtime),
      scoreLift: Math.abs(bestBedtime - roughBedtime) >= 10 ? tierSpread : null,
    })
  }
  if (bestPreBedWw !== null && roughPreBedWw !== null) {
    blueprint.push({
      id: 'bp_prebed_ww',
      label: 'Pre-bed wake window',
      bestTarget:
        optimalPreBedWindow !== null
          ? `${fmtDur(optimalPreBedWindow.minMinutes)}–${fmtDur(optimalPreBedWindow.maxMinutes)}`
          : fmtDur(bestPreBedWw),
      roughTypical: fmtDur(roughPreBedWw),
      scoreLift: Math.abs(bestPreBedWw - roughPreBedWw) >= 15 ? tierSpread : null,
    })
  }
  if (bestNapEnd !== null && roughNapEnd !== null) {
    blueprint.push({
      id: 'bp_nap_cutoff',
      label: 'Last nap ends by',
      bestTarget: formatNightMinutes24h(bestNapEnd + 10),
      roughTypical: formatNightMinutes24h(roughNapEnd),
      scoreLift: Math.abs(bestNapEnd - roughNapEnd) >= 15 ? tierSpread : null,
    })
  }
  if (bestNapTotal !== null && roughNapTotal !== null) {
    blueprint.push({
      id: 'bp_nap_total',
      label: 'Daytime naps',
      bestTarget: fmtDur(bestNapTotal),
      roughTypical: fmtDur(roughNapTotal),
      scoreLift: Math.abs(bestNapTotal - roughNapTotal) >= 15 ? tierSpread : null,
    })
  }
  if (bestWakeTime !== null && roughWakeTime !== null) {
    blueprint.push({
      id: 'bp_morning_wake',
      label: 'Morning wake-up',
      bestTarget: `${formatClockMinutes24h(bestWakeTime - 10)}–${formatClockMinutes24h(bestWakeTime + 10)}`,
      roughTypical: formatClockMinutes24h(roughWakeTime),
      scoreLift: Math.abs(bestWakeTime - roughWakeTime) >= 10 ? tierSpread : null,
    })
  }

  // Define candidate explanatory features for Multivariate Ridge Factor Model
  const specs: FactorSpec[] = [
    {
      id: 'prebed_sweet_spot',
      label: 'Pre-Bed Wake Window',
      category: 'schedule',
      controllable: true,
      extract: (m) => {
        if (m.preBedWakeWindowMin === null || bestPreBedWw === null) return null
        const lo = optimalPreBedWindow ? optimalPreBedWindow.minMinutes : bestPreBedWw - 25
        const hi = optimalPreBedWindow ? optimalPreBedWindow.maxMinutes : bestPreBedWw + 25
        return m.preBedWakeWindowMin >= lo && m.preBedWakeWindowMin <= hi ? 1 : 0
      },
      describe: ({ posGroup, negGroup }) => {
        const rangeLbl = optimalPreBedWindow
          ? `${fmtDur(optimalPreBedWindow.minMinutes)}–${fmtDur(optimalPreBedWindow.maxMinutes)}`
          : bestPreBedWw !== null
            ? fmtDur(bestPreBedWw)
            : 'sweet spot'
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint: `Aim for ${rangeLbl} awake before bedtime sleep`,
          detail: `In-range nights score ${pAvg}/100 vs ${nAvg}/100 outside (${posGroup.length} vs ${negGroup.length} nights)`,
        }
      },
    },
    {
      id: 'bedtime_timing',
      label: 'Bedtime Timing',
      category: 'schedule',
      controllable: true,
      extract: (m) => {
        if (m.wentToRoomMin === null || allMedBedtime === null) return null
        const preferEarlier = (bestBedtime ?? allMedBedtime) <= allMedBedtime
        return preferEarlier
          ? m.wentToRoomMin <= allMedBedtime
            ? 1
            : 0
          : m.wentToRoomMin >= allMedBedtime
            ? 1
            : 0
      },
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const target = bestBedtime ?? allMedBedtime ?? 450
        const med = allMedBedtime ?? target
        const earlierWins = (target <= med && scoreDelta >= 0) || (target > med && scoreDelta < 0)
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint: earlierWins
            ? `Start bedtime earlier — in room by ${formatNightMinutes24h(target)}`
            : `Try a slightly later bedtime around ${formatNightMinutes24h(target)}`,
          detail: `${earlierWins ? 'Earlier' : 'Later'} bedtimes score ${pAvg}/100 vs ${nAvg}/100 (${posGroup.length} vs ${negGroup.length} nights)`,
        }
      },
    },
    {
      id: 'nap_cutoff',
      label: 'Last Nap Cutoff',
      category: 'schedule',
      controllable: true,
      extract: (m) => {
        if (m.lastNapEndMin === null || allMedNapEnd === null) return null
        return m.lastNapEndMin <= allMedNapEnd ? 1 : 0
      },
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const cutoff = formatNightMinutes24h(bestNapEnd ?? allMedNapEnd ?? 195)
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint:
            scoreDelta >= 0
              ? `Cap last nap by ${cutoff} to protect evening sleep pressure`
              : `Later naps (past ${cutoff}) don't hurt her night score`,
          detail: `Ending by ${cutoff}: ${pAvg}/100 vs ${nAvg}/100 when ending later (${posGroup.length} vs ${negGroup.length})`,
        }
      },
    },
    {
      id: 'nap_duration',
      label: 'Daytime Nap Total',
      category: 'schedule',
      controllable: true,
      extract: (m) => {
        if (m.totalNapMin <= 0 || allMedNapTotal === null) return null
        return m.totalNapMin >= allMedNapTotal ? 1 : 0
      },
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const targetNap = fmtDur(bestNapTotal ?? allMedNapTotal ?? 105)
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint:
            scoreDelta >= 0
              ? `Protect ~${targetNap} of daytime naps to avoid overtiredness`
              : `Trim daytime naps closer to ${targetNap} to boost night sleep`,
          detail: `${fmtDur(allMedNapTotal ?? 100)}+ naps score ${pAvg}/100 vs ${nAvg}/100 on lighter nap days`,
        }
      },
    },
    {
      id: 'morning_wake',
      label: 'Morning Wake Time',
      category: 'schedule',
      controllable: true,
      extract: (m) => {
        if (m.prevMorningWakeMin === null || allMedWakeTime === null) return null
        return m.prevMorningWakeMin >= allMedWakeTime ? 1 : 0
      },
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const target = formatClockMinutes24h(bestWakeTime ?? allMedWakeTime ?? 410)
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint:
            scoreDelta >= 0
              ? `Avoid early wake-ups — mornings around ${target} set up better nights`
              : `Wake her by ${target} to anchor daytime nap & bedtime rhythm`,
          detail: `Later wakes (${formatClockMinutes24h(allMedWakeTime ?? 410)}+) score ${pAvg}/100 vs ${nAvg}/100 on earlier mornings`,
        }
      },
    },
    {
      id: 'dinner_well',
      label: 'Dinner Intake',
      category: 'routine',
      controllable: true,
      extract: (m) => {
        if (!m.dinnerIntake) return null
        return m.dinnerIntake === 'well' ? 1 : m.dinnerIntake === 'normal' ? 0.5 : 0
      },
      describe: ({ posGroup, negGroup }) => {
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint: 'Prioritize a filling dinner or bedtime snack before room time',
          detail: `Ate well scores ${pAvg}/100 vs ${nAvg}/100 on lighter dinner nights`,
        }
      },
    },
    {
      id: 'afternoon_bath',
      label: 'Afternoon Bath',
      category: 'routine',
      controllable: true,
      extract: (m) => {
        if (!m.bathTime) return null
        return m.bathTime === 'afternoon' ? 1 : 0
      },
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint:
            scoreDelta >= 0
              ? 'Include a warm afternoon bath as part of the wind-down'
              : 'Bath timing has minimal impact compared to wake windows',
          detail: `Afternoon bath scores ${pAvg}/100 vs ${nAvg}/100 without (${posGroup.length} vs ${negGroup.length})`,
        }
      },
    },
    {
      id: 'active_day',
      label: 'Active / Outdoors Day',
      category: 'routine',
      controllable: true,
      extract: (m) => (m.activeDay === undefined ? null : m.activeDay ? 1 : 0),
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint:
            scoreDelta >= 0
              ? 'Get outdoor / active play time in before late afternoon'
              : 'Keep afternoons calmer — heavy stimulation slightly lowers score',
          detail: `Active days score ${pAvg}/100 vs ${nAvg}/100 on quieter days`,
        }
      },
    },
    {
      id: 'solo_settling',
      label: 'Solo Settling',
      category: 'method',
      controllable: true,
      extract: (m) => (m.carriedFirstSleep === null ? null : m.carriedFirstSleep ? 0 : 1),
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint:
            scoreDelta >= 0
              ? 'Put her down awake to settle solo for longer stretches'
              : 'Brief walking to settle still gives strong night sleep',
          detail: `Solo onset scores ${pAvg}/100 vs ${nAvg}/100 when walked (${posGroup.length} vs ${negGroup.length})`,
        }
      },
    },
    {
      id: 'daycare_day',
      label: 'Daycare vs. Home',
      category: 'context',
      controllable: false,
      extract: (m) => (m.daySetting === undefined ? null : m.daySetting === 'daycare' ? 1 : 0),
      describe: ({ scoreDelta, posGroup, negGroup }) => {
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint:
            scoreDelta < 0
              ? 'On daycare days, offer an earlier calm wind-down to offset fatigue'
              : 'Daycare stimulation supports solid overnight sleep',
          detail: `Daycare nights score ${pAvg}/100 vs ${nAvg}/100 on home days`,
        }
      },
    },
    {
      id: 'illness',
      label: 'Sick Day (Confounder)',
      category: 'context',
      controllable: false,
      extract: (m) => (m.isSick === undefined ? null : m.isSick ? 1 : 0),
      describe: ({ posGroup, negGroup }) => {
        const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore!)) ?? 0)
        const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore!)) ?? 0)
        return {
          actionHint: 'Controlled for in model — prioritize comfort & extra rest when unwell',
          detail: `Sick nights score ${pAvg}/100 vs ${nAvg}/100 when healthy (${posGroup.length} vs ${negGroup.length})`,
        }
      },
    },
  ]

  // Keep only features with at least 2 positive and 2 negative observations
  const activeSpecs: {
    spec: FactorSpec
    rawValues: (number | null)[]
    posGroup: SleepNightMetrics[]
    negGroup: SleepNightMetrics[]
    colMean: number
  }[] = []

  for (const spec of specs) {
    const rawValues = scored.map((m) => spec.extract(m))
    const observed = rawValues.filter((v): v is number => v !== null)
    if (observed.length < 4) continue
    const posGroup = scored.filter((_, i) => rawValues[i] !== null && rawValues[i]! > 0.5)
    const negGroup = scored.filter((_, i) => rawValues[i] !== null && rawValues[i]! <= 0.5)
    if (posGroup.length < 2 || negGroup.length < 2) continue
    activeSpecs.push({
      spec,
      rawValues,
      posGroup,
      negGroup,
      colMean: mean(observed) ?? 0.5,
    })
  }

  // Impute occasional missing values with column mean for joint multivariate Ridge fit
  const X: number[][] = scored.map((_, rowIdx) =>
    activeSpecs.map((as) => as.rawValues[rowIdx] ?? as.colMean),
  )
  const y = scored.map((m) => m.nightScore)
  const lambda = Math.max(2.2, 16 / scored.length)
  const { betas, rSquaredPct } = fitRidgeRegression(X, y, lambda)

  const factors: SleepFactorEffect[] = activeSpecs.map((as, idx) => {
    const beta = betas[idx] * (as.spec.contrastScale ?? 1)
    const empPosScore = mean(as.posGroup.map((m) => m.nightScore!)) ?? baselineScore
    const empNegScore = mean(as.negGroup.map((m) => m.nightScore!)) ?? baselineScore
    const empScoreDiff = empPosScore - empNegScore

    // Ridge shrinks collinear predictors toward 0 while preserving independent directional contribution.
    // We report the Ridge-adjusted delta (slightly rescaled if strong shrinkage on tiny n, capped by empirical diff).
    const adjustedDelta = Math.round(
      Math.sign(beta) === Math.sign(empScoreDiff)
        ? Math.abs(beta) <= Math.abs(empScoreDiff)
          ? beta * 1.15
          : empScoreDiff
        : beta,
    )

    const sleepPos = median(as.posGroup.map((m) => m.totalSleepMin)) ?? baselineSleepMin
    const sleepNeg = median(as.negGroup.map((m) => m.totalSleepMin)) ?? baselineSleepMin
    const sleepDeltaMin = Math.round(sleepPos - sleepNeg)

    const wakesPos = mean(as.posGroup.map((m) => m.nightWakings)) ?? baselineWakings
    const wakesNeg = mean(as.negGroup.map((m) => m.nightWakings)) ?? baselineWakings
    const wakingDelta = Math.round((wakesPos - wakesNeg) * 10) / 10

    const { actionHint, detail } = as.spec.describe({
      scoreDelta: adjustedDelta,
      posGroup: as.posGroup,
      negGroup: as.negGroup,
    })

    const direction: SleepFactorEffect['direction'] =
      adjustedDelta >= 2 ? 'positive' : adjustedDelta <= -2 ? 'negative' : 'neutral'

    return {
      id: as.spec.id,
      label: as.spec.label,
      category: as.spec.category,
      controllable: as.spec.controllable,
      scoreDelta: adjustedDelta,
      sleepDeltaMin,
      wakingDelta,
      direction,
      actionHint,
      detail,
      sampleCount: as.posGroup.length + as.negGroup.length,
    }
  })

  factors.sort((a, b) => Math.abs(b.scoreDelta) - Math.abs(a.scoreDelta))

  const confidence: SleepFactorModelSummary['confidence'] =
    scored.length >= 14 ? 'strong' : scored.length >= 8 ? 'moderate' : 'early'

  return {
    ready: true,
    sampleNights: scored.length,
    avgScore: avgScoreVal !== null ? Math.round(avgScoreVal) : null,
    recent7dAvgScore: recent7dAvg !== null ? Math.round(recent7dAvg) : null,
    bestNightScore,
    varianceExplainedPct: rSquaredPct,
    confidence,
    baselineScore,
    baselineSleepMin,
    baselineWakings,
    factors,
    blueprint,
    optimalBedtimeMin: bestBedtime !== null ? Math.round(bestBedtime) : null,
    optimalWakeTimeMin: bestWakeTime !== null ? Math.round(bestWakeTime) : null,
    optimalNapTotalMin: bestNapTotal !== null ? Math.round(bestNapTotal) : null,
    optimalLastNapEndMin: bestNapEnd !== null ? Math.round(bestNapEnd) : null,
    optimalPreBedWwMin: bestPreBedWw !== null ? Math.round(bestPreBedWw) : null,
  }
}

/**
 * Generates live, personalized prescriptive recommendations ("What should I do tonight?")
 * combining today's actual events & day state with the fitted factor model.
 */
export function buildPrescriptivePlaybook(
  analytics: SleepAnalyticsReport,
  liveState: LiveSleepState,
  allSortedEvents: SleepEvent[],
  todayNightLog: SleepNightLog | null,
  nowMs: number = Date.now(),
): {
  recommendations: SleepActionRecommendation[]
  liveTargetChip: string | null
} {
  const fm = analytics.factorModel
  if (!fm.ready) {
    return { recommendations: [], liveTargetChip: null }
  }

  const recommendations: SleepActionRecommendation[] = []
  const todayKey = toLocalDateKey(new Date(nowMs))
  const todayEvents = allSortedEvents.filter(
    (e) => toLocalDateKey(new Date(e.timestamp)) === todayKey,
  )

  const lastNapEndToday = [...todayEvents].reverse().find((e) => e.type === 'nap_end') ?? null
  const activeNapStart = liveState.phase === 'napping' ? liveState.sinceTs : null
  const onsetEst = Math.round(analytics.medianOnsetLatencyMin ?? 15)

  const recent7 = analytics.nightMetrics.filter((m) => m.nightScore !== null).slice(-7)
  const recentMedBedtime = median(
    recent7.map((m) => m.wentToRoomMin).filter((v): v is number => v !== null),
  )

  const wwFactor = fm.factors.find((f) => f.id === 'prebed_sweet_spot')
  const bedFactor = fm.factors.find((f) => f.id === 'bedtime_timing')
  const napCutFactor = fm.factors.find((f) => f.id === 'nap_cutoff')
  const wakeFactor = fm.factors.find((f) => f.id === 'morning_wake')

  let liveTargetChip: string | null = null

  // 1. Live Bedtime / Nap Timing Action
  if (activeNapStart !== null && fm.optimalLastNapEndMin !== null) {
    const capMinFromMidnight = 12 * 60 + fm.optimalLastNapEndMin + 10
    const capLabel = formatClockMinutes24h(capMinFromMidnight)
    liveTargetChip = `Cap nap by ${capLabel}`
    recommendations.push({
      id: 'rec_cap_nap_live',
      priority: 'high',
      category: 'naps',
      title: 'Wake from nap on time',
      targetValue: `By ${capLabel}`,
      rationale: `Her best-scoring nights finish the last nap by ${capLabel} so she builds enough evening sleep pressure for bedtime.`,
      expectedScoreLift: napCutFactor && napCutFactor.scoreDelta > 0 ? napCutFactor.scoreDelta : null,
      status: 'live',
    })
  } else if (lastNapEndToday && fm.optimalPreBedWwMin !== null) {
    const targetAsleepTs = truncateToMinute(lastNapEndToday.timestamp) + fm.optimalPreBedWwMin * 60_000
    const targetRoomTs = targetAsleepTs - onsetEst * 60_000
    const roomDt = new Date(targetRoomTs)
    const asleepDt = new Date(targetAsleepTs)
    const roomStr = `${String(roomDt.getHours()).padStart(2, '0')}:${String(roomDt.getMinutes()).padStart(2, '0')}`
    const asleepStr = `${String(asleepDt.getHours()).padStart(2, '0')}:${String(asleepDt.getMinutes()).padStart(2, '0')}`

    liveTargetChip = `Room ~${roomStr} (${fmtDur(fm.optimalPreBedWwMin)} WW)`
    recommendations.push({
      id: 'rec_bedtime_live',
      priority: 'high',
      category: 'bedtime',
      title: 'Target bedtime tonight',
      targetValue: `Room ${roomStr} · Asleep ~${asleepStr}`,
      rationale: `Hits her ${fmtDur(fm.optimalPreBedWwMin)} pre-bed sweet spot after her nap ended, accounting for ~${onsetEst}m settling.`,
      expectedScoreLift: wwFactor && wwFactor.scoreDelta > 0 ? wwFactor.scoreDelta : null,
      status: 'live',
    })
  } else if (fm.optimalBedtimeMin !== null) {
    const targetBedStr = formatNightMinutes24h(fm.optimalBedtimeMin)
    const shiftMin =
      recentMedBedtime !== null ? Math.round(fm.optimalBedtimeMin - recentMedBedtime) : 0
    const shiftAdvice =
      shiftMin <= -12
        ? `Shift ~${Math.abs(shiftMin)}m earlier than recent ${formatNightMinutes24h(recentMedBedtime!)}`
        : shiftMin >= 12
          ? `Shift ~${shiftMin}m later than recent ${formatNightMinutes24h(recentMedBedtime!)}`
          : `Hold steady near her winning ${targetBedStr} bedtime`

    liveTargetChip = `Target room ~${targetBedStr}`
    recommendations.push({
      id: 'rec_bedtime_opt',
      priority: 'high',
      category: 'bedtime',
      title: shiftMin <= -12 ? 'Move bedtime earlier' : shiftMin >= 12 ? 'Try a later bedtime' : 'Anchor tonight’s bedtime',
      targetValue: `Room ${targetBedStr}`,
      rationale: `${shiftAdvice}. Her top-scoring nights average in-room around ${targetBedStr}.`,
      expectedScoreLift:
        bedFactor && Math.abs(bedFactor.scoreDelta) >= 2 ? Math.abs(bedFactor.scoreDelta) : null,
      status: 'live',
    })
  }

  // 2. Nap Cutoff & Duration Guidance (if not currently napping and no nap ended yet today, or general rule)
  if (!activeNapStart && fm.optimalLastNapEndMin !== null && fm.optimalNapTotalMin !== null) {
    const cutoffStr = formatNightMinutes24h(fm.optimalLastNapEndMin + 10)
    const napDone = lastNapEndToday !== null
    recommendations.push({
      id: 'rec_nap_plan',
      priority: 'medium',
      category: 'naps',
      title: 'Daytime nap target',
      targetValue: `~${fmtDur(fm.optimalNapTotalMin)} · end by ${cutoffStr}`,
      rationale: `Her highest-scoring nights average ${fmtDur(fm.optimalNapTotalMin)} of day sleep ending before ${cutoffStr}.`,
      expectedScoreLift: napCutFactor && napCutFactor.scoreDelta > 0 ? napCutFactor.scoreDelta : null,
      status: napDone ? 'done' : 'todo',
    })
  }

  // 3. Morning Wake-Up Anchor
  if (fm.optimalWakeTimeMin !== null) {
    const wakeStr = formatClockMinutes24h(fm.optimalWakeTimeMin)
    recommendations.push({
      id: 'rec_morning_wake',
      priority: wakeFactor && Math.abs(wakeFactor.scoreDelta) >= 4 ? 'medium' : 'tip',
      category: 'morning_wake',
      title: 'Morning wake-up anchor',
      targetValue: `Around ${wakeStr}`,
      rationale:
        wakeFactor && wakeFactor.scoreDelta < -2
          ? `Waking by ${wakeStr} builds stronger sleep drive and prevents late afternoon nap drift.`
          : `Starting the day near ${wakeStr} aligns with her highest-scoring nights.`,
      expectedScoreLift:
        wakeFactor && Math.abs(wakeFactor.scoreDelta) >= 2 ? Math.abs(wakeFactor.scoreDelta) : null,
      status: 'todo',
    })
  }

  // 4. Top High-Leverage Routine & Method Actions (only include factors with >= +3 adjusted pts)
  const routineFactors = fm.factors.filter(
    (f) =>
      f.controllable &&
      (f.category === 'routine' || f.category === 'method') &&
      f.scoreDelta >= 3,
  )

  for (const rf of routineFactors.slice(0, 3)) {
    let isDone = false
    let targetValue = 'Tonight'
    if (rf.id === 'dinner_well') {
      isDone = todayNightLog?.dinnerIntake === 'well'
      targetValue = 'Ate well'
    } else if (rf.id === 'afternoon_bath') {
      isDone = todayNightLog?.bathTime === 'afternoon'
      targetValue = 'Afternoon bath'
    } else if (rf.id === 'active_day') {
      isDone = todayNightLog?.activeDay === true
      targetValue = 'Outdoors / active'
    } else if (rf.id === 'solo_settling') {
      targetValue = 'Put down awake'
    }

    recommendations.push({
      id: `rec_${rf.id}`,
      priority: rf.scoreDelta >= 7 ? 'high' : 'medium',
      category: rf.category === 'method' ? 'method' : 'routine',
      title: rf.actionHint,
      targetValue,
      rationale: rf.detail,
      expectedScoreLift: rf.scoreDelta,
      status: isDone ? 'done' : 'todo',
    })
  }

  return {
    recommendations: recommendations.slice(0, 6),
    liveTargetChip,
  }
}

export interface TonightScenarioInput {
  preBedWw: 'sweet_spot' | 'off_target'
  bedtime: 'optimal' | 'off_target'
  napCutoff: 'on_time' | 'late'
  dinner: 'well' | 'normal' | 'little'
  afternoonBath: boolean
  activeDay: boolean
  soloSettling: boolean
  isSick: boolean
}

export interface TonightSimulationResult {
  predictedScore: number
  tier: SleepNightScoreTier
  estSleepMin: number
  estWakings: number
  deltaFromBaseline: number
}

/**
 * Interactive "What-If Tonight" simulator powered by the fitted multivariate factor model.
 */
export function simulateTonightOutcome(
  fm: SleepFactorModelSummary,
  scenario: TonightScenarioInput,
): TonightSimulationResult {
  const deltaOf = (id: string) => fm.factors.find((f) => f.id === id)?.scoreDelta ?? 0
  const sleepOf = (id: string) => fm.factors.find((f) => f.id === id)?.sleepDeltaMin ?? 0
  const wakesOf = (id: string) => fm.factors.find((f) => f.id === id)?.wakingDelta ?? 0

  // Each lever is centered around 0.5 (average night) so toggling between 1 and 0 swings symmetrically around baseline
  const contributions: { id: string; shift: number }[] = [
    { id: 'prebed_sweet_spot', shift: scenario.preBedWw === 'sweet_spot' ? 0.5 : -0.5 },
    { id: 'bedtime_timing', shift: scenario.bedtime === 'optimal' ? 0.5 : -0.5 },
    { id: 'nap_cutoff', shift: scenario.napCutoff === 'on_time' ? 0.5 : -0.5 },
    {
      id: 'dinner_well',
      shift: scenario.dinner === 'well' ? 0.5 : scenario.dinner === 'normal' ? 0 : -0.5,
    },
    { id: 'afternoon_bath', shift: scenario.afternoonBath ? 0.5 : -0.5 },
    { id: 'active_day', shift: scenario.activeDay ? 0.5 : -0.5 },
    { id: 'solo_settling', shift: scenario.soloSettling ? 0.5 : -0.5 },
    { id: 'illness', shift: scenario.isSick ? 0.85 : -0.15 },
  ]

  let scoreShift = 0
  let sleepShift = 0
  let wakeShift = 0

  for (const c of contributions) {
    scoreShift += deltaOf(c.id) * c.shift
    // Dampen additive sleep & waking projections so extreme combos stay realistic
    sleepShift += sleepOf(c.id) * c.shift * 0.35
    wakeShift += wakesOf(c.id) * c.shift * 0.35
  }

  const predictedScore = Math.round(clamp(fm.baselineScore + scoreShift, 15, 99))
  const estSleepMin = Math.round(clamp(fm.baselineSleepMin + sleepShift, 420, 750))
  const estWakings = Math.max(0, Math.round((fm.baselineWakings + wakeShift) * 10) / 10)

  return {
    predictedScore,
    tier: scoreTierFor(predictedScore),
    estSleepMin,
    estWakings,
    deltaFromBaseline: predictedScore - fm.baselineScore,
  }
}
