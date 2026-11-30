import type {
  ActivityEntry,
  CorrelationFactorResult,
  CorrelationReport,
  MoodEntry,
} from '../types/wellness'
import { addDays } from './dateUtils'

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

export function computeCorrelationReport(
  activities: ActivityEntry[],
  moods: MoodEntry[],
): CorrelationReport {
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
  }
}
