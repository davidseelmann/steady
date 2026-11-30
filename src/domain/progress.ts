import type { ActivityEntry, PersonalBestItem } from '../types/wellness'
import { formatDurationShort, getRecentDateKeys, toLocalDateKey } from './dateUtils'

export interface WeeklyOverview {
  activeDaysThisWeek: number
  strengthSets: number
  runMinutes: number
  restoreMinutes: number
}

export function computeWeeklyOverview(
  activities: ActivityEntry[],
  todayKey: string = toLocalDateKey(),
): WeeklyOverview {
  const last7 = new Set(getRecentDateKeys(todayKey, 7))
  const activeDays = new Set<string>()
  let strengthSets = 0
  let runSec = 0
  let restoreSec = 0

  for (const act of activities) {
    if (!last7.has(act.dateKey)) continue
    activeDays.add(act.dateKey)
    if (act.category === 'strength') {
      strengthSets += act.sets || 1
    } else if (act.category === 'run') {
      runSec += act.durationSec || 0
    } else if (act.category === 'stretch' || act.category === 'meditation') {
      restoreSec += act.durationSec || 0
    }
  }

  return {
    activeDaysThisWeek: activeDays.size,
    strengthSets,
    runMinutes: Math.round(runSec / 60),
    restoreMinutes: Math.round(restoreSec / 60),
  }
}

export function computePersonalBests(activities: ActivityEntry[]): PersonalBestItem[] {
  let maxPlank = 0
  let maxPushupsSingleDay = 0
  let maxSquatsSingleDay = 0
  let longestRunSec = 0
  let totalMeditateSec = 0
  let totalStretchSec = 0

  const pushupsByDay = new Map<string, number>()
  const squatsByDay = new Map<string, number>()

  for (const act of activities) {
    if (act.subtype === 'plank' && act.durationSec) {
      maxPlank = Math.max(maxPlank, act.durationSec)
    }
    if (act.subtype === 'pushups' && act.reps) {
      const vol = act.reps * (act.sets || 1)
      const next = (pushupsByDay.get(act.dateKey) || 0) + vol
      pushupsByDay.set(act.dateKey, next)
      maxPushupsSingleDay = Math.max(maxPushupsSingleDay, next)
    }
    if (act.subtype === 'squats' && act.reps) {
      const vol = act.reps * (act.sets || 1)
      const next = (squatsByDay.get(act.dateKey) || 0) + vol
      squatsByDay.set(act.dateKey, next)
      maxSquatsSingleDay = Math.max(maxSquatsSingleDay, next)
    }
    if (act.category === 'run' && act.durationSec) {
      longestRunSec = Math.max(longestRunSec, act.durationSec)
    }
    if (act.category === 'meditation' && act.durationSec) {
      totalMeditateSec += act.durationSec
    }
    if (act.category === 'stretch' && act.durationSec) {
      totalStretchSec += act.durationSec
    }
  }

  return [
    {
      id: 'pb_plank',
      label: 'Longest Plank',
      valueLabel: maxPlank > 0 ? formatDurationShort(maxPlank) : '—',
      subLabel: 'Single hold',
      category: 'strength',
    },
    {
      id: 'pb_pushups',
      label: 'Most Pushups',
      valueLabel: maxPushupsSingleDay > 0 ? `${maxPushupsSingleDay} reps` : '—',
      subLabel: 'Best single day',
      category: 'strength',
    },
    {
      id: 'pb_squats',
      label: 'Most Squats',
      valueLabel: maxSquatsSingleDay > 0 ? `${maxSquatsSingleDay} reps` : '—',
      subLabel: 'Best single day',
      category: 'strength',
    },
    {
      id: 'pb_run',
      label: 'Longest Free Run',
      valueLabel: longestRunSec > 0 ? formatDurationShort(longestRunSec) : '—',
      subLabel: 'Unstructured duration',
      category: 'run',
    },
    {
      id: 'pb_meditate',
      label: 'Meditation Time',
      valueLabel: totalMeditateSec > 0 ? `${Math.round(totalMeditateSec / 60)} min` : '—',
      subLabel: 'All-time stillness',
      category: 'meditation',
    },
    {
      id: 'pb_stretch',
      label: 'Mobility & Stretch',
      valueLabel: totalStretchSec > 0 ? `${Math.round(totalStretchSec / 60)} min` : '—',
      subLabel: 'All-time recovery',
      category: 'stretch',
    },
  ]
}
