export type ActivityCategory = 'strength' | 'run' | 'stretch' | 'meditation'

export type RunFeel = 'easy' | 'steady' | 'brisk' | 'restorative'

export type ExerciseUnit = 'reps' | 'seconds'

export interface ExercisePreset {
  id: string
  name: string
  category: ActivityCategory
  unit: ExerciseUnit
  defaultAmount: number // reps or seconds
  step: number // e.g. 5 reps or 15 seconds
  isCustom?: boolean
}

export interface ActivityEntry {
  id: string
  dateKey: string // YYYY-MM-DD in local time
  timestamp: number // epoch ms
  category: ActivityCategory
  subtype: string // preset id
  label: string // human-readable display name
  reps?: number
  sets?: number
  durationSec?: number
  feel?: RunFeel
  note?: string
}

export type MoodScore = 1 | 2 | 3 | 4 | 5

export interface MoodEntry {
  id: string
  dateKey: string // YYYY-MM-DD in local time
  timestamp: number
  mood: MoodScore
  energy: MoodScore
  tags: string[]
  linkedActivityId?: string
  note?: string
}

export type ThemePreference = 'system' | 'light' | 'dark'

export interface UserSettings {
  id: 'singleton'
  userName: string
  theme: ThemePreference
  customPresets: ExercisePreset[]
  manualFreezeDates: string[] // optional manual rest-day shields
  demoSeeded?: boolean
}

export interface WellnessBackupV1 {
  schemaVersion: 1
  exportedAt: string
  app: 'steady-wellness'
  activities: ActivityEntry[]
  moods: MoodEntry[]
  settings: UserSettings
}

export interface StreakSummary {
  currentStreak: number
  longestStreak: number
  activeToday: boolean
  freezesAvailable: number // 0..2
  freezesUsedTotal: number
  frozenDateKeys: string[] // dates covered by an automatic streak freeze
  activeDateKeys: string[] // dates with >= 1 Move or Restore activity
  daysUntilNextFreeze: number // 1..7
}

export interface DailyRingsStatus {
  dateKey: string
  moveCount: number
  restoreCount: number
  reflectCount: number
  moveDone: boolean
  restoreDone: boolean
  reflectDone: boolean
  ringsClosed: number // 0..3
}

export interface LevelSummary {
  totalXp: number
  level: number
  title: string
  currentLevelXp: number
  nextLevelXp: number
  progressPct: number
}

export interface MilestoneBadge {
  id: string
  title: string
  description: string
  unlocked: boolean
  progressLabel: string
  category: 'streak' | 'strength' | 'run' | 'mindful' | 'harmony'
}

export interface PersonalBestItem {
  id: string
  label: string
  valueLabel: string
  subLabel: string
  category: ActivityCategory
}

export interface CorrelationFactorResult {
  id: string
  label: string
  pillar: 'move' | 'restore' | 'combo' | 'tag' | 'carryover'
  withFactorMood: number
  withoutFactorMood: number
  moodDelta: number
  withFactorEnergy: number
  withoutFactorEnergy: number
  energyDelta: number
  daysWithFactor: number
  daysWithoutFactor: number
  summaryText: string
}

export interface CorrelationReport {
  totalTrackedMoodDays: number
  isReady: boolean // >= 5 days with mood check-ins
  overallAvgMood: number
  overallAvgEnergy: number
  factors: CorrelationFactorResult[]
}
