import type { MoodEntry } from '../../types/wellness'
import type { NumericSummary } from './types'

/**
 * Deterministic Mulberry32 PRNG so permutation tests & bootstrap CIs are 100% reproducible.
 */
export function createSeededRng(seed: number = 20261208): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function zeros(len: number): number[] {
  return Array.from({ length: len }, () => 0)
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null
  let sum = 0
  for (let i = 0; i < values.length; i++) sum += values[i]
  return sum / values.length
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const pos = (sorted.length - 1) * Math.max(0, Math.min(1, q))
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function sampleStd(values: number[]): number | null {
  if (values.length < 2) return null
  const m = mean(values)!
  let ss = 0
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m
    ss += d * d
  }
  return Math.sqrt(ss / (values.length - 1))
}

export function summarizeNumeric(values: number[]): NumericSummary {
  return {
    n: values.length,
    median: median(values),
    mean: mean(values),
    q25: quantile(values, 0.25),
    q75: quantile(values, 0.75),
    min: values.length > 0 ? Math.min(...values) : null,
    max: values.length > 0 ? Math.max(...values) : null,
    std: sampleStd(values),
  }
}

/**
 * Average mid-ranks (1..n) handling ties cleanly.
 */
export function rankArray(values: number[]): number[] {
  const n = values.length
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => values[a] - values[b])
  const ranks = zeros(n)
  let i = 0
  while (i < n) {
    let j = i
    while (j + 1 < n && values[order[j + 1]] === values[order[i]]) {
      j++
    }
    const avgRank = (i + j) / 2 + 1
    for (let k = i; k <= j; k++) {
      ranks[order[k]] = avgRank
    }
    i = j + 1
  }
  return ranks
}

export function pearson(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length)
  if (n < 2) return 0
  let sx = 0
  let sy = 0
  for (let i = 0; i < n; i++) {
    sx += xs[i]
    sy += ys[i]
  }
  const mx = sx / n
  const my = sy / n
  let num = 0
  let dx2 = 0
  let dy2 = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx
    const dy = ys[i] - my
    num += dx * dy
    dx2 += dx * dx
    dy2 += dy * dy
  }
  const denom = Math.sqrt(dx2 * dy2)
  if (denom < 1e-12) return 0
  return Math.max(-1, Math.min(1, num / denom))
}

export function spearman(xs: number[], ys: number[]): number {
  if (xs.length < 2 || xs.length !== ys.length) return 0
  return pearson(rankArray(xs), rankArray(ys))
}

export function theilSenSlope(xs: number[], ys: number[]): { slope: number; intercept: number } {
  const n = Math.min(xs.length, ys.length)
  const slopes: number[] = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = xs[j] - xs[i]
      if (Math.abs(dx) > 1e-12) {
        slopes.push((ys[j] - ys[i]) / dx)
      }
    }
  }
  const slope = slopes.length > 0 ? (median(slopes) ?? 0) : 0
  const residuals = ys.slice(0, n).map((y, i) => y - slope * xs[i])
  const intercept = median(residuals) ?? 0
  return { slope, intercept }
}

function nChooseK(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  if (k === 0 || k === n) return 1
  const kk = Math.min(k, n - k)
  let res = 1
  for (let i = 1; i <= kk; i++) {
    res = (res * (n - kk + i)) / i
  }
  return Math.round(res)
}

function shuffleInPlace<T>(arr: T[], rng: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
}

/**
 * Exact two-sided permutation test for Spearman rank correlation when n <= 7 (<= 5040 perms),
 * or deterministic seeded Monte Carlo permutation test when n > 7.
 */
export function permutationSpearmanP(
  xs: number[],
  ys: number[],
  opts?: { permutations?: number; seed?: number },
): { pValue: number; pMethod: 'exact' | 'mc' } {
  const n = xs.length
  if (n < 3 || n !== ys.length) return { pValue: 1, pMethod: 'exact' }

  const rx = rankArray(xs)
  const ry = rankArray(ys)
  const obs = Math.abs(pearson(rx, ry))

  // Degenerate constant vector check
  const rxVar = rx.some((v) => v !== rx[0])
  const ryVar = ry.some((v) => v !== ry[0])
  if (!rxVar || !ryVar) return { pValue: 1, pMethod: 'exact' }

  if (n <= 7) {
    // Heap's algorithm exact enumeration
    const perm = [...ry]
    const c = zeros(n)
    let total = 1
    let ge = Math.abs(pearson(rx, perm)) >= obs - 1e-12 ? 1 : 0
    let i = 0
    while (i < n) {
      if (c[i] < i) {
        const swapIdx = i % 2 === 0 ? 0 : c[i]
        const tmp = perm[swapIdx]
        perm[swapIdx] = perm[i]
        perm[i] = tmp
        total++
        if (Math.abs(pearson(rx, perm)) >= obs - 1e-12) ge++
        c[i]++
        i = 0
      } else {
        c[i] = 0
        i++
      }
    }
    return { pValue: ge / total, pMethod: 'exact' }
  }

  const nPerm = opts?.permutations ?? 4000
  const rng = createSeededRng(opts?.seed ?? 20261208)
  const perm = [...ry]
  let ge = 0
  for (let p = 0; p < nPerm; p++) {
    shuffleInPlace(perm, rng)
    if (Math.abs(pearson(rx, perm)) >= obs - 1e-12) {
      ge++
    }
  }
  return { pValue: (ge + 1) / (nPerm + 1), pMethod: 'mc' }
}

/**
 * Exact or deterministic MC two-sided permutation test for difference between two independent groups.
 */
export function permutationGroupDiffP(
  group1: number[],
  group0: number[],
  opts?: { permutations?: number; seed?: number },
): { pValue: number; pMethod: 'exact' | 'mc' } {
  const n1 = group1.length
  const n0 = group0.length
  const n = n1 + n0
  if (n1 === 0 || n0 === 0) return { pValue: 1, pMethod: 'exact' }

  const pooled = [...group1, ...group0]
  const totalSum = pooled.reduce((s, v) => s + v, 0)
  const sum1Obs = group1.reduce((s, v) => s + v, 0)
  const obsDiff = Math.abs(sum1Obs / n1 - (totalSum - sum1Obs) / n0)

  const totalCombos = nChooseK(n, n1)
  if (totalCombos <= 5000) {
    let ge = 0
    let total = 0
    const walk = (start: number, picked: number, sumPicked: number) => {
      if (picked === n1) {
        total++
        const diff = Math.abs(sumPicked / n1 - (totalSum - sumPicked) / n0)
        if (diff >= obsDiff - 1e-12) ge++
        return
      }
      const needed = n1 - picked
      for (let idx = start; idx <= n - needed; idx++) {
        walk(idx + 1, picked + 1, sumPicked + pooled[idx])
      }
    }
    walk(0, 0, 0)
    return { pValue: total > 0 ? ge / total : 1, pMethod: 'exact' }
  }

  const nPerm = opts?.permutations ?? 4000
  const rng = createSeededRng(opts?.seed ?? 20261209)
  const perm = [...pooled]
  let ge = 0
  for (let p = 0; p < nPerm; p++) {
    shuffleInPlace(perm, rng)
    let sum1 = 0
    for (let i = 0; i < n1; i++) sum1 += perm[i]
    const diff = Math.abs(sum1 / n1 - (totalSum - sum1) / n0)
    if (diff >= obsDiff - 1e-12) ge++
  }
  return { pValue: (ge + 1) / (nPerm + 1), pMethod: 'mc' }
}

/**
 * Deterministic seeded percentile bootstrap 95% CI for Spearman correlation.
 */
export function bootstrapSpearmanCI(
  xs: number[],
  ys: number[],
  opts?: { iterations?: number; seed?: number },
): { low: number; high: number } {
  const n = xs.length
  if (n < 3) return { low: -1, high: 1 }
  const nBoot = opts?.iterations ?? 2000
  const rng = createSeededRng(opts?.seed ?? 20261210)
  const stats: number[] = []
  const bx = zeros(n)
  const by = zeros(n)
  for (let b = 0; b < nBoot; b++) {
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rng() * n)
      bx[i] = xs[idx]
      by[i] = ys[idx]
    }
    stats.push(spearman(bx, by))
  }
  return {
    low: quantile(stats, 0.025) ?? -1,
    high: quantile(stats, 0.975) ?? 1,
  }
}

/**
 * Deterministic seeded percentile bootstrap 95% CI for difference in group means (group1 - group0).
 */
export function bootstrapGroupDiffCI(
  group1: number[],
  group0: number[],
  opts?: { iterations?: number; seed?: number; useMedian?: boolean },
): { low: number; high: number } {
  const n1 = group1.length
  const n0 = group0.length
  if (n1 === 0 || n0 === 0) return { low: 0, high: 0 }
  const nBoot = opts?.iterations ?? 2000
  const rng = createSeededRng(opts?.seed ?? 20261211)
  const diffs: number[] = []
  const statFn = opts?.useMedian ? median : mean
  const s1 = zeros(n1)
  const s0 = zeros(n0)
  for (let b = 0; b < nBoot; b++) {
    for (let i = 0; i < n1; i++) s1[i] = group1[Math.floor(rng() * n1)]
    for (let i = 0; i < n0; i++) s0[i] = group0[Math.floor(rng() * n0)]
    diffs.push((statFn(s1) ?? 0) - (statFn(s0) ?? 0))
  }
  return {
    low: quantile(diffs, 0.025) ?? 0,
    high: quantile(diffs, 0.975) ?? 0,
  }
}

export interface WithinDayFixedEffectsResult {
  beta: number | null
  ciLow: number | null
  ciHigh: number | null
  pValue: number | null
  pMethod: 'exact' | 'mc' | 'none'
  contrastDays: number
  taggedCheckins: number
}

/**
 * Within-day fixed-effects OLS estimator for binary mood tag impact:
 *   beta = sum_i sum_t (x_it - xBar_i)(y_it - yBar_i) / sum_i sum_t (x_it - xBar_i)^2
 * Evaluates statistical significance via stratified within-day permutation of tag indicators.
 */
export function withinDayFixedEffectsTag(
  moodsByDay: Map<string, MoodEntry[]>,
  tag: string,
  field: 'mood' | 'energy',
  opts?: { permutations?: number; bootstrapIterations?: number; seed?: number },
): WithinDayFixedEffectsResult {
  interface DayContrast {
    xs: number[]
    ys: number[]
    mx: number
    dys: number[]
    den: number
    k: number
  }
  const contrasts: DayContrast[] = []
  let taggedCheckins = 0

  const sortedKeys = Array.from(moodsByDay.keys()).sort()
  for (const dk of sortedKeys) {
    const ms = moodsByDay.get(dk) ?? []
    if (ms.length < 2) continue
    const xs = ms.map((m) => (m.tags.includes(tag) ? 1 : 0))
    const k = xs.reduce<number>((s, v) => s + v, 0)
    if (k === 0 || k === xs.length) continue
    taggedCheckins += k
    const ys = ms.map((m) => m[field])
    const mx = k / xs.length
    const my = ys.reduce<number>((s, v) => s + v, 0) / ys.length
    const dys = ys.map((y) => y - my)
    let den = 0
    for (let i = 0; i < xs.length; i++) {
      const dx = xs[i] - mx
      den += dx * dx
    }
    contrasts.push({ xs, ys, mx, dys, den, k })
  }

  if (contrasts.length === 0) {
    return {
      beta: null,
      ciLow: null,
      ciHigh: null,
      pValue: null,
      pMethod: 'none',
      contrastDays: 0,
      taggedCheckins: 0,
    }
  }

  const totalDen = contrasts.reduce((s, c) => s + c.den, 0)
  if (totalDen < 1e-12) {
    return {
      beta: null,
      ciLow: null,
      ciHigh: null,
      pValue: null,
      pMethod: 'none',
      contrastDays: contrasts.length,
      taggedCheckins,
    }
  }

  let obsNum = 0
  for (const c of contrasts) {
    for (let i = 0; i < c.xs.length; i++) {
      obsNum += (c.xs[i] - c.mx) * c.dys[i]
    }
  }
  const beta = obsNum / totalDen

  // Check if exact stratified permutation count is <= 5000
  let totalPerms = 1
  for (const c of contrasts) {
    totalPerms *= nChooseK(c.xs.length, c.k)
    if (totalPerms > 5000) break
  }

  let pValue = 1
  let pMethod: 'exact' | 'mc' = 'exact'

  if (totalPerms <= 5000) {
    // Generate all k-subsets of dys for each day and combine
    const perDayNums: number[][] = contrasts.map((c) => {
      const n = c.xs.length
      const nums: number[] = []
      const pick = (start: number, picked: number, taggedDySum: number) => {
        if (picked === c.k) {
          // sum((x - mx)*dy) = sum(x*dy) - mx*sum(dy) = sum(x*dy) since sum(dy) == 0!
          nums.push(taggedDySum)
          return
        }
        for (let idx = start; idx <= n - (c.k - picked); idx++) {
          pick(idx + 1, picked + 1, taggedDySum + c.dys[idx])
        }
      }
      pick(0, 0, 0)
      return nums
    })

    let total = 0
    let ge = 0
    const combine = (dayIdx: number, accNum: number) => {
      if (dayIdx === perDayNums.length) {
        total++
        const b = accNum / totalDen
        if (Math.abs(b) >= Math.abs(beta) - 1e-12) ge++
        return
      }
      for (const dNum of perDayNums[dayIdx]) {
        combine(dayIdx + 1, accNum + dNum)
      }
    }
    combine(0, 0)
    pValue = total > 0 ? ge / total : 1
    pMethod = 'exact'
  } else {
    const nPerm = opts?.permutations ?? 4000
    const rng = createSeededRng((opts?.seed ?? 20261212) + tag.length * 31)
    let ge = 0
    const workXs = contrasts.map((c) => [...c.xs])
    for (let p = 0; p < nPerm; p++) {
      let num = 0
      for (let d = 0; d < contrasts.length; d++) {
        const c = contrasts[d]
        const px = workXs[d]
        shuffleInPlace(px, rng)
        for (let i = 0; i < px.length; i++) {
          num += (px[i] - c.mx) * c.dys[i]
        }
      }
      const b = num / totalDen
      if (Math.abs(b) >= Math.abs(beta) - 1e-12) ge++
    }
    pValue = (ge + 1) / (nPerm + 1)
    pMethod = 'mc'
  }

  // Stratified within-day bootstrap CI
  const nBoot = opts?.bootstrapIterations ?? 2000
  const bootRng = createSeededRng((opts?.seed ?? 20261213) + tag.length * 97)
  const bootBetas: number[] = []
  for (let b = 0; b < nBoot; b++) {
    let bNum = 0
    let bDen = 0
    for (const c of contrasts) {
      const m = c.xs.length
      let sx = 0
      let sy = 0
      const bx = zeros(m)
      const by = zeros(m)
      for (let i = 0; i < m; i++) {
        const idx = Math.floor(bootRng() * m)
        bx[i] = c.xs[idx]
        by[i] = c.ys[idx]
        sx += bx[i]
        sy += by[i]
      }
      const bmx = sx / m
      const bmy = sy / m
      for (let i = 0; i < m; i++) {
        const dx = bx[i] - bmx
        bNum += dx * (by[i] - bmy)
        bDen += dx * dx
      }
    }
    if (bDen > 1e-12) {
      bootBetas.push(bNum / bDen)
    }
  }

  const ciLow = bootBetas.length >= 20 ? (quantile(bootBetas, 0.025) ?? beta) : beta
  const ciHigh = bootBetas.length >= 20 ? (quantile(bootBetas, 0.975) ?? beta) : beta

  return {
    beta,
    ciLow,
    ciHigh,
    pValue,
    pMethod,
    contrastDays: contrasts.length,
    taggedCheckins,
  }
}

/**
 * Benjamini-Hochberg False Discovery Rate (FDR) step-up adjusted q-values.
 * Preserves input array index order.
 */
export function benjaminiHochbergFDR(pValues: number[]): number[] {
  const m = pValues.length
  if (m === 0) return []
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => pValues[a] - pValues[b])
  const rawQ = zeros(m)
  for (let rankIdx = 0; rankIdx < m; rankIdx++) {
    const origIdx = order[rankIdx]
    const k = rankIdx + 1
    rawQ[rankIdx] = Math.min(1, Math.max(0, (pValues[origIdx] * m) / k))
  }
  // Enforce monotonicity from largest rank down to smallest
  for (let rankIdx = m - 2; rankIdx >= 0; rankIdx--) {
    rawQ[rankIdx] = Math.min(rawQ[rankIdx], rawQ[rankIdx + 1])
  }
  const qValues = zeros(m)
  for (let rankIdx = 0; rankIdx < m; rankIdx++) {
    qValues[order[rankIdx]] = rawQ[rankIdx]
  }
  return qValues
}

/**
 * Gaussian elimination with partial pivoting for Ax = b.
 */
export function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = b.length
  if (n === 0) return []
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
    if (maxVal < 1e-11) return null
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

export interface StandardizedRidgeFit {
  rawBetas: number[]
  standardizedBetas: number[]
  intercept: number
  colMeans: number[]
  colStds: number[]
  activeIndices: number[]
}

/**
 * Computes training-fold column means (falling back to 0 if an entire column is null).
 */
export function computeColumnMeans(X: (number | null)[][]): number[] {
  const p = X[0]?.length ?? 0
  const means = zeros(p)
  for (let j = 0; j < p; j++) {
    let sum = 0
    let count = 0
    for (let i = 0; i < X.length; i++) {
      const v = X[i][j]
      if (v !== null && Number.isFinite(v)) {
        sum += v
        count++
      }
    }
    means[j] = count > 0 ? sum / count : 0
  }
  return means
}

/**
 * Fits Standardized Ridge Regression: solves (Z^T Z + lambda * I) w = Z^T (y - yBar).
 * Handles collinear predictors & constant columns cleanly without singular matrices.
 */
export function fitStandardizedRidge(
  X: (number | null)[][],
  y: number[],
  lambda: number,
  imputeMeans?: number[],
): StandardizedRidgeFit {
  const n = y.length
  const p = X[0]?.length ?? 0
  const yMean = mean(y) ?? 0
  if (n < 2 || p === 0) {
    return {
      rawBetas: zeros(p),
      standardizedBetas: zeros(p),
      intercept: yMean,
      colMeans: imputeMeans ?? zeros(p),
      colStds: zeros(p),
      activeIndices: [],
    }
  }

  const colMeans = imputeMeans ? [...imputeMeans] : computeColumnMeans(X)
  const filled: number[][] = X.map((row) =>
    row.map((val, j) => (val !== null && Number.isFinite(val) ? val : colMeans[j])),
  )

  // Recompute exact means on filled matrix
  for (let j = 0; j < p; j++) {
    let s = 0
    for (let i = 0; i < n; i++) s += filled[i][j]
    colMeans[j] = s / n
  }

  const colStds = zeros(p)
  const activeIndices: number[] = []
  for (let j = 0; j < p; j++) {
    let sq = 0
    for (let i = 0; i < n; i++) {
      const d = filled[i][j] - colMeans[j]
      sq += d * d
    }
    const sd = Math.sqrt(sq / n)
    colStds[j] = sd
    if (sd > 1e-8) activeIndices.push(j)
  }

  const m = activeIndices.length
  if (m === 0) {
    return {
      rawBetas: zeros(p),
      standardizedBetas: zeros(p),
      intercept: yMean,
      colMeans,
      colStds,
      activeIndices: [],
    }
  }

  const yCentered = y.map((v) => v - yMean)
  let ySq = 0
  for (let i = 0; i < n; i++) ySq += yCentered[i] * yCentered[i]
  const yStd = Math.sqrt(ySq / n)
  const Z = filled.map((row) => activeIndices.map((j) => (row[j] - colMeans[j]) / colStds[j]))

  const XtX: number[][] = Array.from({ length: m }, () => zeros(m))
  const Xty = zeros(m)

  for (let a = 0; a < m; a++) {
    for (let b = a; b < m; b++) {
      let s = 0
      for (let i = 0; i < n; i++) s += Z[i][a] * Z[i][b]
      XtX[a][b] = s
      XtX[b][a] = s
    }
    XtX[a][a] += Math.max(1e-6, lambda)
    let sy = 0
    for (let i = 0; i < n; i++) sy += Z[i][a] * yCentered[i]
    Xty[a] = sy
  }

  const w = solveLinearSystem(XtX, Xty)
  if (!w) {
    return {
      rawBetas: zeros(p),
      standardizedBetas: zeros(p),
      intercept: yMean,
      colMeans,
      colStds,
      activeIndices: [],
    }
  }

  const standardizedBetas = zeros(p)
  const rawBetas = zeros(p)
  for (let a = 0; a < m; a++) {
    const j = activeIndices[a]
    standardizedBetas[j] = yStd > 1e-8 ? w[a] / yStd : 0
    rawBetas[j] = w[a] / colStds[j]
  }

  let intercept = yMean
  for (let j = 0; j < p; j++) {
    intercept -= rawBetas[j] * colMeans[j]
  }

  return {
    rawBetas,
    standardizedBetas,
    intercept,
    colMeans,
    colStds,
    activeIndices,
  }
}

export function predictRidge(
  fit: StandardizedRidgeFit,
  row: (number | null)[],
): number {
  let pred = fit.intercept
  for (let j = 0; j < fit.rawBetas.length; j++) {
    const val = row[j] !== null && Number.isFinite(row[j]!) ? row[j]! : fit.colMeans[j]
    pred += fit.rawBetas[j] * val
  }
  return pred
}

export interface RollingOriginRidgeCVResult {
  bestLambda: number
  cvRmse: number
  baselineRmse: number
  cvRSquaredPct: number
  fit: StandardizedRidgeFit
  bootstrapCIs: { low: number; high: number; signConsistencyPct: number }[]
}

/**
 * Rolling-origin (expanding-window) cross-validated Standardized Ridge Regression.
 * Strictly computes imputation means & scaling inside each training fold (zero look-ahead leakage).
 */
export function rollingOriginRidgeCV(
  X: (number | null)[][],
  y: number[],
  opts?: {
    lambdaGrid?: number[]
    minTrain?: number
    bootstrapIterations?: number
    seed?: number
  },
): RollingOriginRidgeCVResult | null {
  const n = y.length
  const p = X[0]?.length ?? 0
  if (n < 6 || p === 0) return null

  const defaultGrid = n < 15 ? [1, 3, 10, 30, 100] : [0.1, 0.3, 1, 3, 10, 30, 100]
  const lambdaGrid = opts?.lambdaGrid ?? defaultGrid
  const minTrainFloor = n < 15 ? 4 : 10
  const minEval = n < 15 ? 2 : 3
  const minTrain = Math.max(
    minTrainFloor,
    Math.min(n - minEval, opts?.minTrain ?? Math.floor(n * 0.5)),
  )
  const evalCount = n - minTrain
  if (evalCount < minEval) return null

  const sqErrByLambda = zeros(lambdaGrid.length)
  let baselineSqErr = 0

  for (let t = minTrain; t < n; t++) {
    const trainX = X.slice(0, t)
    const trainY = y.slice(0, t)
    const testX = X[t]
    const testY = y[t]

    const trainMeans = computeColumnMeans(trainX)
    const trainYMean = mean(trainY) ?? 0
    baselineSqErr += (testY - trainYMean) ** 2

    for (let lIdx = 0; lIdx < lambdaGrid.length; lIdx++) {
      const fit = fitStandardizedRidge(trainX, trainY, lambdaGrid[lIdx], trainMeans)
      const pred = predictRidge(fit, testX)
      sqErrByLambda[lIdx] += (testY - pred) ** 2
    }
  }

  let bestIdx = 0
  let bestSqErr = sqErrByLambda[0]
  for (let i = 1; i < lambdaGrid.length; i++) {
    if (sqErrByLambda[i] < bestSqErr) {
      bestSqErr = sqErrByLambda[i]
      bestIdx = i
    }
  }

  const bestLambda = lambdaGrid[bestIdx]
  const cvRmse = Math.sqrt(bestSqErr / evalCount)
  const baselineRmse = Math.sqrt(baselineSqErr / evalCount)
  const rawR2 = baselineSqErr > 1e-9 ? 1 - bestSqErr / baselineSqErr : 0
  const cvRSquaredPct = Math.round(rawR2 * 1000) / 10

  const fullFit = fitStandardizedRidge(X, y, bestLambda)

  // Deterministic bootstrap CIs for each predictor's rawBeta
  const nBoot = opts?.bootstrapIterations ?? (n < 15 ? 250 : 400)
  const rng = createSeededRng(opts?.seed ?? 20261214)
  const bootBetasByCol: number[][] = Array.from({ length: p }, () => [])

  for (let b = 0; b < nBoot; b++) {
    const bx: (number | null)[][] = []
    const by: number[] = []
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rng() * n)
      bx.push(X[idx])
      by.push(y[idx])
    }
    const bFit = fitStandardizedRidge(bx, by, bestLambda)
    for (let j = 0; j < p; j++) {
      bootBetasByCol[j].push(bFit.rawBetas[j])
    }
  }

  const bootstrapCIs = bootBetasByCol.map((vals, j) => {
    const fullBeta = fullFit.rawBetas[j]
    const sameSign =
      Math.abs(fullBeta) < 1e-12
        ? 0
        : Math.round(
            (vals.filter((v) => Math.sign(v) === Math.sign(fullBeta)).length / vals.length) * 100,
          )
    return {
      low: quantile(vals, 0.025) ?? fullBeta,
      high: quantile(vals, 0.975) ?? fullBeta,
      signConsistencyPct: sameSign,
    }
  })

  return {
    bestLambda,
    cvRmse,
    baselineRmse,
    cvRSquaredPct,
    fit: fullFit,
    bootstrapCIs,
  }
}

/**
 * Freedman-Lane residual permutation test for quadratic curvature (y ~ b0 + b1*z + b2*z^2)
 * where z is standardized X. Tests H0: b2 = 0 conditional on linear trend.
 */
export function testQuadraticCurvatureP(
  xs: number[],
  ys: number[],
  opts?: { permutations?: number; seed?: number },
): { quadraticBeta: number; pValue: number } {
  const n = xs.length
  if (n < 6) return { quadraticBeta: 0, pValue: 1 }

  const mx = mean(xs)!
  const sdx = sampleStd(xs) ?? 0
  if (sdx < 1e-9) return { quadraticBeta: 0, pValue: 1 }

  const z = xs.map((x) => (x - mx) / sdx)
  const z2 = z.map((v) => v * v)

  const Xfull = z.map((v, i) => [v, z2[i]])
  const fullFit = fitStandardizedRidge(Xfull, ys, 1e-4)
  const obsB2 = fullFit.rawBetas[1]

  // Reduced linear model y ~ b0 + b1*z
  const linFit = fitStandardizedRidge(
    z.map((v) => [v]),
    ys,
    1e-4,
  )
  const linHat = z.map((v) => linFit.intercept + linFit.rawBetas[0] * v)
  const linRes = ys.map((y, i) => y - linHat[i])

  const nPerm = opts?.permutations ?? 1000
  const rng = createSeededRng(opts?.seed ?? 20261215)
  const permRes = [...linRes]
  let ge = 0

  for (let p = 0; p < nPerm; p++) {
    shuffleInPlace(permRes, rng)
    const permY = linHat.map((h, i) => h + permRes[i])
    const pFit = fitStandardizedRidge(Xfull, permY, 1e-4)
    if (Math.abs(pFit.rawBetas[1]) >= Math.abs(obsB2) - 1e-12) {
      ge++
    }
  }

  return {
    quadraticBeta: obsB2,
    pValue: (ge + 1) / (nPerm + 1),
  }
}
