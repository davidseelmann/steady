import { describe, expect, it } from 'vitest'
import { buildBackupPayload, parseAndValidateBackup } from '../../db/backup'
import {
  DEFAULT_USER_SETTINGS,
  loadAllWellnessData,
  replaceAllWellnessData,
} from '../../db/database'
import type { ActivityEntry, MoodEntry, MoodScore, SleepNightLog } from '../../types/wellness'
import {
  addDaysToKey,
  benjaminiHochbergFDR,
  createSeededRng,
  fitStandardizedRidge,
  reconstructSleepCycles,
  rollingOriginRidgeCV,
  runAnalyticsEngine,
} from '../analytics'

function utcTs(dateKey: string, hhmm: string): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  const [hh, mm] = hhmm.split(':').map(Number)
  return Date.UTC(y, m - 1, d, hh, mm, 0, 0)
}

function buildRealBackupFixture(): {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  sleepNights: SleepNightLog[]
} {
  const sleepNights: SleepNightLog[] = [
    {
      id: '2026-11-30',
      nightDateKey: '2026-11-30',
      moodTags: [],
      isSick: false,
      dinnerIntake: 'normal',
      bedtimeMood: 2,
      daySetting: 'daycare',
      bathTime: 'none',
      updatedAt: utcTs('2026-12-02', '16:09'),
      events: [
        { id: 'n0_1', type: 'went_to_room', timestamp: utcTs('2026-11-30', '20:40') + 4000 },
        { id: 'n0_2', type: 'carried', timestamp: utcTs('2026-11-30', '20:47') + 55000, carried: true },
        { id: 'n0_3', type: 'fell_asleep', timestamp: utcTs('2026-11-30', '22:07') + 52000, carried: true },
        { id: 'n0_4', type: 'woke_up', timestamp: utcTs('2026-12-01', '03:58') + 44000 },
        { id: 'n0_5', type: 'carried', timestamp: utcTs('2026-12-01', '04:19') + 44000, carried: true },
        { id: 'n0_6', type: 'fell_asleep', timestamp: utcTs('2026-12-01', '04:35') + 55000, carried: true },
        { id: 'n0_7', type: 'morning_wake', timestamp: utcTs('2026-12-01', '08:28') },
      ],
    },
    {
      id: '2026-12-01',
      nightDateKey: '2026-12-01',
      moodTags: [],
      morningMood: 4,
      isSick: false,
      daySetting: 'home',
      dinnerIntake: 'normal',
      bathTime: 'none',
      bedtimeMood: 5,
      activeDay: true,
      updatedAt: utcTs('2026-12-02', '16:10'),
      events: [
        { id: 'n1_1', type: 'nap_start', timestamp: utcTs('2026-12-01', '13:20'), carried: false },
        { id: 'n1_2', type: 'nap_end', timestamp: utcTs('2026-12-01', '14:25') },
        { id: 'n1_3', type: 'went_to_room', timestamp: utcTs('2026-12-01', '19:35') },
        { id: 'n1_4', type: 'carried', timestamp: utcTs('2026-12-01', '20:32'), carried: true },
        { id: 'n1_5', type: 'fell_asleep', timestamp: utcTs('2026-12-01', '21:00'), carried: true },
      ],
    },
    {
      id: '2026-12-02',
      nightDateKey: '2026-12-02',
      moodTags: [],
      isSick: false,
      daySetting: 'daycare',
      morningMood: 3,
      dinnerIntake: 'normal',
      bathTime: 'none',
      bedtimeMood: 2,
      updatedAt: utcTs('2026-12-02', '21:41'),
      events: [
        { id: 'n2_0a', type: 'woke_up', timestamp: utcTs('2026-12-02', '01:55') },
        { id: 'n2_0b', type: 'carried', timestamp: utcTs('2026-12-02', '02:25'), carried: true },
        { id: 'n2_0c', type: 'fell_asleep', timestamp: utcTs('2026-12-02', '03:55'), carried: true },
        { id: 'n2_0d', type: 'morning_wake', timestamp: utcTs('2026-12-02', '08:20') },
        { id: 'n2_1', type: 'nap_start', timestamp: utcTs('2026-12-02', '12:45'), carried: false },
        { id: 'n2_2', type: 'nap_end', timestamp: utcTs('2026-12-02', '14:55') },
        { id: 'n2_3', type: 'went_to_room', timestamp: utcTs('2026-12-02', '20:24') },
        { id: 'n2_4', type: 'carried', timestamp: utcTs('2026-12-02', '21:20'), carried: true },
        { id: 'n2_5', type: 'fell_asleep', timestamp: utcTs('2026-12-02', '21:30'), carried: true },
      ],
    },
    {
      id: '2026-12-03',
      nightDateKey: '2026-12-03',
      moodTags: ['calm_evening', 'overtired'],
      isSick: false,
      daySetting: 'daycare',
      morningMood: 3,
      bathTime: 'morning',
      activeDay: false,
      dinnerIntake: 'normal',
      bedtimeMood: 3,
      updatedAt: utcTs('2026-12-04', '00:44'),
      events: [
        { id: 'n3_0a', type: 'woke_up', timestamp: utcTs('2026-12-03', '02:21') },
        { id: 'n3_0b', type: 'carried', timestamp: utcTs('2026-12-03', '02:50'), carried: true },
        { id: 'n3_0c', type: 'fell_asleep', timestamp: utcTs('2026-12-03', '04:00'), carried: true },
        { id: 'n3_0d', type: 'morning_wake', timestamp: utcTs('2026-12-03', '08:00') },
        { id: 'n3_1', type: 'nap_start', timestamp: utcTs('2026-12-03', '12:40'), carried: false },
        { id: 'n3_2', type: 'nap_end', timestamp: utcTs('2026-12-03', '14:35') },
        { id: 'n3_3', type: 'went_to_room', timestamp: utcTs('2026-12-03', '20:10') },
        { id: 'n3_4', type: 'carried', timestamp: utcTs('2026-12-03', '20:52'), carried: true },
        { id: 'n3_5', type: 'fell_asleep', timestamp: utcTs('2026-12-03', '21:17'), carried: true },
        // Midnight split: woke_up in 2026-12-03, carried/fell_asleep in 2026-12-04
        { id: 'n3_6', type: 'woke_up', timestamp: utcTs('2026-12-03', '23:50') },
      ],
    },
    {
      id: '2026-12-04',
      nightDateKey: '2026-12-04',
      moodTags: ['skipped_nap', 'calm_evening'],
      isSick: false,
      daySetting: 'home',
      morningMood: 4,
      activeDay: true,
      dinnerIntake: 'normal',
      bathTime: 'none',
      bedtimeMood: 2,
      updatedAt: utcTs('2026-12-04', '20:39'),
      events: [
        { id: 'n4_0a', type: 'carried', timestamp: utcTs('2026-12-04', '00:23'), carried: true },
        { id: 'n4_0b', type: 'fell_asleep', timestamp: utcTs('2026-12-04', '00:32'), carried: true },
        { id: 'n4_0c', type: 'woke_up', timestamp: utcTs('2026-12-04', '04:19') },
        { id: 'n4_0d', type: 'fell_asleep', timestamp: utcTs('2026-12-04', '04:25'), carried: false },
        { id: 'n4_0e', type: 'morning_wake', timestamp: utcTs('2026-12-04', '07:34') },
        { id: 'n4_1', type: 'nap_start', timestamp: utcTs('2026-12-04', '13:25'), carried: false },
        { id: 'n4_2', type: 'nap_end', timestamp: utcTs('2026-12-04', '13:50') },
        { id: 'n4_3', type: 'went_to_room', timestamp: utcTs('2026-12-04', '19:45') },
        { id: 'n4_4', type: 'carried', timestamp: utcTs('2026-12-04', '20:15'), carried: true },
        { id: 'n4_5', type: 'fell_asleep', timestamp: utcTs('2026-12-04', '20:20'), carried: true },
      ],
    },
    {
      id: '2026-12-05',
      nightDateKey: '2026-12-05',
      moodTags: ['good_nap'],
      isSick: false,
      daySetting: 'home',
      morningMood: 2,
      bathTime: 'none',
      activeDay: true,
      dinnerIntake: 'normal',
      bedtimeMood: 4,
      updatedAt: utcTs('2026-12-05', '22:28'),
      events: [
        { id: 'n5_0a', type: 'morning_wake', timestamp: utcTs('2026-12-05', '07:45') },
        { id: 'n5_1', type: 'nap_start', timestamp: utcTs('2026-12-05', '13:15'), carried: false },
        { id: 'n5_2', type: 'nap_end', timestamp: utcTs('2026-12-05', '15:10') },
        { id: 'n5_3', type: 'went_to_room', timestamp: utcTs('2026-12-05', '20:55') },
        { id: 'n5_4', type: 'carried', timestamp: utcTs('2026-12-05', '21:55'), carried: true },
        { id: 'n5_5', type: 'fell_asleep', timestamp: utcTs('2026-12-05', '22:10'), carried: true },
      ],
    },
    {
      id: '2026-12-06',
      nightDateKey: '2026-12-06',
      moodTags: [],
      daySetting: 'home',
      isSick: false,
      morningMood: 2,
      updatedAt: utcTs('2026-12-06', '21:20'),
      events: [
        { id: 'n6_0a', type: 'morning_wake', timestamp: utcTs('2026-12-06', '06:45') },
        { id: 'n6_1', type: 'nap_start', timestamp: utcTs('2026-12-06', '13:37'), carried: false },
        { id: 'n6_2', type: 'nap_end', timestamp: utcTs('2026-12-06', '15:18') },
        { id: 'n6_3', type: 'went_to_room', timestamp: utcTs('2026-12-06', '20:00') },
        { id: 'n6_4', type: 'carried', timestamp: utcTs('2026-12-06', '21:05'), carried: true },
        { id: 'n6_5', type: 'fell_asleep', timestamp: utcTs('2026-12-06', '21:20'), carried: true },
      ],
    },
    {
      id: '2026-12-07',
      nightDateKey: '2026-12-07',
      moodTags: ['calm_evening'],
      isSick: false,
      daySetting: 'home',
      morningMood: 3,
      activeDay: true,
      dinnerIntake: 'normal',
      bathTime: 'none',
      bedtimeMood: 3,
      updatedAt: utcTs('2026-12-08', '00:28'),
      events: [
        { id: 'n7_0a', type: 'woke_up', timestamp: utcTs('2026-12-07', '00:42') },
        { id: 'n7_0b', type: 'carried', timestamp: utcTs('2026-12-07', '00:45'), carried: true },
        { id: 'n7_0c', type: 'fell_asleep', timestamp: utcTs('2026-12-07', '00:50'), carried: true },
        { id: 'n7_0d', type: 'morning_wake', timestamp: utcTs('2026-12-07', '07:22') },
        { id: 'n7_1', type: 'nap_start', timestamp: utcTs('2026-12-07', '13:07'), carried: false },
        { id: 'n7_2', type: 'nap_end', timestamp: utcTs('2026-12-07', '14:08') },
        { id: 'n7_3', type: 'went_to_room', timestamp: utcTs('2026-12-07', '19:55') },
        { id: 'n7_4', type: 'carried', timestamp: utcTs('2026-12-07', '20:15'), carried: true },
        { id: 'n7_5', type: 'fell_asleep', timestamp: utcTs('2026-12-07', '20:35'), carried: true },
        // Midnight split: 23:55 woke_up + 23:57 carried in 2026-12-07, fell_asleep 00:20 in 2026-12-08
        { id: 'n7_6', type: 'woke_up', timestamp: utcTs('2026-12-07', '23:55') },
        { id: 'n7_7', type: 'carried', timestamp: utcTs('2026-12-07', '23:57'), carried: true },
      ],
    },
    {
      id: '2026-12-08',
      nightDateKey: '2026-12-08',
      moodTags: [],
      updatedAt: utcTs('2026-12-08', '19:14'),
      events: [
        { id: 'n8_0a', type: 'fell_asleep', timestamp: utcTs('2026-12-08', '00:20'), carried: true },
        { id: 'n8_0b', type: 'woke_up', timestamp: utcTs('2026-12-08', '00:44') },
        { id: 'n8_0c', type: 'carried', timestamp: utcTs('2026-12-08', '00:46'), carried: true },
        { id: 'n8_0d', type: 'fell_asleep', timestamp: utcTs('2026-12-08', '00:50'), carried: true },
        { id: 'n8_0e', type: 'woke_up', timestamp: utcTs('2026-12-08', '04:15') },
        { id: 'n8_0f', type: 'carried', timestamp: utcTs('2026-12-08', '04:20'), carried: true },
        { id: 'n8_0g', type: 'fell_asleep', timestamp: utcTs('2026-12-08', '04:40'), carried: true },
        { id: 'n8_0h', type: 'morning_wake', timestamp: utcTs('2026-12-08', '07:10') },
        { id: 'n8_1', type: 'nap_start', timestamp: utcTs('2026-12-08', '12:15'), carried: false },
        { id: 'n8_2', type: 'nap_end', timestamp: utcTs('2026-12-08', '12:30') },
        { id: 'n8_3', type: 'went_to_room', timestamp: utcTs('2026-12-08', '18:49') },
        { id: 'n8_4', type: 'carried', timestamp: utcTs('2026-12-08', '19:05'), carried: true },
        { id: 'n8_5', type: 'fell_asleep', timestamp: utcTs('2026-12-08', '19:14'), carried: true },
      ],
    },
  ]

  const activities: ActivityEntry[] = [
    { id: 'a1', dateKey: '2026-11-30', timestamp: utcTs('2026-11-30', '17:45'), category: 'meditation', subtype: 'quiet_sit', label: 'Quiet Sit', durationSec: 180 },
    { id: 'a2', dateKey: '2026-11-30', timestamp: utcTs('2026-11-30', '17:45'), category: 'stretch', subtype: 'morning_mobility', label: 'Morning Loosen Up', durationSec: 300 },
    { id: 'a3', dateKey: '2026-11-30', timestamp: utcTs('2026-11-30', '17:46'), category: 'strength', subtype: 'pushups', label: 'Pushups', reps: 10, sets: 1 },
    { id: 'a4', dateKey: '2026-12-01', timestamp: utcTs('2026-12-01', '15:58'), category: 'strength', subtype: 'pushups', label: 'Pushups', reps: 10, sets: 1 },
    { id: 'a5', dateKey: '2026-12-01', timestamp: utcTs('2026-12-01', '16:08'), category: 'stretch', subtype: 'morning_mobility', label: 'Morning Loosen Up', durationSec: 300 },
    // 2026-12-02: ZERO activities (wipeout after 120m split night!)
    { id: 'a6', dateKey: '2026-12-03', timestamp: utcTs('2026-12-03', '17:46'), category: 'meditation', subtype: 'quiet_sit', label: 'Quiet Sit', durationSec: 305 },
    { id: 'a7', dateKey: '2026-12-03', timestamp: utcTs('2026-12-03', '17:58'), category: 'strength', subtype: 'pushups', label: 'Pushups', reps: 10, sets: 1 },
    { id: 'a8', dateKey: '2026-12-04', timestamp: utcTs('2026-12-04', '15:23'), category: 'run', subtype: 'unstructured_run', label: 'Unstructured Run', durationSec: 600, feel: 'steady' },
    { id: 'a9', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '14:11'), category: 'strength', subtype: 'pushups', label: 'Pushups', reps: 10, sets: 1 },
    { id: 'a10', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '14:18'), category: 'stretch', subtype: 'morning_mobility', label: 'Morning Loosen Up', durationSec: 300 },
    { id: 'a11', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '15:50'), category: 'strength', subtype: 'pushups', label: 'Pushups', reps: 10, sets: 1 },
    { id: 'a12', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '21:51'), category: 'stretch', subtype: 'hips_hamstrings', label: 'Hips & Hamstrings', durationSec: 300 },
  ]

  const moods: MoodEntry[] = [
    { id: 'm1', dateKey: '2026-11-30', timestamp: utcTs('2026-11-30', '17:45'), mood: 3, energy: 3, tags: ['slept_well', 'calm_morning'] },
    { id: 'm2', dateKey: '2026-12-01', timestamp: utcTs('2026-12-01', '15:59'), mood: 3, energy: 3, tags: ['slept_well', 'outdoors', 'sore', 'calm_morning'] },
    { id: 'm3', dateKey: '2026-12-01', timestamp: utcTs('2026-12-01', '21:02'), mood: 4, energy: 2, tags: ['busy_work', 'sore'] },
    // 2026-12-02: ZERO mood check-ins
    { id: 'm4', dateKey: '2026-12-03', timestamp: utcTs('2026-12-03', '08:10'), mood: 2, energy: 2, tags: ['sore'], exerciseContext: 'general' },
    { id: 'm5', dateKey: '2026-12-03', timestamp: utcTs('2026-12-03', '12:54'), mood: 4, energy: 4, tags: ['social'], exerciseContext: 'no_exercise' },
    { id: 'm6', dateKey: '2026-12-03', timestamp: utcTs('2026-12-03', '16:26'), mood: 3, energy: 2, tags: [], exerciseContext: 'general' },
    { id: 'm7', dateKey: '2026-12-03', timestamp: utcTs('2026-12-03', '17:46'), mood: 3, energy: 2, tags: ['busy_work'], exerciseContext: 'no_exercise' },
    { id: 'm8', dateKey: '2026-12-04', timestamp: utcTs('2026-12-04', '00:45'), mood: 3, energy: 2, tags: ['poor_sleep'], exerciseContext: 'general' },
    { id: 'm9', dateKey: '2026-12-04', timestamp: utcTs('2026-12-04', '08:44'), mood: 3, energy: 2, tags: ['slept_well'], exerciseContext: 'general' },
    { id: 'm10', dateKey: '2026-12-04', timestamp: utcTs('2026-12-04', '09:51'), mood: 3, energy: 3, tags: ['calm_morning'] },
    { id: 'm11', dateKey: '2026-12-04', timestamp: utcTs('2026-12-04', '12:37'), mood: 3, energy: 3, tags: [], exerciseContext: 'general' },
    { id: 'm12', dateKey: '2026-12-04', timestamp: utcTs('2026-12-04', '19:13'), mood: 3, energy: 2, tags: ['busy_work', 'social'], exerciseContext: 'general' },
    { id: 'm13', dateKey: '2026-12-04', timestamp: utcTs('2026-12-04', '20:52'), mood: 4, energy: 2, tags: ['social'], exerciseContext: 'general' },
    { id: 'm14', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '08:11'), mood: 2, energy: 2, tags: ['slept_well'], exerciseContext: 'general' },
    { id: 'm15', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '10:20'), mood: 3, energy: 3, tags: ['slept_well', 'social'], exerciseContext: 'general' },
    { id: 'm16', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '12:01'), mood: 3, energy: 3, tags: [] },
    { id: 'm17', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '14:12'), mood: 4, energy: 4, tags: [], exerciseContext: 'before_exercise' },
    { id: 'm18', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '15:33'), mood: 4, energy: 3, tags: ['slept_well', 'social'], exerciseContext: 'general' },
    { id: 'm19', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '16:28'), mood: 5, energy: 4, tags: ['slept_well', 'social', 'outdoors'] },
    { id: 'm20', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '18:02'), mood: 4, energy: 3, tags: [] },
    { id: 'm21', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '19:46'), mood: 4, energy: 3, tags: ['outdoors'], exerciseContext: 'general' },
    { id: 'm22', dateKey: '2026-12-05', timestamp: utcTs('2026-12-05', '22:29'), mood: 3, energy: 2, tags: [] },
    { id: 'm23', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '07:20'), mood: 3, energy: 2, tags: ['slept_well', 'calm_morning'] },
    { id: 'm24', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '09:26'), mood: 3, energy: 3, tags: [] },
    { id: 'm25', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '11:22'), mood: 3, energy: 3, tags: [] },
    { id: 'm26', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '13:03'), mood: 3, energy: 3, tags: [] },
    { id: 'm27', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '15:23'), mood: 3, energy: 3, tags: [] },
    { id: 'm28', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '16:30'), mood: 3, energy: 3, tags: [] },
    { id: 'm29', dateKey: '2026-12-06', timestamp: utcTs('2026-12-06', '21:50'), mood: 3, energy: 2, tags: [] },
    { id: 'm30', dateKey: '2026-12-07', timestamp: utcTs('2026-12-07', '17:01'), mood: 3, energy: 3, tags: ['slept_well', 'outdoors', 'social'] },
    { id: 'm31', dateKey: '2026-12-08', timestamp: utcTs('2026-12-08', '08:20'), mood: 3, energy: 2, tags: ['poor_sleep', 'calm_morning'] },
    { id: 'm32', dateKey: '2026-12-08', timestamp: utcTs('2026-12-08', '19:14'), mood: 4, energy: 4, tags: ['social'] },
  ]

  return { activities, moods, sleepNights }
}

function clampMood(v: number): MoodScore {
  return Math.max(1, Math.min(5, Math.round(v))) as MoodScore
}

function generateSyntheticDays(params: {
  nDays: number
  startDateKey: string
  pureNoise?: boolean
  seed?: number
}): {
  sleepNights: SleepNightLog[]
  moods: MoodEntry[]
  activities: ActivityEntry[]
} {
  const rng = createSeededRng(params.seed ?? 999111)
  const randNorm = () => {
    const u1 = Math.max(1e-9, rng())
    const u2 = rng()
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
  }

  const sleepNights: SleepNightLog[] = []
  const moods: MoodEntry[] = []
  const activities: ActivityEntry[] = []

  let prevLat = 35
  let prevWaso = 20
  let prevEnergy = 3.2

  for (let i = 0; i < params.nDays; i++) {
    const dk = addDaysToKey(params.startDateKey, i)
    const nextDk = addDaysToKey(dk, 1)
    const isDaycare = i % 5 < 3
    const isSick = i % 11 === 4

    const amWakeMin = Math.round(7 * 60 + 15 + randNorm() * 15)
    const amWakeTs = utcTs(dk, '00:00') + amWakeMin * 60_000

    const napStartMin = Math.round(12 * 60 + 45 + randNorm() * 15)
    const napDur = params.pureNoise
      ? Math.round(45 + rng() * 90)
      : Math.round(50 + (i % 4) * 25 + randNorm() * 10) // sweeps ~50..135m
    const napStartTs = utcTs(dk, '00:00') + napStartMin * 60_000
    const napEndTs = napStartTs + napDur * 60_000

    const ww2ToRoom = Math.round(285 + rng() * 95) // 285..380m
    const roomTs = napEndTs + ww2ToRoom * 60_000

    let lat: number
    let waso: number
    if (params.pureNoise) {
      lat = Math.max(5, Math.round(45 + randNorm() * 20))
      waso = Math.max(0, Math.round(35 + randNorm() * 25))
    } else {
      lat = Math.max(
        5,
        Math.round(95 - 0.55 * (ww2ToRoom - 300) + (isSick ? 18 : 0) + 0.15 * (prevLat - 35) + randNorm() * 5),
      )
      // U-shaped nap duration effect around 90m + sick confounder + AR1
      const napDev = (napDur - 90) / 25
      waso = Math.max(
        0,
        Math.round(12 + 22 * napDev * napDev + (isSick ? 35 : 0) + (isDaycare ? 6 : 0) + 0.1 * prevWaso + randNorm() * 4),
      )
    }

    const asleepTs = roomTs + lat * 60_000
    const nextWakeTs = asleepTs + Math.round(580 + randNorm() * 20) * 60_000

    const events: SleepNightLog['events'] = [
      { id: `ev_${dk}_mw`, type: 'morning_wake', timestamp: amWakeTs },
      { id: `ev_${dk}_ns`, type: 'nap_start', timestamp: napStartTs, carried: false },
      { id: `ev_${dk}_ne`, type: 'nap_end', timestamp: napEndTs },
      { id: `ev_${dk}_rm`, type: 'went_to_room', timestamp: roomTs },
      { id: `ev_${dk}_as`, type: 'fell_asleep', timestamp: asleepTs, carried: lat > 45 },
    ]
    if (waso > 0) {
      const wTs = asleepTs + 240 * 60_000
      events.push({ id: `ev_${dk}_wk`, type: 'woke_up', timestamp: wTs })
      events.push({ id: `ev_${dk}_ba`, type: 'fell_asleep', timestamp: wTs + waso * 60_000, carried: waso > 20 })
    }
    events.push({ id: `ev_${dk}_nmw`, type: 'morning_wake', timestamp: nextWakeTs })

    sleepNights.push({
      id: dk,
      nightDateKey: dk,
      daySetting: isDaycare ? 'daycare' : 'home',
      isSick,
      activeDay: i % 2 === 0,
      dinnerIntake: 'normal',
      bathTime: 'none',
      moodTags: [],
      updatedAt: nextWakeTs,
      events,
    })

    prevLat = lat
    prevWaso = waso

    // Adult stream on nextDk (Day D+1)
    const hasMove = params.pureNoise ? rng() > 0.4 : waso < 45 ? rng() > 0.2 : rng() > 0.7
    if (hasMove) {
      activities.push({
        id: `act_${nextDk}`,
        dateKey: nextDk,
        timestamp: utcTs(nextDk, '15:00'),
        category: i % 3 === 0 ? 'run' : 'strength',
        subtype: i % 3 === 0 ? 'unstructured_run' : 'pushups',
        label: i % 3 === 0 ? 'Run' : 'Pushups',
        durationSec: 600,
      })
    }

    const baseAmEnergy = params.pureNoise
      ? 3 + randNorm() * 0.9
      : 4.4 - 0.025 * waso + 0.1 * (prevEnergy - 3.2) + randNorm() * 0.35
    const baseMood = params.pureNoise ? 3.2 + randNorm() * 0.8 : 3.2 + (hasMove ? 0.3 : 0) + randNorm() * 0.3

    // Uneven sampling: odd days get 6 check-ins, even days get 1 check-in
    const nCheckins = i % 2 === 1 ? 6 : 2
    let dayEnergySum = 0
    for (let k = 0; k < nCheckins; k++) {
      const hr = 8 + Math.round((k * 12) / nCheckins)
      const tags: string[] = []
      let dMood = 0
      let dEnergy = 0
      if (!params.pureNoise) {
        if (k === 1) {
          tags.push('busy_work')
          dMood += 0.1
          dEnergy -= 1.0 // Dissociation: hits energy, not mood!
        }
        if (k === nCheckins - 1) {
          tags.push('social')
          dMood += 1.0
          dEnergy += 0.8
        }
      } else if (rng() > 0.65) {
        tags.push('social')
      }

      const mVal = clampMood(baseMood + dMood + randNorm() * 0.2)
      const eVal = clampMood(baseAmEnergy + dEnergy + randNorm() * 0.2)
      dayEnergySum += eVal
      moods.push({
        id: `mood_${nextDk}_${k}`,
        dateKey: nextDk,
        timestamp: utcTs(nextDk, `${String(hr).padStart(2, '0')}:15`),
        mood: mVal,
        energy: eVal,
        tags,
      })
    }
    prevEnergy = dayEnergySum / nCheckins
  }

  return { sleepNights, moods, activities }
}

describe('Rigorous Analytics Engine (Preprocessing, Tier 0/1/2, Synthetic Ground Truth & Backward Compatibility)', () => {
  it('reconstructs canonical sleep cycles across midnight splits (Dec 3->4, Dec 7->8), legacy Nov 30, and incomplete Dec 8', () => {
    const fixture = buildRealBackupFixture()
    const report = runAnalyticsEngine(fixture, {
      timezone: 'utc',
      nowMs: utcTs('2026-12-08', '19:16'),
    })

    expect(report.tier).toBe(2)
    expect(report.completeSleepCycles).toBe(8)
    expect(report.totalSleepCycles).toBe(9)
    expect(report.adultMoodDays).toBe(8)
    expect(report.adultCheckins).toBe(32)
    expect(report.tier2.unlocked).toBe(true)
    expect(report.tier2.remainingCycles).toBe(0)

    const byKey = new Map(report.cycles.map((c) => [c.dateKey, c]))

    // Nov 30 legacy bucket
    const nov30 = byKey.get('2026-11-30')!
    expect(nov30.isCompleteNight).toBe(true)
    expect(nov30.onsetLatencyMin).toBe(87)
    expect(nov30.bedtimeWaitBeforeCarryMin).toBe(7)
    expect(nov30.bedtimeCarryMin).toBe(80)
    expect(nov30.nightSleepMin).toBe(584)
    expect(nov30.wasoMin).toBe(37)
    expect(nov30.wakingCount).toBe(1)
    expect(nov30.overnightCarryMin).toBe(16)
    expect(nov30.firstStretchMin).toBe(351)
    expect(nov30.longestStretchMin).toBe(351)
    expect(nov30.nextMorningMood).toBe(4) // Forward-aligned from Dec 1!

    // Dec 1 & Dec 2 split nights (>= 45m single waking)
    const dec01 = byKey.get('2026-12-01')!
    expect(dec01.ww1Min).toBe(292)
    expect(dec01.totalNapMin).toBe(65)
    expect(dec01.ww2ToRoomMin).toBe(310)
    expect(dec01.ww2ToSleepMin).toBe(395)
    expect(dec01.wasoMin).toBe(120)
    expect(dec01.isSplitNight).toBe(true)
    expect(dec01.total24hSleepMin).toBe(625)
    expect(dec01.total24hOpportunityMin).toBe(745)
    expect(dec01.totalDayAwakeMin).toBe(602)

    const dec02 = byKey.get('2026-12-02')!
    expect(dec02.wasoMin).toBe(99)
    expect(dec02.isSplitNight).toBe(true)
    expect(dec02.total24hOpportunityMin).toBe(760)

    // Dec 3 -> Dec 4 midnight split (23:50 woke_up in Dec 3, 00:23 carried / 00:32 asleep in Dec 4)
    const dec03 = byKey.get('2026-12-03')!
    expect(dec03.isCompleteNight).toBe(true)
    expect(dec03.nightSleepMin).toBe(569)
    expect(dec03.wasoMin).toBe(48)
    expect(dec03.wakingCount).toBe(2)
    expect(dec03.wakings[0].wasoMin).toBe(42)
    expect(dec03.wakings[0].waitBeforeCarryMin).toBe(33)
    expect(dec03.wakings[0].carryMin).toBe(9)
    expect(dec03.wakings[1].wasoMin).toBe(6)
    expect(dec03.wakings[1].solo).toBe(true)
    expect(dec03.isSplitNight).toBe(false)
    expect(dec03.nextMorningMood).toBe(4) // Forward-aligned from Dec 4 morning!

    // Dec 7 -> Dec 8 midnight split (23:55 woke_up + 23:57 carried in Dec 7, 00:20 asleep in Dec 8)
    const dec07 = byKey.get('2026-12-07')!
    expect(dec07.isCompleteNight).toBe(true)
    expect(dec07.wakingCount).toBe(3)
    expect(dec07.wasoMin).toBe(56)
    expect(dec07.overnightCarryMin).toBe(47)
    expect(dec07.wakings[0].wasoMin).toBe(25)
    expect(dec07.wakings[0].carryMin).toBe(23)

    // Dec 8 incomplete boundary night (isolated from overnight WASO/night sleep denominators!)
    const dec08 = byKey.get('2026-12-08')!
    expect(dec08.isCompleteNight).toBe(false)
    expect(dec08.incompleteReason).toBe('in_progress')
    expect(dec08.hasBedtimeOnset).toBe(true)
    expect(dec08.ww2ToRoomMin).toBe(379)
    expect(dec08.ww2ToSleepMin).toBe(404)
    expect(dec08.onsetLatencyMin).toBe(25)
    expect(dec08.nightSleepMin).toBeNull()
    expect(dec08.wasoMin).toBeNull()

    // Exact statistical ground-truth verification
    expect(report.childSleep.sleepPressure.ww2ToSleepSummary.median).toBe(395)
    const ww2Lat = report.childSleep.bivariateTests.find((t) => t.id === 'ww2_room_to_latency')!
    expect(ww2Lat.n).toBe(8)
    expect(ww2Lat.rho).toBeCloseTo(-0.881, 2)
    expect(ww2Lat.pValue).toBeLessThan(0.02)
    expect(ww2Lat.confidence).toBe('moderate')

    // Low-p recommendation engine surfaces ww2 room timing as top lever
    expect(report.childSleep.recommendations.length).toBeGreaterThanOrEqual(1)
    expect(report.childSleep.recommendations[0].pValue).toBeLessThan(0.05)
    expect(report.childSleep.recommendations[0].tier).toBe('solid')

    // Waking clock danger zones & effort series populated cleanly
    expect(report.childSleep.wakingClock.totalWakings).toBe(9)
    expect(report.childSleep.wakingClock.zeroWakingNights).toBe(2)
    expect(report.childSleep.wakingClock.peakWindowLabel).not.toBeNull()
    expect(report.childSleep.effortSeries.length).toBe(9)
    expect(report.childSleep.factorComparisons.length).toBeGreaterThanOrEqual(3)

    // Combined model & sweet spots unlocked immediately at 8 nights (no 30-night wall!)
    expect(report.tier2.sweetSpots.length).toBeGreaterThanOrEqual(2)
    const latModel8 = report.tier2.models.find((m) => m.id === 'child_latency')!
    expect(latModel8.unlocked).toBe(true)
    expect(latModel8.predictors.length).toBeGreaterThan(0)

    expect(report.childSleep.carryingBreakdown.bedtimeWaitSharePct).toBe(63)
    expect(report.childSleep.carryingBreakdown.overnightCarrySharePct).toBe(64)
    expect(report.childSleep.sleepBudget.total24hSleepSummary.median).toBe(661)

    // Adult normalization & within-day FE
    const dec04Adult = report.adultMood.days.find((d) => d.dateKey === '2026-12-04')!
    expect(dec04Adult.hasLateNightCheckin).toBe(true) // 00:45 is late_night, NOT evening!
    const socialFe = report.adultMood.tagFixedEffects.find((t) => t.tagId === 'social')!
    expect(socialFe.contrastDays).toBe(4)
    expect(socialFe.moodFeBeta!).toBeGreaterThan(0.7)
    const busyFe = report.adultMood.tagFixedEffects.find((t) => t.tagId === 'busy_work')!
    expect(busyFe.energyFeBeta!).toBeLessThan(-0.5)
    expect(busyFe.dissociationDelta!).toBeGreaterThan(0.7)

    // Cross-stream pairs explicitly include Dec 2 wipeout day
    expect(report.crossStreamPairsCount).toBe(8)
    const dec01Pair = report.crossImpact.pairs.find((p) => p.nightDateKey === '2026-12-01')!
    expect(dec01Pair.nextDateKey).toBe('2026-12-02')
    expect(dec01Pair.adultDay.hasAnyActivity).toBe(false)
    const wasoAm = report.crossImpact.bivariateTests.find((t) => t.id === 'waso_to_parent_am_energy')!
    expect(wasoAm.n).toBe(5)
    expect(wasoAm.rho).toBeLessThan(-0.8)
  })

  it('recovers synthetic ground-truth relationships, unlocks combined models at N=15 (no 30-night lock), and keeps within-day tag dissociation', () => {
    const syn = generateSyntheticDays({ nDays: 15, startDateKey: '2026-10-01', seed: 101 })
    const report = runAnalyticsEngine(syn, { timezone: 'utc' })

    expect(report.tier).toBe(2)
    expect(report.completeSleepCycles).toBe(15)
    expect(report.tier2.unlocked).toBe(true)
    expect(report.tier2.sweetSpots.length).toBeGreaterThanOrEqual(2)

    const ww2Lat = report.childSleep.bivariateTests.find((t) => t.id === 'ww2_room_to_latency')!
    expect(ww2Lat.rho).toBeLessThan(-0.6)
    expect(ww2Lat.pValue).toBeLessThan(0.01)

    const wasoAm = report.crossImpact.bivariateTests.find((t) => t.id === 'waso_to_parent_am_energy')!
    expect(wasoAm.rho).toBeLessThan(-0.5)

    const socialFe = report.adultMood.tagFixedEffects.find((t) => t.tagId === 'social')!
    const busyFe = report.adultMood.tagFixedEffects.find((t) => t.tagId === 'busy_work')!
    expect(socialFe.moodFeBeta!).toBeGreaterThan(0.6)
    expect(busyFe.energyFeBeta!).toBeLessThan(-0.6)
    expect(busyFe.dissociationDelta!).toBeGreaterThan(0.7)
  })

  it('fits rolling-origin CV Ridge, detects U-shaped sweet spots, and applies BH-FDR cleanly at N=45', () => {
    const syn = generateSyntheticDays({ nDays: 45, startDateKey: '2026-09-01', seed: 202 })
    const report = runAnalyticsEngine(syn, { timezone: 'utc' })

    expect(report.tier).toBe(2)
    expect(report.tier2.unlocked).toBe(true)
    expect(report.tier2.adultUnlocked).toBe(true)
    expect(report.tier2.fdrSignificantCount).toBeGreaterThanOrEqual(2)

    const latModel = report.tier2.models.find((m) => m.id === 'child_latency')!
    expect(latModel.unlocked).toBe(true)
    expect(latModel.cvRSquaredPct!).toBeGreaterThan(30)
    const ww2Beta = latModel.predictors.find((p) => p.featureId === 'ww2_to_room')!
    expect(ww2Beta.rawBeta).toBeLessThan(-0.2)

    const wasoModel = report.tier2.models.find((m) => m.id === 'child_waso')!
    expect(wasoModel.unlocked).toBe(true)
    const sickBeta = wasoModel.predictors.find((p) => p.featureId === 'sick')!
    expect(sickBeta.rawBeta).toBeGreaterThan(5)
    expect(sickBeta.standardizedBeta).toBeGreaterThan(0)

    const adultEModel = report.tier2.models.find((m) => m.id === 'adult_energy')!
    expect(adultEModel.unlocked).toBe(true)
    const prevWasoBeta = adultEModel.predictors.find((p) => p.featureId === 'prev_child_waso')!
    expect(prevWasoBeta.rawBeta).toBeLessThan(-0.01)

    const napSweet = report.tier2.sweetSpots.find((s) => s.id === 'sweet_spot_nap_waso')!
    expect(napSweet).toBeDefined()
    expect(napSweet.hasSignificantCurvature).toBe(true)
    expect(napSweet.quadraticPValue!).toBeLessThan(0.05)

    // BH-FDR monotonicity & range check
    const rawP = [0.001, 0.04, 0.03, 0.5]
    const adjQ = benjaminiHochbergFDR(rawP)
    expect(adjQ[0]).toBeCloseTo(0.004, 6)
    expect(adjQ[2]).toBeLessThanOrEqual(adjQ[1])
    expect(adjQ.every((q) => q >= 0 && q <= 1)).toBe(true)
  })

  it('rejects pure white noise via permutation tests, confidence grading, rolling-origin CV, and BH-FDR', () => {
    const noiseTier1 = generateSyntheticDays({
      nDays: 12,
      startDateKey: '2026-08-01',
      pureNoise: true,
      seed: 303,
    })
    const r1 = runAnalyticsEngine(noiseTier1, { timezone: 'utc' })
    expect(r1.tier).toBe(2)
    const nonEarlyT1 = r1.allInsights.filter(
      (c) => c.confidence === 'moderate' || c.confidence === 'high',
    )
    expect(nonEarlyT1).toHaveLength(0)

    const noiseTier2 = generateSyntheticDays({
      nDays: 45,
      startDateKey: '2026-06-01',
      pureNoise: true,
      seed: 404,
    })
    const r2 = runAnalyticsEngine(noiseTier2, { timezone: 'utc' })
    expect(r2.tier).toBe(2)
    expect(r2.tier2.fdrSignificantCount).toBe(0)
    const latModel = r2.tier2.models.find((m) => m.id === 'child_latency')!
    expect(latModel.cvRSquaredPct!).toBeLessThan(15)
  })

  it('handles perfect collinearity, constant columns, and missing values in Ridge + rolling-origin CV without NaN', () => {
    const X: (number | null)[][] = Array.from({ length: 30 }, (_, i) => {
      const x1 = i % 7
      const x2 = 2 * x1 + 5 // Exact collinear duplicate of x1!
      const xConst = 1 // Zero-variance constant column
      const xNull = i % 3 === 0 ? null : (i % 5) * 2
      return [x1, x2, xConst, xNull]
    })
    const y = X.map((row, i) => 10 + 3 * (row[0] ?? 0) + (i % 2))

    const fit = fitStandardizedRidge(X, y, 1.0)
    expect(fit.rawBetas.every((v) => Number.isFinite(v))).toBe(true)
    expect(fit.rawBetas[2]).toBe(0)

    const cv = rollingOriginRidgeCV(X, y)
    expect(cv).not.toBeNull()
    expect(Number.isFinite(cv!.cvRmse)).toBe(true)
    expect(Number.isFinite(cv!.cvRSquaredPct)).toBe(true)
    expect(cv!.fit.rawBetas.every((v) => Number.isFinite(v))).toBe(true)
  })

  it('handles edge cases cleanly: empty DB, Tier 0 (1-4 days), missing mood days, zero activities, duplicate tags, and missing morning_wake', () => {
    // 1. Empty DB
    const empty = runAnalyticsEngine({ sleepNights: [], moods: [], activities: [] })
    expect(empty.tier).toBe(0)
    expect(empty.allInsights).toHaveLength(0)
    expect(empty.executive.nextExperiment).toBeNull()

    // 2. Tier 0 (3 complete nights + 4 mood days -> zero statistical claims)
    const tier0Data = generateSyntheticDays({ nDays: 3, startDateKey: '2026-11-01', seed: 505 })
    const t0 = runAnalyticsEngine(tier0Data, { timezone: 'utc' })
    expect(t0.tier).toBe(0)
    expect(t0.completeSleepCycles).toBe(3)
    expect(t0.childSleep.bivariateTests).toHaveLength(0)
    expect(t0.adultMood.tagFixedEffects).toHaveLength(0)
    expect(t0.crossImpact.bivariateTests).toHaveLength(0)
    expect(t0.executive.takeaways).toHaveLength(0)
    expect(t0.executive.nextExperiment).toBeNull()

    // 3. Duplicate same-day tags, all-zero activities, and missing morning_wake before Day 2 nap
    const nightsMissingWake: SleepNightLog[] = [
      {
        id: '2026-11-10',
        nightDateKey: '2026-11-10',
        moodTags: [],
        updatedAt: utcTs('2026-11-10', '21:00'),
        events: [
          { id: 'mw1', type: 'went_to_room', timestamp: utcTs('2026-11-10', '20:00') },
          { id: 'mw2', type: 'fell_asleep', timestamp: utcTs('2026-11-10', '20:20'), carried: false },
        ],
      },
      {
        id: '2026-11-11',
        nightDateKey: '2026-11-11',
        moodTags: [],
        updatedAt: utcTs('2026-11-11', '14:00'),
        events: [
          { id: 'mw3', type: 'nap_start', timestamp: utcTs('2026-11-11', '13:00'), carried: false },
          { id: 'mw4', type: 'nap_end', timestamp: utcTs('2026-11-11', '14:15') },
        ],
      },
    ]
    const cycles = reconstructSleepCycles(nightsMissingWake, 'utc')
    const nov10 = cycles.find((c) => c.dateKey === '2026-11-10')!
    expect(nov10.isCompleteNight).toBe(false)
    expect(nov10.incompleteReason).toBe('missing_morning_wake')
    expect(nov10.nightSleepMin).toBeNull()

    const dupTagReport = runAnalyticsEngine(
      {
        sleepNights: nightsMissingWake,
        activities: [],
        moods: [
          {
            id: 'dm1',
            dateKey: '2026-11-11',
            timestamp: utcTs('2026-11-11', '09:00'),
            mood: 4,
            energy: 3,
            tags: ['social', 'social', 'outdoors'],
          },
          {
            id: 'dm2',
            dateKey: '2026-11-11',
            timestamp: utcTs('2026-11-11', '19:00'),
            mood: 4,
            energy: 3,
            tags: ['social'],
          },
        ],
      },
      { timezone: 'utc' },
    )
    expect(dupTagReport.adultMood.days[0].uniqueTags).toEqual(['outdoors', 'social'])
  })

  it('preserves schemaVersion 1 backup JSON and localStorage mirror round-trip with zero data loss', async () => {
    const fixture = buildRealBackupFixture()
    const payload = buildBackupPayload(
      fixture.activities,
      fixture.moods,
      DEFAULT_USER_SETTINGS,
      fixture.sleepNights,
    )
    const rawJson = JSON.stringify(payload)
    const validated = parseAndValidateBackup(rawJson)

    expect(validated.schemaVersion).toBe(1)
    expect(validated.app).toBe('steady-wellness')
    expect(validated.activities).toHaveLength(fixture.activities.length)
    expect(validated.moods).toHaveLength(fixture.moods.length)
    expect(validated.sleepNights).toHaveLength(fixture.sleepNights.length)

    const store = new Map<string, string>()
    ;(globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v)
      },
      removeItem: (k: string) => {
        store.delete(k)
      },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    }

    await replaceAllWellnessData({
      activities: validated.activities,
      moods: validated.moods,
      sleepNights: validated.sleepNights,
      settings: validated.settings,
    })

    expect(store.has('steady_wellness_mirror_v1')).toBe(true)
    const reloaded = await loadAllWellnessData()
    expect(reloaded.activities).toHaveLength(fixture.activities.length)
    expect(reloaded.moods).toHaveLength(fixture.moods.length)
    expect(reloaded.sleepNights).toHaveLength(fixture.sleepNights.length)

    // Re-export and compare exact event preservation
    const reExported = buildBackupPayload(
      reloaded.activities,
      reloaded.moods,
      reloaded.settings,
      reloaded.sleepNights,
    )
    const totalEventsOrig = fixture.sleepNights.reduce((s, n) => s + n.events.length, 0)
    const totalEventsRoundTrip = reExported.sleepNights!.reduce(
      (s, n) => s + n.events.length,
      0,
    )
    expect(totalEventsRoundTrip).toBe(totalEventsOrig)
  })

  it('models 15-night sleep dynamics accurately: tonightPlan, trends, nap-explained daycare gap, confounder filtering, and normalized Ridge betas', () => {
    const localTs = (day: number, hour: number, min: number) =>
      new Date(2026, 11, day, hour, min, 0, 0).getTime()

    const nights: SleepNightLog[] = []
    let evId = 1
    const mkEv = (
      type: SleepNightLog['events'][number]['type'],
      timestamp: number,
      extra?: Partial<SleepNightLog['events'][number]>,
    ) => ({
      id: `real_dyn_${evId++}`,
      type,
      timestamp,
      ...extra,
    })

    // Build 15 complete nights (Dec 1..15) + morning_wake closing Dec 15 on Dec 16 + Dec 16 nap in progress
    for (let i = 0; i < 15; i++) {
      const day = 1 + i
      const nightDateKey = `2026-12-${String(day).padStart(2, '0')}`
      const isDaycare = i % 2 === 1 // 7 daycare, 8 home
      const isEarlyWindow = i < 8 // first 8 nights entered room too early -> long latency + 2 split nights
      const isLowDayAwakeSplit = i === 1 || i === 3 || i === 5 || i === 7

      const wakeHour = isLowDayAwakeSplit ? 7 : 7
      const wakeMin = isLowDayAwakeSplit ? 50 : 5 + (i % 3) * 5
      const morningWakeTs = localTs(day, wakeHour, wakeMin)

      const napStartTs = localTs(day, isDaycare ? 12 : 13, isDaycare ? 35 : 0)
      const napDurMin = isDaycare ? 135 + (i % 3) * 5 : 65 + (i % 2) * 10
      const napEndTs = napStartTs + napDurMin * 60_000

      // Post-nap sleep floor hovers tightly around 6h 35m (395m) after nap end
      const ww2SleepMin = 390 + (i % 3) * 5
      // Room timing: earlier nights went in much earlier (~5h15m -> 75m settle); recent went in ~6h10m -> ~25m settle
      const ww2RoomMin = isEarlyWindow ? 315 + (i % 3) * 5 : 370 + (i % 2) * 5
      const wentToRoomTs = napEndTs + ww2RoomMin * 60_000
      const firstAsleepTs = napEndTs + ww2SleepMin * 60_000

      const wasoMin = isLowDayAwakeSplit ? (i <= 3 ? 65 : 35) : isEarlyWindow ? 20 : 10

      const events: SleepNightLog['events'] = [
        mkEv('morning_wake', morningWakeTs),
        mkEv('nap_start', napStartTs),
        mkEv('nap_end', napEndTs),
        mkEv('went_to_room', wentToRoomTs),
        mkEv('carried', wentToRoomTs + 10 * 60_000),
        mkEv('fell_asleep', firstAsleepTs, { carried: true }),
      ]

      if (wasoMin > 0) {
        const wokeTs = firstAsleepTs + 270 * 60_000
        events.push(mkEv('woke_up', wokeTs))
        if (wasoMin >= 20) {
          events.push(mkEv('carried', wokeTs + 5 * 60_000))
          events.push(mkEv('fell_asleep', wokeTs + wasoMin * 60_000, { carried: true }))
        } else {
          events.push(mkEv('fell_asleep', wokeTs + wasoMin * 60_000, { carried: false }))
        }
      }

      nights.push({
        id: `night_real_dyn_${nightDateKey}`,
        nightDateKey,
        events,
        daySetting: isDaycare ? 'daycare' : 'home',
        // Collinear with home setting (8 home=active, 7 daycare=quiet)
        activeDay: !isDaycare,
        dinnerIntake: i === 2 ? 'little' : 'normal',
        bathTime: i === 10 ? 'afternoon' : 'morning',
        isSick: false,
        // Sparse n=2 happy mood only on early-room-entry nights (confounded by timing + tiny n)
        bedtimeMood: i === 0 || i === 4 ? 4 : 2,
        morningMood: 3,
        moodTags: [],
        updatedAt: firstAsleepTs,
      })

      // Ensure morning wake closing night `i === 14` (Dec 15) + live Dec 16 nap in progress
      if (i === 14) {
        const dec16WakeTs = localTs(16, 7, 15)
        const dec16NapStart = localTs(16, 12, 45)
        const dec16NapEnd = dec16NapStart + 130 * 60_000
        nights.push({
          id: 'night_real_dyn_2026-12-16',
          nightDateKey: '2026-12-16',
          events: [
            mkEv('morning_wake', dec16WakeTs),
            mkEv('nap_start', dec16NapStart),
            mkEv('nap_end', dec16NapEnd),
          ],
          daySetting: 'daycare',
          activeDay: false,
          moodTags: [],
          updatedAt: dec16NapEnd,
        })
      }
    }

    const report = runAnalyticsEngine(
      { sleepNights: nights, activities: [], moods: [] },
      { timezone: 'local', nowMs: localTs(16, 16, 0), seed: 20261215 },
    )

    // 1. Tonight plan is live post-nap with concrete timestamps & calm-threshold check
    expect(report.childSleep.tonightPlan).not.toBeNull()
    expect(report.childSleep.tonightPlan?.mode).toBe('live_post_nap')
    expect(report.childSleep.tonightPlan?.targetRoomStartTs).not.toBeNull()
    expect(report.childSleep.tonightPlan?.expectedNightSleepMin).toBeGreaterThan(450)
    expect(report.childSleep.tonightPlan?.statusNote).toBeTruthy()

    // 2. Recent trend captures week-over-week improvement
    expect(report.childSleep.recentTrend).not.toBeNull()
    expect(report.childSleep.recentTrend?.latencyDeltaMin).toBeLessThan(-25)
    expect(report.childSleep.recentTrend?.recentSplitCount).toBe(0)

    // 3. Daycare vs Home gap is explained by nap duration with ~identical 24h sleep
    expect(report.childSleep.settingComparison).not.toBeNull()
    expect(report.childSleep.settingComparison?.napExplainsNightGap).toBe(true)

    // 4. Recommendations surface post-nap timing & day awake / nap budget, and exclude sparse/collinear/circular ones
    const recIds = report.childSleep.recommendations.map((r) => r.id)
    const recVars = report.childSleep.recommendations.map((r) => r.variableKey)
    expect(recVars).toContain('ww2_room_timing')
    expect(recVars).not.toContain('bedtime_mood')
    expect(recVars).not.toContain('daycare')
    expect(recVars).not.toContain('active_day')
    expect(recIds).not.toContain('rec_biv_opp24h_to_waso')

    // 5. All Tracked Factors exposes honest status for confounded & underpowered factors
    const factorById = new Map(report.childSleep.trackedFactors.map((f) => [f.id, f]))
    expect(factorById.get('daycare')?.status).toBe('confounded')
    expect(factorById.get('active_day')?.status).toBe('confounded')
    expect(factorById.get('bedtime_mood')?.status).toBe('needs_data')

    // 6. Tier 2 Ridge standardized betas are properly unit-scaled (|beta| <= 3) and deduplicate collinear pairs
    for (const model of report.tier2.models) {
      if (!model.unlocked) continue
      const featureIds = model.predictors.map((p) => p.featureId)
      expect(featureIds.includes('daycare') && featureIds.includes('active_day')).toBe(false)
      for (const pred of model.predictors) {
        expect(Math.abs(pred.standardizedBeta)).toBeLessThanOrEqual(3)
      }
    }

    // 7. Night Score Maximizer, Blueprint, Simulator, Coaching & Tier 2 child_night_score
    const ns = report.childSleep.nightScore
    expect(ns.scoredNights).toBe(15)
    expect(ns.maximizers.length).toBeGreaterThanOrEqual(1)
    const maxVars = ns.maximizers.map((m) => m.variableKey)
    expect(maxVars).not.toContain('active_day')
    expect(maxVars).not.toContain('daycare')
    expect(maxVars).not.toContain('sick')
    expect(ns.blueprint).not.toBeNull()
    expect(ns.blueprint!.bestAvgScore).toBeGreaterThan(ns.blueprint!.roughAvgScore)
    expect(ns.simulatorFactors.length).toBeGreaterThanOrEqual(2)
    expect(ns.simulatorFactors.some((f) => f.todayObservedState !== null)).toBe(true)

    expect(report.childSleep.coaching.anchors).toHaveLength(3)
    expect(report.childSleep.coaching.experiment).not.toBeNull()

    const scoreModel = report.tier2.models.find((m) => m.id === 'child_night_score')!
    expect(scoreModel).toBeDefined()
    expect(scoreModel.unlocked).toBe(true)
    expect(scoreModel.predictors.length).toBeGreaterThan(0)
    for (const pred of scoreModel.predictors) {
      expect(Number.isFinite(pred.standardizedBeta)).toBe(true)
      expect(Math.abs(pred.standardizedBeta)).toBeLessThanOrEqual(3)
    }
  })

  it('computes exact Night Score across all 8 completed nights of real backup fixture and null for incomplete night', () => {
    const fixture = buildRealBackupFixture()
    const report = runAnalyticsEngine(fixture, {
      timezone: 'utc',
      nowMs: utcTs('2026-12-08', '19:16'),
    })
    const byKey = new Map(report.cycles.map((c) => [c.dateKey, c]))

    expect(byKey.get('2026-11-30')!.nightScore).toBe(81)
    expect(byKey.get('2026-12-01')!.nightScore).toBe(71)
    expect(byKey.get('2026-12-02')!.nightScore).toBe(59)

    const dec03 = byKey.get('2026-12-03')!
    expect(dec03.nightScore).toBe(62)
    expect(dec03.nightScoreTier).toBe('fair')
    expect(dec03.nightScoreBreakdown?.nightSleepMin).toBe(569)
    expect(dec03.nightScoreBreakdown?.firstSleepDeductionMin).toBe(60)
    expect(dec03.nightScoreBreakdown?.wakingCount).toBe(2)
    expect(dec03.nightScoreBreakdown?.wakingDeductionMin).toBe(60)
    expect(dec03.nightScoreBreakdown?.effectiveSleepMin).toBe(449)
    expect(dec03.nightScoreBreakdown?.walkedWakingCount).toBe(1)
    expect(dec03.nightScoreBreakdown?.soloWakingCount).toBe(1)
    expect(dec03.nightScoreBreakdown?.bedtimeWalkMin).toBe(25)
    expect(dec03.nightScoreBreakdown?.bedtimePreWalkWaitMin).toBe(42)

    expect(byKey.get('2026-12-04')!.nightScore).toBe(100)
    expect(byKey.get('2026-12-05')!.nightScore).toBe(65)
    expect(byKey.get('2026-12-06')!.nightScore).toBe(85)
    expect(byKey.get('2026-12-07')!.nightScore).toBe(54)
    expect(byKey.get('2026-12-08')!.nightScore).toBeNull()
  })

  it('enforces Night Score invariants: 9h+ net = 100, 5h or less net = 0, linear between 5h and 9h, -1h first sleep, -30m every nightly wakeup except morning_wake', () => {
    const mkNight = (
      dateKey: string,
      events: SleepNightLog['events'],
    ): SleepNightLog => ({
      id: dateKey,
      nightDateKey: dateKey,
      moodTags: [],
      updatedAt: utcTs(dateKey, '22:00'),
      events,
    })

    // 1. 10h 30m (630m) sleep, 0 wakes -> 570m net (>= 540m) -> 100 (morning_wake excluded)
    const nOverNine = mkNight('2026-12-01', [
      { id: 's1', type: 'went_to_room', timestamp: utcTs('2026-12-01', '19:30') },
      { id: 's2', type: 'fell_asleep', timestamp: utcTs('2026-12-01', '20:30'), carried: false },
      { id: 's3', type: 'morning_wake', timestamp: utcTs('2026-12-02', '07:00') },
    ])

    // 2. Exact 10h 00m (600m) sleep, 0 wakes -> 540m net (9h) -> 100
    const nExactNine = mkNight('2026-12-03', [
      { id: 'e1', type: 'fell_asleep', timestamp: utcTs('2026-12-03', '21:00'), carried: false },
      { id: 'e2', type: 'morning_wake', timestamp: utcTs('2026-12-04', '07:00') },
    ])

    // 3. 10h 30m (630m) sleep, 1 wake -> 630 - 60 - 30 = 540m net (9h) -> 100
    const nExactWithWake = mkNight('2026-12-05', [
      { id: 'w1', type: 'fell_asleep', timestamp: utcTs('2026-12-05', '20:10'), carried: false },
      { id: 'w2', type: 'woke_up', timestamp: utcTs('2026-12-06', '02:00') },
      { id: 'w3', type: 'fell_asleep', timestamp: utcTs('2026-12-06', '02:20'), carried: false },
      { id: 'w4', type: 'morning_wake', timestamp: utcTs('2026-12-06', '07:00') },
    ])

    // 4. 8h 30m (510m) sleep, 0 wakes -> 450m net -> round((450-300)/240*100) = 63
    const nShortZeroWake = mkNight('2026-12-07', [
      { id: 'z1', type: 'fell_asleep', timestamp: utcTs('2026-12-07', '22:30'), carried: false },
      { id: 'z2', type: 'morning_wake', timestamp: utcTs('2026-12-08', '07:00') },
    ])

    // 5. 8h 30m (510m) sleep, 2 wakes (1 solo + 1 walked) -> 510 - 60 - 60 = 390m net -> round(90/240*100) = 38
    const nShortTwoWakes = mkNight('2026-12-09', [
      { id: 't1', type: 'fell_asleep', timestamp: utcTs('2026-12-09', '21:50'), carried: false },
      { id: 't2', type: 'woke_up', timestamp: utcTs('2026-12-10', '01:00') },
      { id: 't3', type: 'fell_asleep', timestamp: utcTs('2026-12-10', '01:20'), carried: false },
      { id: 't4', type: 'woke_up', timestamp: utcTs('2026-12-10', '04:00') },
      { id: 't5', type: 'carried', timestamp: utcTs('2026-12-10', '04:05'), carried: true },
      { id: 't6', type: 'fell_asleep', timestamp: utcTs('2026-12-10', '04:20'), carried: true },
      { id: 't7', type: 'morning_wake', timestamp: utcTs('2026-12-10', '07:00') },
    ])

    // 6. Exact 5h floor: 6h 00m (360m) sleep, 0 wakes -> 300m net (5h) -> 0
    const nExactFloor = mkNight('2026-12-11', [
      { id: 'f1', type: 'fell_asleep', timestamp: utcTs('2026-12-12', '01:00'), carried: false },
      { id: 'f2', type: 'morning_wake', timestamp: utcTs('2026-12-12', '07:00') },
    ])

    // 7. Below 5h floor: 1h 30m (90m) sleep, 2 wakes -> 0 net -> score 0
    const nTinyClamped = mkNight('2026-12-13', [
      { id: 'c1', type: 'fell_asleep', timestamp: utcTs('2026-12-14', '04:50'), carried: false },
      { id: 'c2', type: 'woke_up', timestamp: utcTs('2026-12-14', '05:20') },
      { id: 'c3', type: 'fell_asleep', timestamp: utcTs('2026-12-14', '05:30'), carried: false },
      { id: 'c4', type: 'woke_up', timestamp: utcTs('2026-12-14', '06:00') },
      { id: 'c5', type: 'fell_asleep', timestamp: utcTs('2026-12-14', '06:30'), carried: false },
      { id: 'c6', type: 'morning_wake', timestamp: utcTs('2026-12-14', '07:00') },
    ])

    // 8. Exact 7h midpoint: 8h 00m (480m) sleep, 0 wakes -> 420m net -> 50
    const nMidpoint = mkNight('2026-12-15', [
      { id: 'm1', type: 'fell_asleep', timestamp: utcTs('2026-12-15', '23:00'), carried: false },
      { id: 'm2', type: 'morning_wake', timestamp: utcTs('2026-12-16', '07:00') },
    ])

    const cycles = reconstructSleepCycles(
      [nOverNine, nExactNine, nExactWithWake, nShortZeroWake, nShortTwoWakes, nExactFloor, nTinyClamped, nMidpoint],
      'utc',
    )
    const byKey = new Map(cycles.map((c) => [c.dateKey, c]))

    expect(byKey.get('2026-12-01')!.nightScore).toBe(100)
    expect(byKey.get('2026-12-01')!.nightScoreBreakdown?.effectiveSleepMin).toBe(570)
    expect(byKey.get('2026-12-01')!.nightScoreBreakdown?.wakingCount).toBe(0)

    expect(byKey.get('2026-12-03')!.nightScore).toBe(100)
    expect(byKey.get('2026-12-03')!.nightScoreBreakdown?.effectiveSleepMin).toBe(540)

    expect(byKey.get('2026-12-05')!.nightScore).toBe(100)
    expect(byKey.get('2026-12-05')!.nightScoreBreakdown?.effectiveSleepMin).toBe(540)
    expect(byKey.get('2026-12-05')!.nightScoreBreakdown?.wakingDeductionMin).toBe(30)

    expect(byKey.get('2026-12-07')!.nightScore).toBe(63)
    expect(byKey.get('2026-12-07')!.nightScoreBreakdown?.effectiveSleepMin).toBe(450)

    expect(byKey.get('2026-12-09')!.nightScore).toBe(38)
    expect(byKey.get('2026-12-09')!.nightScoreTier).toBe('rough')
    expect(byKey.get('2026-12-09')!.nightScoreBreakdown?.wakingCount).toBe(2)
    expect(byKey.get('2026-12-09')!.nightScoreBreakdown?.soloWakingCount).toBe(1)
    expect(byKey.get('2026-12-09')!.nightScoreBreakdown?.walkedWakingCount).toBe(1)
    expect(byKey.get('2026-12-09')!.nightScoreBreakdown?.effectiveSleepMin).toBe(390)

    expect(byKey.get('2026-12-11')!.nightScore).toBe(0)
    expect(byKey.get('2026-12-11')!.nightScoreTier).toBe('rough')
    expect(byKey.get('2026-12-11')!.nightScoreBreakdown?.effectiveSleepMin).toBe(300)

    expect(byKey.get('2026-12-13')!.nightScore).toBe(0)
    expect(byKey.get('2026-12-13')!.nightScoreTier).toBe('rough')
    expect(byKey.get('2026-12-13')!.nightScoreBreakdown?.effectiveSleepMin).toBe(0)

    expect(byKey.get('2026-12-15')!.nightScore).toBe(50)
    expect(byKey.get('2026-12-15')!.nightScoreTier).toBe('fair')
    expect(byKey.get('2026-12-15')!.nightScoreBreakdown?.effectiveSleepMin).toBe(420)
  })

  it('recalibrates all Night Scores, averages, levers, simulator factors, and Tier 2 models immediately on every new log', () => {
    const base = buildRealBackupFixture()
    const before = runAnalyticsEngine(base, {
      timezone: 'utc',
      nowMs: utcTs('2026-12-08', '19:16'),
    })

    // Append a rough new completed night (6h 30m sleep + 2 wakes -> 270m net <= 300m -> score 0)
    const afterNights: SleepNightLog[] = [
      ...base.sleepNights,
      {
        id: '2026-12-09',
        nightDateKey: '2026-12-09',
        moodTags: [],
        updatedAt: utcTs('2026-12-10', '07:00'),
        events: [
          { id: 'r1', type: 'morning_wake', timestamp: utcTs('2026-12-09', '07:00') },
          { id: 'r2', type: 'nap_start', timestamp: utcTs('2026-12-09', '12:30'), carried: false },
          { id: 'r3', type: 'nap_end', timestamp: utcTs('2026-12-09', '14:30') },
          { id: 'r4', type: 'fell_asleep', timestamp: utcTs('2026-12-09', '23:00'), carried: false },
          { id: 'r5', type: 'woke_up', timestamp: utcTs('2026-12-10', '01:00') },
          { id: 'r6', type: 'fell_asleep', timestamp: utcTs('2026-12-10', '01:45'), carried: true },
          { id: 'r7', type: 'woke_up', timestamp: utcTs('2026-12-10', '04:00') },
          { id: 'r8', type: 'fell_asleep', timestamp: utcTs('2026-12-10', '04:45'), carried: true },
          { id: 'r9', type: 'morning_wake', timestamp: utcTs('2026-12-10', '07:00') },
        ],
      },
    ]

    const after = runAnalyticsEngine(
      { ...base, sleepNights: afterNights },
      { timezone: 'utc', nowMs: utcTs('2026-12-10', '08:00') },
    )

    // Adding Dec 9 morning_wake also completes the previously open Dec 8 night, recalibrating both
    expect(after.childSleep.nightScore.scoredNights).toBe(before.childSleep.nightScore.scoredNights + 2)
    expect(after.childSleep.nightScore.latestNight?.dateKey).toBe('2026-12-09')
    // 390m sleep - 60m - 60m = 270m net <= 300m (5h floor) -> score 0
    expect(after.childSleep.nightScore.latestNight?.score).toBe(0)
    expect(after.childSleep.nightScore.avgScore!).toBeLessThan(before.childSleep.nightScore.avgScore!)
    expect(after.childSleep.nightScore.series.length).toBe(before.childSleep.nightScore.series.length + 2)
    expect(after.tier2.models.find((m) => m.id === 'child_night_score')).toBeDefined()
  })

  it('generates live napCapGuidance when morning wake is logged prior to nap end (before nap and during live nap)', () => {
    const syn = generateSyntheticDays({ nDays: 6, startDateKey: '2026-12-01', seed: 777 })
    const todayKey = '2026-12-07'
    const morningWakeTs = utcTs(todayKey, '07:15')

    // Case A: Morning wake logged, no nap started yet
    const reportBeforeNap = runAnalyticsEngine(
      {
        sleepNights: [
          ...syn.sleepNights,
          {
            id: todayKey,
            nightDateKey: todayKey,
            moodTags: [],
            updatedAt: morningWakeTs,
            events: [{ id: 't_mw', type: 'morning_wake', timestamp: morningWakeTs }],
          },
        ],
        activities: [],
        moods: [],
      },
      { timezone: 'utc', nowMs: utcTs(todayKey, '11:00') },
    )
    expect(reportBeforeNap.childSleep.tonightPlan?.mode).toBe('live_no_nap_yet')
    expect(reportBeforeNap.childSleep.tonightPlan?.recommendedNapCapMin).not.toBeNull()
    expect(reportBeforeNap.childSleep.tonightPlan?.recommendedNapWakeByTs).toBeNull()
    expect(reportBeforeNap.childSleep.tonightPlan?.napCapGuidance).toContain('nap today')

    // Case B: Nap currently running (nap_start logged, no nap_end yet)
    const napStartTs = utcTs(todayKey, '12:50')
    const reportDuringNap = runAnalyticsEngine(
      {
        sleepNights: [
          ...syn.sleepNights,
          {
            id: todayKey,
            nightDateKey: todayKey,
            moodTags: [],
            updatedAt: napStartTs,
            events: [
              { id: 't_mw', type: 'morning_wake', timestamp: morningWakeTs },
              { id: 't_ns', type: 'nap_start', timestamp: napStartTs, carried: false },
            ],
          },
        ],
        activities: [],
        moods: [],
      },
      { timezone: 'utc', nowMs: utcTs(todayKey, '13:30') },
    )
    expect(reportDuringNap.childSleep.tonightPlan?.mode).toBe('live_no_nap_yet')
    expect(reportDuringNap.childSleep.tonightPlan?.recommendedNapCapMin).not.toBeNull()
    expect(reportDuringNap.childSleep.tonightPlan?.recommendedNapWakeByTs).not.toBeNull()
    expect(reportDuringNap.childSleep.tonightPlan?.napCapGuidance).toContain('Nap running')
  })

  it('computes 2yo sleep intelligence summaries, lag/debt features, waking phenotypes, association audit, and reverse cross-stream link', () => {
    const fixture = buildRealBackupFixture()
    // Enrich one night with new optional 2yo fields and verify backup validation preserves them
    const enrichedNights = fixture.sleepNights.map((n, idx) =>
      idx === 1
        ? {
            ...n,
            screenBeforeBed: 'none' as const,
            bedtimeSnack: true,
            napLocation: 'crib' as const,
            windDownStyle: 'massage' as const,
          }
        : n,
    )
    const rawBackup = buildBackupPayload(
      fixture.activities,
      fixture.moods,
      DEFAULT_USER_SETTINGS,
      enrichedNights,
    )
    const parsed = parseAndValidateBackup(JSON.stringify(rawBackup))
    expect(parsed.sleepNights?.[1].screenBeforeBed).toBe('none')
    expect(parsed.sleepNights?.[1].bedtimeSnack).toBe(true)
    expect(parsed.sleepNights?.[1].napLocation).toBe('crib')
    expect(parsed.sleepNights?.[1].windDownStyle).toBe('massage')

    const report = runAnalyticsEngine(
      {
        sleepNights: parsed.sleepNights ?? [],
        moods: parsed.moods,
        activities: parsed.activities,
      },
      { timezone: 'utc' },
    )

    const completed = report.cycles.filter((c) => c.isCompleteNight)
    expect(completed.length).toBeGreaterThanOrEqual(7)
    // Derived metrics populated
    expect(completed.some((c) => c.ww1Min !== null)).toBe(true)
    expect(completed.some((c) => (c.wwRatio ?? null) !== null)).toBe(true)
    expect(completed.some((c) => (c.sleepEfficiencyPct ?? null) !== null)).toBe(true)
    expect(completed.some((c) => (c.preBed24hSleepMin ?? null) !== null)).toBe(true)
    expect(completed.some((c) => (c.prior2DayAvg24hSleepMin ?? null) !== null)).toBe(true)
    expect(completed.some((c) => (c.rolling2DaySleepDebtMin ?? null) !== null)).toBe(true)
    expect(completed.some((c) => (c.wakeShiftMin ?? null) !== null)).toBe(true)

    // Waking phenotypes computed
    const wp = report.childSleep.wakingPhenotypes
    expect(wp).toBeDefined()
    expect(wp!.buckets.length).toBe(3)
    expect(wp!.totalWakings).toBeGreaterThan(0)
    expect(wp!.dominantPhenotype).not.toBeNull()

    // Association audit captures solo-nap vs walked-bedtime skill paradox
    const assoc = report.childSleep.associationAudit
    expect(assoc).toBeDefined()
    expect(assoc!.napTotal).toBeGreaterThanOrEqual(3)
    expect(assoc!.bedtimeTotal).toBeGreaterThanOrEqual(3)
    expect(assoc!.napSoloPct).toBeGreaterThan(assoc!.bedtimeSoloPct ?? 100)
    expect(assoc!.hasSkillParadox).toBe(true)

    // Sleep debt & circadian split populated
    expect(report.childSleep.sleepDebt).toBeDefined()
    expect(report.childSleep.circadianSplit).toBeDefined()
    expect(report.childSleep.circadianSplit!.weekday.count).toBeGreaterThan(0)

    // Reverse cross-stream summary
    expect(report.crossImpact.parentDayToChildNight).toBeDefined()
    if (report.crossImpact.parentDayToChildNight) {
      expect(report.crossImpact.parentDayToChildNight.pairedDays).toBeGreaterThanOrEqual(4)
    }

    // WW1 & Sleep Efficiency appear in Blueprint when complete nights exist
    const bpIds = report.childSleep.nightScore.blueprint?.rows.map((r) => r.id) ?? []
    expect(bpIds).toContain('bp_ww1')
    expect(bpIds).toContain('bp_efficiency')
  })
})
