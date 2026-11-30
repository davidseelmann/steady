import type {
  ActivityEntry,
  MoodEntry,
  SleepNightLog,
  UserSettings,
  WellnessBackupV1,
} from '../types/wellness'
import { DEFAULT_USER_SETTINGS } from './database'
import { toLocalDateKey } from '../domain/dateUtils'

export function buildBackupPayload(
  activities: ActivityEntry[],
  moods: MoodEntry[],
  settings: UserSettings,
  sleepNights: SleepNightLog[] = [],
): WellnessBackupV1 {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'steady-wellness',
    activities,
    moods,
    sleepNights,
    settings,
  }
}

export function triggerJsonDownload(backup: WellnessBackupV1): void {
  const json = JSON.stringify(backup, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `steady-backup-${toLocalDateKey()}.json`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function parseAndValidateBackup(rawJson: string): WellnessBackupV1 {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw new Error('Invalid JSON file. Please choose a valid Steady backup file.')
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file appears empty or malformed.')
  }

  const candidate = parsed as Partial<WellnessBackupV1>
  if (candidate.app !== 'steady-wellness' || candidate.schemaVersion !== 1) {
    throw new Error('Unrecognized backup format or unsupported schema version.')
  }

  if (!Array.isArray(candidate.activities) || !Array.isArray(candidate.moods)) {
    throw new Error('Backup file is missing activities or mood entries.')
  }

  for (const act of candidate.activities) {
    if (!act.id || !act.dateKey || !act.category || typeof act.timestamp !== 'number') {
      throw new Error('One or more activity entries in the backup are invalid.')
    }
  }

  for (const mood of candidate.moods) {
    if (
      !mood.id ||
      !mood.dateKey ||
      typeof mood.mood !== 'number' ||
      mood.mood < 1 ||
      mood.mood > 5
    ) {
      throw new Error('One or more mood check-ins in the backup are invalid.')
    }
  }

  const sleepNights: SleepNightLog[] = Array.isArray(candidate.sleepNights)
    ? candidate.sleepNights
    : []
  for (const night of sleepNights) {
    if (!night.id || !night.nightDateKey || !Array.isArray(night.events)) {
      throw new Error('One or more sleep logs in the backup are invalid.')
    }
  }

  return {
    schemaVersion: 1,
    exportedAt: candidate.exportedAt || new Date().toISOString(),
    app: 'steady-wellness',
    activities: candidate.activities,
    moods: candidate.moods,
    sleepNights,
    settings: {
      ...DEFAULT_USER_SETTINGS,
      ...candidate.settings,
      id: 'singleton',
    },
  }
}
