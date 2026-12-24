import { describe, expect, it } from 'vitest'
import {
  analyzeSleepNight,
  assignEventsToDisplayCycles,
  computeMedian,
  computeSleepAnalytics,
  dateAndTimeToTimestamp,
  extractContinuousFlow,
  flattenSleepEvents,
  formatNightMinutes,
  formatSleepDuration,
  getCurrentSleepState,
  timeInputToEventTimestamp,
  timeInputToNightTimestamp,
  truncateToMinute,
} from '../sleepAnalytics'
import { formatTime24h } from '../dateUtils'
import {
  buildPrescriptivePlaybook,
  computeNightQualityScore,
  formatNightMinutes24h,
  simulateTonightOutcome,
} from '../sleepOptimizer'
import { generateSampleSleepNights } from '../../db/seedPresets'
import { buildBackupPayload, parseAndValidateBackup } from '../../db/backup'
import { DEFAULT_USER_SETTINGS, loadAllWellnessData, replaceAllWellnessData } from '../../db/database'
import type { SleepNightLog } from '../../types/wellness'
import {
  type PositionedTrackItem,
  resolveNonOverlappingBlocks,
  timestampToInvertedPct,
} from '../../components/sleep/DayNightRibbon'

describe('Daughter Sleep Analytics Engine', () => {
  it('maps daytime naps on the same calendar day and post-midnight night events on the next day', () => {
    const nightKey = '2026-11-30'
    const tMorningNap = timeInputToEventTimestamp(nightKey, '10:00', 'nap_start')
    const tMorningNapEnd = timeInputToEventTimestamp(nightKey, '11:15', 'nap_end')
    const tRoom = timeInputToEventTimestamp(nightKey, '19:45', 'went_to_room')
    const tSleep = timeInputToEventTimestamp(nightKey, '20:05', 'fell_asleep')
    const tWake = timeInputToEventTimestamp(nightKey, '02:15', 'woke_up')
    const tBackAsleep = timeInputToEventTimestamp(nightKey, '02:30', 'fell_asleep')
    const tMorning = timeInputToEventTimestamp(nightKey, '06:50', 'morning_wake')

    expect(tMorningNap).toBeLessThan(tMorningNapEnd)
    expect(tMorningNapEnd).toBeLessThan(tRoom)
    expect(tRoom).toBeLessThan(tSleep)
    expect(tSleep).toBeLessThan(tWake)
    expect(tWake).toBeLessThan(tBackAsleep)
    expect(tBackAsleep).toBeLessThan(tMorning)
  })

  it('dynamically handles naps, wake windows, multiple night wakings, and carried vs solo stretches', () => {
    const prevKey = '2026-11-29'
    const prevNight: SleepNightLog = {
      id: prevKey,
      nightDateKey: prevKey,
      moodTags: [],
      updatedAt: Date.now(),
      events: [
        {
          id: 'prev_wake',
          type: 'morning_wake',
          timestamp: timeInputToNightTimestamp(prevKey, '07:00'), // 7:00 AM on 2026-11-30
        },
      ],
    }

    const nightKey = '2026-11-30'
    const night: SleepNightLog = {
      id: nightKey,
      nightDateKey: nightKey,
      moodTags: ['calm_evening', 'good_nap'],
      bedtimeMood: 3,
      morningMood: 4,
      updatedAt: Date.now(),
      events: [
        {
          id: 'n1s',
          type: 'nap_start',
          timestamp: timeInputToEventTimestamp(nightKey, '10:00', 'nap_start'),
          carried: false,
        },
        {
          id: 'n1e',
          type: 'nap_end',
          timestamp: timeInputToEventTimestamp(nightKey, '11:00', 'nap_end'),
        },
        {
          id: 'n2s',
          type: 'nap_start',
          timestamp: timeInputToEventTimestamp(nightKey, '14:30', 'nap_start'),
          carried: false,
        },
        {
          id: 'n2e',
          type: 'nap_end',
          timestamp: timeInputToEventTimestamp(nightKey, '15:30', 'nap_end'),
        },
        { id: 'e1', type: 'went_to_room', timestamp: timeInputToNightTimestamp(nightKey, '19:30') },
        { id: 'e2', type: 'carried', timestamp: timeInputToNightTimestamp(nightKey, '19:35') },
        {
          id: 'e3',
          type: 'fell_asleep',
          timestamp: timeInputToNightTimestamp(nightKey, '19:50'),
          carried: true,
        },
        { id: 'e4', type: 'woke_up', timestamp: timeInputToNightTimestamp(nightKey, '01:00') },
        {
          id: 'e5',
          type: 'fell_asleep',
          timestamp: timeInputToNightTimestamp(nightKey, '01:15'),
          carried: false,
        },
        { id: 'e6', type: 'woke_up', timestamp: timeInputToNightTimestamp(nightKey, '04:00') },
        {
          id: 'e7',
          type: 'fell_asleep',
          timestamp: timeInputToNightTimestamp(nightKey, '04:10'),
          carried: false,
        },
        { id: 'e8', type: 'morning_wake', timestamp: timeInputToNightTimestamp(nightKey, '06:40') },
      ],
    }

    const metrics = analyzeSleepNight(night, prevNight)
    expect(metrics.napCount).toBe(2)
    expect(metrics.totalNapMin).toBe(120)
    // WW1: 07:00 -> 10:00 (180m), WW2: 11:00 -> 14:30 (210m), Pre-bed WW: 15:30 -> 19:50 (260m)
    expect(metrics.wakeWindows).toHaveLength(3)
    expect(metrics.wakeWindows[0].durationMin).toBe(180)
    expect(metrics.wakeWindows[1].durationMin).toBe(210)
    expect(metrics.preBedWakeWindowMin).toBe(260)

    expect(metrics.onsetLatencyMin).toBe(20)
    expect(metrics.nightWakings).toBe(2)
    expect(metrics.sleepSegments).toHaveLength(3)
    expect(metrics.sleepSegments[0].carried).toBe(true)
    expect(metrics.sleepSegments[1].carried).toBe(false)
    expect(metrics.sleepSegments[2].carried).toBe(false)
    // 19:50->01:00 (310m) + 01:15->04:00 (165m) + 04:10->06:40 (150m) = 625m (10h 25m)
    expect(metrics.totalSleepMin).toBe(625)
    expect(metrics.longestStretchMin).toBe(310)
    expect(metrics.totalAwakeNightMin).toBe(25)
    expect(metrics.anyCarried).toBe(true)
    expect(metrics.carriedFirstSleep).toBe(true)
  })

  it('predicts context-aware next actions for the one-thumb sleep dock across phases', () => {
    const nightKey = '2026-11-30'
    const tNapStart = timeInputToEventTimestamp(nightKey, '13:00', 'nap_start')
    const napping = getCurrentSleepState(
      [{ id: '1', type: 'nap_start', timestamp: tNapStart }],
      null,
      tNapStart + 45 * 60_000,
    )
    expect(napping.phase).toBe('napping')
    expect(napping.suggestedPrimary).toBe('nap_end')
    expect(napping.elapsedMin).toBe(45)

    const tRoom = timeInputToNightTimestamp(nightKey, '19:30')
    const inRoom = getCurrentSleepState(
      [{ id: '2', type: 'went_to_room', timestamp: tRoom }],
      null,
      tRoom + 12 * 60_000,
    )
    expect(inRoom.phase).toBe('in_room')
    expect(inRoom.suggestedPrimary).toBe('fell_asleep')
    expect(inRoom.suggestedSecondary).toBe('carried')

    const tAsleep = timeInputToNightTimestamp(nightKey, '19:45')
    const asleep = getCurrentSleepState(
      [{ id: '3', type: 'fell_asleep', timestamp: tAsleep, carried: false }],
      null,
      tAsleep + 180 * 60_000,
    )
    expect(asleep.phase).toBe('asleep_night')
    expect(asleep.suggestedPrimary).toBe('woke_up')
    expect(asleep.suggestedSecondary).toBe('morning_wake')
  })

  it('computes accurate medians and formats night minutes & durations cleanly', () => {
    expect(computeMedian([10, 30, 20])).toBe(20)
    expect(computeMedian([10, 20, 30, 40])).toBe(25)
    expect(computeMedian([])).toBeNull()

    expect(formatNightMinutes(450)).toBe('7:30 PM')
    expect(formatNightMinutes(720)).toBe('12:00 AM')
    expect(formatNightMinutes(1125)).toBe('6:45 AM')
    expect(formatSleepDuration(625)).toBe('10h 25m')
    expect(formatSleepDuration(18)).toBe('18m')
  })

  it('computes wake-window sweet spot buckets and ranked multi-variable impacts on the 14-day sample dataset', () => {
    const sampleNights = generateSampleSleepNights('2026-11-30')
    expect(sampleNights).toHaveLength(14)

    const report = computeSleepAnalytics(sampleNights)
    expect(report.nightsTracked).toBe(14)
    expect(report.nightsWithSleep).toBe(14)
    expect(report.medianTotalSleepMin).not.toBeNull()
    expect(report.medianTotalNapMin).not.toBeNull()
    expect(report.medianPreBedWakeWindowMin).not.toBeNull()
    expect(report.optimalPreBedWindow).not.toBeNull()
    expect(report.wakeWindowBuckets.length).toBeGreaterThanOrEqual(2)
    expect(report.wakeWindowBuckets.some((b) => b.isSweetSpot)).toBe(true)

    expect(report.variableImpacts.length).toBeGreaterThanOrEqual(4)
    expect(report.variableImpacts.some((v) => v.category === 'wake_window')).toBe(true)
    expect(report.variableImpacts.some((v) => v.id === 'impact_state_sick')).toBe(true)
    expect(report.variableImpacts.some((v) => v.id === 'impact_state_daySetting')).toBe(true)
    expect(report.variableImpacts.some((v) => v.id === 'impact_state_dinner')).toBe(true)
    expect(report.variableImpacts.some((v) => v.id === 'impact_state_bathTime')).toBe(true)

    expect(report.dinnerBreakdown).toHaveLength(3)
    const wellBucket = report.dinnerBreakdown.find((b) => b.level === 'well')!
    const littleBucket = report.dinnerBreakdown.find((b) => b.level === 'little')!
    expect(wellBucket.nightCount).toBeGreaterThanOrEqual(3)
    expect(littleBucket.nightCount).toBeGreaterThanOrEqual(2)
    expect(wellBucket.medianNightSleepMin!).toBeGreaterThan(littleBucket.medianNightSleepMin!)
    expect(report.carriedPct).toBe(50)
  })

  it('persists and restores sleepNights via JSON backup and localStorage fallback', async () => {
    const sampleNights = generateSampleSleepNights('2026-11-30').slice(0, 3)
    const backup = buildBackupPayload([], [], DEFAULT_USER_SETTINGS, sampleNights)
    const parsed = parseAndValidateBackup(JSON.stringify(backup))
    expect(parsed.sleepNights).toHaveLength(3)
    expect(parsed.sleepNights![0].dinnerIntake).toBeDefined()
    expect(parsed.sleepNights![0].bathTime).toBeDefined()
    expect(parsed.sleepNights![0].daySetting).toBeDefined()
    expect(typeof parsed.sleepNights![0].isSick).toBe('boolean')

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
      activities: [],
      moods: [],
      sleepNights: sampleNights,
      settings: DEFAULT_USER_SETTINGS,
    })

    const loaded = await loadAllWellnessData()
    expect(loaded.sleepNights).toHaveLength(3)
    expect(loaded.sleepNights[0].events.length).toBeGreaterThan(0)
  })

  it('seamlessly pairs continuous events stored on separate calendar dates across midnight without losing data', () => {
    const nov30: SleepNightLog = {
      id: '2026-11-30',
      nightDateKey: '2026-11-30',
      moodTags: [],
      isSick: false,
      dinnerIntake: 'well',
      updatedAt: Date.now(),
      events: [
        { id: 'c1', type: 'went_to_room', timestamp: dateAndTimeToTimestamp('2026-11-30', '19:30') },
        {
          id: 'c2',
          type: 'fell_asleep',
          timestamp: dateAndTimeToTimestamp('2026-11-30', '19:50'),
          carried: false,
        },
      ],
    }

    // Overnight waking (02:15), 7:00 AM wake-up, and morning nap all stored under Dec 1 calendar date!
    const dec01: SleepNightLog = {
      id: '2026-12-01',
      nightDateKey: '2026-12-01',
      moodTags: [],
      updatedAt: Date.now(),
      events: [
        { id: 'c3', type: 'woke_up', timestamp: dateAndTimeToTimestamp('2026-12-01', '02:15') },
        {
          id: 'c4',
          type: 'fell_asleep',
          timestamp: dateAndTimeToTimestamp('2026-12-01', '02:30'),
          carried: true,
        },
        { id: 'c5', type: 'morning_wake', timestamp: dateAndTimeToTimestamp('2026-12-01', '07:00') },
        {
          id: 'c6',
          type: 'nap_start',
          timestamp: dateAndTimeToTimestamp('2026-12-01', '10:15'),
          carried: false,
        },
        { id: 'c7', type: 'nap_end', timestamp: dateAndTimeToTimestamp('2026-12-01', '11:30') },
      ],
    }

    const flat = flattenSleepEvents([nov30, dec01])
    expect(flat).toHaveLength(7)

    const flow = extractContinuousFlow(flat, dateAndTimeToTimestamp('2026-12-01', '12:00'))
    expect(flow.segments).toHaveLength(3) // 2 night stretches + 1 nap
    expect(flow.wakeBands[0].durationMin).toBe(195) // 07:00 -> 10:15 = 3h 15m

    const report = computeSleepAnalytics([nov30, dec01])
    const nov30Metrics = report.nightMetrics.find((m) => m.nightDateKey === '2026-11-30')!
    const dec01Metrics = report.nightMetrics.find((m) => m.nightDateKey === '2026-12-01')!

    // Nov 30 night: 19:50->02:15 (385m) + 02:30->07:00 (270m) = 655m (10h 55m), 1 waking, 20m onset
    expect(nov30Metrics.totalSleepMin).toBe(655)
    expect(nov30Metrics.nightWakings).toBe(1)
    expect(nov30Metrics.onsetLatencyMin).toBe(20)
    expect(nov30Metrics.dinnerIntake).toBe('well')

    // Dec 1 day: 75m nap + 3h 15m WW1 linked from 7:00 AM wake-up!
    expect(dec01Metrics.totalNapMin).toBe(75)
    expect(dec01Metrics.wakeWindows[0].durationMin).toBe(195)
  })

  it('tracks continuous walking start/stop independently of sleep and supports nap walked vs by-herself', () => {
    const nightKey = '2026-12-01'
    const tNap1Start = dateAndTimeToTimestamp(nightKey, '10:00')
    const tNap1End = dateAndTimeToTimestamp(nightKey, '11:00')
    const tNap2Start = dateAndTimeToTimestamp(nightKey, '14:30')
    const tNap2End = dateAndTimeToTimestamp(nightKey, '15:30')
    const tRoom = dateAndTimeToTimestamp(nightKey, '19:30')
    const tWalkStart = dateAndTimeToTimestamp(nightKey, '19:35')
    const tWalkStop = dateAndTimeToTimestamp(nightKey, '19:47') // Stopped walking, still awake!
    const tAsleepSolo = dateAndTimeToTimestamp(nightKey, '19:55') // Fell asleep by herself 8m later
    const tMorning = dateAndTimeToTimestamp('2026-12-02', '06:55')

    const night: SleepNightLog = {
      id: nightKey,
      nightDateKey: nightKey,
      moodTags: [],
      updatedAt: Date.now(),
      events: [
        { id: 'n1s', type: 'nap_start', timestamp: tNap1Start, carried: true }, // Walked for nap 1
        { id: 'n1e', type: 'nap_end', timestamp: tNap1End },
        { id: 'n2s', type: 'nap_start', timestamp: tNap2Start, carried: false }, // By herself for nap 2
        { id: 'n2e', type: 'nap_end', timestamp: tNap2End },
        { id: 'r1', type: 'went_to_room', timestamp: tRoom },
        { id: 'w1', type: 'carried', timestamp: tWalkStart, carried: true },
        { id: 'w2', type: 'carried_end', timestamp: tWalkStop },
        { id: 's1', type: 'fell_asleep', timestamp: tAsleepSolo, carried: false },
        { id: 'm1', type: 'morning_wake', timestamp: tMorning },
      ],
    }

    // Live state while walking
    const whileWalking = getCurrentSleepState(night.events.slice(0, 6), null, tWalkStart + 7 * 60_000)
    expect(whileWalking.phase).toBe('walking')
    expect(whileWalking.suggestedPrimary).toBe('carried_end')
    expect(whileWalking.suggestedSecondary).toBe('fell_asleep')
    expect(whileWalking.elapsedMin).toBe(7)

    // Live state after stopping walking (still awake in room!)
    const afterStoppingWalk = getCurrentSleepState(
      night.events.slice(0, 7),
      null,
      tWalkStop + 4 * 60_000,
    )
    expect(afterStoppingWalk.phase).toBe('in_room')
    expect(afterStoppingWalk.suggestedPrimary).toBe('fell_asleep')
    expect(afterStoppingWalk.suggestedSecondary).toBe('carried')

    // Continuous flow captures walking stretch separately from sleep/nap blocks
    const liveFlow = extractContinuousFlow(night.events.slice(0, 6), tWalkStart + 10 * 60_000)
    expect(liveFlow.walkingSegments).toHaveLength(1)
    expect(liveFlow.walkingSegments[0].isLive).toBe(true)
    expect(liveFlow.walkingSegments[0].durationMin).toBe(10)

    const fullFlow = extractContinuousFlow(night.events, tMorning + 10 * 60_000)
    expect(fullFlow.walkingSegments).toHaveLength(1)
    expect(fullFlow.walkingSegments[0].isLive).toBeFalsy()
    expect(fullFlow.walkingSegments[0].durationMin).toBe(12)
    const napSegments = fullFlow.segments.filter((s) => s.isNap)
    expect(napSegments).toHaveLength(2)
    expect(napSegments[0].carried).toBe(true)
    expect(napSegments[1].carried).toBe(false)

    // Night analytics records walking duration without inflating sleep, and respects solo sleep after walking ended
    const metrics = analyzeSleepNight(night, null)
    expect(metrics.totalWalkingMin).toBe(12)
    expect(metrics.walkingSegments).toHaveLength(1)
    expect(metrics.totalSleepMin).toBe(660) // 19:55 -> 06:55 = 11h
    expect(metrics.carriedFirstSleep).toBe(false)
    expect(metrics.anyCarried).toBe(true)
    expect(metrics.napSegments[0].carried).toBe(true)
    expect(metrics.napSegments[1].carried).toBe(false)
  })

  it('zeroes out seconds so displayed 24h ranges and durations always agree, and extracts inline night waking bands', () => {
    const tWalkStart = dateAndTimeToTimestamp('2026-12-01', '21:20') + 48_000
    const tAsleep1 = dateAndTimeToTimestamp('2026-12-01', '21:30') + 12_000
    const tWoke = dateAndTimeToTimestamp('2026-12-02', '02:21') + 50_000
    const tAsleep2 = dateAndTimeToTimestamp('2026-12-02', '02:50') + 5_000
    const tMorning = dateAndTimeToTimestamp('2026-12-02', '06:50') + 30_000

    expect(new Date(truncateToMinute(tWalkStart)).getSeconds()).toBe(0)
    expect(formatTime24h(tWalkStart)).toBe('21:20')
    expect(formatTime24h(tWoke)).toBe('02:21')

    const events = [
      { id: 'w1', type: 'carried' as const, timestamp: tWalkStart, carried: true },
      { id: 's1', type: 'fell_asleep' as const, timestamp: tAsleep1, carried: true },
      { id: 'wk1', type: 'woke_up' as const, timestamp: tWoke },
      { id: 's2', type: 'fell_asleep' as const, timestamp: tAsleep2, carried: false },
      { id: 'm1', type: 'morning_wake' as const, timestamp: tMorning },
    ]

    const flow = extractContinuousFlow(events, tMorning + 60 * 60_000)
    // 21:20 -> 21:30 must be 10m (not 9m due to seconds drift)
    expect(flow.walkingSegments).toHaveLength(1)
    expect(flow.walkingSegments[0].durationMin).toBe(10)
    // 21:30 -> 02:21 = 291m (4h 51m), 02:50 -> 06:50 = 240m (4h)
    expect(flow.segments).toHaveLength(2)
    expect(flow.segments[0].durationMin).toBe(291)
    expect(flow.segments[1].durationMin).toBe(240)
    // Inline night waking gap: 02:21 -> 02:50 = 29m
    expect(flow.nightWakingBands).toHaveLength(1)
    expect(flow.nightWakingBands[0].startEventId).toBe('wk1')
    expect(flow.nightWakingBands[0].endEventId).toBe('s2')
    expect(flow.nightWakingBands[0].durationMin).toBe(29)
  })

  it('scores nights 0-100, fits Ridge multivariate factor model, generates live prescriptive playbook, and simulates what-if scenarios', () => {
    expect(formatNightMinutes24h(450)).toBe('19:30')
    expect(formatNightMinutes24h(720)).toBe('00:00')
    expect(formatNightMinutes24h(1125)).toBe('06:45')

    const greatNight = computeNightQualityScore({
      totalSleepMin: 675, // 11h 15m -> 615m net (>= 540m) -> 100
      nightWakings: 0,
      totalAwakeNightMin: 0,
      longestStretchMin: 675,
      onsetLatencyMin: 14,
      carriedFirstSleep: false,
      totalWalkingMin: 0,
    })
    const roughNight = computeNightQualityScore({
      totalSleepMin: 390, // 6h 30m, 3 wakes -> 390 - 60 - 90 = 240m net (<= 300m) -> 0
      nightWakings: 3,
      totalAwakeNightMin: 60,
      longestStretchMin: 150,
      onsetLatencyMin: 34,
      carriedFirstSleep: true,
      totalWalkingMin: 25,
    })
    const midNight = computeNightQualityScore({
      totalSleepMin: 510, // 8h 30m, 2 wakes -> 510 - 60 - 60 = 390m net (6h30m) -> round(90/240*100) = 38
      nightWakings: 2,
      totalAwakeNightMin: 40,
      longestStretchMin: 200,
      onsetLatencyMin: 25,
      carriedFirstSleep: false,
      totalWalkingMin: 0,
    })
    const solidNight = computeNightQualityScore({
      totalSleepMin: 540, // 9h, 2 wakes -> 540 - 60 - 60 = 420m net (7h midpoint) -> 50
      nightWakings: 2,
      totalAwakeNightMin: 42,
      longestStretchMin: 210,
      onsetLatencyMin: 34,
      carriedFirstSleep: true,
      totalWalkingMin: 25,
    })
    expect(greatNight.score).toBe(100)
    expect(greatNight.tier).toBe('great')
    expect(roughNight.score).toBe(0)
    expect(roughNight.tier).toBe('rough')
    expect(midNight.score).toBe(38)
    expect(midNight.tier).toBe('rough')
    expect(solidNight.score).toBe(50)
    expect(solidNight.tier).toBe('fair')

    const sampleNights = generateSampleSleepNights('2026-12-03')
    const report = computeSleepAnalytics(sampleNights)
    const fm = report.factorModel

    expect(fm.ready).toBe(true)
    expect(fm.sampleNights).toBe(14)
    expect(fm.varianceExplainedPct).toBeGreaterThan(40)
    expect(fm.factors.length).toBeGreaterThanOrEqual(5)
    expect(fm.blueprint.length).toBeGreaterThanOrEqual(4)
    expect(fm.optimalBedtimeMin).not.toBeNull()
    expect(fm.optimalPreBedWwMin).not.toBeNull()

    // Sickness confounder should have negative score impact, while all controllable levers are positive-aligned
    const sickFactor = fm.factors.find((f) => f.id === 'illness')
    expect(sickFactor?.controllable).toBe(false)
    expect(sickFactor!.scoreDelta).toBeLessThan(0)
    for (const f of fm.factors.filter((x) => x.controllable)) {
      expect(f.scoreDelta).toBeGreaterThanOrEqual(0)
    }

    // Live prescriptive playbook with a nap ending today at 15:00
    const flat = flattenSleepEvents(sampleNights)
    const todayNapEnd = dateAndTimeToTimestamp('2026-12-03', '15:00')
    const eventsWithTodayNap = [
      ...flat,
      { id: 'tn1', type: 'nap_start' as const, timestamp: dateAndTimeToTimestamp('2026-12-03', '13:15') },
      { id: 'tn2', type: 'nap_end' as const, timestamp: todayNapEnd },
    ]
    const liveNow = dateAndTimeToTimestamp('2026-12-03', '17:30')
    const liveState = getCurrentSleepState(eventsWithTodayNap, null, liveNow)
    const playbook = buildPrescriptivePlaybook(report, liveState, eventsWithTodayNap, null, liveNow)

    expect(playbook.liveTargetChip).toBeTruthy()
    expect(playbook.recommendations.length).toBeGreaterThanOrEqual(3)
    expect(playbook.recommendations.some((r) => r.category === 'bedtime')).toBe(true)

    // What-If Simulator: All optimal levers must score substantially higher than all off-target
    const allOptimal = Object.fromEntries(fm.factors.map((f) => [f.id, true]))
    const allOffTarget = Object.fromEntries(fm.factors.map((f) => [f.id, false]))
    const optimalSim = simulateTonightOutcome(fm, allOptimal, 15)
    const roughSim = simulateTonightOutcome(fm, allOffTarget, 15)
    expect(optimalSim.predictedScore).toBeGreaterThan(fm.baselineScore)
    expect(optimalSim.predictedScore).toBeGreaterThan(roughSim.predictedScore + 5)
    expect(optimalSim.estWakings).toBeLessThanOrEqual(roughSim.estWakings)
  })

  it('scores Dec 01-03 accurately under the 8-hour effective-sleep formula (-1h first sleep, -30m per nightly wakeup) and aligns Playbook with What-If Simulator', () => {
    const nights: SleepNightLog[] = [
      {
        id: '2026-11-30',
        nightDateKey: '2026-11-30',
        moodTags: [],
        isSick: false,
        dinnerIntake: 'normal',
        daySetting: 'daycare',
        bathTime: 'none',
        bedtimeMood: 2,
        updatedAt: Date.now(),
        events: [
          { id: 'n0_1', type: 'went_to_room', timestamp: dateAndTimeToTimestamp('2026-11-30', '20:40') },
          { id: 'n0_2', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-11-30', '20:47'), carried: true },
          { id: 'n0_3', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-11-30', '22:07'), carried: true },
          { id: 'n0_4', type: 'woke_up', timestamp: dateAndTimeToTimestamp('2026-12-01', '03:58') },
          { id: 'n0_5', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-01', '04:19'), carried: true },
          { id: 'n0_6', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-01', '04:35'), carried: true },
          { id: 'n0_7', type: 'morning_wake', timestamp: dateAndTimeToTimestamp('2026-12-01', '08:28') },
        ],
      },
      {
        id: '2026-12-01',
        nightDateKey: '2026-12-01',
        moodTags: [],
        isSick: false,
        dinnerIntake: 'normal',
        daySetting: 'home',
        bathTime: 'none',
        bedtimeMood: 5,
        morningMood: 4,
        activeDay: true,
        updatedAt: Date.now(),
        events: [
          { id: 'n1_1', type: 'nap_start', timestamp: dateAndTimeToTimestamp('2026-12-01', '13:20'), carried: false },
          { id: 'n1_2', type: 'nap_end', timestamp: dateAndTimeToTimestamp('2026-12-01', '14:25') },
          { id: 'n1_3', type: 'went_to_room', timestamp: dateAndTimeToTimestamp('2026-12-01', '19:35') },
          { id: 'n1_4', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-01', '20:32'), carried: true },
          { id: 'n1_5', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-01', '21:00'), carried: true },
          { id: 'n1_6', type: 'woke_up', timestamp: dateAndTimeToTimestamp('2026-12-02', '01:55') },
          { id: 'n1_7', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-02', '02:25'), carried: true },
          { id: 'n1_8', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-02', '03:55'), carried: true },
          { id: 'n1_9', type: 'morning_wake', timestamp: dateAndTimeToTimestamp('2026-12-02', '08:20') },
        ],
      },
      {
        id: '2026-12-02',
        nightDateKey: '2026-12-02',
        moodTags: [],
        isSick: false,
        dinnerIntake: 'normal',
        daySetting: 'daycare',
        bathTime: 'none',
        bedtimeMood: 2,
        morningMood: 3,
        updatedAt: Date.now(),
        events: [
          { id: 'n2_1', type: 'nap_start', timestamp: dateAndTimeToTimestamp('2026-12-02', '12:45'), carried: false },
          { id: 'n2_2', type: 'nap_end', timestamp: dateAndTimeToTimestamp('2026-12-02', '14:55') },
          { id: 'n2_3', type: 'went_to_room', timestamp: dateAndTimeToTimestamp('2026-12-02', '20:24') },
          { id: 'n2_4', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-02', '21:20'), carried: true },
          { id: 'n2_5', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-02', '21:30'), carried: true },
          { id: 'n2_6', type: 'woke_up', timestamp: dateAndTimeToTimestamp('2026-12-03', '02:21') },
          { id: 'n2_7', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-03', '02:50'), carried: true },
          { id: 'n2_8', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-03', '04:00'), carried: true },
          { id: 'n2_9', type: 'morning_wake', timestamp: dateAndTimeToTimestamp('2026-12-03', '08:00') },
        ],
      },
      {
        id: '2026-12-03',
        nightDateKey: '2026-12-03',
        moodTags: ['calm_evening', 'overtired'],
        isSick: false,
        dinnerIntake: 'normal',
        daySetting: 'daycare',
        bathTime: 'morning',
        activeDay: false,
        bedtimeMood: 3,
        morningMood: 3,
        updatedAt: Date.now(),
        events: [
          { id: 'n3_1', type: 'nap_start', timestamp: dateAndTimeToTimestamp('2026-12-03', '12:40'), carried: false },
          { id: 'n3_2', type: 'nap_end', timestamp: dateAndTimeToTimestamp('2026-12-03', '14:35') },
          { id: 'n3_3', type: 'went_to_room', timestamp: dateAndTimeToTimestamp('2026-12-03', '20:10') },
          { id: 'n3_4', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-03', '20:52'), carried: true },
          { id: 'n3_5', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-03', '21:17'), carried: true },
          { id: 'n3_6', type: 'woke_up', timestamp: dateAndTimeToTimestamp('2026-12-03', '23:50') },
          { id: 'n3_7', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-04', '00:23'), carried: true },
          { id: 'n3_8', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-04', '00:32'), carried: true },
          { id: 'n3_9', type: 'woke_up', timestamp: dateAndTimeToTimestamp('2026-12-04', '04:19') },
          { id: 'n3_10', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-04', '04:25'), carried: false },
          { id: 'n3_11', type: 'morning_wake', timestamp: dateAndTimeToTimestamp('2026-12-04', '07:34') },
        ],
      },
    ]

    const report = computeSleepAnalytics(nights)
    const byDate = new Map(report.nightMetrics.map((m) => [m.nightDateKey, m]))
    const dec01 = byDate.get('2026-12-01')!
    const dec02 = byDate.get('2026-12-02')!
    const dec03 = byDate.get('2026-12-03')!

    // Dec 03 had 2 wakings (1 brief 6m solo) & only 9m overnight walking vs 70-90m overnight walking on Dec 01-02
    expect(dec03.briefSoloWakings).toBe(1)
    expect(dec03.overnightWalkingMin).toBe(9)
    expect(dec01.overnightWalkingMin).toBe(90)
    expect(dec02.overnightWalkingMin).toBe(70)
    // Exact 5h(0) to 9h+(100) linear scores:
    // Dec 01: 560m - 60m - 30m = 470m -> round(170/240*100) = 71
    // Dec 02: 531m - 60m - 30m = 441m -> round(141/240*100) = 59
    // Dec 03: 569m - 60m - 60m = 449m -> round(149/240*100) = 62
    expect(dec01.nightScore).toBe(71)
    expect(dec02.nightScore).toBe(59)
    expect(dec03.nightScore).toBe(62)

    // Factor model controllable levers must all be positive-aligned and simulator must agree with Playbook
    const fm = report.factorModel
    expect(fm.ready).toBe(true)
    for (const f of fm.factors.filter((x) => x.controllable)) {
      expect(f.scoreDelta).toBeGreaterThanOrEqual(0)
    }
    const allOpt = Object.fromEntries(fm.factors.map((f) => [f.id, true]))
    const allOff = Object.fromEntries(fm.factors.map((f) => [f.id, false]))
    const simOpt = simulateTonightOutcome(fm, allOpt, 80)
    const simOff = simulateTonightOutcome(fm, allOff, 80)
    expect(simOpt.predictedScore).toBeGreaterThanOrEqual(fm.baselineScore)
    expect(simOpt.predictedScore).toBeGreaterThanOrEqual(simOff.predictedScore)
    expect(Number.isFinite(simOpt.estWalkingMin)).toBe(true)
    expect(simOpt.estWalkingMin).toBeGreaterThanOrEqual(0)
  })

  it('inverts vertical sleep timeline coordinates so more recent events appear upwards without overlapping', () => {
    const windowStart = dateAndTimeToTimestamp('2026-12-01', '08:00')
    const windowEnd = dateAndTimeToTimestamp('2026-12-02', '08:00')
    const mid = (windowStart + windowEnd) / 2

    expect(timestampToInvertedPct(windowEnd, windowStart, windowEnd)).toBe(0)
    expect(timestampToInvertedPct(mid, windowStart, windowEnd)).toBe(50)
    expect(timestampToInvertedPct(windowStart, windowStart, windowEnd)).toBe(100)

    const trackHeightPx = 520
    const toPx = (ts: number) =>
      (timestampToInvertedPct(ts, windowStart, windowEnd) / 100) * trackHeightPx

    // Older nap block vs newer live sleep block with brief waking close together
    const olderStart = dateAndTimeToTimestamp('2026-12-01', '13:00')
    const olderEnd = dateAndTimeToTimestamp('2026-12-01', '14:15')
    const recentWokeStart = dateAndTimeToTimestamp('2026-12-02', '06:30')
    const recentWokeEnd = dateAndTimeToTimestamp('2026-12-02', '06:40')
    const newestSleepStart = dateAndTimeToTimestamp('2026-12-02', '06:40')
    const newestSleepEnd = dateAndTimeToTimestamp('2026-12-02', '07:55')

    const makeItem = (
      id: string,
      kind: PositionedTrackItem['kind'],
      startTs: number,
      endTs: number,
    ): PositionedTrackItem => {
      const top = toPx(endTs)
      const bot = toPx(startTs)
      const selection: PositionedTrackItem['selection'] =
        kind === 'sleep' || kind === 'nap'
          ? {
              kind,
              startEventId: `${id}_s`,
              endEventId: `${id}_e`,
              startTs,
              endTs,
              carried: false,
            }
          : {
              kind,
              startEventId: `${id}_s`,
              endEventId: `${id}_e`,
              startTs,
              endTs,
            }
      return {
        key: id,
        domId: id,
        kind,
        startTs,
        endTs,
        top,
        height: bot - top,
        minHeight: 44,
        durationMin: Math.round((endTs - startTs) / 60_000),
        selection,
      }
    }

    const resolved = resolveNonOverlappingBlocks(
      [
        makeItem('older_nap', 'nap', olderStart, olderEnd),
        makeItem('recent_wake', 'night_waking', recentWokeStart, recentWokeEnd),
        makeItem('newest_sleep', 'sleep', newestSleepStart, newestSleepEnd),
      ],
      trackHeightPx,
    )

    expect(resolved.map((b) => b.key)).toEqual(['newest_sleep', 'recent_wake', 'older_nap'])
    expect(resolved[0].top).toBeLessThan(resolved[1].top)
    expect(resolved[1].top).toBeLessThan(resolved[2].top)
    for (let i = 1; i < resolved.length; i++) {
      expect(resolved[i].top).toBeGreaterThanOrEqual(
        resolved[i - 1].top + resolved[i - 1].height + 4 - 1e-6,
      )
    }
  })

  it('groups midnight-crossing wakings under Night of D and forward-aligns morningMood in split-bucket logs', () => {
    const nights: SleepNightLog[] = [
      {
        id: '2026-12-10',
        nightDateKey: '2026-12-10',
        morningMood: 2, // morning of Dec 10 (after Dec 9!)
        bedtimeMood: 4,
        moodTags: [],
        updatedAt: dateAndTimeToTimestamp('2026-12-10', '22:00'),
        events: [
          { id: 'd10_mw', type: 'morning_wake', timestamp: dateAndTimeToTimestamp('2026-12-10', '07:00') },
          { id: 'd10_ns', type: 'nap_start', timestamp: dateAndTimeToTimestamp('2026-12-10', '12:45'), carried: false },
          { id: 'd10_ne', type: 'nap_end', timestamp: dateAndTimeToTimestamp('2026-12-10', '14:15') },
          { id: 'd10_wtr', type: 'went_to_room', timestamp: dateAndTimeToTimestamp('2026-12-10', '20:45') },
          { id: 'd10_fa', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-10', '21:15'), carried: true },
        ],
      },
      {
        id: '2026-12-11',
        nightDateKey: '2026-12-11',
        morningMood: 5, // morning of Dec 11 (outcome of Night Dec 10!)
        moodTags: [],
        updatedAt: dateAndTimeToTimestamp('2026-12-11', '07:30'),
        events: [
          { id: 'd11_wu', type: 'woke_up', timestamp: dateAndTimeToTimestamp('2026-12-11', '02:15') },
          { id: 'd11_ca', type: 'carried', timestamp: dateAndTimeToTimestamp('2026-12-11', '02:20'), carried: true },
          { id: 'd11_fa2', type: 'fell_asleep', timestamp: dateAndTimeToTimestamp('2026-12-11', '02:35'), carried: true },
          { id: 'd11_mw', type: 'morning_wake', timestamp: dateAndTimeToTimestamp('2026-12-11', '07:15') },
        ],
      },
    ]

    const allEvents = flattenSleepEvents(nights)
    const displayMap = assignEventsToDisplayCycles(allEvents)
    expect(displayMap.get('d10_mw')).toEqual({ cycleKey: '2026-12-10', part: 'day' })
    expect(displayMap.get('d10_ns')).toEqual({ cycleKey: '2026-12-10', part: 'day' })
    expect(displayMap.get('d10_fa')).toEqual({ cycleKey: '2026-12-10', part: 'night' })
    expect(displayMap.get('d11_wu')).toEqual({ cycleKey: '2026-12-10', part: 'night' })
    expect(displayMap.get('d11_ca')).toEqual({ cycleKey: '2026-12-10', part: 'night' })
    expect(displayMap.get('d11_fa2')).toEqual({ cycleKey: '2026-12-10', part: 'night' })
    expect(displayMap.get('d11_mw')).toEqual({ cycleKey: '2026-12-11', part: 'day' })

    const report = computeSleepAnalytics(nights)
    const dec10 = report.nightMetrics.find((m) => m.nightDateKey === '2026-12-10')!
    expect(dec10.morningMood).toBe(5)
  })
})


