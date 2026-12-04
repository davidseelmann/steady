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

function zeros(len: number): number[] {
  return Array.from({ length: len }, () => 0)
}

export function scoreTierFor(score: number): SleepNightScoreTier {
  if (score >= 80) return 'great'
  if (score >= 65) return 'good'
  if (score >= 45) return 'fair'
  return 'rough'
}

/**
 * Computes a parent-truthful, effort-aware 0-100 Night Quality Score for a completed night:
 * - Night sleep duration (25 pts): smooth 7h -> 11h+
 * - Overnight awake burden (25 pts): smooth unclipped exponential decay (distinguishes 48m vs 120m!)
 * - Walking / carrying effort (28 pts): overnight walking weighted 1.5x vs bedtime walking 0.8x
 * - Wakings & fragmentation (12 pts): brief <=10m solo resettles penalized lightly (1.5) vs full wakings (3.5)
 * - Consolidation & settling ease (10 pts): longest stretch (6) + bedtime onset ease (4)
 */
export function computeNightQualityScore(input: {
  totalSleepMin: number
  nightWakings: number
  briefSoloWakings?: number
  totalAwakeNightMin: number
  longestStretchMin: number
  onsetLatencyMin: number | null
  carriedFirstSleep: boolean | null
  totalWalkingMin: number
  bedtimeWalkingMin?: number
  overnightWalkingMin?: number
}): {
  score: number | null
  tier: SleepNightScoreTier | null
  breakdown: SleepNightScoreBreakdown | null
} {
  if (input.totalSleepMin < 180) {
    return { score: null, tier: null, breakdown: null }
  }

  // 1. Night sleep duration (max 25): 7h -> 0, 9h -> 12.5, 11h+ -> 25
  const sleepPts = clamp(((input.totalSleepMin - 420) / 240) * 25, 0, 25)

  // 2. Overnight awake time (max 25): smooth unclipped exponential decay
  // 0m -> 25, 15m -> 19.0, 30m -> 14.5, 48m -> 10.4, 99m -> 4.1, 120m -> 2.8
  const awakePts = clamp(25 * Math.exp(-Math.max(0, input.totalAwakeNightMin) / 55), 0, 25)

  // 3. Walking / carrying effort (max 28): overnight pacing hurts 1.5x more than bedtime walking
  let weightedWalkMin: number
  if (input.bedtimeWalkingMin !== undefined || input.overnightWalkingMin !== undefined) {
    const bedW = Math.max(0, input.bedtimeWalkingMin ?? 0)
    const nightW = Math.max(0, input.overnightWalkingMin ?? 0)
    weightedWalkMin = bedW * 0.8 + nightW * 1.5
  } else {
    weightedWalkMin = Math.max(0, input.totalWalkingMin)
  }
  // If marked carried at onset with 0 explicit walking duration logged, count mild effort (12m)
  if (weightedWalkMin === 0 && input.carriedFirstSleep === true) {
    weightedWalkMin = 12
  }
  // 0m -> 28, 10m -> 22.4, 34m(25b+9n) -> 13.3, 79m(10b+69n) -> 2.3, 118m(28b+90n) -> 0.8
  const walkingPts = clamp(28 * Math.exp(-weightedWalkMin / 45), 0, 28)

  // 4. Wakings & fragmentation (max 12): brief solo resettles (<=10m, no walking) hurt far less
  const briefSolo = Math.min(input.nightWakings, Math.max(0, input.briefSoloWakings ?? 0))
  const assistedWakings = Math.max(0, input.nightWakings - briefSolo)
  const wakingPts = clamp(12 - assistedWakings * 3.5 - briefSolo * 1.5, 0, 12)

  // 5. Longest stretch (6 pts) + Bedtime onset ease (4 pts) = max 10 pts
  const stretchPts = clamp(((input.longestStretchMin - 120) / 360) * 6, 0, 6)
  const onsetPts =
    input.onsetLatencyMin === null
      ? 2.5
      : clamp(4 * Math.exp(-Math.max(0, input.onsetLatencyMin - 15) / 35), 0, 4)
  const settlingPts = clamp(stretchPts + onsetPts, 0, 10)

  const total = Math.round(
    clamp(sleepPts + awakePts + walkingPts + wakingPts + settlingPts, 0, 100),
  )

  return {
    score: total,
    tier: scoreTierFor(total),
    breakdown: {
      sleepPts: Math.round(sleepPts * 10) / 10,
      awakePts: Math.round(awakePts * 10) / 10,
      walkingPts: Math.round(walkingPts * 10) / 10,
      wakingPts: Math.round(wakingPts * 10) / 10,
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

  const x = zeros(n)
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n]
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j]
    }
    x[i] = sum / M[i][i]
  }
  return x
}

/**
 * Standardized Ridge Regression: solves (Z^T Z + lambda * I) w = Z^T (y - yBar).
 * Handles collinear day variables cleanly even for small n.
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

type ScoredNight = SleepNightMetrics & { nightScore: number }

interface BinaryFactorCandidate {
  id: string
  label: string
  category: SleepFactorEffect['category']
  controllable: boolean
  /**
   * Returns 1 for the "positive/optimal" side, 0 for the "negative/off-target" side, or null if unobserved.
   * For controllable levers, side 1 is ALWAYS chosen dynamically to be the empirically higher-scoring side,
   * guaranteeing 100% alignment between Factor Model, Playbook, and What-If Simulator.
   */
  rawValues: (number | null)[]
  posGroup: ScoredNight[]
  negGroup: ScoredNight[]
  optimalLabel: string
  offTargetLabel: string
  actionHint: string
  detail: string
  colMean: number
}

/**
 * Helper to orient a binary split (high vs low) so that for controllable levers,
 * side 1 is ALWAYS the empirically higher-scoring side!
 */
function buildOrientedThresholdCandidate(opts: {
  id: string
  label: string
  category: SleepFactorEffect['category']
  controllable: boolean
  scored: ScoredNight[]
  getValue: (m: ScoredNight) => number | null
  minSide: number
  formatLowLabel: (cut: number) => string
  formatHighLabel: (cut: number) => string
  describeWinner: (ctx: {
    winnerIsHigh: boolean
    cut: number
    winGroup: ScoredNight[]
    loseGroup: ScoredNight[]
    winAvg: number
    loseAvg: number
    walkDiffMin: number
  }) => { actionHint: string; detail: string }
}): BinaryFactorCandidate | null {
  const vals = opts.scored.map(opts.getValue)
  const observed = vals.filter((v): v is number => v !== null)
  if (observed.length < Math.max(3, opts.minSide * 2)) return null

  const sortedVals = [...observed].sort((a, b) => a - b)
  if (sortedVals[sortedVals.length - 1] - sortedVals[0] < 5) return null

  // Pick a split threshold that produces balanced groups (prefer median, fall back to midpoint)
  const med = median(sortedVals)!
  let highGroup = opts.scored.filter((_, i) => vals[i] !== null && vals[i]! > med)
  let lowGroup = opts.scored.filter((_, i) => vals[i] !== null && vals[i]! <= med)
  let cut = med
  let highIsStrict = true

  if (highGroup.length < opts.minSide || lowGroup.length < opts.minSide) {
    highGroup = opts.scored.filter((_, i) => vals[i] !== null && vals[i]! >= med)
    lowGroup = opts.scored.filter((_, i) => vals[i] !== null && vals[i]! < med)
    highIsStrict = false
  }
  if (highGroup.length < opts.minSide || lowGroup.length < opts.minSide) {
    const midVal = (sortedVals[0] + sortedVals[sortedVals.length - 1]) / 2
    cut = Math.round(midVal)
    highGroup = opts.scored.filter((_, i) => vals[i] !== null && vals[i]! > cut)
    lowGroup = opts.scored.filter((_, i) => vals[i] !== null && vals[i]! <= cut)
    highIsStrict = true
  }
  if (highGroup.length < opts.minSide || lowGroup.length < opts.minSide) return null

  const highAvg = mean(highGroup.map((m) => m.nightScore)) ?? 0
  const lowAvg = mean(lowGroup.map((m) => m.nightScore)) ?? 0
  const winnerIsHigh = highAvg >= lowAvg

  const winGroup = winnerIsHigh ? highGroup : lowGroup
  const loseGroup = winnerIsHigh ? lowGroup : highGroup
  const winAvg = Math.round(winnerIsHigh ? highAvg : lowAvg)
  const loseAvg = Math.round(winnerIsHigh ? lowAvg : highAvg)

  const winWalk = mean(winGroup.map((m) => m.totalWalkingMin)) ?? 0
  const loseWalk = mean(loseGroup.map((m) => m.totalWalkingMin)) ?? 0
  const walkDiffMin = Math.round(winWalk - loseWalk)

  const rawValues: (number | null)[] = vals.map((v) => {
    if (v === null) return null
    const isHigh = highIsStrict ? v > cut : v >= cut
    return (winnerIsHigh ? isHigh : !isHigh) ? 1 : 0
  })

  const { actionHint, detail } = opts.describeWinner({
    winnerIsHigh,
    cut,
    winGroup,
    loseGroup,
    winAvg,
    loseAvg,
    walkDiffMin,
  })

  return {
    id: opts.id,
    label: opts.label,
    category: opts.category,
    controllable: opts.controllable,
    rawValues,
    posGroup: winGroup,
    negGroup: loseGroup,
    optimalLabel: winnerIsHigh ? opts.formatHighLabel(cut) : opts.formatLowLabel(cut),
    offTargetLabel: winnerIsHigh ? opts.formatLowLabel(cut) : opts.formatHighLabel(cut),
    actionHint,
    detail,
    colMean: mean(rawValues.filter((v): v is number => v !== null)) ?? 0.5,
  }
}

/**
 * Fits the Multivariate Sleep Factor Model & Best-Nights Blueprint across all scored nights.
 */
export function computeSleepFactorModel(
  metrics: SleepNightMetrics[],
  optimalPreBedWindow: SleepAnalyticsReport['optimalPreBedWindow'],
): SleepFactorModelSummary {
  const scored = metrics.filter(
    (m): m is ScoredNight => m.nightScore !== null,
  )
  const scores = scored.map((m) => m.nightScore)
  const avgScoreVal = mean(scores)
  const recent7 = scored.slice(-7)
  const recent7dAvg = mean(recent7.map((m) => m.nightScore))
  const bestNightScore = scores.length > 0 ? Math.max(...scores) : null

  const baselineScore = Math.round(avgScoreVal ?? 70)
  const baselineSleepMin = Math.round(median(scored.map((m) => m.totalSleepMin)) ?? 600)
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

  const bestAvg = mean(bestNights.map((m) => m.nightScore)) ?? 0
  const roughAvg = mean(roughNights.map((m) => m.nightScore)) ?? 0
  const tierSpread = Math.round(bestAvg - roughAvg)

  const blueprint: BestNightBlueprintItem[] = []
  if (bestBedtime !== null && roughBedtime !== null) {
    blueprint.push({
      id: 'bp_bedtime',
      label: 'In room bedtime',
      bestTarget: `${formatNightMinutes24h(bestBedtime - 10)}–${formatNightMinutes24h(bestBedtime + 10)}`,
      roughTypical: formatNightMinutes24h(roughBedtime),
      scoreLift: Math.abs(bestBedtime - roughBedtime) >= 8 ? tierSpread : null,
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
      scoreLift: Math.abs(bestPreBedWw - roughPreBedWw) >= 8 ? tierSpread : null,
    })
  }
  if (bestNapEnd !== null && roughNapEnd !== null) {
    blueprint.push({
      id: 'bp_nap_cutoff',
      label: 'Last nap ends by',
      bestTarget: formatNightMinutes24h(bestNapEnd + 5),
      roughTypical: formatNightMinutes24h(roughNapEnd),
      scoreLift: Math.abs(bestNapEnd - roughNapEnd) >= 10 ? tierSpread : null,
    })
  }
  if (bestNapTotal !== null && roughNapTotal !== null) {
    blueprint.push({
      id: 'bp_nap_total',
      label: 'Daytime naps',
      bestTarget: fmtDur(bestNapTotal),
      roughTypical: fmtDur(roughNapTotal),
      scoreLift: Math.abs(bestNapTotal - roughNapTotal) >= 10 ? tierSpread : null,
    })
  }
  if (bestWakeTime !== null && roughWakeTime !== null) {
    blueprint.push({
      id: 'bp_morning_wake',
      label: 'Morning wake-up',
      bestTarget: `${formatClockMinutes24h(bestWakeTime - 10)}–${formatClockMinutes24h(bestWakeTime + 10)}`,
      roughTypical: formatClockMinutes24h(roughWakeTime),
      scoreLift: Math.abs(bestWakeTime - roughWakeTime) >= 8 ? tierSpread : null,
    })
  }

  // Allow minSide=1 on early 4–5 night datasets so real signals aren't silently dropped
  const minSide = scored.length >= 6 ? 2 : 1
  const candidates: BinaryFactorCandidate[] = []

  // 1. Pre-Bed Wake Window (Sweet Spot if >= 6 nights & tertiles exist, else oriented threshold!)
  if (optimalPreBedWindow !== null && scored.length >= 6) {
    const rawValues: (number | null)[] = scored.map((m) => {
      if (m.preBedWakeWindowMin === null) return null
      return m.preBedWakeWindowMin >= optimalPreBedWindow.minMinutes &&
        m.preBedWakeWindowMin <= optimalPreBedWindow.maxMinutes
        ? 1
        : 0
    })
    const posGroup = scored.filter((_, i) => rawValues[i] === 1)
    const negGroup = scored.filter((_, i) => rawValues[i] === 0)
    if (posGroup.length >= minSide && negGroup.length >= minSide) {
      const pAvg = Math.round(mean(posGroup.map((m) => m.nightScore)) ?? 0)
      const nAvg = Math.round(mean(negGroup.map((m) => m.nightScore)) ?? 0)
      const rangeLbl = `${fmtDur(optimalPreBedWindow.minMinutes)}–${fmtDur(optimalPreBedWindow.maxMinutes)}`
      candidates.push({
        id: 'prebed_sweet_spot',
        label: 'Pre-Bed Wake Window',
        category: 'schedule',
        controllable: true,
        rawValues,
        posGroup,
        negGroup,
        optimalLabel: rangeLbl,
        offTargetLabel: 'Outside',
        actionHint: `Aim for ${rangeLbl} awake before bedtime sleep`,
        detail: `In-range nights score ${pAvg}/100 vs ${nAvg}/100 outside (${posGroup.length} vs ${negGroup.length} nights)`,
        colMean: mean(rawValues.filter((v): v is number => v !== null)) ?? 0.5,
      })
    }
  } else {
    const wwCand = buildOrientedThresholdCandidate({
      id: 'prebed_sweet_spot',
      label: 'Pre-Bed Wake Window',
      category: 'schedule',
      controllable: true,
      scored,
      getValue: (m) => m.preBedWakeWindowMin,
      minSide,
      formatLowLabel: (c) => `≤ ${fmtDur(c)}`,
      formatHighLabel: (c) => `> ${fmtDur(c)}`,
      describeWinner: ({ winnerIsHigh, cut, winAvg, loseAvg, walkDiffMin }) => {
        const cutLbl = fmtDur(cut)
        const walkNote = walkDiffMin <= -10 ? ` with ${Math.abs(walkDiffMin)}m less walking` : ''
        return {
          actionHint: winnerIsHigh
            ? `Stretch pre-bed wake window past ${cutLbl} to build sleep pressure`
            : `Keep pre-bed wake window at or under ${cutLbl} to avoid overtiredness`,
          detail: `${winnerIsHigh ? `>${cutLbl}` : `≤${cutLbl}`} scores ${winAvg}/100 vs ${loseAvg}/100${walkNote}`,
        }
      },
    })
    if (wwCand) candidates.push(wwCand)
  }

  // 2. Bedtime Timing (dynamically oriented: earlier vs later!)
  const bedCand = buildOrientedThresholdCandidate({
    id: 'bedtime_timing',
    label: 'Bedtime Timing',
    category: 'schedule',
    controllable: true,
    scored,
    getValue: (m) => m.wentToRoomMin,
    minSide,
    formatLowLabel: (c) => `≤ ${formatNightMinutes24h(c)}`,
    formatHighLabel: (c) => `≥ ${formatNightMinutes24h(c)}`,
    describeWinner: ({ winnerIsHigh, cut, winGroup, loseGroup, winAvg, loseAvg, walkDiffMin }) => {
      const target = median(winGroup.map((m) => m.wentToRoomMin!).filter((v) => v !== null)) ?? cut
      const targetStr = formatNightMinutes24h(target)
      const cutStr = formatNightMinutes24h(cut)
      const walkNote = walkDiffMin <= -10 ? `, ${Math.abs(walkDiffMin)}m less walking` : ''
      return {
        actionHint: winnerIsHigh
          ? `Don’t go to room too early — aim around ${targetStr}+`
          : `Start bedtime earlier — in room by ${targetStr}`,
        detail: `${winnerIsHigh ? `Later (≥${cutStr})` : `Earlier (≤${cutStr})`} scores ${winAvg}/100 vs ${loseAvg}/100${walkNote} (${winGroup.length} vs ${loseGroup.length})`,
      }
    },
  })
  if (bedCand) candidates.push(bedCand)

  // 3. Morning Wake Time (dynamically oriented: earlier wake vs sleeping in!)
  const wakeCand = buildOrientedThresholdCandidate({
    id: 'morning_wake',
    label: 'Morning Wake Time',
    category: 'schedule',
    controllable: true,
    scored,
    getValue: (m) => m.prevMorningWakeMin,
    minSide,
    formatLowLabel: (c) => `≤ ${formatClockMinutes24h(c)}`,
    formatHighLabel: (c) => `> ${formatClockMinutes24h(c)}`,
    describeWinner: ({ winnerIsHigh, cut, winGroup, winAvg, loseAvg, walkDiffMin }) => {
      const target = median(winGroup.map((m) => m.prevMorningWakeMin!)) ?? cut
      const targetStr = formatClockMinutes24h(target)
      const cutStr = formatClockMinutes24h(cut)
      const walkNote = walkDiffMin <= -10 ? ` & ${Math.abs(walkDiffMin)}m less walking` : ''
      return {
        actionHint: winnerIsHigh
          ? `Avoid early wake-ups — mornings around ${targetStr} lead to better nights`
          : `Anchor an earlier wake (~${targetStr}) to build stronger evening sleep pressure`,
        detail: `${winnerIsHigh ? `Later (>${cutStr})` : `Earlier (≤${cutStr})`} wakes score ${winAvg}/100 vs ${loseAvg}/100${walkNote}`,
      }
    },
  })
  if (wakeCand) candidates.push(wakeCand)

  // 4. Last Nap Cutoff
  const napCutCand = buildOrientedThresholdCandidate({
    id: 'nap_cutoff',
    label: 'Last Nap Cutoff',
    category: 'schedule',
    controllable: true,
    scored,
    getValue: (m) => m.lastNapEndMin,
    minSide,
    formatLowLabel: (c) => `By ${formatNightMinutes24h(c)}`,
    formatHighLabel: (c) => `After ${formatNightMinutes24h(c)}`,
    describeWinner: ({ winnerIsHigh, cut, winAvg, loseAvg, walkDiffMin }) => {
      const cutStr = formatNightMinutes24h(cut)
      const walkNote = walkDiffMin <= -10 ? ` & ${Math.abs(walkDiffMin)}m less walking` : ''
      return {
        actionHint: winnerIsHigh
          ? `Later nap end (after ${cutStr}) fits her rhythm better`
          : `Cap last nap by ${cutStr} to protect evening sleep pressure`,
        detail: `${winnerIsHigh ? `After ${cutStr}` : `By ${cutStr}`} scores ${winAvg}/100 vs ${loseAvg}/100${walkNote}`,
      }
    },
  })
  if (napCutCand) candidates.push(napCutCand)

  // 5. Daytime Nap Total
  const napDurCand = buildOrientedThresholdCandidate({
    id: 'nap_duration',
    label: 'Daytime Nap Total',
    category: 'schedule',
    controllable: true,
    scored,
    getValue: (m) => (m.totalNapMin > 0 ? m.totalNapMin : null),
    minSide,
    formatLowLabel: (c) => `≤ ${fmtDur(c)}`,
    formatHighLabel: (c) => `> ${fmtDur(c)}`,
    describeWinner: ({ winnerIsHigh, cut, winGroup, winAvg, loseAvg }) => {
      const target = median(winGroup.map((m) => m.totalNapMin)) ?? cut
      return {
        actionHint: winnerIsHigh
          ? `Protect ~${fmtDur(target)} of daytime naps to avoid overtiredness`
          : `Cap daytime naps around ${fmtDur(target)} to deepen night sleep`,
        detail: `${winnerIsHigh ? `>${fmtDur(cut)}` : `≤${fmtDur(cut)}`} naps score ${winAvg}/100 vs ${loseAvg}/100`,
      }
    },
  })
  if (napDurCand) candidates.push(napDurCand)

  // Helper for categorical/boolean controllable levers (only included if both sides have >= minSide)
  const addBinaryLever = (opts: {
    id: string
    label: string
    category: SleepFactorEffect['category']
    controllable: boolean
    extract: (m: ScoredNight) => number | null
    label1: string
    label0: string
    hint1: string
    hint0: string
    detailFn: (avg1: number, avg0: number, n1: number, n0: number) => string
    forceSigned?: boolean // true for context confounders like illness
  }) => {
    const raw = scored.map(opts.extract)
    const g1 = scored.filter((_, i) => raw[i] !== null && raw[i]! > 0.5)
    const g0 = scored.filter((_, i) => raw[i] !== null && raw[i]! <= 0.5)
    if (g1.length < minSide || g0.length < minSide || g1.length + g0.length < 3) return

    const avg1 = Math.round(mean(g1.map((m) => m.nightScore)) ?? 0)
    const avg0 = Math.round(mean(g0.map((m) => m.nightScore)) ?? 0)

    if (opts.forceSigned) {
      candidates.push({
        id: opts.id,
        label: opts.label,
        category: opts.category,
        controllable: opts.controllable,
        rawValues: raw,
        posGroup: g1,
        negGroup: g0,
        optimalLabel: avg1 >= avg0 ? opts.label1 : opts.label0,
        offTargetLabel: avg1 >= avg0 ? opts.label0 : opts.label1,
        actionHint: avg1 >= avg0 ? opts.hint1 : opts.hint0,
        detail: opts.detailFn(avg1, avg0, g1.length, g0.length),
        colMean: mean(raw.filter((v): v is number => v !== null)) ?? 0.5,
      })
      return
    }

    const winnerIs1 = avg1 >= avg0
    const orientedRaw = raw.map((v) => {
      if (v === null) return null
      return winnerIs1 ? v : 1 - v
    })
    candidates.push({
      id: opts.id,
      label: opts.label,
      category: opts.category,
      controllable: opts.controllable,
      rawValues: orientedRaw,
      posGroup: winnerIs1 ? g1 : g0,
      negGroup: winnerIs1 ? g0 : g1,
      optimalLabel: winnerIs1 ? opts.label1 : opts.label0,
      offTargetLabel: winnerIs1 ? opts.label0 : opts.label1,
      actionHint: winnerIs1 ? opts.hint1 : opts.hint0,
      detail: opts.detailFn(avg1, avg0, g1.length, g0.length),
      colMean: mean(orientedRaw.filter((v): v is number => v !== null)) ?? 0.5,
    })
  }

  // 6. Dinner Intake
  addBinaryLever({
    id: 'dinner_well',
    label: 'Dinner Intake',
    category: 'routine',
    controllable: true,
    extract: (m) =>
      !m.dinnerIntake ? null : m.dinnerIntake === 'well' ? 1 : m.dinnerIntake === 'normal' ? 0.5 : 0,
    label1: 'Ate well',
    label0: 'Lighter',
    hint1: 'Prioritize a filling dinner or bedtime snack before room time',
    hint0: 'Dinner amount has minimal effect on her night score',
    detailFn: (a1, a0, n1, n0) => `Ate well scores ${a1}/100 vs ${a0}/100 on lighter dinners (${n1} vs ${n0})`,
  })

  // 7. Afternoon Bath
  addBinaryLever({
    id: 'afternoon_bath',
    label: 'Afternoon Bath',
    category: 'routine',
    controllable: true,
    extract: (m) => (!m.bathTime ? null : m.bathTime === 'afternoon' ? 1 : 0),
    label1: 'Afternoon',
    label0: 'No / AM',
    hint1: 'Include a warm afternoon bath in the evening wind-down',
    hint0: 'Skipping afternoon bath scores higher or similar',
    detailFn: (a1, a0, n1, n0) => `Afternoon bath scores ${a1}/100 vs ${a0}/100 without (${n1} vs ${n0})`,
  })

  // 8. Active / Outdoors Day
  addBinaryLever({
    id: 'active_day',
    label: 'Active / Outdoors',
    category: 'routine',
    controllable: true,
    extract: (m) => (m.activeDay === undefined ? null : m.activeDay ? 1 : 0),
    label1: 'Active',
    label0: 'Quiet',
    hint1: 'Include active / outdoor play before late afternoon',
    hint0: 'Calmer low-stimulation days link to smoother nights',
    detailFn: (a1, a0, n1, n0) => `Active days score ${a1}/100 vs ${a0}/100 on quiet days (${n1} vs ${n0})`,
  })

  // 9. Solo Settling
  addBinaryLever({
    id: 'solo_settling',
    label: 'Solo Settling',
    category: 'method',
    controllable: true,
    extract: (m) => (m.carriedFirstSleep === null ? null : m.carriedFirstSleep ? 0 : 1),
    label1: 'Solo',
    label0: 'Walked',
    hint1: 'Put her down awake to settle solo for less overnight walking',
    hint0: 'Brief settling support still leads to solid sleep',
    detailFn: (a1, a0, n1, n0) => `Solo onset scores ${a1}/100 vs ${a0}/100 when walked (${n1} vs ${n0})`,
  })

  // 10. Daycare vs Home (context)
  addBinaryLever({
    id: 'daycare_day',
    label: 'Daycare vs. Home',
    category: 'context',
    controllable: false,
    forceSigned: true,
    extract: (m) => (m.daySetting === undefined ? null : m.daySetting === 'daycare' ? 1 : 0),
    label1: 'Daycare',
    label0: 'Home',
    hint1: 'Daycare days link to stronger night sleep scores',
    hint0: 'Home days score higher — keep daycare evenings extra calm',
    detailFn: (a1, a0, n1, n0) => `Daycare scores ${a1}/100 vs ${a0}/100 on home days (${n1} vs ${n0})`,
  })

  // 11. Illness (context confounder)
  addBinaryLever({
    id: 'illness',
    label: 'Sick Day (Confounder)',
    category: 'context',
    controllable: false,
    forceSigned: true,
    extract: (m) => (m.isSick === undefined ? null : m.isSick ? 1 : 0),
    label1: 'Sick',
    label0: 'Healthy',
    hint1: 'Sleep stayed resilient even when unwell',
    hint0: 'Controlled for in model — prioritize comfort & extra rest when unwell',
    detailFn: (a1, a0, n1, n0) => `Sick nights score ${a1}/100 vs ${a0}/100 when healthy (${n1} vs ${n0})`,
  })

  // Joint Multivariate Ridge Regression fit
  const X: number[][] = scored.map((_, rowIdx) =>
    candidates.map((c) => c.rawValues[rowIdx] ?? c.colMean),
  )
  const y = scored.map((m) => m.nightScore)
  const lambda = Math.max(2.0, 14 / scored.length)
  const { betas, rSquaredPct } = fitRidgeRegression(X, y, lambda)

  const factors: SleepFactorEffect[] = candidates.map((c, idx) => {
    const beta = betas[idx]
    const empPosScore = mean(c.posGroup.map((m) => m.nightScore)) ?? baselineScore
    const empNegScore = mean(c.negGroup.map((m) => m.nightScore)) ?? baselineScore
    const empDiff = empPosScore - empNegScore

    let adjustedDelta: number
    if (c.controllable) {
      // Controllable levers are positive-oriented (side 1 = empirically better side),
      // so adjustedDelta is always >= 0 and never contradicts the empirical recommendation.
      if (beta > 0) {
        adjustedDelta = Math.round(Math.min(Math.max(0, empDiff), beta * 1.25))
      } else {
        adjustedDelta = 0
      }
    } else {
      adjustedDelta = Math.round(
        Math.sign(beta) === Math.sign(empDiff)
          ? Math.abs(beta) <= Math.abs(empDiff)
            ? beta * 1.2
            : empDiff
          : beta,
      )
    }

    const sleepPos = median(c.posGroup.map((m) => m.totalSleepMin)) ?? baselineSleepMin
    const sleepNeg = median(c.negGroup.map((m) => m.totalSleepMin)) ?? baselineSleepMin
    const sleepDeltaMin = Math.round(sleepPos - sleepNeg)

    const wakesPos = mean(c.posGroup.map((m) => m.nightWakings)) ?? baselineWakings
    const wakesNeg = mean(c.negGroup.map((m) => m.nightWakings)) ?? baselineWakings
    const wakingDelta = Math.round((wakesPos - wakesNeg) * 10) / 10

    const walkPos = mean(c.posGroup.map((m) => m.totalWalkingMin)) ?? 0
    const walkNeg = mean(c.negGroup.map((m) => m.totalWalkingMin)) ?? 0
    const walkingDeltaMin = Math.round(walkPos - walkNeg)

    const direction: SleepFactorEffect['direction'] =
      adjustedDelta >= 2 ? 'positive' : adjustedDelta <= -2 ? 'negative' : 'neutral'

    const actionHint =
      adjustedDelta === 0
        ? 'No clear independent effect yet after controlling for other factors'
        : c.actionHint

    return {
      id: c.id,
      label: c.label,
      category: c.category,
      controllable: c.controllable,
      scoreDelta: adjustedDelta,
      sleepDeltaMin,
      wakingDelta,
      walkingDeltaMin,
      direction,
      optimalLabel: c.optimalLabel,
      offTargetLabel: c.offTargetLabel,
      actionHint,
      detail: c.detail,
      sampleCount: c.posGroup.length + c.negGroup.length,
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
 * guaranteed to be 100% consistent with the fitted Factor Model and What-If Simulator.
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

  const scored = analytics.nightMetrics.filter((m) => m.nightScore !== null)
  const medAwakeMin = median(scored.map((m) => m.totalAwakeNightMin)) ?? 0
  const medWalkMin = median(scored.map((m) => m.totalWalkingMin)) ?? 0

  const wwFactor = fm.factors.find((f) => f.id === 'prebed_sweet_spot')
  const bedFactor = fm.factors.find((f) => f.id === 'bedtime_timing')
  const napCutFactor = fm.factors.find((f) => f.id === 'nap_cutoff')
  const wakeFactor = fm.factors.find((f) => f.id === 'morning_wake')

  let liveTargetChip: string | null = null

  // 0. Sleep-Pressure Diagnostic (detects chronic long bedtime onset + split nights / heavy walking!)
  const hasLowSleepPressurePattern =
    analytics.medianOnsetLatencyMin !== null &&
    analytics.medianOnsetLatencyMin >= 35 &&
    (medAwakeMin >= 45 || medWalkMin >= 35)

  if (hasLowSleepPressurePattern) {
    const bestBedStr =
      fm.optimalBedtimeMin !== null
        ? formatNightMinutes24h(fm.optimalBedtimeMin)
        : bedFactor && bedFactor.scoreDelta >= 2
          ? bedFactor.optimalLabel
          : '20:15+'
    recommendations.push({
      id: 'rec_sleep_pressure',
      priority: 'high',
      category: 'wake_window',
      title: 'Build stronger bedtime sleep pressure',
      targetValue: `Room ~${bestBedStr}`,
      rationale: `Median ${fmtDur(analytics.medianOnsetLatencyMin!)} to fall asleep and ${fmtDur(medAwakeMin)} awake overnight (${fmtDur(medWalkMin)} walked) points to low sleep pressure at room time. Waiting until she’s truly sleepy cuts overnight walking.`,
      expectedScoreLift:
        wwFactor && wwFactor.scoreDelta >= 2
          ? wwFactor.scoreDelta
          : bedFactor && bedFactor.scoreDelta >= 2
            ? bedFactor.scoreDelta
            : null,
      status: 'live',
    })
  }

  // 1. Live Bedtime / Nap Timing Action (100% synced with active factors & Blueprint)
  if (activeNapStart !== null && fm.optimalLastNapEndMin !== null) {
    const capMinFromMidnight = 12 * 60 + fm.optimalLastNapEndMin + 5
    const capLabel = formatClockMinutes24h(capMinFromMidnight)
    liveTargetChip = `Cap nap by ${capLabel}`
    recommendations.push({
      id: 'rec_cap_nap_live',
      priority: 'high',
      category: 'naps',
      title: 'Wake from nap on time',
      targetValue: `By ${capLabel}`,
      rationale:
        napCutFactor?.detail ??
        `Her highest-scoring nights finish the last nap by ${capLabel} so evening sleep pressure stays strong.`,
      expectedScoreLift: napCutFactor && napCutFactor.scoreDelta >= 2 ? napCutFactor.scoreDelta : null,
      status: 'live',
    })
  } else if (lastNapEndToday && fm.optimalPreBedWwMin !== null) {
    const targetAsleepTs =
      truncateToMinute(lastNapEndToday.timestamp) + fm.optimalPreBedWwMin * 60_000
    // Cap onset lead at 25m so chronic 75m bedtime battles don't suggest putting her in room way too early!
    const practicalLeadMin = Math.min(25, Math.max(10, onsetEst))
    const targetRoomTs = targetAsleepTs - practicalLeadMin * 60_000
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
      rationale: `Matches her best-scoring ${fmtDur(fm.optimalPreBedWwMin)} pre-bed wake window after today’s nap.`,
      expectedScoreLift: wwFactor && wwFactor.scoreDelta >= 2 ? wwFactor.scoreDelta : null,
      status: 'live',
    })
  } else if (bedFactor && bedFactor.scoreDelta >= 2) {
    const targetLabel = bedFactor.optimalLabel
    liveTargetChip = `Room ${targetLabel}`
    recommendations.push({
      id: 'rec_bedtime_factor',
      priority: 'high',
      category: 'bedtime',
      title: bedFactor.actionHint,
      targetValue: `Room ${targetLabel}`,
      rationale: bedFactor.detail,
      expectedScoreLift: bedFactor.scoreDelta,
      status: 'live',
    })
  } else if (fm.optimalBedtimeMin !== null) {
    const targetBedStr = formatNightMinutes24h(fm.optimalBedtimeMin)
    liveTargetChip = `Room ~${targetBedStr}`
    if (!hasLowSleepPressurePattern) {
      recommendations.push({
        id: 'rec_bedtime_opt',
        priority: 'high',
        category: 'bedtime',
        title: 'Anchor tonight’s bedtime',
        targetValue: `Room ~${targetBedStr}`,
        rationale: `Her highest-scoring nights average in-room around ${targetBedStr}.`,
        expectedScoreLift: null,
        status: 'live',
      })
    }
  }

  // 1b. Pre-Bed Wake Window Target (when strong signal and not already covered by live nap calc)
  if (!lastNapEndToday && wwFactor && wwFactor.scoreDelta >= 2) {
    recommendations.push({
      id: 'rec_prebed_ww_factor',
      priority: wwFactor.scoreDelta >= 5 ? 'high' : 'medium',
      category: 'wake_window',
      title: wwFactor.actionHint,
      targetValue: wwFactor.optimalLabel,
      rationale: wwFactor.detail,
      expectedScoreLift: wwFactor.scoreDelta,
      status: 'todo',
    })
  }

  // 2. Morning Wake-Up Anchor (100% synced with wakeFactor!)
  if (wakeFactor && wakeFactor.scoreDelta >= 2) {
    recommendations.push({
      id: 'rec_morning_wake',
      priority: wakeFactor.scoreDelta >= 5 ? 'high' : 'medium',
      category: 'morning_wake',
      title: wakeFactor.actionHint,
      targetValue: wakeFactor.optimalLabel,
      rationale: wakeFactor.detail,
      expectedScoreLift: wakeFactor.scoreDelta,
      status: 'todo',
    })
  } else if (fm.optimalWakeTimeMin !== null) {
    const wakeStr = formatClockMinutes24h(fm.optimalWakeTimeMin)
    recommendations.push({
      id: 'rec_morning_wake',
      priority: 'tip',
      category: 'morning_wake',
      title: 'Morning wake-up anchor',
      targetValue: `Around ${wakeStr}`,
      rationale: `Starting the day near ${wakeStr} aligns with her highest-scoring nights.`,
      expectedScoreLift: null,
      status: 'todo',
    })
  }

  // 3. Daytime Nap Target (if not currently napping)
  if (!activeNapStart && fm.optimalLastNapEndMin !== null && fm.optimalNapTotalMin !== null) {
    const cutoffStr = formatNightMinutes24h(fm.optimalLastNapEndMin + 5)
    const napDone = lastNapEndToday !== null
    recommendations.push({
      id: 'rec_nap_plan',
      priority: 'medium',
      category: 'naps',
      title: napCutFactor && napCutFactor.scoreDelta >= 2 ? napCutFactor.actionHint : 'Daytime nap target',
      targetValue: `~${fmtDur(fm.optimalNapTotalMin)} · end by ${cutoffStr}`,
      rationale:
        napCutFactor?.detail ??
        `Her highest-scoring nights average ${fmtDur(fm.optimalNapTotalMin)} of day sleep ending around ${cutoffStr}.`,
      expectedScoreLift: napCutFactor && napCutFactor.scoreDelta >= 2 ? napCutFactor.scoreDelta : null,
      status: napDone ? 'done' : 'todo',
    })
  }

  // 4. Top High-Leverage Routine & Method Actions (only controllable levers with >= +2 pts)
  const routineFactors = fm.factors.filter(
    (f) =>
      f.controllable &&
      (f.category === 'routine' || f.category === 'method') &&
      f.scoreDelta >= 2,
  )

  for (const rf of routineFactors.slice(0, 3)) {
    let isDone = false
    if (rf.id === 'dinner_well') {
      isDone = todayNightLog?.dinnerIntake === 'well'
    } else if (rf.id === 'afternoon_bath') {
      isDone = todayNightLog?.bathTime === 'afternoon'
    } else if (rf.id === 'active_day') {
      isDone = todayNightLog?.activeDay === true
    }

    recommendations.push({
      id: `rec_${rf.id}`,
      priority: rf.scoreDelta >= 6 ? 'high' : 'medium',
      category: rf.category === 'method' ? 'method' : 'routine',
      title: rf.actionHint,
      targetValue: rf.optimalLabel,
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

export interface TonightSimulationResult {
  predictedScore: number
  tier: SleepNightScoreTier
  estSleepMin: number
  estWakings: number
  estWalkingMin: number
  deltaFromBaseline: number
}

/**
 * Interactive "What-If Tonight" simulator guaranteed to align 100% with the fitted factor model:
 * `leverState[factor.id] = true` selects `factor.optimalLabel` (the winning side),
 * `leverState[factor.id] = false` selects `factor.offTargetLabel` (the weaker side).
 */
export function simulateTonightOutcome(
  fm: SleepFactorModelSummary,
  leverState: Record<string, boolean>,
  baselineWalkingMin: number = 0,
): TonightSimulationResult {
  let scoreShift = 0
  let sleepShift = 0
  let wakeShift = 0
  let walkShift = 0

  for (const factor of fm.factors) {
    if (factor.scoreDelta === 0) continue
    const chooseOptimal = leverState[factor.id] ?? true
    const magnitude = Math.abs(factor.scoreDelta)

    if (factor.id === 'illness') {
      // Illness is a rare confounder: healthy gives slight lift, sick gives full penalty
      const sign = chooseOptimal ? 0.15 : -0.85
      scoreShift += magnitude * sign
      sleepShift += Math.abs(factor.sleepDeltaMin) * sign * 0.35
      wakeShift -= Math.abs(factor.wakingDelta) * sign * 0.35
      continue
    }

    const dir = chooseOptimal ? 0.5 : -0.5
    scoreShift += magnitude * dir
    // If factor is signed negative (context factor where side 0 was optimal), flip sleep/wake/walk signs accordingly
    const orientSign = factor.scoreDelta >= 0 ? 1 : -1
    sleepShift += factor.sleepDeltaMin * orientSign * dir * 0.35
    wakeShift += factor.wakingDelta * orientSign * dir * 0.35
    walkShift += factor.walkingDeltaMin * orientSign * dir * 0.45
  }

  const predictedScore = Math.round(clamp(fm.baselineScore + scoreShift, 10, 99))
  const estSleepMin = Math.round(clamp(fm.baselineSleepMin + sleepShift, 420, 750))
  const estWakings = Math.max(0, Math.round((fm.baselineWakings + wakeShift) * 10) / 10)
  const estWalkingMin = Math.max(0, Math.round(baselineWalkingMin + walkShift))

  return {
    predictedScore,
    tier: scoreTierFor(predictedScore),
    estSleepMin,
    estWakings,
    estWalkingMin,
    deltaFromBaseline: predictedScore - fm.baselineScore,
  }
}
