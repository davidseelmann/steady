import { describe, expect, it } from 'vitest'
import { computeStreakSummary } from '../streaks'
import { computeLevelSummary, getDailyRingsStatus } from '../gamification'
import { computeCorrelationReport } from '../correlations'
import { parseAndValidateBackup } from '../../db/backup'
import { DEFAULT_USER_SETTINGS, loadAllWellnessData, replaceAllWellnessData } from '../../db/database'
import { generateSampleDataset } from '../../db/seedPresets'
import type { ActivityEntry, MoodEntry } from '../../types/wellness'

function mkAct(dateKey: string, category: ActivityEntry['category'] = 'strength'): ActivityEntry {
  return {
    id: `id_${dateKey}_${category}`,
    dateKey,
    timestamp: Date.now(),
    category,
    subtype: 'pushups',
    label: 'Pushups',
    reps: 20,
    sets: 1,
  }
}

describe('Streak & Streak Freeze Engine', () => {
  it('tracks consecutive days and preserves streak across a 1-day missed gap using courtesy freeze', () => {
    const acts = [
      mkAct('2026-11-24'),
      mkAct('2026-11-25'),
      // 2026-11-26 missed -> covered by initial 1 Streak Freeze
      mkAct('2026-11-27'),
      mkAct('2026-11-28'),
    ]
    const summary = computeStreakSummary(acts, '2026-11-28')
    expect(summary.currentStreak).toBe(4)
    expect(summary.activeToday).toBe(true)
    expect(summary.frozenDateKeys).toEqual(['2026-11-26'])
    expect(summary.freezesAvailable).toBe(0)
  })

  it('earns +1 Streak Freeze after 7 active days (capped at 2)', () => {
    const acts = [
      mkAct('2026-11-21'),
      mkAct('2026-11-22'),
      mkAct('2026-11-23'),
      mkAct('2026-11-24'),
      mkAct('2026-11-25'),
      mkAct('2026-11-26'),
      mkAct('2026-11-27'),
    ]
    const summary = computeStreakSummary(acts, '2026-11-27')
    expect(summary.currentStreak).toBe(7)
    expect(summary.freezesAvailable).toBe(2)
  })

  it('resets streak cleanly without wasting freezes if a multi-day hiatus exceeds available freezes', () => {
    const acts = [
      mkAct('2026-11-10'),
      mkAct('2026-11-11'),
      // 10-day gap
      mkAct('2026-11-22'),
      mkAct('2026-11-23'),
    ]
    const summary = computeStreakSummary(acts, '2026-11-23')
    expect(summary.currentStreak).toBe(2)
    expect(summary.freezesAvailable).toBe(1)
    expect(summary.frozenDateKeys).toEqual([])
  })

  it('protects planned rest days without consuming banked Streak Freeze shields', () => {
    const acts = [mkAct('2026-11-24'), mkAct('2026-11-25'), mkAct('2026-11-27'), mkAct('2026-11-28')]
    const summary = computeStreakSummary(acts, '2026-11-28', ['2026-11-26'])
    expect(summary.currentStreak).toBe(4)
    expect(summary.freezesAvailable).toBe(1) // Banked freeze untouched!
    expect(summary.frozenDateKeys).toEqual(['2026-11-26'])
  })
})

describe('Wellness Rings & XP Progression', () => {
  it('awards full-ring harmony bonus when Move, Restore, and Reflect all occur on same day', () => {
    const acts: ActivityEntry[] = [
      mkAct('2026-11-28', 'run'), // 30 XP
      mkAct('2026-11-28', 'meditation'), // 20 XP
    ]
    const moods: MoodEntry[] = [
      {
        id: 'm1',
        dateKey: '2026-11-28',
        timestamp: Date.now(),
        mood: 5,
        energy: 4,
        tags: ['outdoors'],
      }, // 10 XP + 25 harmony bonus = 85 XP total
    ]
    const rings = getDailyRingsStatus(acts, moods, '2026-11-28')
    expect(rings.ringsClosed).toBe(3)

    const lvl = computeLevelSummary(acts, moods)
    expect(lvl.totalXp).toBe(85)
    expect(lvl.level).toBe(1)
  })
})

describe('Mood Correlation Engine & Sample Backup', () => {
  it('computes positive run & meditation mood deltas on the sample dataset', () => {
    const { activities, moods } = generateSampleDataset('2026-11-28')
    const report = computeCorrelationReport(activities, moods)
    expect(report.isReady).toBe(true)
    expect(report.totalTrackedMoodDays).toBeGreaterThanOrEqual(20)

    const runFactor = report.factors.find((f) => f.id === 'same_day_run')
    expect(runFactor).toBeDefined()
    expect(runFactor!.moodDelta).toBeGreaterThan(0)
  })

  it('validates exported JSON backup payloads accurately', () => {
    const { activities, moods } = generateSampleDataset('2026-11-28')
    const raw = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-11-28T10:00:00Z',
      app: 'steady-wellness',
      activities,
      moods,
      settings: { id: 'singleton', userName: 'Alex', theme: 'light', customPresets: [], manualFreezeDates: [] },
    })
    const parsed = parseAndValidateBackup(raw)
    expect(parsed.activities.length).toBe(activities.length)
    expect(parsed.settings.userName).toBe('Alex')
  })

  it('persists and reloads workouts & mood check-ins locally via fallback storage when IndexedDB is absent', async () => {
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
      activities: [mkAct('2026-11-28', 'strength')],
      moods: [
        {
          id: 'm_local',
          dateKey: '2026-11-28',
          timestamp: 1000,
          mood: 4,
          energy: 4,
          tags: ['slept_well'],
        },
      ],
      settings: { ...DEFAULT_USER_SETTINGS, userName: 'David' },
    })

    const loaded = await loadAllWellnessData()
    expect(loaded.activities).toHaveLength(1)
    expect(loaded.moods).toHaveLength(1)
    expect(loaded.settings.userName).toBe('David')
  })
})
