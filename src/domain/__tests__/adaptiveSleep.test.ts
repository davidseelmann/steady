import { describe, expect, it } from 'vitest'
import { getCurrentSleepState, getHomeQuickHighlightTypes, getSmartSleepActions } from '../sleepAnalytics'
import { addDaysToKey, runAnalyticsEngine } from '../analytics'
import type { SleepNightLog } from '../../types/wellness'

function utcTs(dateKey: string, hhmm: string): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  const [hh, mm] = hhmm.split(':').map(Number)
  return Date.UTC(y, m - 1, d, hh, mm, 0, 0)
}

function buildRegimeShiftFixture(): SleepNightLog[] {
  const start = '2026-12-01'
  const nights: SleepNightLog[] = []

  // Create 25 days (24 complete nights) where:
  // - Early 12 nights (0..11): daySetting === 'home' strongly predicts calm/high score; bathTime has zero effect
  // - Recent 12 nights (12..23): bathTime === 'afternoon' strongly predicts bad/low score; daySetting has zero effect
  // - Dinner 'well' boosts score consistently across both halves
  // - Last 2 nights include 1 sick night to verify healthy7dAvg separation
  for (let i = 0; i < 25; i++) {
    const dk = addDaysToKey(start, i)
    const nextDk = addDaysToKey(start, i + 1)
    const isEarly = i < 12
    const isHome = i % 2 === 0
    const isPmBath = Math.floor(i / 2) % 2 === 1
    const ateWell = i % 3 === 0
    const isSick = i === 22

    const goodNight = isEarly
      ? isHome
      : !isPmBath

    const wakeCount = isSick ? 3 : goodNight ? 0 : 2
    const bedMin = ateWell ? '20:30' : goodNight ? '20:45' : '21:15'
    const roomMin = ateWell ? '20:05' : goodNight ? '20:15' : '20:20'
    const morningNextMin = goodNight && !isSick ? '07:20' : '06:50'

    const events: SleepNightLog['events'] = []
    if (i > 0) {
      events.push({
        id: `mw_${i}`,
        type: 'morning_wake',
        timestamp: utcTs(dk, '07:05'),
      })
    }
    if (i < 24) {
      events.push(
        { id: `ns_${i}`, type: 'nap_start', timestamp: utcTs(dk, '12:45'), carried: false },
        { id: `ne_${i}`, type: 'nap_end', timestamp: utcTs(dk, '14:15') },
        { id: `wtr_${i}`, type: 'went_to_room', timestamp: utcTs(dk, roomMin) },
        { id: `c_${i}`, type: 'carried', timestamp: utcTs(dk, '20:20'), carried: true },
        { id: `fa_${i}`, type: 'fell_asleep', timestamp: utcTs(dk, bedMin), carried: true },
      )
      if (wakeCount >= 1) {
        events.push(
          { id: `w1_${i}`, type: 'woke_up', timestamp: utcTs(nextDk, '01:00') },
          { id: `cw1_${i}`, type: 'carried', timestamp: utcTs(nextDk, '01:05'), carried: true },
          { id: `fa1_${i}`, type: 'fell_asleep', timestamp: utcTs(nextDk, '01:25'), carried: true },
        )
      }
      if (wakeCount >= 2) {
        events.push(
          { id: `w2_${i}`, type: 'woke_up', timestamp: utcTs(nextDk, '03:30') },
          { id: `cw2_${i}`, type: 'carried', timestamp: utcTs(nextDk, '03:35'), carried: true },
          { id: `fa2_${i}`, type: 'fell_asleep', timestamp: utcTs(nextDk, '04:00'), carried: true },
        )
      }
      if (wakeCount >= 3) {
        events.push(
          { id: `w3_${i}`, type: 'woke_up', timestamp: utcTs(nextDk, '05:15') },
          { id: `cw3_${i}`, type: 'carried', timestamp: utcTs(nextDk, '05:18'), carried: true },
          { id: `fa3_${i}`, type: 'fell_asleep', timestamp: utcTs(nextDk, '05:45'), carried: true },
        )
      }
      // Put closing morning wake on next day's bucket (mimics real backup)
      if (i === 23) {
        nights.push({
          id: nextDk,
          nightDateKey: nextDk,
          moodTags: [],
          updatedAt: utcTs(nextDk, morningNextMin),
          events: [{ id: `mw_final`, type: 'morning_wake', timestamp: utcTs(nextDk, morningNextMin) }],
        })
      }
    }

    if (i < 24) {
      nights.push({
        id: dk,
        nightDateKey: dk,
        daySetting: isHome ? 'home' : 'daycare',
        bathTime: isPmBath ? 'afternoon' : 'none',
        dinnerIntake: ateWell ? 'well' : 'normal',
        activeDay: isHome,
        isSick,
        bedtimeMood: goodNight ? 4 : 2,
        moodTags: isEarly ? ['calm_evening'] : ['routine_change'],
        updatedAt: utcTs(dk, '22:00'),
        events,
      })
    }
  }

  return nights
}

describe('getHomeQuickHighlightTypes', () => {
  it('highlights the real next workflow actions without changing getCurrentSleepState', () => {
    const t0 = Date.UTC(2027, 0, 1, 13, 0, 0)
    const napping = getCurrentSleepState(
      [{ id: '1', type: 'nap_start', timestamp: t0, carried: false }],
      null,
      t0 + 45 * 60_000,
    )
    expect(getHomeQuickHighlightTypes(napping, t0 + 45 * 60_000)).toEqual(['nap_end'])

    const inRoom = getCurrentSleepState(
      [{ id: '2', type: 'went_to_room', timestamp: t0 }],
      null,
      t0 + 5 * 60_000,
    )
    expect(getHomeQuickHighlightTypes(inRoom, t0 + 5 * 60_000)).toEqual(['carried', 'fell_asleep'])

    const walking = getCurrentSleepState(
      [
        { id: '2', type: 'went_to_room', timestamp: t0 },
        { id: '3', type: 'carried', timestamp: t0 + 2 * 60_000, carried: true },
      ],
      null,
      t0 + 10 * 60_000,
    )
    // Legacy contract preserved
    expect(walking.suggestedPrimary).toBe('carried_end')
    // Home highlight matches real workflow
    expect(getHomeQuickHighlightTypes(walking, t0 + 10 * 60_000)).toEqual(['fell_asleep'])

    const nightWake = getCurrentSleepState(
      [{ id: '4', type: 'woke_up', timestamp: t0 }],
      null,
      t0 + 2 * 60_000,
    )
    expect(getHomeQuickHighlightTypes(nightWake, t0 + 2 * 60_000)).toEqual([
      'carried',
      'fell_asleep',
    ])

    // Early morning asleep_night highlights both morning_wake and woke_up (use local constructor so getHours() === 6)
    const tBedLocal = new Date(2027, 0, 1, 21, 30, 0).getTime()
    const t6amLocal = new Date(2027, 0, 2, 6, 15, 0).getTime()
    const asleepEarlyAm = getCurrentSleepState(
      [{ id: '5', type: 'fell_asleep', timestamp: tBedLocal, carried: true }],
      null,
      t6amLocal,
    )
    expect(getHomeQuickHighlightTypes(asleepEarlyAm, t6amLocal)).toEqual([
      'morning_wake',
      'woke_up',
    ])

    // Empty state suggests morning wake, never Start Nap
    const emptyState = getCurrentSleepState([], null, new Date(2027, 0, 1, 9, 0, 0).getTime())
    expect(emptyState.suggestedPrimary).toBe('morning_wake')
    expect(getHomeQuickHighlightTypes(emptyState, new Date(2027, 0, 1, 9, 0, 0).getTime())).toEqual([
      'morning_wake',
    ])
  })
})

describe('getSmartSleepActions', () => {
  it('returns context-aware Primary + Secondary actions and omits WW jargon', () => {
    const morningNow = new Date(2027, 0, 1, 9, 0, 0).getTime()
    const emptyState = getCurrentSleepState([], null, morningNow)
    const emptyActions = getSmartSleepActions(emptyState, false, false, morningNow)
    expect(emptyActions.primary).toEqual({ type: 'morning_wake', label: 'Up for the Day' })
    expect(emptyActions.secondary).toEqual({ type: 'nap_start', label: 'Start Nap' })

    const morningUp = getCurrentSleepState(
      [{ id: 'mw', type: 'morning_wake', timestamp: new Date(2027, 0, 1, 7, 0, 0).getTime() }],
      null,
      new Date(2027, 0, 1, 10, 0, 0).getTime(),
    )
    expect(morningUp.statusLabel).not.toContain('WW')
    expect(morningUp.statusLabel).toBe('Awake 3h')
    const awakeActions = getSmartSleepActions(
      morningUp,
      true,
      true,
      new Date(2027, 0, 1, 10, 0, 0).getTime(),
    )
    expect(awakeActions.primary.type).toBe('nap_start')
    expect(awakeActions.secondary.type).toBe('went_to_room')

    const tNap = new Date(2027, 0, 1, 13, 0, 0).getTime()
    const napping = getCurrentSleepState(
      [{ id: 'ns', type: 'nap_start', timestamp: tNap }],
      null,
      tNap + 45 * 60_000,
    )
    expect(getSmartSleepActions(napping, true, true, tNap + 45 * 60_000).primary).toEqual({
      type: 'nap_end',
      label: 'End Nap',
    })

    const tRoom = new Date(2027, 0, 1, 19, 30, 0).getTime()
    const inRoom = getCurrentSleepState(
      [{ id: 'rm', type: 'went_to_room', timestamp: tRoom }],
      null,
      tRoom + 5 * 60_000,
    )
    expect(getSmartSleepActions(inRoom, true, true, tRoom + 5 * 60_000).primary.type).toBe('fell_asleep')

    const walking = getCurrentSleepState(
      [
        { id: 'rm', type: 'went_to_room', timestamp: tRoom },
        { id: 'wk', type: 'carried', timestamp: tRoom + 2 * 60_000, carried: true },
      ],
      null,
      tRoom + 8 * 60_000,
    )
    const walkActions = getSmartSleepActions(walking, true, true, tRoom + 8 * 60_000)
    expect(walkActions.primary).toEqual({ type: 'fell_asleep', label: 'Fell Asleep' })
    expect(walkActions.secondary).toEqual({ type: 'carried_end', label: 'Put Down Awake' })
  })
})

describe('computeAdaptiveSleepSummary', () => {
  it('detects regime shift between early and recent nights and separates sick nights', () => {
    const nights = buildRegimeShiftFixture()
    const report = runAnalyticsEngine(
      { sleepNights: nights, moods: [], activities: [] },
      { timezone: 'utc', seed: 42 },
    )
    const adaptive = report.childSleep.adaptive
    expect(adaptive).toBeDefined()
    expect(adaptive!.totalScoredNights).toBe(24)

    // Sick night separation in last 7 scored nights
    expect(adaptive!.scoreLeak.recentSickCount).toBe(1)
    expect(adaptive!.scoreLeak.healthy7dAvg).not.toBeNull()
    expect(adaptive!.scoreLeak.healthy7dAvg!).toBeGreaterThan(adaptive!.scoreLeak.recent7dAvg!)

    const recentScore = adaptive!.byOutcome.night_score.recent
    const allScore = adaptive!.byOutcome.night_score.all
    expect(recentScore.length).toBeGreaterThanOrEqual(2)
    expect(allScore.length).toBeGreaterThanOrEqual(2)

    const bathRecent = recentScore.find((i) => i.variableKey === 'bath_afternoon')
    const daycareRecent = recentScore.find((i) => i.variableKey === 'day_setting')
    expect(bathRecent).toBeDefined()
    expect(bathRecent!.drift).toBe('rising')
    expect(bathRecent!.winningLabel).toBe('No PM bath')

    // Daycare was strong early and flat recently
    const daycareAll = allScore.find((i) => i.variableKey === 'day_setting')
    if (daycareAll) {
      expect(daycareAll.drift).toBe('fading')
    }
    if (daycareRecent) {
      expect(bathRecent!.adaptiveRankScore).toBeGreaterThan(daycareRecent.adaptiveRankScore)
    }

    // All 4 outcomes return structured indicators with chart payloads
    for (const outcome of ['night_score', 'wakings', 'night_sleep', 'settling'] as const) {
      const list = adaptive!.byOutcome[outcome].all
      expect(list.length).toBeGreaterThan(0)
      const first = list[0]
      expect(first.strengthPct).toBe(100)
      expect(['scatter', 'groups']).toContain(first.chart.kind)
    }
  })
})
