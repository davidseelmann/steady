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

export type MoodExerciseContext =
  | 'before_exercise'
  | 'after_exercise'
  | 'no_exercise'
  | 'general'

export interface MoodEntry {
  id: string
  dateKey: string // YYYY-MM-DD in local time
  timestamp: number
  mood: MoodScore
  energy: MoodScore
  tags: string[]
  exerciseContext?: MoodExerciseContext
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
  sleepNights?: SleepNightLog[]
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

export type TimeOfDayBucket = 'morning' | 'afternoon' | 'evening'

export interface MoodContextBucket {
  id: 'before_exercise' | 'after_exercise' | 'no_exercise'
  label: string
  avgMood: number
  avgEnergy: number
  count: number
}

export interface PairedExerciseShift {
  pairedDays: number
  beforeAvgMood: number
  afterAvgMood: number
  moodLift: number
  beforeAvgEnergy: number
  afterAvgEnergy: number
  energyLift: number
  improvedMoodDays: number
}

export interface TimeOfDayMoodBucket {
  bucket: TimeOfDayBucket
  label: string
  windowLabel: string
  avgMood: number | null
  avgEnergy: number | null
  count: number
}

export interface IntradayMoodReport {
  totalCheckins: number
  multiCheckinDays: number
  contextBuckets: MoodContextBucket[]
  pairedShift: PairedExerciseShift | null
  timeOfDayBuckets: TimeOfDayMoodBucket[]
}

export interface CorrelationReport {
  totalTrackedMoodDays: number
  isReady: boolean // >= 5 days with mood check-ins
  overallAvgMood: number
  overallAvgEnergy: number
  factors: CorrelationFactorResult[]
  intraday: IntradayMoodReport
}

/* ==========================================================================
   Daughter Sleep Tracking (Modular Night Events & Pattern Analytics)
   ========================================================================== */

export type SleepEventType =
  | 'nap_start'
  | 'nap_end'
  | 'went_to_room'
  | 'carried'
  | 'carried_end'
  | 'fell_asleep'
  | 'woke_up'
  | 'morning_wake'

export type WakingReason = 'habit' | 'hungry' | 'discomfort' | 'nightmare' | 'noise'

export interface SleepEvent {
  id: string
  type: SleepEventType
  timestamp: number // epoch ms
  carried?: boolean // for fell_asleep / nap_start: true = walked/carried, false = by herself (solo)
  wakingReason?: WakingReason // optional reason tag on woke_up events
  putDownAwake?: boolean // optional flag on carried_end when put down drowsy-but-awake
  note?: string
}

export type DinnerIntake = 'little' | 'normal' | 'well'

export type BathTime = 'morning' | 'afternoon' | 'none'

export type DaySetting = 'daycare' | 'home'

export type ScreenBeforeBed = 'none' | 'early' | 'late'

export type NapLocation = 'crib' | 'daycare' | 'car_stroller' | 'contact'

export type WindDownStyle = 'calm_books' | 'massage' | 'active_play' | 'rushed'

export interface SleepNightLog {
  id: string // equals nightDateKey for 1-to-1 per-night lookup
  nightDateKey: string // YYYY-MM-DD of the day/evening this 24h cycle belongs to
  events: SleepEvent[]
  bedtimeMood?: MoodScore // 1..5
  morningMood?: MoodScore // 1..5
  isSick?: boolean // binary: true = sick, false = not sick
  daySetting?: DaySetting // 'daycare' | 'home'
  dinnerIntake?: DinnerIntake // 'little' | 'normal' | 'well'
  bathTime?: BathTime // 'morning' | 'afternoon' | 'none'
  bathBeforeBed?: boolean // legacy fallback if saved prior to BathTime
  activeDay?: boolean // binary: true = active/outdoors, false = quiet/indoor
  screenBeforeBed?: ScreenBeforeBed // 'none' | 'early' (>1h before) | 'late' (<1h before)
  bedtimeSnack?: boolean // bedtime milk or protein/complex-carb snack
  napLocation?: NapLocation // 'crib' | 'daycare' | 'car_stroller' | 'contact'
  windDownStyle?: WindDownStyle // 'calm_books' | 'massage' | 'active_play' | 'rushed'
  moodTags: string[]
  note?: string
  updatedAt: number
}

export interface SleepSegment {
  startEventId?: string
  endEventId?: string
  startTs: number
  endTs: number
  startMinFromNoon: number
  endMinFromNoon: number
  durationMin: number
  carried: boolean
  isNap?: boolean
}

export interface WalkingSegment {
  startEventId: string
  endEventId?: string
  startTs: number
  endTs: number
  durationMin: number
  isLive?: boolean
}

export interface WakeWindowSegment {
  index: number // 1-based wake window of the day
  label: string // e.g., "WW 1", "Pre-bed WW"
  isPreBed: boolean
  startTs: number
  endTs: number
  durationMin: number
}

export interface SleepNightScoreBreakdown {
  sleepPts: number // max 25
  awakePts: number // max 25
  walkingPts: number // max 28
  wakingPts: number // max 12
  settlingPts: number // max 10
}

export type SleepNightScoreTier = 'great' | 'good' | 'fair' | 'rough'

export interface SleepNightMetrics {
  nightDateKey: string
  wentToRoomMin: number | null // minutes since nightDateKey 12:00
  firstAsleepMin: number | null
  finalWakeMin: number | null
  prevMorningWakeMin: number | null // minutes since midnight (0..1440) of morning wake starting this day
  onsetLatencyMin: number | null // firstAsleep - wentToRoom
  totalSleepMin: number // sum of completed night sleep segments
  longestStretchMin: number
  nightWakings: number // count of 'woke_up' events
  briefSoloWakings: number // wakings <= 10m with no walking needed
  totalAwakeNightMin: number // sum of night awake gaps
  carriedEventsCount: number // count of 'carried' events + walked fell_asleep events
  totalWalkingMin: number // sum of completed walking stretches
  bedtimeWalkingMin: number // walking before initial sleep onset
  overnightWalkingMin: number // walking during middle-of-the-night wakings
  walkingSegments: WalkingSegment[]
  anyCarried: boolean
  carriedFirstSleep: boolean | null // whether initial night sleep onset involved walking/carrying
  sleepSegments: SleepSegment[]
  napSegments: SleepSegment[]
  totalNapMin: number
  napCount: number
  lastNapEndMin: number | null // minutes since nightDateKey 12:00 (e.g., 15:30 -> 210)
  wakeWindows: WakeWindowSegment[]
  preBedWakeWindowMin: number | null // time awake between last nap (or morning wake) and bedtime sleep
  avgWakeWindowMin: number | null
  prevMorningWakeTs: number | null
  wakingTimesMin: number[] // minutes from noon for each night waking
  bedtimeMood?: MoodScore
  morningMood?: MoodScore
  isSick?: boolean
  daySetting?: DaySetting
  dinnerIntake?: DinnerIntake
  bathTime?: BathTime
  activeDay?: boolean
  moodTags: string[]
  hasSleepData: boolean
  nightScore: number | null // 0..100 composite night quality score
  nightScoreTier: SleepNightScoreTier | null
  nightScoreBreakdown: SleepNightScoreBreakdown | null
}

export interface SleepPatternInsight {
  id: string
  title: string
  summary: string
  metricLabel: string
  tone: 'positive' | 'neutral' | 'attention'
}

export interface WakeWindowBucket {
  id: string
  label: string // e.g. "< 3.5h", "3.5–4.2h", "> 4.2h"
  minMinutes: number
  maxMinutes: number
  nightCount: number
  medianOnsetMin: number | null
  medianWakings: number | null
  medianNightSleepMin: number | null
  avgMorningMood: number | null
  isSweetSpot: boolean
}

export interface DinnerIntakeBucket {
  level: DinnerIntake
  label: string
  nightCount: number
  medianNightSleepMin: number | null
  medianWakings: number | null
  medianLongestStretchMin: number | null
}

export interface SleepVariableImpact {
  id: string
  variableLabel: string // e.g., "Pre-Bed Wake Window", "Dinner Intake", "Health (Sick vs. Healthy)"
  category: 'wake_window' | 'naps' | 'routine' | 'method' | 'mood' | 'state' | 'context'
  headline: string // concise finding
  summary: string // actionable explanation
  impactBadge: string // e.g., "-11m onset" or "+38m sleep"
  secondaryBadge?: string // e.g., "-0.8 wakings"
  sampleLabel: string // e.g., "6 vs 6 nights"
  effectScore: number // magnitude for sorting strongest drivers first
  tone: 'positive' | 'neutral' | 'attention'
}

export interface SleepFactorEffect {
  id: string
  label: string
  category: 'schedule' | 'routine' | 'method' | 'context'
  controllable: boolean
  scoreDelta: number // adjusted Night Score points impact (always >= 0 for controllable optimal vs off-target)
  sleepDeltaMin: number // associated change in night sleep minutes
  wakingDelta: number // associated change in night wakings
  walkingDeltaMin: number // associated change in total walking minutes (negative = less walking!)
  direction: 'positive' | 'negative' | 'neutral'
  optimalLabel: string // short label for the winning side (used by What-If Simulator)
  offTargetLabel: string // short label for the weaker side (used by What-If Simulator)
  actionHint: string // concise prescriptive instruction
  detail: string // supporting data comparison
  sampleCount: number
}

export interface BestNightBlueprintItem {
  id: string
  label: string
  bestTarget: string
  roughTypical: string
  scoreLift: number | null
}

export interface SleepActionRecommendation {
  id: string
  priority: 'high' | 'medium' | 'tip'
  category: 'bedtime' | 'wake_window' | 'naps' | 'morning_wake' | 'routine' | 'method'
  title: string
  targetValue: string
  rationale: string
  expectedScoreLift: number | null
  status: 'todo' | 'done' | 'live'
}

export interface SleepFactorModelSummary {
  ready: boolean
  sampleNights: number
  avgScore: number | null
  recent7dAvgScore: number | null
  bestNightScore: number | null
  varianceExplainedPct: number | null
  confidence: 'early' | 'moderate' | 'strong'
  baselineScore: number
  baselineSleepMin: number
  baselineWakings: number
  factors: SleepFactorEffect[]
  blueprint: BestNightBlueprintItem[]
  optimalBedtimeMin: number | null // minutes since noon
  optimalWakeTimeMin: number | null // minutes since midnight (0..1440)
  optimalNapTotalMin: number | null
  optimalLastNapEndMin: number | null // minutes since noon
  optimalPreBedWwMin: number | null
}

export interface SleepAnalyticsReport {
  nightsTracked: number
  nightsWithSleep: number
  medianTotalSleepMin: number | null
  medianTotalNapMin: number | null
  medianPreBedWakeWindowMin: number | null
  medianBedtimeMin: number | null
  medianFellAsleepMin: number | null
  medianOnsetLatencyMin: number | null
  medianWakeTimeMin: number | null
  medianNightWakings: number | null
  medianLongestStretchMin: number | null
  medianWakingHourMin: number | null
  carriedPct: number | null
  avgBedtimeMood: number | null
  avgMorningMood: number | null
  optimalPreBedWindow: {
    label: string
    minMinutes: number
    maxMinutes: number
    medianOnsetMin: number | null
    medianWakings: number | null
    medianNightSleepMin: number | null
  } | null
  wakeWindowBuckets: WakeWindowBucket[]
  dinnerBreakdown: DinnerIntakeBucket[]
  variableImpacts: SleepVariableImpact[]
  factorModel: SleepFactorModelSummary
  nightMetrics: SleepNightMetrics[]
  patterns: SleepPatternInsight[]
}
