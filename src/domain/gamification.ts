import type {
  ActivityEntry,
  DailyRingsStatus,
  LevelSummary,
  MilestoneBadge,
  MoodEntry,
  StreakSummary,
} from '../types/wellness'
import { toLocalDateKey } from './dateUtils'

const LEVEL_TITLES = [
  'Grounded',
  'Budding',
  'Steady',
  'Consistent',
  'Rooted',
  'Resilient',
  'Balanced',
  'Flowing',
  'Centered',
  'Harmonious',
  'Vital',
  'Timeless',
]

export function getDailyRingsStatus(
  activities: ActivityEntry[],
  moods: MoodEntry[],
  dateKey: string = toLocalDateKey(),
): DailyRingsStatus {
  let moveCount = 0
  let restoreCount = 0
  for (const act of activities) {
    if (act.dateKey !== dateKey) continue
    if (act.category === 'strength' || act.category === 'run') {
      moveCount += 1
    } else if (act.category === 'stretch' || act.category === 'meditation') {
      restoreCount += 1
    }
  }

  let reflectCount = 0
  for (const m of moods) {
    if (m.dateKey === dateKey) reflectCount += 1
  }

  const moveDone = moveCount > 0
  const restoreDone = restoreCount > 0
  const reflectDone = reflectCount > 0
  const ringsClosed = Number(moveDone) + Number(restoreDone) + Number(reflectDone)

  return {
    dateKey,
    moveCount,
    restoreCount,
    reflectCount,
    moveDone,
    restoreDone,
    reflectDone,
    ringsClosed,
  }
}

export function computeLevelSummary(
  activities: ActivityEntry[],
  moods: MoodEntry[],
): LevelSummary {
  let totalXp = 0
  const dayPillars = new Map<string, { move: boolean; restore: boolean; reflect: boolean }>()

  const touchDay = (dateKey: string) => {
    let entry = dayPillars.get(dateKey)
    if (!entry) {
      entry = { move: false, restore: false, reflect: false }
      dayPillars.set(dateKey, entry)
    }
    return entry
  }

  for (const act of activities) {
    const d = touchDay(act.dateKey)
    if (act.category === 'run') {
      totalXp += 30
      d.move = true
    } else if (act.category === 'strength') {
      totalXp += 15
      d.move = true
    } else if (act.category === 'stretch') {
      totalXp += 18
      d.restore = true
    } else if (act.category === 'meditation') {
      totalXp += 20
      d.restore = true
    }
  }

  // Cap mood check-in XP at once per day so users check in naturally without spamming
  const moodDaysCounted = new Set<string>()
  for (const m of moods) {
    const d = touchDay(m.dateKey)
    d.reflect = true
    if (!moodDaysCounted.has(m.dateKey)) {
      moodDaysCounted.add(m.dateKey)
      totalXp += 10
    }
  }

  // Daily Harmony bonus (+25 XP when Move + Restore + Reflect all happen on the same day)
  for (const pillars of dayPillars.values()) {
    if (pillars.move && pillars.restore && pillars.reflect) {
      totalXp += 25
    }
  }

  // Gentle progressive XP curve: Level L requires 100 + (L - 1) * 40 XP
  let level = 1
  let remaining = totalXp
  let neededForThisLevel = 100

  while (remaining >= neededForThisLevel) {
    remaining -= neededForThisLevel
    level += 1
    neededForThisLevel = 100 + (level - 1) * 40
  }

  const title = LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)]
  const progressPct = Math.min(100, Math.round((remaining / neededForThisLevel) * 100))

  return {
    totalXp,
    level,
    title,
    currentLevelXp: remaining,
    nextLevelXp: neededForThisLevel,
    progressPct,
  }
}

export function computeMilestoneBadges(
  activities: ActivityEntry[],
  moods: MoodEntry[],
  streak: StreakSummary,
): MilestoneBadge[] {
  const totalRuns = activities.filter((a) => a.category === 'run').length
  const totalPushups = activities
    .filter((a) => a.subtype === 'pushups')
    .reduce((sum, a) => sum + (a.reps || 0) * (a.sets || 1), 0)
  const maxPlankSec = activities
    .filter((a) => a.subtype === 'plank')
    .reduce((max, a) => Math.max(max, a.durationSec || 0), 0)
  const totalMindfulMin = Math.floor(
    activities
      .filter((a) => a.category === 'meditation' || a.category === 'stretch')
      .reduce((sum, a) => sum + (a.durationSec || 0), 0) / 60,
  )

  const uniqueMoodDays = new Set(moods.map((m) => m.dateKey)).size

  // Check full-harmony days (Move + Restore + Reflect)
  const allDates = new Set<string>([
    ...activities.map((a) => a.dateKey),
    ...moods.map((m) => m.dateKey),
  ])
  let harmonyDays = 0
  for (const dk of allDates) {
    const r = getDailyRingsStatus(activities, moods, dk)
    if (r.ringsClosed === 3) harmonyDays += 1
  }

  return [
    {
      id: 'first_step',
      title: 'First Ripple',
      description: 'Log your very first home session, run, stretch, or meditation.',
      unlocked: activities.length >= 1,
      progressLabel: `${Math.min(1, activities.length)} / 1 session`,
      category: 'streak',
    },
    {
      id: 'seven_day_rhythm',
      title: '7-Day Rhythm',
      description: 'Reach a 7-day wellness streak (and earn a Streak Freeze).',
      unlocked: streak.longestStreak >= 7,
      progressLabel: `${Math.min(7, streak.longestStreak)} / 7 days`,
      category: 'streak',
    },
    {
      id: 'twenty_one_steady',
      title: 'Steady Habit',
      description: 'Maintain a 21-day wellness rhythm.',
      unlocked: streak.longestStreak >= 21,
      progressLabel: `${Math.min(21, streak.longestStreak)} / 21 days`,
      category: 'streak',
    },
    {
      id: 'plank_minute',
      title: 'Stillness & Core',
      description: 'Hold a single plank for at least 60 seconds.',
      unlocked: maxPlankSec >= 60,
      progressLabel: `${Math.min(60, maxPlankSec)}s / 60s`,
      category: 'strength',
    },
    {
      id: 'century_pushups',
      title: '100 Pushup Club',
      description: 'Accumulate 100 bodyweight pushups across your sessions.',
      unlocked: totalPushups >= 100,
      progressLabel: `${Math.min(100, totalPushups)} / 100 reps`,
      category: 'strength',
    },
    {
      id: 'unplugged_runner',
      title: 'Unplugged Runner',
      description: 'Complete 5 unstructured, watch-free runs.',
      unlocked: totalRuns >= 5,
      progressLabel: `${Math.min(5, totalRuns)} / 5 runs`,
      category: 'run',
    },
    {
      id: 'hour_of_calm',
      title: 'Hour of Calm',
      description: 'Spend 60 cumulative minutes stretching or meditating.',
      unlocked: totalMindfulMin >= 60,
      progressLabel: `${Math.min(60, totalMindfulMin)} / 60 min`,
      category: 'mindful',
    },
    {
      id: 'balanced_trio',
      title: 'Whole Self',
      description: 'Close all 3 rings (Move, Restore, Reflect) on 5 different days.',
      unlocked: harmonyDays >= 5 && uniqueMoodDays >= 5,
      progressLabel: `${Math.min(5, harmonyDays)} / 5 full days`,
      category: 'harmony',
    },
  ]
}
