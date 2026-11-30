import type { ActivityEntry, StreakSummary } from '../types/wellness'
import { addDays, diffCalendarDays, toLocalDateKey } from './dateUtils'

const MAX_BANKED_FREEZES = 2
const ACTIVE_DAYS_PER_FREEZE = 7

/**
 * Calculates daily streak, longest streak, and automatic Streak Freeze shields.
 * Any physical or restorative wellness activity ('strength' | 'run' | 'stretch' | 'meditation')
 * counts as an active streak day.
 */
export function computeStreakSummary(
  activities: ActivityEntry[],
  todayKey: string = toLocalDateKey(),
  manualFreezeDates: string[] = [],
): StreakSummary {
  const activeSet = new Set<string>()
  for (const act of activities) {
    if (act.dateKey <= todayKey) {
      activeSet.add(act.dateKey)
    }
  }

  const sortedActiveDates = Array.from(activeSet).sort()

  if (sortedActiveDates.length === 0) {
    return {
      currentStreak: 0,
      longestStreak: 0,
      activeToday: false,
      freezesAvailable: 1,
      freezesUsedTotal: 0,
      frozenDateKeys: [],
      activeDateKeys: [],
      daysUntilNextFreeze: ACTIVE_DAYS_PER_FREEZE,
    }
  }

  const manualSet = new Set(manualFreezeDates)
  let freezesAvailable = 1 // Start with 1 grace shield
  let freezesUsedTotal = 0
  const frozenDateKeys: string[] = []

  let runningStreak = 0
  let longestStreak = 0
  let activeCounterForFreeze = 0

  const recordActiveDay = () => {
    runningStreak += 1
    activeCounterForFreeze += 1
    if (runningStreak > longestStreak) {
      longestStreak = runningStreak
    }
    if (activeCounterForFreeze >= ACTIVE_DAYS_PER_FREEZE) {
      activeCounterForFreeze = 0
      freezesAvailable = Math.min(MAX_BANKED_FREEZES, freezesAvailable + 1)
    }
  }

  // First active day
  recordActiveDay()

  for (let i = 1; i < sortedActiveDates.length; i++) {
    const prevDate = sortedActiveDates[i - 1]
    const currDate = sortedActiveDates[i]
    const gapDays = diffCalendarDays(prevDate, currDate) - 1

    if (gapDays === 0) {
      recordActiveDay()
    } else if (gapDays > 0) {
      // Count how many days in the gap are manually frozen vs needing auto-freeze
      const gapKeys: string[] = []
      let autoNeeded = 0
      for (let d = 1; d <= gapDays; d++) {
        const k = addDays(prevDate, d)
        gapKeys.push(k)
        if (!manualSet.has(k)) {
          autoNeeded += 1
        }
      }

      if (autoNeeded <= freezesAvailable) {
        freezesAvailable -= autoNeeded
        freezesUsedTotal += autoNeeded
        frozenDateKeys.push(...gapKeys)
        recordActiveDay()
      } else {
        // Gap too wide: streak resets cleanly without wasting banked freezes
        runningStreak = 0
        activeCounterForFreeze = 0
        recordActiveDay()
      }
    }
  }

  // Now check gap between last active day and todayKey
  const lastActiveDate = sortedActiveDates[sortedActiveDates.length - 1]
  const activeToday = lastActiveDate === todayKey

  if (!activeToday) {
    // Days strictly before today that were missed since lastActiveDate (i.e. up through yesterday)
    const missedCompletedDays = diffCalendarDays(lastActiveDate, todayKey) - 1

    if (missedCompletedDays > 0) {
      const trailingGapKeys: string[] = []
      let autoNeeded = 0
      for (let d = 1; d <= missedCompletedDays; d++) {
        const k = addDays(lastActiveDate, d)
        trailingGapKeys.push(k)
        if (!manualSet.has(k)) {
          autoNeeded += 1
        }
      }

      if (autoNeeded <= freezesAvailable) {
        freezesAvailable -= autoNeeded
        freezesUsedTotal += autoNeeded
        frozenDateKeys.push(...trailingGapKeys)
        // runningStreak stays alive waiting for today's activity!
      } else {
        runningStreak = 0
      }
    }
  }

  const daysUntilNextFreeze = ACTIVE_DAYS_PER_FREEZE - activeCounterForFreeze

  return {
    currentStreak: runningStreak,
    longestStreak,
    activeToday,
    freezesAvailable,
    freezesUsedTotal,
    frozenDateKeys,
    activeDateKeys: sortedActiveDates,
    daysUntilNextFreeze,
  }
}
