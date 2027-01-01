import { describe, expect, it } from 'vitest'
import { computeDailySleepForecast } from '../dailyForecast'
import { computeSleepAnalytics, flattenSleepEvents, getCurrentSleepState } from '../sleepAnalytics'
import { runAnalyticsEngine } from '../analytics'
import { generateSampleSleepNights } from '../../db/seedPresets'
import { addDays, parseLocalDateKey } from '../dateUtils'
import type { SleepNightLog } from '../../types/wellness'

function atLocal(dateKey: string, hh: number, mm: number): number {
  const dt = parseLocalDateKey(dateKey)
  dt.setHours(hh, mm, 0, 0)
  return dt.getTime()
}

describe('computeDailySleepForecast', () => {
  it('returns clean empty state when no sleep logs exist', () => {
    const todayKey = '2026-12-19'
    const sleepNights: SleepNightLog[] = []
    const sleepAnalytics = computeSleepAnalytics(sleepNights)
    const rigorousAnalytics = runAnalyticsEngine({ sleepNights, moods: [], activities: [] })
    const liveState = getCurrentSleepState([], null, atLocal(todayKey, 9, 0))

    const forecast = computeDailySleepForecast({
      todayKey,
      sleepNights,
      sleepAnalytics,
      rigorousAnalytics,
      liveState,
      nowMs: atLocal(todayKey, 9, 0),
    })

    expect(forecast.phase).toBe('empty')
    expect(forecast.bestNap.status).toBe('none')
    expect(forecast.bestBedtime.status).toBe('guide')
    expect(forecast.arc.spans).toHaveLength(0)
  })

  it('projects Best Nap window and dynamic bedtime after morning wake', () => {
    const todayKey = '2026-12-19'
    const history = generateSampleSleepNights(addDays(todayKey, -1))
    const todayLog: SleepNightLog = {
      id: todayKey,
      nightDateKey: todayKey,
      events: [{ id: 'ev_wake', type: 'morning_wake', timestamp: atLocal(todayKey, 7, 0) }],
      moodTags: [],
      updatedAt: atLocal(todayKey, 7, 0),
    }
    const sleepNights = [todayLog, ...history]
    const nowMs = atLocal(todayKey, 9, 30)
    const sleepAnalytics = computeSleepAnalytics(sleepNights)
    const rigorousAnalytics = runAnalyticsEngine({ sleepNights, moods: [], activities: [] }, { nowMs })
    const liveState = getCurrentSleepState(flattenSleepEvents(sleepNights), null, nowMs)

    const forecast = computeDailySleepForecast({
      todayKey,
      sleepNights,
      sleepAnalytics,
      rigorousAnalytics,
      liveState,
      nowMs,
    })

    expect(forecast.phase).toBe('awake')
    expect(forecast.bestNap.status).toBe('upcoming')
    expect(forecast.bestNap.targetStartTs).not.toBeNull()
    expect(forecast.bestNap.capMin).not.toBeNull()
    expect(forecast.bestNap.detail).not.toContain('Cap ≤')
    expect(forecast.bestNap.detail.toLowerCase()).toContain('target ~')
    expect(forecast.bestBedtime.status).toBe('projected')
    expect(forecast.bestBedtime.windowLabel.startsWith('~')).toBe(true)
    expect(forecast.arc.spans.some((s) => s.kind === 'nap_target')).toBe(true)
    expect(forecast.arc.spans.some((s) => s.kind === 'bedtime_target')).toBe(true)
  })

  it('switches to live wake-by cap during an active nap and exact bedtime after nap ends', () => {
    const todayKey = '2026-12-19'
    const history = generateSampleSleepNights(addDays(todayKey, -1))

    const napStartTs = atLocal(todayKey, 12, 30)
    const duringNapLog: SleepNightLog = {
      id: todayKey,
      nightDateKey: todayKey,
      events: [
        { id: 'ev_wake', type: 'morning_wake', timestamp: atLocal(todayKey, 7, 0) },
        { id: 'ev_ns', type: 'nap_start', timestamp: napStartTs, carried: false },
      ],
      moodTags: [],
      updatedAt: napStartTs,
    }
    const duringNights = [duringNapLog, ...history]
    const duringNow = atLocal(todayKey, 13, 15)
    const duringForecast = computeDailySleepForecast({
      todayKey,
      sleepNights: duringNights,
      sleepAnalytics: computeSleepAnalytics(duringNights),
      rigorousAnalytics: runAnalyticsEngine(
        { sleepNights: duringNights, moods: [], activities: [] },
        { nowMs: duringNow },
      ),
      liveState: getCurrentSleepState(flattenSleepEvents(duringNights), null, duringNow),
      nowMs: duringNow,
    })

    expect(duringForecast.phase).toBe('napping')
    expect(duringForecast.bestNap.status).toBe('live')
    expect(duringForecast.bestNap.windowLabel).toContain('Wake by')
    expect(duringForecast.bestNap.wakeByTs).not.toBeNull()
    expect(duringForecast.dayProgress.dayOutlookShort).toBeTruthy()

    const afterNapLog: SleepNightLog = {
      ...duringNapLog,
      events: [
        ...duringNapLog.events,
        { id: 'ev_ne', type: 'nap_end', timestamp: atLocal(todayKey, 14, 0) },
      ],
      updatedAt: atLocal(todayKey, 14, 0),
    }
    const afterNights = [afterNapLog, ...history]
    const afterNow = atLocal(todayKey, 15, 0)
    const afterForecast = computeDailySleepForecast({
      todayKey,
      sleepNights: afterNights,
      sleepAnalytics: computeSleepAnalytics(afterNights),
      rigorousAnalytics: runAnalyticsEngine(
        { sleepNights: afterNights, moods: [], activities: [] },
        { nowMs: afterNow },
      ),
      liveState: getCurrentSleepState(flattenSleepEvents(afterNights), null, afterNow),
      nowMs: afterNow,
    })

    expect(afterForecast.bestNap.status).toBe('done')
    expect(afterForecast.bestNap.windowLabel).toContain('1h 30m')
    expect(afterForecast.bestBedtime.status).toBe('exact')
    expect(afterForecast.bestBedtime.roomStartTs).not.toBeNull()
  })

  it('maintains asleep forecast continuity at 02:30 AM across midnight boundary', () => {
    const todayKey = '2026-12-23'
    const yesterdayKey = '2026-12-22'
    const history = generateSampleSleepNights(yesterdayKey)
    const bedtimeTs = atLocal(yesterdayKey, 21, 15)
    const eveningLog: SleepNightLog = {
      id: yesterdayKey,
      nightDateKey: yesterdayKey,
      events: [
        { id: 'ov_mw', type: 'morning_wake', timestamp: atLocal(yesterdayKey, 7, 15) },
        { id: 'ov_ns', type: 'nap_start', timestamp: atLocal(yesterdayKey, 12, 45), carried: false },
        { id: 'ov_ne', type: 'nap_end', timestamp: atLocal(yesterdayKey, 14, 15) },
        { id: 'ov_wtr', type: 'went_to_room', timestamp: atLocal(yesterdayKey, 20, 50) },
        { id: 'ov_fa', type: 'fell_asleep', timestamp: bedtimeTs, carried: true },
      ],
      moodTags: [],
      updatedAt: bedtimeTs,
    }
    const nights = [eveningLog, ...history.filter((n) => n.nightDateKey !== yesterdayKey)]
    const nowOvernight = atLocal(todayKey, 2, 30)
    const liveState = getCurrentSleepState(flattenSleepEvents(nights), null, nowOvernight)
    const forecast = computeDailySleepForecast({
      todayKey,
      sleepNights: nights,
      sleepAnalytics: computeSleepAnalytics(nights),
      rigorousAnalytics: runAnalyticsEngine(
        { sleepNights: nights, moods: [], activities: [] },
        { nowMs: nowOvernight },
      ),
      liveState,
      nowMs: nowOvernight,
    })

    expect(forecast.phase).toBe('sleeping')
    expect(forecast.bestBedtime.status).toBe('asleep')
    expect(forecast.bestBedtime.expectedAsleepTs).toBe(bedtimeTs)
    expect(forecast.bestBedtime.expectedWakeStartTs).not.toBeNull()
  })
})
