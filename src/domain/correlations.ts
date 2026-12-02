import type {
  ActivityEntry,
  CorrelationFactorResult,
  CorrelationReport,
  IntradayMoodReport,
  MoodContextBucket,
  MoodEntry,
  MoodExerciseContext,
  PairedExerciseShift,
  TimeOfDayBucket,
  TimeOfDayMoodBucket,
} from '../types/wellness'
import { addDays, getTimeOfDayBucket } from './dateUtils'

interface DailySummary {
  dateKey: string
  avgMood: number
  avgEnergy: number
  hasRun: boolean
  hasStrength: boolean
  hasStretch: boolean
  hasMeditation: boolean
  hasAnyMove: boolean
  hasAnyRestore: boolean
  tags: Set<string>
}

function round1(val: number): number {
  return Math.round(val * 10) / 10
}

function round2(val: number): number {
  return Math.round(val * 100) / 100
}

/**
 * Resolves whether a mood check-in occurred before exercise, after exercise,
 * or on a no-exercise day. Explicit user tags take priority; untagged or 'general'
 * check-ins fall back to comparing timestamp against same-day Move (run/strength) sessions.
 */
export function resolveMoodExerciseContext(
  mood: MoodEntry,
  dayActivities: ActivityEntry[],
): Exclude<MoodExerciseContext, 'general'> {
  if (mood.exerciseContext && mood.exerciseContext !== 'general') {
    return mood.exerciseContext
  }
  if (mood.linkedActivityId) {
    return 'after_exercise'
  }
  const exerciseActs = dayActivities.filter(
    (a) => a.category === 'run' || a.category === 'strength',
  )
  if (exerciseActs.length === 0) {
    return 'no_exercise'
  }
  const earliestExerciseTs = Math.min(...exerciseActs.map((a) => a.timestamp))
  return mood.timestamp < earliestExerciseTs ? 'before_exercise' : 'after_exercise'
}

export function computeIntradayMoodReport(
  activities: ActivityEntry[],
  moods: MoodEntry[],
): IntradayMoodReport {
  const actsByDate = new Map<string, ActivityEntry[]>()
  for (const a of activities) {
    const list = actsByDate.get(a.dateKey)
    if (list) list.push(a)
    else actsByDate.set(a.dateKey, [a])
  }

  const moodsByDate = new Map<string, MoodEntry[]>()
  for (const m of moods) {
    const list = moodsByDate.get(m.dateKey)
    if (list) list.push(m)
    else moodsByDate.set(m.dateKey, [m])
  }

  let multiCheckinDays = 0
  for (const list of moodsByDate.values()) {
    if (list.length >= 2) multiCheckinDays += 1
  }

  const ctxAccum: Record<
    'after_exercise' | 'before_exercise' | 'no_exercise',
    { moodSum: number; energySum: number; count: number }
  > = {
    after_exercise: { moodSum: 0, energySum: 0, count: 0 },
    before_exercise: { moodSum: 0, energySum: 0, count: 0 },
    no_exercise: { moodSum: 0, energySum: 0, count: 0 },
  }

  const todAccum: Record<TimeOfDayBucket, { moodSum: number; energySum: number; count: number }> = {
    morning: { moodSum: 0, energySum: 0, count: 0 },
    afternoon: { moodSum: 0, energySum: 0, count: 0 },
    evening: { moodSum: 0, energySum: 0, count: 0 },
  }

  // Track same-day before vs. after pairs for within-day shift analysis
  const pairedDayShifts: {
    beforeMood: number
    afterMood: number
    beforeEnergy: number
    afterEnergy: number
  }[] = []

  for (const [dateKey, dayMoods] of moodsByDate.entries()) {
    const dayActs = actsByDate.get(dateKey) || []
    const dayBefore: MoodEntry[] = []
    const dayAfter: MoodEntry[] = []

    for (const m of dayMoods) {
      const resolved = resolveMoodExerciseContext(m, dayActs)
      ctxAccum[resolved].moodSum += m.mood
      ctxAccum[resolved].energySum += m.energy
      ctxAccum[resolved].count += 1

      if (resolved === 'before_exercise') dayBefore.push(m)
      else if (resolved === 'after_exercise') dayAfter.push(m)

      const tod = getTimeOfDayBucket(m.timestamp)
      todAccum[tod].moodSum += m.mood
      todAccum[tod].energySum += m.energy
      todAccum[tod].count += 1
    }

    if (dayBefore.length > 0 && dayAfter.length > 0) {
      const beforeMood = dayBefore.reduce((s, x) => s + x.mood, 0) / dayBefore.length
      const afterMood = dayAfter.reduce((s, x) => s + x.mood, 0) / dayAfter.length
      const beforeEnergy = dayBefore.reduce((s, x) => s + x.energy, 0) / dayBefore.length
      const afterEnergy = dayAfter.reduce((s, x) => s + x.energy, 0) / dayAfter.length
      pairedDayShifts.push({ beforeMood, afterMood, beforeEnergy, afterEnergy })
    }
  }

  const contextSpecs: {
    id: 'after_exercise' | 'before_exercise' | 'no_exercise'
    label: string
  }[] = [
    { id: 'after_exercise', label: 'After exercise' },
    { id: 'before_exercise', label: 'Before exercise' },
    { id: 'no_exercise', label: 'No exercise' },
  ]

  const contextBuckets: MoodContextBucket[] = contextSpecs
    .filter((s) => ctxAccum[s.id].count > 0)
    .map((s) => {
      const acc = ctxAccum[s.id]
      return {
        id: s.id,
        label: s.label,
        avgMood: round1(acc.moodSum / acc.count),
        avgEnergy: round1(acc.energySum / acc.count),
        count: acc.count,
      }
    })

  let pairedShift: PairedExerciseShift | null = null
  if (pairedDayShifts.length > 0) {
    const n = pairedDayShifts.length
    const beforeAvgMood = pairedDayShifts.reduce((s, d) => s + d.beforeMood, 0) / n
    const afterAvgMood = pairedDayShifts.reduce((s, d) => s + d.afterMood, 0) / n
    const beforeAvgEnergy = pairedDayShifts.reduce((s, d) => s + d.beforeEnergy, 0) / n
    const afterAvgEnergy = pairedDayShifts.reduce((s, d) => s + d.afterEnergy, 0) / n
    const improvedMoodDays = pairedDayShifts.filter((d) => d.afterMood > d.beforeMood).length

    pairedShift = {
      pairedDays: n,
      beforeAvgMood: round1(beforeAvgMood),
      afterAvgMood: round1(afterAvgMood),
      moodLift: round2(afterAvgMood - beforeAvgMood),
      beforeAvgEnergy: round1(beforeAvgEnergy),
      afterAvgEnergy: round1(afterAvgEnergy),
      energyLift: round2(afterAvgEnergy - beforeAvgEnergy),
      improvedMoodDays,
    }
  }

  const todSpecs: { bucket: TimeOfDayBucket; label: string; windowLabel: string }[] = [
    { bucket: 'morning', label: 'Morning', windowLabel: '5am–12pm' },
    { bucket: 'afternoon', label: 'Afternoon', windowLabel: '12pm–5pm' },
    { bucket: 'evening', label: 'Evening', windowLabel: '5pm+' },
  ]

  const timeOfDayBuckets: TimeOfDayMoodBucket[] = todSpecs.map((spec) => {
    const acc = todAccum[spec.bucket]
    return {
      bucket: spec.bucket,
      label: spec.label,
      windowLabel: spec.windowLabel,
      avgMood: acc.count > 0 ? round1(acc.moodSum / acc.count) : null,
      avgEnergy: acc.count > 0 ? round1(acc.energySum / acc.count) : null,
      count: acc.count,
    }
  })

  return {
    totalCheckins: moods.length,
    multiCheckinDays,
    contextBuckets,
    pairedShift,
    timeOfDayBuckets,
  }
}

export function computeCorrelationReport(
  activities: ActivityEntry[],
  moods: MoodEntry[],
): CorrelationReport {
  const intraday = computeIntradayMoodReport(activities, moods)

  // Group moods by dateKey
  const moodBuckets = new Map<string, { moods: number[]; energies: number[]; tags: Set<string> }>()
  for (const m of moods) {
    let b = moodBuckets.get(m.dateKey)
    if (!b) {
      b = { moods: [], energies: [], tags: new Set() }
      moodBuckets.set(m.dateKey, b)
    }
    b.moods.push(m.mood)
    b.energies.push(m.energy)
    for (const t of m.tags) b.tags.add(t)
  }

  // Group activities by dateKey (even days without mood check-ins matter for next-day carryover!)
  const actBuckets = new Map<
    string,
    { run: boolean; strength: boolean; stretch: boolean; meditation: boolean }
  >()
  for (const a of activities) {
    let b = actBuckets.get(a.dateKey)
    if (!b) {
      b = { run: false, strength: false, stretch: false, meditation: false }
      actBuckets.set(a.dateKey, b)
    }
    if (a.category === 'run') b.run = true
    if (a.category === 'strength') b.strength = true
    if (a.category === 'stretch') b.stretch = true
    if (a.category === 'meditation') b.meditation = true
  }

  const dailySummaries: DailySummary[] = []
  for (const [dateKey, mb] of moodBuckets.entries()) {
    const ab = actBuckets.get(dateKey)
    const avgMood = mb.moods.reduce((s, x) => s + x, 0) / mb.moods.length
    const avgEnergy = mb.energies.reduce((s, x) => s + x, 0) / mb.energies.length
    const hasRun = Boolean(ab?.run)
    const hasStrength = Boolean(ab?.strength)
    const hasStretch = Boolean(ab?.stretch)
    const hasMeditation = Boolean(ab?.meditation)

    dailySummaries.push({
      dateKey,
      avgMood,
      avgEnergy,
      hasRun,
      hasStrength,
      hasStretch,
      hasMeditation,
      hasAnyMove: hasRun || hasStrength,
      hasAnyRestore: hasStretch || hasMeditation,
      tags: mb.tags,
    })
  }

  const totalTrackedMoodDays = dailySummaries.length
  if (totalTrackedMoodDays === 0) {
    return {
      totalTrackedMoodDays: 0,
      isReady: false,
      overallAvgMood: 0,
      overallAvgEnergy: 0,
      factors: [],
      intraday,
    }
  }

  const overallAvgMood = round1(
    dailySummaries.reduce((s, d) => s + d.avgMood, 0) / totalTrackedMoodDays,
  )
  const overallAvgEnergy = round1(
    dailySummaries.reduce((s, d) => s + d.avgEnergy, 0) / totalTrackedMoodDays,
  )

  if (totalTrackedMoodDays < 5) {
    return {
      totalTrackedMoodDays,
      isReady: false,
      overallAvgMood,
      overallAvgEnergy,
      factors: [],
      intraday,
    }
  }

  const candidateSpecs: {
    id: string
    label: string
    pillar: CorrelationFactorResult['pillar']
    predicate: (d: DailySummary) => boolean
    describe: (delta: number, withMood: number, withoutMood: number) => string
  }[] = [
    {
      id: 'same_day_run',
      label: 'Unstructured Run Days',
      pillar: 'move',
      predicate: (d) => d.hasRun,
      describe: (delta, w, wo) =>
        delta >= 0.15
          ? `Mood averages ${w} on run days vs. ${wo} on non-run days.`
          : delta <= -0.15
            ? `Mood averages ${w} on run days vs. ${wo} otherwise.`
            : `Steady mood (${w}) whether you run or rest.`,
    },
    {
      id: 'same_day_strength',
      label: 'Bodyweight Strength Days',
      pillar: 'move',
      predicate: (d) => d.hasStrength,
      describe: (delta, w, wo) =>
        delta >= 0.15
          ? `Home strength sessions line up with ${w} mood (vs. ${wo} without).`
          : `Mood stays consistent (${w}) on bodyweight workout days.`,
    },
    {
      id: 'same_day_meditation',
      label: 'Meditation & Breathwork',
      pillar: 'restore',
      predicate: (d) => d.hasMeditation,
      describe: (delta, w, wo) =>
        delta >= 0.15
          ? `Days with meditation average ${w} mood compared to ${wo} without.`
          : `You often turn to meditation on ${w}-mood days.`,
    },
    {
      id: 'same_day_stretch',
      label: 'Stretching & Mobility',
      pillar: 'restore',
      predicate: (d) => d.hasStretch,
      describe: (delta, w, wo) =>
        delta >= 0.15
          ? `Stretching days average ${w} mood vs. ${wo} on days you skip mobility.`
          : `Mobility sessions pair with ${w} average mood.`,
    },
    {
      id: 'move_plus_restore',
      label: 'Move + Restore Combo',
      pillar: 'combo',
      predicate: (d) => d.hasAnyMove && d.hasAnyRestore,
      describe: (_delta, w, wo) =>
        `Pairing movement with stretching or meditation averages ${w} mood (vs. ${wo} otherwise).`,
    },
    {
      id: 'prev_day_meditation',
      label: 'Next-Day After Meditation',
      pillar: 'carryover',
      predicate: (d) => Boolean(actBuckets.get(addDays(d.dateKey, -1))?.meditation),
      describe: (_delta, w, wo) =>
        `The day after meditating, your mood averages ${w} vs. ${wo}.`,
    },
    {
      id: 'prev_day_move',
      label: 'Next-Day After Exercise',
      pillar: 'carryover',
      predicate: (d) => {
        const prev = actBuckets.get(addDays(d.dateKey, -1))
        return Boolean(prev?.run || prev?.strength)
      },
      describe: (_delta, w, wo) =>
        `The day after a run or bodyweight workout, mood averages ${w} vs. ${wo}.`,
    },
    {
      id: 'tag_slept_well',
      label: 'Slept Well Check-ins',
      pillar: 'tag',
      predicate: (d) => d.tags.has('slept_well'),
      describe: (_delta, w, wo) =>
        `Good sleep check-ins average ${w} mood compared to ${wo} on other days.`,
    },
    {
      id: 'tag_poor_sleep',
      label: 'Short Sleep Check-ins',
      pillar: 'tag',
      predicate: (d) => d.tags.has('poor_sleep'),
      describe: (_delta, w, wo) =>
        `Short sleep coincides with ${w} mood vs. ${wo} on better-rested days.`,
    },
  ]

  const factors: CorrelationFactorResult[] = []

  for (const spec of candidateSpecs) {
    const withGroup = dailySummaries.filter(spec.predicate)
    const withoutGroup = dailySummaries.filter((d) => !spec.predicate(d))

    if (withGroup.length < 2 || withoutGroup.length < 2) continue

    const withMood = withGroup.reduce((s, d) => s + d.avgMood, 0) / withGroup.length
    const withoutMood = withoutGroup.reduce((s, d) => s + d.avgMood, 0) / withoutGroup.length
    const withEnergy = withGroup.reduce((s, d) => s + d.avgEnergy, 0) / withGroup.length
    const withoutEnergy = withoutGroup.reduce((s, d) => s + d.avgEnergy, 0) / withoutGroup.length

    const wM = round1(withMood)
    const woM = round1(withoutMood)
    const moodDelta = round2(withMood - withoutMood)
    const energyDelta = round2(withEnergy - withoutEnergy)

    factors.push({
      id: spec.id,
      label: spec.label,
      pillar: spec.pillar,
      withFactorMood: wM,
      withoutFactorMood: woM,
      moodDelta,
      withFactorEnergy: round1(withEnergy),
      withoutFactorEnergy: round1(withoutEnergy),
      energyDelta,
      daysWithFactor: withGroup.length,
      daysWithoutFactor: withoutGroup.length,
      summaryText: spec.describe(moodDelta, wM, woM),
    })
  }

  factors.sort((a, b) => Math.abs(b.moodDelta) - Math.abs(a.moodDelta))

  return {
    totalTrackedMoodDays,
    isReady: true,
    overallAvgMood,
    overallAvgEnergy,
    factors,
    intraday,
  }
}
