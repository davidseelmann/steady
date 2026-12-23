import type {
  ActivityEntry,
  BathTime,
  DaySetting,
  DinnerIntake,
  ExercisePreset,
  MoodEntry,
  MoodExerciseContext,
  MoodScore,
  NapLocation,
  RunFeel,
  ScreenBeforeBed,
  SleepEvent,
  SleepEventType,
  SleepNightLog,
  WakingReason,
  WindDownStyle,
} from '../types/wellness'
import { addDays, parseLocalDateKey, toLocalDateKey } from '../domain/dateUtils'
import { timeInputToEventTimestamp, timeInputToNightTimestamp } from '../domain/sleepAnalytics'

export const DEFAULT_STRENGTH_PRESETS: ExercisePreset[] = [
  { id: 'pushups', name: 'Pushups', category: 'strength', unit: 'reps', defaultAmount: 15, step: 5 },
  { id: 'squats', name: 'Bodyweight Squats', category: 'strength', unit: 'reps', defaultAmount: 25, step: 5 },
  { id: 'plank', name: 'Plank Hold', category: 'strength', unit: 'seconds', defaultAmount: 60, step: 15 },
  { id: 'lunges', name: 'Reverse Lunges', category: 'strength', unit: 'reps', defaultAmount: 20, step: 4 },
  { id: 'glute_bridges', name: 'Glute Bridges', category: 'strength', unit: 'reps', defaultAmount: 20, step: 5 },
  { id: 'wall_sit', name: 'Wall Sit', category: 'strength', unit: 'seconds', defaultAmount: 45, step: 15 },
  { id: 'dead_bugs', name: 'Dead Bugs', category: 'strength', unit: 'reps', defaultAmount: 16, step: 4 },
]

export const DEFAULT_STRETCH_PRESETS: ExercisePreset[] = [
  { id: 'morning_mobility', name: 'Morning Loosen Up', category: 'stretch', unit: 'seconds', defaultAmount: 300, step: 60 },
  { id: 'hips_hamstrings', name: 'Hips & Hamstrings', category: 'stretch', unit: 'seconds', defaultAmount: 600, step: 60 },
  { id: 'post_run_stretch', name: 'Post-Run Unwind', category: 'stretch', unit: 'seconds', defaultAmount: 420, step: 60 },
  { id: 'neck_shoulders', name: 'Neck & Spine Reset', category: 'stretch', unit: 'seconds', defaultAmount: 300, step: 60 },
]

export const DEFAULT_MEDITATION_PRESETS: ExercisePreset[] = [
  { id: 'quiet_sit', name: 'Quiet Sit', category: 'meditation', unit: 'seconds', defaultAmount: 600, step: 60 },
  { id: 'box_breathing', name: 'Box Breathing', category: 'meditation', unit: 'seconds', defaultAmount: 300, step: 60 },
  { id: 'evening_winddown', name: 'Evening Wind-Down', category: 'meditation', unit: 'seconds', defaultAmount: 600, step: 60 },
]

export const MOOD_CONTEXT_TAGS: { id: string; label: string }[] = [
  { id: 'slept_well', label: 'Slept well' },
  { id: 'poor_sleep', label: 'Short sleep' },
  { id: 'outdoors', label: 'Fresh air' },
  { id: 'busy_work', label: 'Busy day' },
  { id: 'calm_morning', label: 'Calm start' },
  { id: 'sore', label: 'Muscle soreness' },
  { id: 'social', label: 'Good company' },
]

export const MOOD_EXERCISE_CONTEXT_OPTIONS: {
  id: MoodExerciseContext
  label: string
  shortLabel: string
}[] = [
  { id: 'general', label: 'General', shortLabel: 'General' },
  { id: 'before_exercise', label: 'Before exercise', shortLabel: 'Before exercise' },
  { id: 'after_exercise', label: 'After exercise', shortLabel: 'After exercise' },
  { id: 'no_exercise', label: 'No exercise', shortLabel: 'No exercise' },
]

export const RUN_FEEL_OPTIONS: { id: RunFeel; label: string; hint: string }[] = [
  { id: 'easy', label: 'Easy breeze', hint: 'Relaxed, conversational' },
  { id: 'steady', label: 'Steady flow', hint: 'Comfortable rhythm' },
  { id: 'brisk', label: 'Good sweat', hint: 'Energizing push' },
  { id: 'restorative', label: 'Head-clearing', hint: 'Slow walk-jog reset' },
]

function makeId(prefix: string, idx: number): string {
  return `${prefix}_demo_${idx}_${Math.random().toString(36).slice(2, 7)}`
}

export const SLEEP_EVENT_META: Record<
  SleepEventType,
  { label: string; shortLabel: string; hint: string }
> = {
  nap_start: {
    label: 'Nap started',
    shortLabel: 'Nap start',
    hint: 'Daytime nap began',
  },
  nap_end: {
    label: 'Woke from nap',
    shortLabel: 'Nap wake',
    hint: 'Daytime nap ended',
  },
  went_to_room: {
    label: 'Went to room',
    shortLabel: 'In room',
    hint: 'Bedtime started',
  },
  carried: {
    label: 'Started walking',
    shortLabel: 'Walk start',
    hint: 'Carrying / walking baby',
  },
  carried_end: {
    label: 'Stopped walking',
    shortLabel: 'Walk stop',
    hint: 'Put down / stopped walking',
  },
  fell_asleep: {
    label: 'Fell asleep',
    shortLabel: 'Asleep',
    hint: 'Sleep onset',
  },
  woke_up: {
    label: 'Woke up (night)',
    shortLabel: 'Woke up',
    hint: 'Night waking',
  },
  morning_wake: {
    label: 'Up for the day',
    shortLabel: 'Morning up',
    hint: 'Final wake-up',
  },
}

export const DAUGHTER_MOOD_OPTIONS: { score: MoodScore; label: string }[] = [
  { score: 1, label: 'Fussy' },
  { score: 2, label: 'Tired' },
  { score: 3, label: 'Calm' },
  { score: 4, label: 'Happy' },
  { score: 5, label: 'Joyful' },
]

export const DINNER_INTAKE_OPTIONS: { id: DinnerIntake; label: string; shortLabel: string }[] = [
  { id: 'little', label: 'Little / nothing', shortLabel: 'Little' },
  { id: 'normal', label: 'Normal', shortLabel: 'Normal' },
  { id: 'well', label: 'Ate well', shortLabel: 'Ate well' },
]

export const BATH_TIME_OPTIONS: { id: BathTime; label: string }[] = [
  { id: 'morning', label: 'Morning' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'none', label: 'None' },
]

export const DAY_SETTING_OPTIONS: { id: DaySetting; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'daycare', label: 'Daycare' },
]

export const SCREEN_BEFORE_BED_OPTIONS: { id: ScreenBeforeBed; label: string; shortLabel: string }[] = [
  { id: 'none', label: 'None', shortLabel: 'No screen' },
  { id: 'early', label: '>1h before', shortLabel: 'Early screen' },
  { id: 'late', label: '<1h before', shortLabel: 'Late screen' },
]

export const NAP_LOCATION_OPTIONS: { id: NapLocation; label: string; shortLabel: string }[] = [
  { id: 'crib', label: 'Crib', shortLabel: 'Crib nap' },
  { id: 'daycare', label: 'Daycare', shortLabel: 'Daycare nap' },
  { id: 'car_stroller', label: 'Car / Stroller', shortLabel: 'Motion nap' },
  { id: 'contact', label: 'Contact', shortLabel: 'Contact nap' },
]

export const WIND_DOWN_OPTIONS: { id: WindDownStyle; label: string; shortLabel: string }[] = [
  { id: 'calm_books', label: 'Books', shortLabel: 'Books' },
  { id: 'massage', label: 'Massage', shortLabel: 'Massage' },
  { id: 'active_play', label: 'Active', shortLabel: 'Active' },
  { id: 'rushed', label: 'Rushed', shortLabel: 'Rushed' },
]

export const WAKING_REASON_OPTIONS: { id: WakingReason; label: string }[] = [
  { id: 'habit', label: 'Habit' },
  { id: 'hungry', label: 'Hungry' },
  { id: 'discomfort', label: 'Discomfort' },
  { id: 'nightmare', label: 'Bad dream' },
  { id: 'noise', label: 'Noise' },
]

export const SLEEP_CONTEXT_TAGS: { id: string; label: string }[] = [
  { id: 'calm_evening', label: 'Calm evening' },
  { id: 'good_nap', label: 'Good nap' },
  { id: 'skipped_nap', label: 'Skipped nap' },
  { id: 'overtired', label: 'Overtired' },
  { id: 'teething', label: 'Teething / molars' },
  { id: 'massage_calm', label: 'Massage / cuddle' },
  { id: 'car_stroller_nap', label: 'Car / stroller nap' },
  { id: 'night_milk', label: 'Night milk / water' },
  { id: 'routine_change', label: 'Routine change' },
  { id: 'room_temp', label: 'Room warm / cool' },
]

/**
 * Generates 14 days/nights of realistic modular daughter sleep logs (daytime naps, wake windows,
 * day state modifiers like sick/not sick, daycare/home, dinner intake, bath timing, dynamic night wakings, and moods).
 */
export function generateSampleSleepNights(todayKey: string = toLocalDateKey()): SleepNightLog[] {
  const nights: SleepNightLog[] = []

  const templates: {
    naps: { start: string; end: string; carried?: boolean }[]
    room: string
    carriedFirst: boolean
    onsetMin: number
    wakings: { wake: string; carriedBack: boolean; asleep: string }[]
    morning: string
    bedtimeMood: MoodScore
    morningMood: MoodScore
    isSick: boolean
    daySetting?: DaySetting
    dinnerIntake: DinnerIntake
    bathTime: BathTime
    activeDay: boolean
    tags: string[]
    note?: string
  }[] = [
    {
      naps: [
        { start: '10:05', end: '11:05' },
        { start: '14:30', end: '15:35' },
      ],
      room: '19:35',
      carriedFirst: true,
      onsetMin: 17,
      wakings: [{ wake: '02:10', carriedBack: true, asleep: '02:26' }],
      morning: '06:45',
      bedtimeMood: 3,
      morningMood: 4,
      isSick: false,
      dinnerIntake: 'normal',
      bathTime: 'afternoon',
      activeDay: true,
      tags: ['calm_evening', 'good_nap'],
    },
    {
      naps: [{ start: '13:15', end: '15:10' }],
      room: '19:25',
      carriedFirst: false,
      onsetMin: 16,
      wakings: [],
      morning: '06:55',
      bedtimeMood: 4,
      morningMood: 5,
      isSick: false,
      dinnerIntake: 'well',
      bathTime: 'afternoon',
      activeDay: true,
      tags: ['calm_evening', 'good_nap'],
      note: 'Ate well at dinner, sweet-spot wake window, slept straight through!',
    },
    {
      naps: [{ start: '12:45', end: '13:55' }],
      room: '20:10',
      carriedFirst: true,
      onsetMin: 28,
      wakings: [
        { wake: '01:15', carriedBack: true, asleep: '01:35' },
        { wake: '04:20', carriedBack: false, asleep: '04:32' },
      ],
      morning: '06:25',
      bedtimeMood: 2,
      morningMood: 3,
      isSick: true,
      dinnerIntake: 'little',
      bathTime: 'none',
      activeDay: false,
      tags: ['overtired', 'skipped_nap'],
    },
    {
      naps: [
        { start: '10:15', end: '11:10' },
        { start: '15:10', end: '16:35' },
      ],
      room: '19:35',
      carriedFirst: false,
      onsetMin: 32,
      wakings: [{ wake: '02:40', carriedBack: false, asleep: '02:55' }],
      morning: '06:45',
      bedtimeMood: 4,
      morningMood: 4,
      isSick: false,
      dinnerIntake: 'normal',
      bathTime: 'morning',
      activeDay: true,
      tags: ['good_nap'],
    },
    {
      naps: [{ start: '13:10', end: '15:00' }],
      room: '19:15',
      carriedFirst: true,
      onsetMin: 14,
      wakings: [{ wake: '02:05', carriedBack: true, asleep: '02:18' }],
      morning: '06:45',
      bedtimeMood: 3,
      morningMood: 4,
      isSick: false,
      dinnerIntake: 'well',
      bathTime: 'afternoon',
      activeDay: true,
      tags: ['calm_evening', 'good_nap'],
    },
    {
      naps: [{ start: '13:20', end: '15:15' }],
      room: '19:30',
      carriedFirst: false,
      onsetMin: 15,
      wakings: [],
      morning: '07:00',
      bedtimeMood: 4,
      morningMood: 5,
      isSick: false,
      dinnerIntake: 'well',
      bathTime: 'afternoon',
      activeDay: true,
      tags: ['calm_evening', 'good_nap'],
    },
    {
      naps: [{ start: '13:00', end: '14:05' }],
      room: '20:15',
      carriedFirst: true,
      onsetMin: 34,
      wakings: [
        { wake: '00:50', carriedBack: true, asleep: '01:12' },
        { wake: '03:45', carriedBack: true, asleep: '04:05' },
      ],
      morning: '06:20',
      bedtimeMood: 1,
      morningMood: 2,
      isSick: true,
      dinnerIntake: 'little',
      bathTime: 'none',
      activeDay: false,
      tags: ['overtired'],
      note: 'Runny nose and barely touched dinner; needed extra rocking.',
    },
    {
      naps: [
        { start: '10:00', end: '11:00' },
        { start: '15:25', end: '16:40' },
      ],
      room: '19:40',
      carriedFirst: false,
      onsetMin: 29,
      wakings: [{ wake: '02:25', carriedBack: false, asleep: '02:37' }],
      morning: '06:50',
      bedtimeMood: 3,
      morningMood: 4,
      isSick: false,
      dinnerIntake: 'normal',
      bathTime: 'morning',
      activeDay: false,
      tags: ['good_nap'],
    },
    {
      naps: [{ start: '13:15', end: '15:05' }],
      room: '19:20',
      carriedFirst: true,
      onsetMin: 15,
      wakings: [{ wake: '01:55', carriedBack: true, asleep: '02:08' }],
      morning: '06:50',
      bedtimeMood: 3,
      morningMood: 4,
      isSick: false,
      dinnerIntake: 'normal',
      bathTime: 'afternoon',
      activeDay: true,
      tags: ['calm_evening', 'good_nap'],
    },
    {
      naps: [{ start: '13:10', end: '15:05' }],
      room: '19:25',
      carriedFirst: false,
      onsetMin: 14,
      wakings: [],
      morning: '07:05',
      bedtimeMood: 5,
      morningMood: 5,
      isSick: false,
      dinnerIntake: 'well',
      bathTime: 'afternoon',
      activeDay: true,
      tags: ['calm_evening', 'good_nap'],
    },
    {
      naps: [{ start: '12:50', end: '14:00' }],
      room: '20:05',
      carriedFirst: true,
      onsetMin: 27,
      wakings: [
        { wake: '01:40', carriedBack: true, asleep: '01:58' },
        { wake: '04:30', carriedBack: false, asleep: '04:42' },
      ],
      morning: '06:35',
      bedtimeMood: 2,
      morningMood: 3,
      isSick: true,
      dinnerIntake: 'little',
      bathTime: 'none',
      activeDay: false,
      tags: ['skipped_nap', 'overtired'],
    },
    {
      naps: [
        { start: '10:20', end: '11:15' },
        { start: '15:15', end: '16:30' },
      ],
      room: '19:45',
      carriedFirst: false,
      onsetMin: 26,
      wakings: [{ wake: '03:10', carriedBack: false, asleep: '03:20' }],
      morning: '06:50',
      bedtimeMood: 4,
      morningMood: 4,
      isSick: false,
      dinnerIntake: 'normal',
      bathTime: 'morning',
      activeDay: true,
      tags: ['calm_evening'],
    },
    {
      naps: [{ start: '13:20', end: '15:10' }],
      room: '19:25',
      carriedFirst: true,
      onsetMin: 16,
      wakings: [{ wake: '02:15', carriedBack: true, asleep: '02:27' }],
      morning: '06:50',
      bedtimeMood: 3,
      morningMood: 4,
      isSick: false,
      dinnerIntake: 'well',
      bathTime: 'afternoon',
      activeDay: false,
      tags: ['good_nap'],
    },
    {
      naps: [{ start: '13:15', end: '15:10' }],
      room: '19:25',
      carriedFirst: false,
      onsetMin: 15,
      wakings: [],
      morning: '06:55',
      bedtimeMood: 4,
      morningMood: 5,
      isSick: false,
      dinnerIntake: 'well',
      bathTime: 'afternoon',
      activeDay: true,
      tags: ['calm_evening', 'good_nap'],
      note: 'Ate well and settled calmly on her own in her wake-window sweet spot.',
    },
  ]

  templates.forEach((tpl, idx) => {
    const offset = templates.length - idx
    const nightDateKey = addDays(todayKey, -offset)
    const events: SleepEvent[] = []

    tpl.naps.forEach((nap, nIdx) => {
      events.push({
        id: makeId('slp_ev', idx * 20 + 1 + nIdx * 2),
        type: 'nap_start',
        timestamp: timeInputToEventTimestamp(nightDateKey, nap.start, 'nap_start'),
        carried: nap.carried ?? false,
      })
      events.push({
        id: makeId('slp_ev', idx * 20 + 2 + nIdx * 2),
        type: 'nap_end',
        timestamp: timeInputToEventTimestamp(nightDateKey, nap.end, 'nap_end'),
      })
    })

    const roomTs = timeInputToNightTimestamp(nightDateKey, tpl.room)
    const firstSleepTs = roomTs + tpl.onsetMin * 60_000

    events.push({
      id: makeId('slp_ev', idx * 20 + 10),
      type: 'went_to_room',
      timestamp: roomTs,
    })

    if (tpl.carriedFirst) {
      events.push({
        id: makeId('slp_ev', idx * 25 + 11),
        type: 'carried',
        timestamp: roomTs + 4 * 60_000,
      })
      events.push({
        id: makeId('slp_ev', idx * 25 + 12),
        type: 'carried_end',
        timestamp: firstSleepTs - 1 * 60_000,
      })
    }

    events.push({
      id: makeId('slp_ev', idx * 25 + 13),
      type: 'fell_asleep',
      timestamp: firstSleepTs,
      carried: tpl.carriedFirst,
    })

    tpl.wakings.forEach((w, wIdx) => {
      const wakeTs = timeInputToNightTimestamp(nightDateKey, w.wake)
      const backAsleepTs = timeInputToNightTimestamp(nightDateKey, w.asleep)
      events.push({
        id: makeId('slp_ev', idx * 25 + 14 + wIdx * 4),
        type: 'woke_up',
        timestamp: wakeTs,
      })
      if (w.carriedBack) {
        events.push({
          id: makeId('slp_ev', idx * 25 + 15 + wIdx * 4),
          type: 'carried',
          timestamp: wakeTs + 3 * 60_000,
        })
        events.push({
          id: makeId('slp_ev', idx * 25 + 16 + wIdx * 4),
          type: 'carried_end',
          timestamp: backAsleepTs - 1 * 60_000,
        })
      }
      events.push({
        id: makeId('slp_ev', idx * 25 + 17 + wIdx * 4),
        type: 'fell_asleep',
        timestamp: backAsleepTs,
        carried: w.carriedBack,
      })
    })

    events.push({
      id: makeId('slp_ev', idx * 20 + 19),
      type: 'morning_wake',
      timestamp: timeInputToNightTimestamp(nightDateKey, tpl.morning),
    })

    nights.push({
      id: nightDateKey,
      nightDateKey,
      events,
      bedtimeMood: tpl.bedtimeMood,
      morningMood: tpl.morningMood,
      isSick: tpl.isSick,
      daySetting: tpl.daySetting ?? (tpl.isSick || idx % 3 === 0 ? 'home' : 'daycare'),
      dinnerIntake: tpl.dinnerIntake,
      bathTime: tpl.bathTime,
      activeDay: tpl.activeDay,
      moodTags: tpl.tags,
      note: tpl.note,
      updatedAt: Date.now() - offset * 86_400_000,
    })
  })

  return nights.sort((a, b) => b.nightDateKey.localeCompare(a.nightDateKey))
}

/**
 * Generates 24 days of realistic home workouts, unstructured runs, stretching,
 * meditation, mood check-ins, and 14 nights of daughter sleep logs.
 */
export function generateSampleDataset(todayKey: string = toLocalDateKey()): {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  sleepNights: SleepNightLog[]
} {
  const activities: ActivityEntry[] = []
  const moods: MoodEntry[] = []

  for (let offset = 23; offset >= 0; offset--) {
    const dateKey = addDays(todayKey, -offset)
    const baseDate = parseLocalDateKey(dateKey)
    const morningTs = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 8, 30).getTime()
    const eveningTs = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 18, 15).getTime()

    const isRestDay = offset === 5 || offset === 15 || offset === 19

    let didRun = false
    let didStrength = false
    let didMeditate = false
    let didStretch = false

    if (!isRestDay) {
      if (offset % 3 === 0) {
        didRun = true
        const durations = [1200, 1500, 1800, 2100]
        const feels: RunFeel[] = ['easy', 'steady', 'brisk', 'restorative']
        activities.push({
          id: makeId('act', offset * 10 + 1),
          dateKey,
          timestamp: morningTs,
          category: 'run',
          subtype: 'unstructured_run',
          label: 'Unstructured Run',
          durationSec: durations[offset % durations.length],
          feel: feels[offset % feels.length],
          note: offset === 0 ? 'Neighborhood trees, no watch' : undefined,
        })
      }

      if (offset % 2 === 0 || offset === 1) {
        didStrength = true
        const pushupReps = 15 + Math.floor((24 - offset) / 4) * 3
        activities.push({
          id: makeId('act', offset * 10 + 2),
          dateKey,
          timestamp: eveningTs - 1200000,
          category: 'strength',
          subtype: 'pushups',
          label: 'Pushups',
          reps: pushupReps,
          sets: 2,
        })
        const plankSec = 45 + Math.floor((24 - offset) / 5) * 10
        activities.push({
          id: makeId('act', offset * 10 + 3),
          dateKey,
          timestamp: eveningTs - 900000,
          category: 'strength',
          subtype: 'plank',
          label: 'Plank Hold',
          durationSec: plankSec,
          sets: 1,
        })
        if (offset % 4 === 0) {
          activities.push({
            id: makeId('act', offset * 10 + 4),
            dateKey,
            timestamp: eveningTs - 600000,
            category: 'strength',
            subtype: 'squats',
            label: 'Bodyweight Squats',
            reps: 30,
            sets: 2,
          })
        }
      }

      if (offset % 2 === 1 || offset % 5 === 0) {
        didStretch = true
        activities.push({
          id: makeId('act', offset * 10 + 5),
          dateKey,
          timestamp: eveningTs,
          category: 'stretch',
          subtype: didRun ? 'post_run_stretch' : 'hips_hamstrings',
          label: didRun ? 'Post-Run Unwind' : 'Hips & Hamstrings',
          durationSec: 420,
        })
      }

      if (offset % 3 !== 2) {
        didMeditate = true
        activities.push({
          id: makeId('act', offset * 10 + 6),
          dateKey,
          timestamp: morningTs - 900000,
          category: 'meditation',
          subtype: offset % 2 === 0 ? 'quiet_sit' : 'box_breathing',
          label: offset % 2 === 0 ? 'Quiet Sit' : 'Box Breathing',
          durationSec: offset % 2 === 0 ? 600 : 300,
        })
      }
    }

    if (offset !== 14) {
      let baseMood = 3.0
      let baseEnergy = 2.9
      const tags: string[] = []

      if (didRun) {
        baseMood += 0.9
        baseEnergy += 0.85
        tags.push('outdoors')
      }
      if (didStrength) {
        baseMood += 0.45
        baseEnergy += 0.5
      }
      if (didMeditate) {
        baseMood += 0.55
        tags.push('calm_morning')
      }
      if (didStretch) {
        baseMood += 0.25
      }
      if (offset % 6 === 5) {
        baseMood -= 0.7
        baseEnergy -= 0.8
        tags.push('poor_sleep')
      } else if (offset % 4 === 0) {
        baseMood += 0.35
        baseEnergy += 0.4
        tags.push('slept_well')
      }

      const clampScore = (v: number): MoodScore =>
        Math.max(1, Math.min(5, Math.round(v))) as MoodScore

      const preTs = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 7, 50).getTime()
      const middayTs = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 13, 15).getTime()
      const postEveningTs = eveningTs + 1500000 // ~18:40

      const dayActs = activities.filter((a) => a.dateKey === dateKey)
      const runAct = dayActs.find((a) => a.category === 'run')
      const strengthAct = dayActs.find((a) => a.category === 'strength')

      if (isRestDay) {
        // Rest day: morning + evening check-ins with no_exercise context
        moods.push({
          id: makeId('mood', offset * 10 + 1),
          dateKey,
          timestamp: preTs + 30 * 60_000,
          mood: clampScore(baseMood),
          energy: clampScore(baseEnergy - 0.2),
          tags: tags.filter((t) => t === 'slept_well' || t === 'poor_sleep'),
          exerciseContext: 'no_exercise',
        })
        moods.push({
          id: makeId('mood', offset * 10 + 2),
          dateKey,
          timestamp: postEveningTs,
          mood: clampScore(baseMood - 0.1),
          energy: clampScore(baseEnergy - 0.3),
          tags,
          exerciseContext: 'no_exercise',
          note: 'Quiet low-key day at home.',
        })
      } else {
        // Morning check-in (before exercise)
        const preMood = clampScore(baseMood - (didRun ? 0.9 : didStrength ? 0.6 : 0.3))
        const preEnergy = clampScore(baseEnergy - (didRun ? 0.8 : didStrength ? 0.6 : 0.3))
        moods.push({
          id: makeId('mood', offset * 10 + 1),
          dateKey,
          timestamp: preTs,
          mood: preMood,
          energy: preEnergy,
          tags: tags.filter((t) => t === 'slept_well' || t === 'poor_sleep' || t === 'calm_morning'),
          exerciseContext: didRun || didStrength ? 'before_exercise' : 'no_exercise',
        })

        // Post-run midday check-in on run days
        if (didRun) {
          moods.push({
            id: makeId('mood', offset * 10 + 2),
            dateKey,
            timestamp: morningTs + 45 * 60_000,
            mood: clampScore(baseMood + 0.35),
            energy: clampScore(baseEnergy + 0.35),
            tags: ['outdoors'],
            exerciseContext: 'after_exercise',
            linkedActivityId: runAct?.id,
            note: didMeditate ? 'Clear head after run and breathing.' : 'Energized after the run.',
          })
        } else if (offset % 2 === 0) {
          // Midday pulse check on alternating non-run days
          moods.push({
            id: makeId('mood', offset * 10 + 2),
            dateKey,
            timestamp: middayTs,
            mood: clampScore(baseMood - 0.2),
            energy: clampScore(baseEnergy - 0.1),
            tags: offset % 4 === 2 ? ['busy_work'] : [],
            exerciseContext: didStrength ? 'before_exercise' : 'general',
          })
        }

        // Evening check-in (after evening strength or general wind-down)
        moods.push({
          id: makeId('mood', offset * 10 + 3),
          dateKey,
          timestamp: postEveningTs,
          mood: clampScore(baseMood + (didStrength ? 0.25 : 0)),
          energy: clampScore(baseEnergy + (didStrength ? 0.2 : -0.1)),
          tags,
          exerciseContext: didStrength ? 'after_exercise' : didRun ? 'after_exercise' : 'general',
          linkedActivityId: strengthAct?.id,
          note:
            didStrength && !didRun
              ? 'Feeling looser and steadier after home strength.'
              : undefined,
        })
      }
    }
  }

  return { activities, moods, sleepNights: generateSampleSleepNights(todayKey) }
}
