import type {
  ActivityCategory,
  BathTime,
  DaySetting,
  DinnerIntake,
  MoodEntry,
  MoodScore,
  NapLocation,
  ScreenBeforeBed,
  SleepEvent,
  WindDownStyle,
} from '../../types/wellness'

export type AnalyticsTimezone = 'local' | 'utc'

export interface AnalyticsOptions {
  timezone?: AnalyticsTimezone
  nowMs?: number
  seed?: number
}

export interface ReconstructedNap {
  startEventId: string
  endEventId: string
  startTs: number
  endTs: number
  durationMin: number
  carried: boolean
}

export interface ReconstructedWalk {
  startEventId: string
  endEventId?: string
  startTs: number
  endTs: number
  durationMin: number
}

export interface ReconstructedSleepSegment {
  startEventId: string
  endEventId: string
  startTs: number
  endTs: number
  startMinFromNoon?: number
  endMinFromNoon?: number
  durationMin: number
  carried: boolean
}

export type WakingPhenotype = 'early_cycle' | 'mid_night' | 'early_morning'

export interface ReconstructedWaking {
  wokeEventId: string
  wokeTs: number
  wokeMinFromNoon: number
  hoursAfterOnset?: number | null
  phenotype?: WakingPhenotype
  carriedEventId: string | null
  carriedTs: number | null
  asleepEventId: string | null
  asleepTs: number | null
  wasoMin: number
  waitBeforeCarryMin: number | null
  carryMin: number
  solo: boolean
  isSplitWaking: boolean // >= 45m
  endedByMorning: boolean
}

export type IncompleteNightReason = 'in_progress' | 'missing_morning_wake' | 'no_bedtime'

export type NightScoreTier = 'great' | 'good' | 'fair' | 'rough'

export interface NightScoreBreakdown {
  score: number
  tier: NightScoreTier
  nightSleepMin: number // Total Night Sleep (TNS), net of WASO
  wasoMin: number
  wakingCount: number
  carriedBed: boolean
  carriedNightCount: number
  sleepPenalty: number // P_sleep
  wakePenalty: number // P_wake
  carryPenalty: number // P_carry
  targetSleepMin: number
  walkedWakingCount: number
  soloWakingCount: number
  walkedWakeAwakeMin: number
  walkedWakePtsLost: number // alias of wakePenalty (legacy consumers)
  bedtimeWalkMin: number
  bedtimeWalkEstimated: boolean
  bedtimePreWalkWaitMin: number
  bedtimeWalkPtsLost: number // alias of carryPenalty (legacy consumers)
  sleepPtsLost: number
  totalPenaltyPts: number
}

export interface CanonicalSleepCycle {
  dateKey: string // Evening date D for Night D, and daytime date D for Day D
  morningWakeTs: number | null // Morning wake starting Day D
  morningWakeClockMin: number | null // Minutes from 00:00 on Day D
  naps: ReconstructedNap[]
  napCount: number
  totalNapMin: number
  napStartClockMin?: number | null // Minutes from 00:00 of first nap start
  lastNapEndTs: number | null
  lastNapEndClockMin: number | null
  ww1Min: number | null // morningWake(D) -> first nap_start(D)
  wwRatio?: number | null // ww2ToRoomMin / ww1Min
  wentToRoomTs: number | null
  wentToRoomMinFromNoon: number | null
  bedtimeCarriedTs: number | null
  bedtimeWalks: ReconstructedWalk[]
  firstAsleepTs: number | null
  firstAsleepMinFromNoon: number | null
  firstAsleepCarried: boolean | null
  ww2ToRoomMin: number | null // last nap_end(D) -> went_to_room(D)
  ww2ToSleepMin: number | null // last nap_end(D) -> first fell_asleep(D)
  onsetLatencyMin: number | null // went_to_room(D) -> first fell_asleep(D)
  bedtimeWaitBeforeCarryMin: number | null // went_to_room(D) -> first bedtime carried(D)
  bedtimeCarryMin: number // active carrying before bedtime sleep onset
  sleepSegments: ReconstructedSleepSegment[]
  wakings: ReconstructedWaking[]
  nightSleepMin: number | null // Completed overnight sleep only (null if incomplete)
  sleepEfficiencyPct?: number | null // nightSleepMin / (nightSleepMin + wasoMin) * 100
  longestStretchMin: number | null // Longest uninterrupted sleep segment in completed night
  firstStretchMin: number | null // First sleep stretch before first waking (or morning wake)
  wasoMin: number | null // Total wake after sleep onset (null if incomplete)
  wakingCount: number | null
  maxWakingMin: number | null
  isSplitNight: boolean | null // True if any single waking >= 45m
  overnightCarryMin: number | null
  overnightWaitBeforeCarryMin: number | null
  totalCarryMin: number | null // Bedtime carry + overnight carry (completed nights)
  totalParentEffortMin: number | null // Bedtime settling + overnight awake time (completed nights)
  totalDayAwakeMin: number | null // Total daytime awake minutes before went_to_room (or first_asleep)
  totalDayAwakeToSleepMin: number | null // Total daytime awake minutes from morningWake to firstAsleep minus naps
  total24hSleepMin: number | null // totalNapMin + nightSleepMin (when complete & nap logged)
  total24hOpportunityMin: number | null // totalNapMin + nightSleepMin + wasoMin
  preBed24hSleepMin?: number | null // prevNightSleepMin + totalNapMin (causally clean pre-bed sleep load)
  prior2DayAvg24hSleepMin?: number | null // average of prior 2 completed 24h sleep totals
  rolling2DaySleepDebtMin?: number | null // 2*median24h - (prev1_24h + prev2_24h)
  wakeShiftMin?: number | null // |morningWakeClockMin(D) - morningWakeClockMin(D-1)|
  bedtimeShiftMin?: number | null // |firstAsleepMinFromNoon(D) - firstAsleepMinFromNoon(D-1)|
  nextMorningWakeTs: number | null // Morning wake closing Night D (morning of D+1)
  nextMorningWakeClockMin: number | null // Minutes from 00:00 on D+1
  nextMorningWakeMinFromNoon?: number | null // Minutes from noon on D for schedule plotting
  isCompleteNight: boolean
  hasBedtimeOnset: boolean
  incompleteReason: IncompleteNightReason | null
  nightScore: number | null
  nightScoreTier: NightScoreTier | null
  nightScoreBreakdown: NightScoreBreakdown | null
  daySetting?: DaySetting
  activeDay?: boolean
  dinnerIntake?: DinnerIntake
  bathTime?: BathTime
  isSick?: boolean
  screenBeforeBed?: ScreenBeforeBed
  bedtimeSnack?: boolean
  napLocation?: NapLocation
  windDownStyle?: WindDownStyle
  dayStartMorningMood?: MoodScore // Logged on morning of D (from bucket D)
  bedtimeMood?: MoodScore // Logged on evening of D
  nextMorningMood?: MoodScore // Logged on morning of D+1 (outcome of Night D!)
  moodTags: string[]
  note?: string
  isWeekend: boolean
  events: (SleepEvent & { sourceBucket: string })[]
}

export type AdultTimeOfDay = 'late_night' | 'morning' | 'afternoon' | 'evening'

export interface NormalizedAdultDay {
  dateKey: string
  checkinCount: number
  moodMean: number | null
  moodMin: number | null
  moodMax: number | null
  energyMean: number | null
  energyMin: number | null
  energyMax: number | null
  morningMoodMean: number | null // 05:00-11:59
  morningEnergyMean: number | null // 05:00-11:59
  afternoonMoodMean: number | null // 12:00-16:59
  afternoonEnergyMean: number | null // 12:00-16:59
  eveningMoodMean: number | null // 17:00-23:59
  eveningEnergyMean: number | null // 17:00-23:59
  morningToEveningMoodDelta: number | null
  morningToEveningEnergyDelta: number | null
  uniqueTags: string[]
  hasLateNightCheckin: boolean
  hasStrength: boolean
  hasRun: boolean
  hasStretch: boolean
  hasMeditation: boolean
  hasMove: boolean
  hasRestore: boolean
  hasAnyActivity: boolean
  activityCount: number
  categories: ActivityCategory[]
  totalDurationSec: number
  earliestMoveTs: number | null
  isWeekend: boolean
}

export interface WithinDayMoodResidual {
  entry: MoodEntry
  dateKey: string
  timeOfDay: AdultTimeOfDay
  dayCheckinCount: number
  moodResidual: number // entry.mood - day.moodMean
  energyResidual: number // entry.energy - day.energyMean
}

export interface CrossStreamPair {
  nightDateKey: string // Night D
  nextDateKey: string // Day D+1
  childCycle: CanonicalSleepCycle
  adultDay: NormalizedAdultDay
}

export type ConfidenceLevel = 'early' | 'moderate' | 'high'
export type AnalyticsTier = 0 | 1 | 2
export type StatStream = 'child_sleep' | 'adult_mood' | 'cross_stream' | 'tier2'

export interface MathDetail {
  testName: string
  statisticLabel: string
  pValue: number | null
  pMethod: 'exact' | 'mc' | 'none'
  fdrQValue?: number | null
  ciLabel: string
  effectFormula: string
  caveat: string
}

export interface InsightCard {
  id: string
  stream: StatStream
  headline: string
  summary: string
  effectLabel: string
  effectDirection: 'positive' | 'negative' | 'neutral'
  sampleSize: number
  sampleLabel: string
  directionLag: string
  confidence: ConfidenceLevel
  math: MathDetail
  leverageScore: number
}

export interface ExperimentRecommendation {
  id: string
  title: string
  hypothesis: string
  protocol: string
  targetMetric: string
  expectedEffect: string
  durationLabel: string
  abortRule: string
  liveWindowLabel: string | null
  confidence: ConfidenceLevel
}

export interface NumericSummary {
  n: number
  median: number | null
  mean: number | null
  q25: number | null
  q75: number | null
  min: number | null
  max: number | null
  std: number | null
}

export interface BivariateStatResult {
  id: string
  stream: StatStream
  label: string
  xLabel: string
  yLabel: string
  directionLag: string
  n: number
  rho: number
  ciLow: number
  ciHigh: number
  pValue: number
  pMethod: 'exact' | 'mc'
  fdrQValue?: number
  theilSenSlope: number
  theilSenIntercept: number
  unitScale: number // e.g., 30 for "+per 30m"
  scaledEffect: number
  effectUnit: string
  confidence: ConfidenceLevel
}

export interface SleepPressurePoint {
  dateKey: string
  ww2ToRoomMin: number
  ww2ToSleepMin: number
  onsetLatencyMin: number
  waitBeforeCarryMin: number | null
  bedtimeCarryMin: number
  wasoMin: number | null
  isCompleteNight: boolean
  isSplitNight: boolean | null
}

export interface SleepPressureSummary {
  ww2ToSleepSummary: NumericSummary
  ww2ToRoomSummary: NumericSummary
  onsetLatencySummary: NumericSummary
  optimalRoomEntryMin: number | null // e.g. median(WW2_to_sleep) - 25
  optimalRoomEntryMax: number | null // e.g. median(WW2_to_sleep) - 10
  recommendedLeadMin: number // e.g. 15-20 min wind-down lead
  earlyVsLateRoomSplit: {
    thresholdMin: number
    earlyCount: number
    lateCount: number
    earlyMedianLatencyMin: number
    lateMedianLatencyMin: number
    earlyMeanLatencyMin: number
    lateMeanLatencyMin: number
    latencyDiffMin: number
    earlyMeanWaitMin: number | null
    lateMeanWaitMin: number | null
    pValue: number
    pMethod: 'exact' | 'mc'
    ciLow: number
    ciHigh: number
  } | null
  tonightTarget: {
    dateKey: string
    lastNapEndTs: number
    targetRoomStartTs: number
    targetRoomEndTs: number
    predictedSleepFloorTs: number
    alreadyAsleep: boolean
  } | null
  points: SleepPressurePoint[]
}

export interface CarryingBreakdown {
  bedtimeSampleCount: number
  bedtimeMedianLatencyMin: number | null
  bedtimeMedianWaitMin: number | null
  bedtimeMedianCarryMin: number | null
  bedtimeWaitSharePct: number | null
  overnightSampleCount: number
  overnightMedianWasoMin: number | null
  overnightMeanWasoMin: number | null
  overnightMedianCarryMin: number | null
  overnightMeanCarryMin: number | null
  overnightCarrySharePct: number | null
  splitNightCount: number
  splitNightRatePct: number | null
}

export interface SleepBudgetSummary {
  ww1Summary: NumericSummary
  napSummary: NumericSummary
  nightSleepSummary: NumericSummary
  firstStretchSummary: NumericSummary
  longestStretchSummary: NumericSummary
  totalDayAwakeSummary: NumericSummary
  totalCarrySummary: NumericSummary
  totalParentEffortSummary: NumericSummary
  total24hSleepSummary: NumericSummary
  total24hOpportunitySummary: NumericSummary
  wasoSummary: NumericSummary
  splitNightOpportunityThresholdMin: number | null
}

export interface SleepFactorComparison {
  id: string
  variableKey: string
  label: string
  category: 'timing' | 'nap' | 'routine' | 'method' | 'context'
  controllable: boolean
  outcomeId: 'latency' | 'waso' | 'carry' | 'night_sleep' | 'stretch'
  outcomeLabel: string
  outcomeUnit: string
  lowerIsBetter: boolean
  groupALabel: string // e.g., "After 5h 45m" or "Daycare"
  groupBLabel: string // e.g., "Before 5h 45m" or "Home"
  groupACount: number
  groupBCount: number
  groupAMean: number
  groupBMean: number
  groupAMedian: number
  groupBMedian: number
  diffMean: number // groupAMean - groupBMean
  ciLow: number
  ciHigh: number
  pValue: number
  pMethod: 'exact' | 'mc'
  fdrQValue?: number
  betterGroupLabel: string
  worseGroupLabel: string
  minutesSaved: number // positive = betterGroup saves this many min (or gains this many min sleep/stretch)
  actionHint: string
  isTimingConfounded?: boolean
  isCollinearConfounded?: boolean
}

export type SleepRecommendationPillar = 'bedtime' | 'wakings' | 'total_sleep' | 'routine'

export interface SleepRecommendation {
  id: string
  variableKey: string
  pillar?: SleepRecommendationPillar
  action: string // Short dad-friendly imperative (5-9 words)
  whyText?: string // Plain-English explanation grounded in her real data
  impactBadge: string // e.g. "-42m settling", "-38m night awake", "+55m stretch"
  proofLine: string // Single concise data comparison line
  outcomeLabel: string
  tone: 'positive' | 'negative' | 'neutral'
  tier: 'solid' | 'promising' // solid: p < 0.05, promising: p < 0.15
  controllable: boolean
  pValue: number
  pMethod: 'exact' | 'mc'
  fdrQValue?: number | null
  sampleSize: number
  sampleLabel: string
  minutesImpact: number
  math: MathDetail
}

export interface ChildSleepTrend {
  recentCount: number
  priorCount: number
  recentLabel: string
  priorLabel: string
  recentLatencyMin: number | null
  priorLatencyMin: number | null
  latencyDeltaMin: number | null
  recentWasoMin: number | null
  priorWasoMin: number | null
  wasoDeltaMin: number | null
  recentBedtimeCarryMin: number | null
  priorBedtimeCarryMin: number | null
  bedtimeCarryDeltaMin: number | null
  recent24hSleepMin: number | null
  prior24hSleepMin: number | null
  total24hDeltaMin: number | null
  recentNightSleepMin: number | null
  priorNightSleepMin: number | null
  nightSleepDeltaMin: number | null
  recentSplitCount: number
  priorSplitCount: number
  recentAvgWakings: number | null
}

export interface TonightSleepPlan {
  mode: 'live_post_nap' | 'live_no_nap_yet' | 'already_asleep' | 'general_guide'
  dateKey: string
  headline: string
  subline: string | null
  targetRoomStartTs: number | null
  targetRoomEndTs: number | null
  expectedAsleepTs: number | null
  expectedNightSleepMin: number | null
  expectedMorningWakeStartTs: number | null
  expectedMorningWakeEndTs: number | null
  todayNapMin: number | null
  todayMorningWakeTs: number | null
  projectedDayAwakeMin: number | null
  calmDayAwakeThresholdMin: number | null
  statusTone: 'good' | 'caution' | 'neutral'
  statusNote: string | null
  contextBadge: string | null
  napCapGuidance?: string | null
  recommendedNapCapMin?: number | null
  recommendedNapWakeByTs?: number | null
}

export interface NapNightBucket {
  id: string
  label: string
  count: number
  medianNapMin: number
  medianNightSleepMin: number
  median24hSleepMin: number
  medianWasoMin: number
}

export interface SettingComparisonSide {
  count: number
  medianNapMin: number | null
  medianNightSleepMin: number | null
  median24hSleepMin: number | null
  medianWasoMin: number | null
  medianAsleepMinFromNoon: number | null
}

export interface SettingComparisonSummary {
  daycare: SettingComparisonSide
  home: SettingComparisonSide
  napExplainsNightGap: boolean
  takeaway: string
}

export interface TrackedFactorStatus {
  id: string
  label: string
  status: 'strong' | 'promising' | 'confounded' | 'steady' | 'needs_data'
  badge: string
  detail: string
}

export interface WakingClockDot {
  dateKey: string
  wokeMinFromNoon: number // e.g. 720 = 00:00, 840 = 02:00
  clockLabel: string // "02:15"
  wasoMin: number
  carryMin: number
  solo: boolean
  isSplit: boolean
}

export interface WakingClockBucket {
  hourLabel: string // "20:00" .. "06:00"
  hourFromNoon: number // 8 (=20:00) .. 18 (=06:00)
  count: number
  splitCount: number
  totalWasoMin: number
  avgWasoMin: number
}

export interface WakingClockSummary {
  totalWakings: number
  nightsWithWakings: number
  completeNights: number
  zeroWakingNights: number
  peakWindowLabel: string | null // e.g. "01:00–04:00"
  peakWindowSharePct: number | null
  buckets: WakingClockBucket[]
  dots: WakingClockDot[]
}

export interface NightlyEffortPoint {
  dateKey: string
  bedtimeWaitMin: number
  bedtimeCarryMin: number
  bedtimeOtherMin: number
  overnightAwakeMin: number
  overnightCarryMin: number
  totalEffortMin: number
  totalNapMin: number
  totalDayAwakeMin: number | null
  totalDayAwakeToSleepMin: number | null
  nightSleepMin: number | null
  firstStretchMin: number | null
  longestStretchMin: number | null
  ww2ToRoomMin: number | null
  firstAsleepMinFromNoon: number | null
  isCompleteNight: boolean
  isSplitNight: boolean | null
  isSick?: boolean
  daySetting?: DaySetting
}

export interface TagFixedEffectResult {
  tagId: string
  tagLabel: string
  contrastDays: number
  taggedCheckins: number
  totalDaysPresent: number
  moodFeBeta: number | null
  moodFeCiLow: number | null
  moodFeCiHigh: number | null
  moodFePValue: number | null
  moodFePMethod: 'exact' | 'mc' | 'none'
  energyFeBeta: number | null
  energyFeCiLow: number | null
  energyFeCiHigh: number | null
  energyFePValue: number | null
  energyFePMethod: 'exact' | 'mc' | 'none'
  dissociationDelta: number | null // moodFeBeta - energyFeBeta
  dayLevelMoodDelta: number | null
  dayLevelEnergyDelta: number | null
  dayLevelWithCount: number
  dayLevelWithoutCount: number
  fdrQValue?: number
  confidence: ConfidenceLevel
}

export interface AdultHabitEffectResult {
  id: string
  label: string
  directionLag: string
  withDays: number
  withoutDays: number
  withMoodMean: number
  withoutMoodMean: number
  moodDelta: number
  moodCiLow: number
  moodCiHigh: number
  moodPValue: number
  moodPMethod: 'exact' | 'mc'
  withEnergyMean: number
  withoutEnergyMean: number
  energyDelta: number
  energyCiLow: number
  energyCiHigh: number
  energyPValue: number
  energyPMethod: 'exact' | 'mc'
  fdrQValue?: number
  confidence: ConfidenceLevel
}

export interface AdultTimeOfDaySummary {
  bucket: AdultTimeOfDay
  label: string
  windowLabel: string
  checkinCount: number
  dayCount: number
  moodMean: number | null
  energyMean: number | null
}

export interface AdultBaselineSummary {
  trackedDays: number
  totalCheckins: number
  multiCheckinDays: number
  minCheckinsPerDay: number
  maxCheckinsPerDay: number
  dayWeightedMoodMean: number | null
  dayWeightedEnergyMean: number | null
  rawCheckinMoodMean: number | null
  rawCheckinEnergyMean: number | null
  morningToEveningMoodDelta: number | null
  morningToEveningEnergyDelta: number | null
  timeOfDay: AdultTimeOfDaySummary[]
  explicitExerciseShift: {
    pairedDays: number
    beforeMood: number
    afterMood: number
    moodLift: number
    beforeEnergy: number
    afterEnergy: number
    energyLift: number
    confoundedByTimeOfDay: boolean
  } | null
}

export interface CrossStreamGroupComparison {
  thresholdWasoMin: number
  highWasoCount: number
  lowWasoCount: number
  metrics: {
    id: string
    label: string
    highMean: number | null
    lowMean: number | null
    diff: number | null
    pValue: number | null
    pMethod: 'exact' | 'mc' | 'none'
    ciLow: number | null
    ciHigh: number | null
  }[]
}

export interface Tier2PredictorBeta {
  featureId: string
  label: string
  standardizedBeta: number // SD change in Y per 1 SD change in X
  rawBeta: number // unit change in Y per 1 unit change in X
  ciLow: number // 95% bootstrap CI on rawBeta
  ciHigh: number
  bootstrapSignConsistencyPct: number // % of bootstrap fits sharing same sign
}

export interface Tier2ModelSummary {
  id:
    | 'child_latency'
    | 'child_waso'
    | 'child_carry'
    | 'child_night_score'
    | 'adult_energy'
    | 'adult_mood'
  title: string
  outcomeLabel: string
  outcomeUnit: string
  unlocked: boolean
  sampleN: number
  requiredN: number
  selectedLambda: number | null
  cvRSquaredPct: number | null
  cvRmse: number | null
  baselineRmse: number | null
  predictors: Tier2PredictorBeta[]
  summary: string
}

export interface SweetSpotBin {
  label: string
  minX: number
  maxX: number
  n: number
  medianY: number
  meanY: number
}

export interface NonlinearSweetSpotResult {
  id: string
  title: string
  xLabel: string
  yLabel: string
  yUnit: string
  n: number
  bins: SweetSpotBin[]
  optimalBinLabel: string | null
  quadraticPValue: number | null
  hasSignificantCurvature: boolean
  summary: string
}

export interface Tier2Report {
  unlocked: boolean // true when completeCycles >= TIER2_REQUIRED_CYCLES (6)
  adultUnlocked: boolean // true when adultTrackedDays >= TIER2_REQUIRED_CYCLES (6)
  completeCycles: number
  adultTrackedDays: number
  requiredCycles: number
  remainingCycles: number
  models: Tier2ModelSummary[]
  sweetSpots: NonlinearSweetSpotResult[]
  fdrTestedCount: number
  fdrSignificantCount: number
}

export interface ExecutiveSummary {
  tier: AnalyticsTier
  headline: string
  takeaways: InsightCard[]
  nextExperiment: ExperimentRecommendation | null
}

export interface NightScorePoint {
  dateKey: string
  score: number
  tier: NightScoreTier
  breakdown: NightScoreBreakdown
  totalNapMin: number
  totalDayAwakeMin: number | null
  ww2ToRoomMin: number | null
  morningWakeClockMin: number | null
  daySetting?: DaySetting
  isSick?: boolean
}

export interface NightScoreMaximizer {
  id: string
  variableKey: string
  label: string
  action: string
  whyText: string
  scoreLiftPts: number
  winningLabel: string
  losingLabel: string
  winningAvgScore: number
  losingAvgScore: number
  wakingsSaved: number
  bedtimeWalkSavedMin: number
  controllable: boolean
  tier: 'solid' | 'promising' | 'directional'
  pValue: number
  pMethod: 'exact' | 'mc' | 'none'
  sampleSize: number
  sampleLabel: string
  math: MathDetail
}

export interface NightScoreBlueprintRow {
  id: string
  label: string
  bestValue: string
  roughValue: string
  deltaHint: string | null
}

export interface NightScoreBlueprint {
  bestAvgScore: number
  roughAvgScore: number
  bestCount: number
  roughCount: number
  rows: NightScoreBlueprintRow[]
}

export interface NightScoreSimulatorFactor {
  id: string
  variableKey: string
  label: string
  optimalLabel: string
  offTargetLabel: string
  scoreLiftPts: number
  optimalShare: number
  wakingsDelta: number
  bedtimeWalkDeltaMin: number
  todayObservedState: boolean | null
  todayNote: string | null
}

export interface NightScoreAnalysis {
  scoredNights: number
  latestNight: NightScorePoint | null
  avgScore: number | null
  medianScore: number | null
  recent7dAvg: number | null
  priorAvg: number | null
  trendDelta: number | null
  bestScore: number | null
  greatNightCount: number
  straightThroughCount: number
  avgBedtimePtsLost: number | null
  avgWakingPtsLost: number | null
  wakingLeakSharePct: number | null
  bedtimeLeakSharePct: number | null
  biggestPointLeak: 'wakings' | 'bedtime' | 'balanced' | null
  series: NightScorePoint[]
  maximizers: NightScoreMaximizer[]
  blueprint: NightScoreBlueprint | null
  simulatorFactors: NightScoreSimulatorFactor[]
  baselineScore: number | null
  baselineWalkedWakes: number | null
  baselineBedtimeWalkMin: number | null
}

export interface ScheduleStabilityAnchor {
  id: 'morning_wake' | 'nap_start' | 'bedtime_asleep'
  label: string
  medianLabel: string
  spreadMin: number
  status: 'steady' | 'moderate' | 'shifting'
  sampleCount: number
}

export interface SleepExperimentCard {
  title: string
  focusArea: 'wakings' | 'bedtime' | 'schedule'
  protocol: string
  expectedLiftLabel: string
  successMetric: string
}

export interface SleepCoachingSummary {
  anchors: ScheduleStabilityAnchor[]
  anchorTakeaway: string | null
  recentBedtimeWalkMin: number | null
  priorBedtimeWalkMin: number | null
  bedtimeWalkDeltaMin: number | null
  recentWalkedWakesPerNight: number | null
  priorWalkedWakesPerNight: number | null
  soloWakingsTotal: number
  soloBedtimesTotal: number
  weaningTakeaway: string | null
  experiment: SleepExperimentCard | null
}

export interface WakingPhenotypeBucket {
  id: WakingPhenotype
  label: string
  windowLabel: string
  count: number
  totalWasoMin: number
  sharePct: number
  medianWasoMin: number | null
  medianCarryMin: number | null
  causeHint: string
}

export interface WakingPhenotypeSummary {
  totalWakings: number
  buckets: WakingPhenotypeBucket[]
  dominantPhenotype: WakingPhenotype | null
  prescriptionTitle: string | null
  prescriptionBody: string | null
}

export interface SleepAssociationAudit {
  napSoloPct: number | null
  napTotal: number
  napSoloCount: number
  bedtimeSoloPct: number | null
  bedtimeTotal: number
  bedtimeSoloCount: number
  overnightSoloPct: number | null
  overnightTotal: number
  overnightSoloCount: number
  bedtimeMedianWaitMin: number | null
  bedtimeMedianCarryMin: number | null
  overnightMedianWaitMin: number | null
  recentOvernightWaitMin: number | null
  priorOvernightWaitMin: number | null
  hasSkillParadox: boolean
  takeaway: string | null
}

export interface SleepDebtSummary {
  personal24hBudgetMin: number | null
  latest2DayDebtMin: number | null
  latestPreBed24hLoadMin: number | null
  debtToBedCarryRho: number | null
  debtToWasoRho: number | null
  statusLabel: string
  takeaway: string | null
}

export interface CircadianDayTypeStats {
  count: number
  avgScore: number | null
  medianWasoMin: number | null
  medianNapMin: number | null
  medianWakeClockMin: number | null
  medianDayAwakeMin: number | null
}

export interface CircadianSplitSummary {
  weekday: CircadianDayTypeStats
  weekend: CircadianDayTypeStats
  scoreGapPts: number | null
  wasoGapMin: number | null
  wakeRegularitySdMin: number | null
  bedtimeRegularitySdMin: number | null
  takeaway: string | null
}

export interface ParentDayToChildNightSummary {
  pairedDays: number
  moodToWasoRho: number | null
  moodToScoreRho: number | null
  energyToWasoRho: number | null
  energyToScoreRho: number | null
  activeDayCount: number
  restDayCount: number
  activeDayAvgScore: number | null
  restDayAvgScore: number | null
  activeDayAvgWaso: number | null
  restDayAvgWaso: number | null
  takeaway: string | null
}

export type AdaptiveOutcomeId = 'night_score' | 'wakings' | 'night_sleep' | 'settling'
export type AdaptiveTimeWindow = 'recent' | 'all'
export type IndicatorDrift = 'rising' | 'fading' | 'steady' | 'new'

export interface AdaptiveScatterPoint {
  dateKey: string
  x: number
  y: number
  xLabel: string
  yLabel: string
  isRecent: boolean
  isSick: boolean
}

export interface AdaptiveGroupBar {
  label: string
  count: number
  avgOutcome: number
  medianOutcome: number
  isWinner: boolean
}

export type AdaptiveIndicatorChart =
  | {
      kind: 'scatter'
      xUnit: 'clock' | 'duration' | 'scale'
      yUnit: 'pts' | 'min' | 'wakes'
      cutValue: number
      cutLabel: string
      optimalMin: number | null
      optimalMax: number | null
      points: AdaptiveScatterPoint[]
    }
  | {
      kind: 'groups'
      yUnit: 'pts' | 'min' | 'wakes'
      groups: AdaptiveGroupBar[]
    }

export interface AdaptiveIndicator {
  id: string
  variableKey: string
  label: string
  actionHeadline: string
  category: 'timing' | 'nap' | 'routine' | 'context'
  controllable: boolean
  impactBadge: string
  winningLabel: string
  losingLabel: string
  winningAvg: number
  losingAvg: number
  effectSize: number
  rho: number
  recentRho: number | null
  earlierRho: number | null
  pValue: number
  sampleSize: number
  sampleLabel: string
  drift: IndicatorDrift
  driftNote: string | null
  strengthPct: number
  adaptiveRankScore: number
  whyText: string
  healthyOnlyNote: string | null
  chart: AdaptiveIndicatorChart
}

export interface AdaptiveChecklistItem {
  id: string
  label: string
  status: 'on_track' | 'watch' | 'pending'
  currentLabel: string
  targetLabel: string
  impactBadge: string
}

export interface ScoreLeakBreakdown {
  avgSleepPtsLost: number
  avgWakePtsLost: number
  avgCarryPtsLost: number
  dominantLeak: 'sleep' | 'wakings' | 'carrying' | 'balanced'
  recent7dAvg: number | null
  healthy7dAvg: number | null
  recentSickCount: number
  allTimeAvg: number | null
  trendDelta: number | null
}

export interface AdaptiveSleepSummary {
  recentWindowSize: number
  totalScoredNights: number
  scoreLeak: ScoreLeakBreakdown
  todayChecklist: AdaptiveChecklistItem[]
  driftHeadline: string | null
  byOutcome: Record<AdaptiveOutcomeId, { recent: AdaptiveIndicator[]; all: AdaptiveIndicator[] }>
}

export interface ChildSleepAnalysis {
  completeNights: number
  totalCycles: number
  inProgressNightDateKey: string | null
  sleepPressure: SleepPressureSummary
  carryingBreakdown: CarryingBreakdown
  sleepBudget: SleepBudgetSummary
  wakingClock: WakingClockSummary
  wakingPhenotypes?: WakingPhenotypeSummary
  associationAudit?: SleepAssociationAudit
  sleepDebt?: SleepDebtSummary
  circadianSplit?: CircadianSplitSummary
  effortSeries: NightlyEffortPoint[]
  bivariateTests: BivariateStatResult[]
  factorComparisons: SleepFactorComparison[]
  recommendations: SleepRecommendation[]
  insights: InsightCard[]
  recentTrend: ChildSleepTrend | null
  tonightPlan: TonightSleepPlan | null
  napNightBuckets: NapNightBucket[]
  settingComparison: SettingComparisonSummary | null
  trackedFactors: TrackedFactorStatus[]
  wakingDriverThresholdMin: number | null
  avgWakingsPerNight: number | null
  nightScore: NightScoreAnalysis
  coaching: SleepCoachingSummary
  adaptive?: AdaptiveSleepSummary
}

export interface AdultMoodAnalysis {
  baselines: AdultBaselineSummary
  days: NormalizedAdultDay[]
  residuals: WithinDayMoodResidual[]
  tagFixedEffects: TagFixedEffectResult[]
  habitEffects: AdultHabitEffectResult[]
  insights: InsightCard[]
}

export interface CrossStreamAnalysis {
  pairedNights: number
  pairs: CrossStreamPair[]
  bivariateTests: BivariateStatResult[]
  highVsLowWaso: CrossStreamGroupComparison | null
  parentDayToChildNight?: ParentDayToChildNightSummary | null
  insights: InsightCard[]
}

export interface RigorousAnalyticsReport {
  tier: AnalyticsTier
  completeSleepCycles: number
  totalSleepCycles: number
  adultMoodDays: number
  adultCheckins: number
  crossStreamPairsCount: number
  cycles: CanonicalSleepCycle[]
  executive: ExecutiveSummary
  childSleep: ChildSleepAnalysis
  adultMood: AdultMoodAnalysis
  crossImpact: CrossStreamAnalysis
  tier2: Tier2Report
  allInsights: InsightCard[]
}
