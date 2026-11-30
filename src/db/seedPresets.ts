import type { ActivityEntry, ExercisePreset, MoodEntry, MoodScore, RunFeel } from '../types/wellness'
import { addDays, parseLocalDateKey, toLocalDateKey } from '../domain/dateUtils'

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

export const RUN_FEEL_OPTIONS: { id: RunFeel; label: string; hint: string }[] = [
  { id: 'easy', label: 'Easy breeze', hint: 'Relaxed, conversational' },
  { id: 'steady', label: 'Steady flow', hint: 'Comfortable rhythm' },
  { id: 'brisk', label: 'Good sweat', hint: 'Energizing push' },
  { id: 'restorative', label: 'Head-clearing', hint: 'Slow walk-jog reset' },
]

function makeId(prefix: string, idx: number): string {
  return `${prefix}_demo_${idx}_${Math.random().toString(36).slice(2, 7)}`
}

/**
 * Generates 24 days of realistic home workouts, unstructured runs, stretching,
 * meditation, and mood check-ins so users can explore Insights & Correlations right away.
 */
export function generateSampleDataset(todayKey: string = toLocalDateKey()): {
  activities: ActivityEntry[]
  moods: MoodEntry[]
} {
  const activities: ActivityEntry[] = []
  const moods: MoodEntry[] = []

  // Deterministic pseudo-pattern across past 24 days (including 1 freeze gap 5 days ago)
  for (let offset = 23; offset >= 0; offset--) {
    const dateKey = addDays(todayKey, -offset)
    const baseDate = parseLocalDateKey(dateKey)
    const morningTs = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 8, 30).getTime()
    const eveningTs = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 18, 15).getTime()

    // Leave offset === 5 empty to showcase automatic Streak Freeze protection!
    // Leave offset === 19 and offset === 15 as pure rest days earlier in the month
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

    // Mood check-in on almost all days (realistic positive correlation with movement + meditation + good sleep)
    if (offset !== 14) {
      let rawMood = 3.0
      let rawEnergy = 2.9
      const tags: string[] = []

      if (didRun) {
        rawMood += 0.9
        rawEnergy += 0.85
        tags.push('outdoors')
      }
      if (didStrength) {
        rawMood += 0.45
        rawEnergy += 0.5
      }
      if (didMeditate) {
        rawMood += 0.55
        tags.push('calm_morning')
      }
      if (didStretch) {
        rawMood += 0.25
      }
      if (offset % 6 === 5) {
        rawMood -= 0.7
        rawEnergy -= 0.8
        tags.push('poor_sleep')
      } else if (offset % 4 === 0) {
        rawMood += 0.35
        rawEnergy += 0.4
        tags.push('slept_well')
      }

      const clampScore = (v: number): MoodScore =>
        Math.max(1, Math.min(5, Math.round(v))) as MoodScore

      moods.push({
        id: makeId('mood', offset),
        dateKey,
        timestamp: eveningTs + 1800000,
        mood: clampScore(rawMood),
        energy: clampScore(rawEnergy),
        tags,
        note:
          didRun && didMeditate
            ? 'Clear head after run and breathing.'
            : isRestDay
              ? 'Quiet low-key day at home.'
              : undefined,
      })
    }
  }

  return { activities, moods }
}
