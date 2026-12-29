import type { ActivityEntry, MoodEntry, SleepEvent, SleepNightLog } from '../../types/wellness'
import type {
  AdultTimeOfDay,
  AnalyticsTimezone,
  CanonicalSleepCycle,
  CrossStreamPair,
  NightScoreBreakdown,
  NightScoreTier,
  NormalizedAdultDay,
  ReconstructedNap,
  ReconstructedSleepSegment,
  ReconstructedWaking,
  ReconstructedWalk,
  WakingPhenotype,
  WithinDayMoodResidual,
} from './types'

const EVENT_TYPE_PRIORITY: Record<SleepEvent['type'], number> = {
  morning_wake: 0,
  nap_start: 1,
  nap_end: 2,
  went_to_room: 3,
  woke_up: 4,
  carried: 5,
  carried_end: 6,
  fell_asleep: 7,
}

export function truncateToMinute(timestamp: number): number {
  return Math.floor(timestamp / 60_000) * 60_000
}

export function diffMinutesTruncated(startTs: number, endTs: number): number {
  return Math.round((truncateToMinute(endTs) - truncateToMinute(startTs)) / 60_000)
}

interface DateParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  weekday: number // 0 = Sun .. 6 = Sat
}

export function getDateParts(timestamp: number, timezone: AnalyticsTimezone = 'local'): DateParts {
  const dt = new Date(timestamp)
  if (timezone === 'utc') {
    return {
      year: dt.getUTCFullYear(),
      month: dt.getUTCMonth() + 1,
      day: dt.getUTCDate(),
      hour: dt.getUTCHours(),
      minute: dt.getUTCMinutes(),
      weekday: dt.getUTCDay(),
    }
  }
  return {
    year: dt.getFullYear(),
    month: dt.getMonth() + 1,
    day: dt.getDate(),
    hour: dt.getHours(),
    minute: dt.getMinutes(),
    weekday: dt.getDay(),
  }
}

export function formatDateKeyFromTimestamp(
  timestamp: number,
  timezone: AnalyticsTimezone = 'local',
): string {
  const p = getDateParts(timestamp, timezone)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`
}

export function getClockMinutes(timestamp: number, timezone: AnalyticsTimezone = 'local'): number {
  const p = getDateParts(timestamp, timezone)
  return p.hour * 60 + p.minute
}

export function addDaysToKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  dt.setUTCDate(dt.getUTCDate() + deltaDays)
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function isWeekendDateKey(dateKey: string): boolean {
  const [y, m, d] = dateKey.split('-').map(Number)
  const day = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()
  return day === 0 || day === 6
}

export function getNoonAnchorMs(dateKey: string, timezone: AnalyticsTimezone = 'local'): number {
  const [y, m, d] = dateKey.split('-').map(Number)
  if (timezone === 'utc') {
    return Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0, 0)
  }
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0).getTime()
}

export function getMinutesFromNoon(
  dateKey: string,
  timestamp: number,
  timezone: AnalyticsTimezone = 'local',
): number {
  const anchor = getNoonAnchorMs(dateKey, timezone)
  return Math.round((truncateToMinute(timestamp) - anchor) / 60_000)
}

export function resolveAdultTimeOfDay(
  timestamp: number,
  timezone: AnalyticsTimezone = 'local',
): AdultTimeOfDay {
  const { hour } = getDateParts(timestamp, timezone)
  if (hour < 5) return 'late_night'
  if (hour < 12) return 'morning'
  if (hour < 17) return 'afternoon'
  return 'evening'
}

function resolveBathTime(night: SleepNightLog | undefined): SleepNightLog['bathTime'] {
  if (!night) return undefined
  if (night.bathTime) return night.bathTime
  if (night.bathBeforeBed === true) return 'afternoon'
  if (night.bathBeforeBed === false) return 'none'
  return undefined
}

// Penalty-based Night Score: start at 100 and subtract objective penalties.
export const NIGHT_SCORE_TARGET_MIN = 600 // 10h of Total Night Sleep = no sleep penalty
export const SLEEP_SHORTFALL_PTS_PER_MIN = 0.2
export const WAKING_PENALTY_PTS = 10
export const WASO_PENALTY_PTS_PER_MIN = 0.25
export const BEDTIME_CARRY_PENALTY_PTS = 15
export const NIGHT_CARRY_PENALTY_PTS = 5
export const FALLBACK_BEDTIME_WALK_MIN = 10

export function nightScoreTierFor(score: number): NightScoreTier {
  if (score >= 85) return 'great'
  if (score >= 65) return 'good'
  if (score >= 45) return 'fair'
  return 'rough'
}

export function computeCycleNightScore(input: {
  isCompleteNight: boolean
  nightSleepMin: number | null
  wakings: Pick<ReconstructedWaking, 'wasoMin' | 'solo'>[]
  bedtimeCarryMin: number
  firstAsleepCarried: boolean | null
  onsetLatencyMin: number | null
  bedtimeWaitBeforeCarryMin: number | null
}): NightScoreBreakdown | null {
  if (!input.isCompleteNight || input.nightSleepMin === null || input.nightSleepMin <= 0) {
    return null
  }

  const wakingCount = input.wakings.length
  const wasoMin = input.wakings.reduce((sum, w) => sum + Math.max(0, w.wasoMin), 0)
  const carriedBed = input.firstAsleepCarried === true || input.bedtimeCarryMin > 0
  const carriedNightCount = input.wakings.filter((w) => !w.solo).length

  const sleepPenalty =
    SLEEP_SHORTFALL_PTS_PER_MIN * Math.max(0, NIGHT_SCORE_TARGET_MIN - input.nightSleepMin)
  const wakePenalty = WAKING_PENALTY_PTS * wakingCount + WASO_PENALTY_PTS_PER_MIN * wasoMin
  const carryPenalty =
    BEDTIME_CARRY_PENALTY_PTS * (carriedBed ? 1 : 0) + NIGHT_CARRY_PENALTY_PTS * carriedNightCount
  const rawScore = 100 - sleepPenalty - wakePenalty - carryPenalty
  const score = Math.round(Math.max(0, Math.min(100, rawScore)))
  const tier = nightScoreTierFor(score)
  const r1 = (v: number) => Math.round(v * 10) / 10

  // Retain walking/solo diagnostic metrics for Coach Studio, Blueprint, and waking audits
  const walkedWakings = input.wakings.filter((w) => !w.solo)
  const walkedWakingCount = walkedWakings.length
  const soloWakingCount = wakingCount - walkedWakingCount
  const walkedWakeAwakeMin = walkedWakings.reduce((sum, w) => sum + Math.max(0, w.wasoMin), 0)

  let bedtimeWalkMin = 0
  let bedtimeWalkEstimated = false
  if (input.bedtimeCarryMin > 0) {
    bedtimeWalkMin = input.bedtimeCarryMin
  } else if (input.firstAsleepCarried === true) {
    bedtimeWalkEstimated = true
    bedtimeWalkMin =
      input.onsetLatencyMin !== null && input.onsetLatencyMin > 0
        ? Math.min(FALLBACK_BEDTIME_WALK_MIN, input.onsetLatencyMin)
        : FALLBACK_BEDTIME_WALK_MIN
  }

  const bedtimePreWalkWaitMin =
    input.bedtimeWaitBeforeCarryMin !== null
      ? Math.max(0, input.bedtimeWaitBeforeCarryMin)
      : bedtimeWalkMin === 0 && input.onsetLatencyMin !== null
        ? Math.max(0, input.onsetLatencyMin)
        : input.onsetLatencyMin !== null
          ? Math.max(0, input.onsetLatencyMin - bedtimeWalkMin)
          : 0

  return {
    score,
    tier,
    nightSleepMin: input.nightSleepMin,
    wasoMin,
    wakingCount,
    carriedBed,
    carriedNightCount,
    sleepPenalty: r1(sleepPenalty),
    wakePenalty: r1(wakePenalty),
    carryPenalty: r1(carryPenalty),
    targetSleepMin: NIGHT_SCORE_TARGET_MIN,
    walkedWakingCount,
    soloWakingCount,
    walkedWakeAwakeMin,
    walkedWakePtsLost: r1(wakePenalty),
    bedtimeWalkMin,
    bedtimeWalkEstimated,
    bedtimePreWalkWaitMin,
    bedtimeWalkPtsLost: r1(carryPenalty),
    sleepPtsLost: r1(sleepPenalty),
    totalPenaltyPts: r1(sleepPenalty + wakePenalty + carryPenalty),
  }
}

interface InternalWaking {
  wokeEventId: string
  wokeTs: number
  carriedEventId: string | null
  carriedTs: number | null
  asleepEventId: string | null
  asleepTs: number | null
  wasoMin: number
  waitBeforeCarryMin: number | null
  carryMin: number
  solo: boolean
  endedByMorning: boolean
}

interface InternalCycleAccumulator {
  dateKey: string
  morningWakeTs: number | null
  naps: ReconstructedNap[]
  wentToRoomTs: number | null
  bedtimeCarriedTs: number | null
  bedtimeWalks: ReconstructedWalk[]
  firstAsleepTs: number | null
  firstAsleepCarried: boolean | null
  sleepSegments: ReconstructedSleepSegment[]
  wakings: InternalWaking[]
  nextMorningWakeTs: number | null
  nextMorningWakeSourceBucket: string | null
  isCompleteNight: boolean
  incompleteReason: CanonicalSleepCycle['incompleteReason']
  events: (SleepEvent & { sourceBucket: string })[]
}

/**
 * Reconstructs canonical 24h child sleep cycles from raw calendar-bucketed SleepNightLog[] records
 * via a deterministic state machine. Fixes midnight splits (e.g., Dec 3->4, Dec 7->8), preserves
 * legacy single-bucket nights (Nov 30), aligns nextMorningMood strictly forward (Night D -> AM D+1),
 * and isolates incomplete/in-progress boundary nights from completed overnight statistics.
 */
export function reconstructSleepCycles(
  nights: SleepNightLog[],
  timezone: AnalyticsTimezone = 'local',
): CanonicalSleepCycle[] {
  const seenEvents = new Map<string, SleepEvent & { sourceBucket: string }>()
  const metaByKey = new Map<string, SleepNightLog>()

  for (const night of nights) {
    metaByKey.set(night.nightDateKey, night)
    for (const ev of night.events) {
      if (!seenEvents.has(ev.id)) {
        seenEvents.set(ev.id, { ...ev, sourceBucket: night.nightDateKey })
      }
    }
  }

  const allEvents = Array.from(seenEvents.values()).sort((a, b) => {
    const dt = a.timestamp - b.timestamp
    if (dt !== 0) return dt
    return EVENT_TYPE_PRIORITY[a.type] - EVENT_TYPE_PRIORITY[b.type]
  })

  const accMap = new Map<string, InternalCycleAccumulator>()
  const getAcc = (dk: string): InternalCycleAccumulator => {
    let acc = accMap.get(dk)
    if (!acc) {
      acc = {
        dateKey: dk,
        morningWakeTs: null,
        naps: [],
        wentToRoomTs: null,
        bedtimeCarriedTs: null,
        bedtimeWalks: [],
        firstAsleepTs: null,
        firstAsleepCarried: null,
        sleepSegments: [],
        wakings: [],
        nextMorningWakeTs: null,
        nextMorningWakeSourceBucket: null,
        isCompleteNight: false,
        incompleteReason: null,
        events: [],
      }
      accMap.set(dk, acc)
    }
    return acc
  }

  let activeNightKey: string | null = null
  let lastNightEventTs: number | null = null
  let openNap: { event: SleepEvent; carried: boolean } | null = null
  let openSleep: { event: SleepEvent; carried: boolean } | null = null
  let openWalk: SleepEvent | null = null
  let openWaking: InternalWaking | null = null
  let pendingCarried = false

  const closeOpenNightAsIncomplete = (reason: 'in_progress' | 'missing_morning_wake') => {
    if (!activeNightKey) return
    const nightAcc = getAcc(activeNightKey)
    nightAcc.isCompleteNight = false
    nightAcc.incompleteReason = reason
    activeNightKey = null
    lastNightEventTs = null
    openSleep = null
    openWalk = null
    openWaking = null
    pendingCarried = false
  }

  for (const ev of allEvents) {
    const parts = getDateParts(ev.timestamp, timezone)
    const calKey = formatDateKeyFromTimestamp(ev.timestamp, timezone)
    const defaultNightKey = parts.hour < 12 ? addDaysToKey(calKey, -1) : calKey

    if (ev.type === 'morning_wake') {
      if (activeNightKey !== null) {
        // Guard against stale unclosed night from >= 2 days earlier
        const hoursSinceNight =
          lastNightEventTs !== null ? (ev.timestamp - lastNightEventTs) / 3_600_000 : 0
        if (hoursSinceNight <= 18) {
          const nightAcc = getAcc(activeNightKey)
          if (openWalk) {
            const dur = Math.max(0, diffMinutesTruncated(openWalk.timestamp, ev.timestamp))
            if (dur <= 4 * 60) {
              if (openWaking) {
                openWaking.carryMin += dur
              } else {
                nightAcc.bedtimeWalks.push({
                  startEventId: openWalk.id,
                  endEventId: ev.id,
                  startTs: truncateToMinute(openWalk.timestamp),
                  endTs: truncateToMinute(ev.timestamp),
                  durationMin: dur,
                })
              }
            }
            openWalk = null
          }
          if (openWaking) {
            const waso = Math.max(0, diffMinutesTruncated(openWaking.wokeTs, ev.timestamp))
            if (waso <= 10 * 60) {
              openWaking.asleepTs = null
              openWaking.endedByMorning = true
              openWaking.wasoMin = waso
              nightAcc.wakings.push(openWaking)
            }
            openWaking = null
          }
          if (openSleep) {
            const dur = Math.max(0, diffMinutesTruncated(openSleep.event.timestamp, ev.timestamp))
            if (dur > 0 && dur <= 16 * 60) {
              nightAcc.sleepSegments.push({
                startEventId: openSleep.event.id,
                endEventId: ev.id,
                startTs: truncateToMinute(openSleep.event.timestamp),
                endTs: truncateToMinute(ev.timestamp),
                durationMin: dur,
                carried: openSleep.carried,
              })
            }
            openSleep = null
          }
          nightAcc.nextMorningWakeTs = truncateToMinute(ev.timestamp)
          nightAcc.nextMorningWakeSourceBucket = ev.sourceBucket
          nightAcc.isCompleteNight = nightAcc.firstAsleepTs !== null && nightAcc.sleepSegments.length > 0
          nightAcc.incompleteReason = nightAcc.isCompleteNight ? null : 'no_bedtime'
          nightAcc.events.push(ev)
        } else {
          closeOpenNightAsIncomplete('missing_morning_wake')
        }
      }
      activeNightKey = null
      lastNightEventTs = null
      openNap = null
      pendingCarried = false

      const dayAcc = getAcc(calKey)
      dayAcc.morningWakeTs = truncateToMinute(ev.timestamp)
      if (!dayAcc.events.some((e) => e.id === ev.id)) {
        dayAcc.events.push(ev)
      }
      continue
    }

    if (ev.type === 'nap_start') {
      if (activeNightKey !== null && calKey > activeNightKey && parts.hour >= 8) {
        closeOpenNightAsIncomplete('missing_morning_wake')
      }
      const dayAcc = getAcc(calKey)
      dayAcc.events.push(ev)
      if (!openNap) {
        openNap = { event: ev, carried: Boolean(ev.carried) }
      }
      continue
    }

    if (ev.type === 'nap_end') {
      const dayAcc = getAcc(calKey)
      dayAcc.events.push(ev)
      if (openNap) {
        const dur = diffMinutesTruncated(openNap.event.timestamp, ev.timestamp)
        if (dur > 0 && dur <= 8 * 60) {
          dayAcc.naps.push({
            startEventId: openNap.event.id,
            endEventId: ev.id,
            startTs: truncateToMinute(openNap.event.timestamp),
            endTs: truncateToMinute(ev.timestamp),
            durationMin: dur,
            carried: openNap.carried,
          })
        }
        openNap = null
      }
      continue
    }

    // Night events: went_to_room, carried, carried_end, fell_asleep, woke_up
    const withinActiveNight =
      activeNightKey !== null &&
      lastNightEventTs !== null &&
      ev.timestamp - lastNightEventTs <= 16 * 3_600_000

    if (ev.type === 'went_to_room') {
      if (activeNightKey !== null && activeNightKey !== defaultNightKey) {
        closeOpenNightAsIncomplete('missing_morning_wake')
      }
      activeNightKey = defaultNightKey
      lastNightEventTs = ev.timestamp
      const nightAcc = getAcc(activeNightKey)
      nightAcc.events.push(ev)
      if (nightAcc.wentToRoomTs === null) {
        nightAcc.wentToRoomTs = truncateToMinute(ev.timestamp)
      }
      openNap = null
      pendingCarried = false
      continue
    }

    if (ev.type === 'carried') {
      if (!withinActiveNight || activeNightKey === null) {
        if (activeNightKey !== null) closeOpenNightAsIncomplete('missing_morning_wake')
        activeNightKey = defaultNightKey
      }
      lastNightEventTs = ev.timestamp
      const nightAcc = getAcc(activeNightKey)
      nightAcc.events.push(ev)
      if (!openWalk) {
        openWalk = ev
      }
      pendingCarried = true
      if (nightAcc.firstAsleepTs === null && nightAcc.bedtimeCarriedTs === null) {
        nightAcc.bedtimeCarriedTs = truncateToMinute(ev.timestamp)
      }
      if (openWaking && openWaking.carriedTs === null) {
        openWaking.carriedEventId = ev.id
        openWaking.carriedTs = truncateToMinute(ev.timestamp)
        openWaking.waitBeforeCarryMin = Math.max(
          0,
          diffMinutesTruncated(openWaking.wokeTs, ev.timestamp),
        )
        openWaking.solo = false
      }
      continue
    }

    if (ev.type === 'carried_end') {
      if (!withinActiveNight || activeNightKey === null) continue
      lastNightEventTs = ev.timestamp
      const nightAcc = getAcc(activeNightKey)
      nightAcc.events.push(ev)
      if (openWalk) {
        const dur = Math.max(0, diffMinutesTruncated(openWalk.timestamp, ev.timestamp))
        if (dur <= 4 * 60) {
          if (openWaking) {
            openWaking.carryMin += dur
          } else {
            nightAcc.bedtimeWalks.push({
              startEventId: openWalk.id,
              endEventId: ev.id,
              startTs: truncateToMinute(openWalk.timestamp),
              endTs: truncateToMinute(ev.timestamp),
              durationMin: dur,
            })
          }
        }
        openWalk = null
      }
      pendingCarried = false
      continue
    }

    if (ev.type === 'fell_asleep') {
      if (!withinActiveNight || activeNightKey === null) {
        if (activeNightKey !== null) closeOpenNightAsIncomplete('missing_morning_wake')
        activeNightKey = defaultNightKey
      }
      lastNightEventTs = ev.timestamp
      const nightAcc = getAcc(activeNightKey)
      nightAcc.events.push(ev)
      const wasWalkingIntoSleep = openWalk !== null
      const wasCarried =
        ev.carried !== undefined ? ev.carried : pendingCarried || wasWalkingIntoSleep
      if (openWalk) {
        const dur = Math.max(0, diffMinutesTruncated(openWalk.timestamp, ev.timestamp))
        if (dur <= 4 * 60) {
          if (openWaking) {
            openWaking.carryMin += dur
          } else {
            nightAcc.bedtimeWalks.push({
              startEventId: openWalk.id,
              endEventId: ev.id,
              startTs: truncateToMinute(openWalk.timestamp),
              endTs: truncateToMinute(ev.timestamp),
              durationMin: dur,
            })
          }
        }
        openWalk = null
      }
      if (nightAcc.firstAsleepTs === null) {
        nightAcc.firstAsleepTs = truncateToMinute(ev.timestamp)
        nightAcc.firstAsleepCarried = Boolean(wasCarried)
      }
      if (openWaking) {
        const waso = Math.max(0, diffMinutesTruncated(openWaking.wokeTs, ev.timestamp))
        if (waso <= 10 * 60) {
          openWaking.asleepEventId = ev.id
          openWaking.asleepTs = truncateToMinute(ev.timestamp)
          openWaking.wasoMin = waso
          if (wasCarried || wasWalkingIntoSleep) {
            openWaking.solo = false
          }
          nightAcc.wakings.push(openWaking)
        }
        openWaking = null
      }
      if (!openSleep) {
        openSleep = { event: ev, carried: Boolean(wasCarried) }
      }
      pendingCarried = false
      continue
    }

    if (ev.type === 'woke_up') {
      if (!withinActiveNight || activeNightKey === null) {
        if (activeNightKey !== null) closeOpenNightAsIncomplete('missing_morning_wake')
        activeNightKey = defaultNightKey
      }
      lastNightEventTs = ev.timestamp
      const nightAcc = getAcc(activeNightKey)
      nightAcc.events.push(ev)
      if (openSleep) {
        const dur = Math.max(0, diffMinutesTruncated(openSleep.event.timestamp, ev.timestamp))
        if (dur > 0 && dur <= 16 * 60) {
          nightAcc.sleepSegments.push({
            startEventId: openSleep.event.id,
            endEventId: ev.id,
            startTs: truncateToMinute(openSleep.event.timestamp),
            endTs: truncateToMinute(ev.timestamp),
            durationMin: dur,
            carried: openSleep.carried,
          })
        }
        openSleep = null
      }
      openWaking = {
        wokeEventId: ev.id,
        wokeTs: truncateToMinute(ev.timestamp),
        carriedEventId: null,
        carriedTs: null,
        asleepEventId: null,
        asleepTs: null,
        wasoMin: 0,
        waitBeforeCarryMin: null,
        carryMin: 0,
        solo: true,
        endedByMorning: false,
      }
      pendingCarried = false
    }
  }

  // Any remaining open night at the end of the event stream is an active / incomplete boundary night
  if (activeNightKey !== null) {
    closeOpenNightAsIncomplete('in_progress')
  }

  // Detect whether dataset follows legacy single-bucket morning_wake storage (like seedPresets)
  const completedAccs = Array.from(accMap.values()).filter((a) => a.isCompleteNight)
  const hasAnyModernSplitWake = completedAccs.some(
    (a) => a.nextMorningWakeSourceBucket === addDaysToKey(a.dateKey, 1),
  )

  const allKeys = new Set<string>([...accMap.keys(), ...metaByKey.keys()])
  const sortedKeys = Array.from(allKeys).sort((a, b) => a.localeCompare(b))
  const cycles: CanonicalSleepCycle[] = []

  for (const dk of sortedKeys) {
    const acc = accMap.get(dk) ?? getAcc(dk)
    const meta = metaByKey.get(dk)
    const nextDk = addDaysToKey(dk, 1)
    const nextMeta = metaByKey.get(nextDk)

    const hasMeta =
      meta !== undefined &&
      (meta.daySetting !== undefined ||
        meta.activeDay !== undefined ||
        meta.dinnerIntake !== undefined ||
        meta.bathTime !== undefined ||
        meta.bathBeforeBed !== undefined ||
        meta.isSick !== undefined ||
        meta.screenBeforeBed !== undefined ||
        meta.bedtimeSnack !== undefined ||
        meta.napLocation !== undefined ||
        meta.windDownStyle !== undefined ||
        meta.morningMood !== undefined ||
        meta.bedtimeMood !== undefined ||
        (meta.moodTags && meta.moodTags.length > 0) ||
        Boolean(meta.note?.trim()))

    const hasEvents =
      acc.events.length > 0 ||
      acc.naps.length > 0 ||
      acc.morningWakeTs !== null ||
      acc.firstAsleepTs !== null
    if (!hasEvents && !hasMeta) continue

    const napCount = acc.naps.length
    const totalNapMin = acc.naps.reduce((s, n) => s + n.durationMin, 0)
    const lastNapEndTs = napCount > 0 ? acc.naps[napCount - 1].endTs : null
    const lastNapEndClockMin =
      lastNapEndTs !== null ? getClockMinutes(lastNapEndTs, timezone) : null
    const morningWakeClockMin =
      acc.morningWakeTs !== null ? getClockMinutes(acc.morningWakeTs, timezone) : null

    const ww1Raw =
      acc.morningWakeTs !== null && napCount > 0
        ? diffMinutesTruncated(acc.morningWakeTs, acc.naps[0].startTs)
        : null
    const ww1Min = ww1Raw !== null && ww1Raw >= 30 && ww1Raw <= 14 * 60 ? ww1Raw : null

    const ww2ToRoomRaw =
      lastNapEndTs !== null && acc.wentToRoomTs !== null
        ? diffMinutesTruncated(lastNapEndTs, acc.wentToRoomTs)
        : null
    const ww2ToRoomMin =
      ww2ToRoomRaw !== null && ww2ToRoomRaw >= 30 && ww2ToRoomRaw <= 14 * 60 ? ww2ToRoomRaw : null

    const ww2ToSleepRaw =
      lastNapEndTs !== null && acc.firstAsleepTs !== null
        ? diffMinutesTruncated(lastNapEndTs, acc.firstAsleepTs)
        : null
    const ww2ToSleepMin =
      ww2ToSleepRaw !== null && ww2ToSleepRaw >= 30 && ww2ToSleepRaw <= 16 * 60
        ? ww2ToSleepRaw
        : null

    const onsetRaw =
      acc.wentToRoomTs !== null && acc.firstAsleepTs !== null
        ? diffMinutesTruncated(acc.wentToRoomTs, acc.firstAsleepTs)
        : null
    const onsetLatencyMin = onsetRaw !== null && onsetRaw >= 0 && onsetRaw <= 6 * 60 ? onsetRaw : null

    const waitRaw =
      acc.wentToRoomTs !== null && acc.bedtimeCarriedTs !== null
        ? diffMinutesTruncated(acc.wentToRoomTs, acc.bedtimeCarriedTs)
        : null
    const bedtimeWaitBeforeCarryMin =
      waitRaw !== null && waitRaw >= 0 && waitRaw <= 6 * 60 ? waitRaw : null

    const bedtimeCarryMin = acc.bedtimeWalks.reduce((s, w) => s + w.durationMin, 0)

    const isCompleteNight = acc.isCompleteNight && acc.sleepSegments.length > 0
    const hasBedtimeOnset = acc.firstAsleepTs !== null
    const incompleteReason: CanonicalSleepCycle['incompleteReason'] = isCompleteNight
      ? null
      : acc.incompleteReason ?? (hasBedtimeOnset ? 'in_progress' : 'no_bedtime')

    let nightSleepMin: number | null = null
    let longestStretchMin: number | null = null
    let firstStretchMin: number | null = null
    let wasoMin: number | null = null
    let wakingCount: number | null = null
    let maxWakingMin: number | null = null
    let isSplitNight: boolean | null = null
    let overnightCarryMin: number | null = null
    let overnightWaitBeforeCarryMin: number | null = null
    let totalCarryMin: number | null = null
    let totalParentEffortMin: number | null = null
    let total24hSleepMin: number | null = null
    let total24hOpportunityMin: number | null = null

    const bedtimeAnchorTs = acc.wentToRoomTs ?? acc.firstAsleepTs
    let totalDayAwakeMin: number | null = null
    if (acc.morningWakeTs !== null && bedtimeAnchorTs !== null) {
      const span = diffMinutesTruncated(acc.morningWakeTs, bedtimeAnchorTs)
      const awake = span - totalNapMin
      if (awake >= 180 && awake <= 18 * 60) {
        totalDayAwakeMin = awake
      }
    }

    let totalDayAwakeToSleepMin: number | null = null
    if (acc.morningWakeTs !== null && acc.firstAsleepTs !== null) {
      const spanToSleep = diffMinutesTruncated(acc.morningWakeTs, acc.firstAsleepTs)
      const awakeToSleep = spanToSleep - totalNapMin
      if (awakeToSleep >= 180 && awakeToSleep <= 19 * 60) {
        totalDayAwakeToSleepMin = awakeToSleep
      }
    }

    const reconstructedWakings: ReconstructedWaking[] = acc.wakings.map((w) => {
      const hoursAfterOnset =
        acc.firstAsleepTs !== null
          ? Math.round(((w.wokeTs - acc.firstAsleepTs) / 3_600_000) * 100) / 100
          : null
      const wokeHour = getDateParts(w.wokeTs, timezone).hour
      let phenotype: WakingPhenotype = 'mid_night'
      if (hoursAfterOnset !== null && hoursAfterOnset <= 3.7) {
        phenotype = 'early_cycle'
      } else if (
        wokeHour >= 4 &&
        wokeHour < 7 &&
        (hoursAfterOnset === null || hoursAfterOnset >= 6.5)
      ) {
        phenotype = 'early_morning'
      }
      return {
        wokeEventId: w.wokeEventId,
        wokeTs: w.wokeTs,
        wokeMinFromNoon: getMinutesFromNoon(dk, w.wokeTs, timezone),
        hoursAfterOnset,
        phenotype,
        carriedEventId: w.carriedEventId,
        carriedTs: w.carriedTs,
        asleepEventId: w.asleepEventId,
        asleepTs: w.asleepTs,
        wasoMin: w.wasoMin,
        waitBeforeCarryMin: w.waitBeforeCarryMin,
        carryMin: w.carryMin,
        solo: w.solo,
        isSplitWaking: w.wasoMin >= 45,
        endedByMorning: w.endedByMorning,
      }
    })

    const napStartClockMin =
      napCount > 0 ? getClockMinutes(acc.naps[0].startTs, timezone) : null
    const wwRatio =
      ww1Min !== null && ww1Min > 0 && ww2ToRoomMin !== null
        ? Math.round((ww2ToRoomMin / ww1Min) * 100) / 100
        : null
    let sleepEfficiencyPct: number | null = null

    if (isCompleteNight) {
      nightSleepMin = acc.sleepSegments.reduce((s, seg) => s + seg.durationMin, 0)
      longestStretchMin = acc.sleepSegments.reduce((mx, seg) => Math.max(mx, seg.durationMin), 0)
      firstStretchMin = acc.sleepSegments[0]?.durationMin ?? null
      wasoMin = reconstructedWakings.reduce((s, w) => s + w.wasoMin, 0)
      const timeInBed = nightSleepMin + wasoMin
      sleepEfficiencyPct = timeInBed > 0 ? Math.round((nightSleepMin / timeInBed) * 100) : null
      wakingCount = reconstructedWakings.length
      maxWakingMin = reconstructedWakings.reduce((mx, w) => Math.max(mx, w.wasoMin), 0)
      isSplitNight = maxWakingMin >= 45
      overnightCarryMin = reconstructedWakings.reduce((s, w) => s + w.carryMin, 0)
      totalCarryMin = bedtimeCarryMin + overnightCarryMin
      totalParentEffortMin = (onsetLatencyMin ?? 0) + wasoMin
      const waitSum = reconstructedWakings.reduce(
        (s, w) => s + (w.waitBeforeCarryMin ?? 0),
        0,
      )
      overnightWaitBeforeCarryMin = reconstructedWakings.some((w) => w.waitBeforeCarryMin !== null)
        ? waitSum
        : null
      if (napCount > 0) {
        total24hSleepMin = nightSleepMin + totalNapMin
        total24hOpportunityMin = totalNapMin + nightSleepMin + wasoMin
      }
    }

    let nextMorningMood: CanonicalSleepCycle['nextMorningMood']
    if (isCompleteNight) {
      if (acc.nextMorningWakeSourceBucket === nextDk) {
        nextMorningMood = nextMeta?.morningMood
      } else if (!hasAnyModernSplitWake && meta?.morningMood !== undefined) {
        nextMorningMood = meta.morningMood
      } else {
        nextMorningMood = nextMeta?.morningMood ?? meta?.morningMood
      }
    }

    const plottedSleepSegments: ReconstructedSleepSegment[] = isCompleteNight
      ? acc.sleepSegments.map((seg) => ({
          ...seg,
          startMinFromNoon: getMinutesFromNoon(dk, seg.startTs, timezone),
          endMinFromNoon: getMinutesFromNoon(dk, seg.endTs, timezone),
        }))
      : []

    const nightScoreBreakdown = computeCycleNightScore({
      isCompleteNight,
      nightSleepMin,
      wakings: isCompleteNight ? reconstructedWakings : [],
      bedtimeCarryMin,
      firstAsleepCarried: acc.firstAsleepCarried,
      onsetLatencyMin,
      bedtimeWaitBeforeCarryMin,
    })

    cycles.push({
      dateKey: dk,
      morningWakeTs: acc.morningWakeTs,
      morningWakeClockMin,
      naps: acc.naps,
      napCount,
      totalNapMin,
      napStartClockMin,
      lastNapEndTs,
      lastNapEndClockMin,
      ww1Min,
      wwRatio,
      wentToRoomTs: acc.wentToRoomTs,
      wentToRoomMinFromNoon:
        acc.wentToRoomTs !== null ? getMinutesFromNoon(dk, acc.wentToRoomTs, timezone) : null,
      bedtimeCarriedTs: acc.bedtimeCarriedTs,
      bedtimeWalks: acc.bedtimeWalks,
      firstAsleepTs: acc.firstAsleepTs,
      firstAsleepMinFromNoon:
        acc.firstAsleepTs !== null ? getMinutesFromNoon(dk, acc.firstAsleepTs, timezone) : null,
      firstAsleepCarried: acc.firstAsleepCarried,
      ww2ToRoomMin,
      ww2ToSleepMin,
      onsetLatencyMin,
      bedtimeWaitBeforeCarryMin,
      bedtimeCarryMin,
      sleepSegments: plottedSleepSegments,
      wakings: isCompleteNight ? reconstructedWakings : [],
      nightSleepMin,
      sleepEfficiencyPct,
      longestStretchMin,
      firstStretchMin,
      wasoMin,
      wakingCount,
      maxWakingMin,
      isSplitNight,
      overnightCarryMin,
      overnightWaitBeforeCarryMin,
      totalCarryMin,
      totalParentEffortMin,
      totalDayAwakeMin,
      totalDayAwakeToSleepMin,
      total24hSleepMin,
      total24hOpportunityMin,
      preBed24hSleepMin: null,
      prior2DayAvg24hSleepMin: null,
      rolling2DaySleepDebtMin: null,
      wakeShiftMin: null,
      bedtimeShiftMin: null,
      nextMorningWakeTs: isCompleteNight ? acc.nextMorningWakeTs : null,
      nextMorningWakeClockMin:
        isCompleteNight && acc.nextMorningWakeTs !== null
          ? getClockMinutes(acc.nextMorningWakeTs, timezone)
          : null,
      nextMorningWakeMinFromNoon:
        isCompleteNight && acc.nextMorningWakeTs !== null
          ? getMinutesFromNoon(dk, acc.nextMorningWakeTs, timezone)
          : null,
      isCompleteNight,
      hasBedtimeOnset,
      incompleteReason,
      nightScore: nightScoreBreakdown?.score ?? null,
      nightScoreTier: nightScoreBreakdown?.tier ?? null,
      nightScoreBreakdown,
      daySetting: meta?.daySetting,
      activeDay: meta?.activeDay,
      dinnerIntake: meta?.dinnerIntake,
      bathTime: resolveBathTime(meta),
      isSick: meta?.isSick,
      screenBeforeBed: meta?.screenBeforeBed,
      bedtimeSnack: meta?.bedtimeSnack,
      napLocation: meta?.napLocation,
      windDownStyle: meta?.windDownStyle,
      dayStartMorningMood: meta?.morningMood,
      bedtimeMood: meta?.bedtimeMood,
      nextMorningMood,
      moodTags: meta?.moodTags ? [...meta.moodTags] : [],
      note: meta?.note,
      isWeekend: isWeekendDateKey(dk),
      events: acc.events,
    })
  }

  // Second chronological pass: strictly causal lag/rolling sleep load, sleep debt, and circadian shift
  const completed24hVals = cycles
    .filter((c) => c.isCompleteNight && c.total24hSleepMin !== null)
    .map((c) => c.total24hSleepMin!)
    .sort((a, b) => a - b)
  const personal24hMedian =
    completed24hVals.length >= 3
      ? completed24hVals.length % 2 === 1
        ? completed24hVals[Math.floor(completed24hVals.length / 2)]
        : (completed24hVals[completed24hVals.length / 2 - 1] +
            completed24hVals[completed24hVals.length / 2]) /
          2
      : null

  const cycleByDate = new Map(cycles.map((c) => [c.dateKey, c]))
  for (const c of cycles) {
    const prev1 = cycleByDate.get(addDaysToKey(c.dateKey, -1))
    const prev2 = cycleByDate.get(addDaysToKey(c.dateKey, -2))

    if (prev1?.isCompleteNight && prev1.nightSleepMin !== null && c.napCount > 0) {
      c.preBed24hSleepMin = prev1.nightSleepMin + c.totalNapMin
    }
    if (
      prev1?.isCompleteNight &&
      prev1.total24hSleepMin !== null &&
      prev2?.isCompleteNight &&
      prev2.total24hSleepMin !== null
    ) {
      const avg2 = (prev1.total24hSleepMin + prev2.total24hSleepMin) / 2
      c.prior2DayAvg24hSleepMin = Math.round(avg2)
      if (personal24hMedian !== null) {
        c.rolling2DaySleepDebtMin = Math.round(
          2 * personal24hMedian - (prev1.total24hSleepMin + prev2.total24hSleepMin),
        )
      }
    }
    if (c.morningWakeClockMin !== null && prev1?.morningWakeClockMin !== null && prev1?.morningWakeClockMin !== undefined) {
      c.wakeShiftMin = Math.abs(c.morningWakeClockMin - prev1.morningWakeClockMin)
    }
    if (c.firstAsleepMinFromNoon !== null && prev1?.firstAsleepMinFromNoon !== null && prev1?.firstAsleepMinFromNoon !== undefined) {
      c.bedtimeShiftMin = Math.abs(c.firstAsleepMinFromNoon - prev1.firstAsleepMinFromNoon)
    }
  }

  return cycles
}

/**
 * Normalizes adult mood check-ins & activities to eliminate uneven-sampling bias
 * (days with 9 check-ins vs 1 check-in get equal weight at the day level) while also
 * computing within-day demeaned residuals for tag fixed-effects estimation.
 */
export function normalizeAdultStream(
  activities: ActivityEntry[],
  moods: MoodEntry[],
  timezone: AnalyticsTimezone = 'local',
): {
  days: NormalizedAdultDay[]
  residuals: WithinDayMoodResidual[]
  moodsByDay: Map<string, MoodEntry[]>
} {
  const moodsByDay = new Map<string, MoodEntry[]>()
  for (const m of moods) {
    const dk = m.dateKey || formatDateKeyFromTimestamp(m.timestamp, timezone)
    const list = moodsByDay.get(dk)
    if (list) list.push(m)
    else moodsByDay.set(dk, [m])
  }
  for (const list of moodsByDay.values()) {
    list.sort((a, b) => a.timestamp - b.timestamp)
  }

  const actsByDay = new Map<string, ActivityEntry[]>()
  for (const a of activities) {
    const dk = a.dateKey || formatDateKeyFromTimestamp(a.timestamp, timezone)
    const list = actsByDay.get(dk)
    if (list) list.push(a)
    else actsByDay.set(dk, [a])
  }

  const allKeys = Array.from(new Set([...moodsByDay.keys(), ...actsByDay.keys()])).sort((a, b) =>
    a.localeCompare(b),
  )

  const days: NormalizedAdultDay[] = []
  const residuals: WithinDayMoodResidual[] = []

  for (const dk of allKeys) {
    const ms = moodsByDay.get(dk) ?? []
    const acts = actsByDay.get(dk) ?? []

    const checkinCount = ms.length
    const moodMean =
      checkinCount > 0 ? ms.reduce((s, m) => s + m.mood, 0) / checkinCount : null
    const energyMean =
      checkinCount > 0 ? ms.reduce((s, m) => s + m.energy, 0) / checkinCount : null
    const moodMin = checkinCount > 0 ? Math.min(...ms.map((m) => m.mood)) : null
    const moodMax = checkinCount > 0 ? Math.max(...ms.map((m) => m.mood)) : null
    const energyMin = checkinCount > 0 ? Math.min(...ms.map((m) => m.energy)) : null
    const energyMax = checkinCount > 0 ? Math.max(...ms.map((m) => m.energy)) : null

    const morningMs: MoodEntry[] = []
    const afternoonMs: MoodEntry[] = []
    const eveningMs: MoodEntry[] = []
    let hasLateNightCheckin = false

    const tagSet = new Set<string>()
    for (const m of ms) {
      for (const t of m.tags) tagSet.add(t)
      const tod = resolveAdultTimeOfDay(m.timestamp, timezone)
      if (tod === 'late_night') hasLateNightCheckin = true
      else if (tod === 'morning') morningMs.push(m)
      else if (tod === 'afternoon') afternoonMs.push(m)
      else eveningMs.push(m)

      if (moodMean !== null && energyMean !== null) {
        residuals.push({
          entry: m,
          dateKey: dk,
          timeOfDay: tod,
          dayCheckinCount: checkinCount,
          moodResidual: m.mood - moodMean,
          energyResidual: m.energy - energyMean,
        })
      }
    }

    const avgM = (arr: MoodEntry[]) =>
      arr.length > 0 ? arr.reduce((s, x) => s + x.mood, 0) / arr.length : null
    const avgE = (arr: MoodEntry[]) =>
      arr.length > 0 ? arr.reduce((s, x) => s + x.energy, 0) / arr.length : null

    const morningMoodMean = avgM(morningMs)
    const morningEnergyMean = avgE(morningMs)
    const afternoonMoodMean = avgM(afternoonMs)
    const afternoonEnergyMean = avgE(afternoonMs)
    const eveningMoodMean = avgM(eveningMs)
    const eveningEnergyMean = avgE(eveningMs)

    const catSet = new Set(acts.map((a) => a.category))
    const moveActs = acts.filter((a) => a.category === 'run' || a.category === 'strength')

    days.push({
      dateKey: dk,
      checkinCount,
      moodMean,
      moodMin,
      moodMax,
      energyMean,
      energyMin,
      energyMax,
      morningMoodMean,
      morningEnergyMean,
      afternoonMoodMean,
      afternoonEnergyMean,
      eveningMoodMean,
      eveningEnergyMean,
      morningToEveningMoodDelta:
        morningMoodMean !== null && eveningMoodMean !== null
          ? eveningMoodMean - morningMoodMean
          : null,
      morningToEveningEnergyDelta:
        morningEnergyMean !== null && eveningEnergyMean !== null
          ? eveningEnergyMean - morningEnergyMean
          : null,
      uniqueTags: Array.from(tagSet).sort(),
      hasLateNightCheckin,
      hasStrength: catSet.has('strength'),
      hasRun: catSet.has('run'),
      hasStretch: catSet.has('stretch'),
      hasMeditation: catSet.has('meditation'),
      hasMove: catSet.has('strength') || catSet.has('run'),
      hasRestore: catSet.has('stretch') || catSet.has('meditation'),
      hasAnyActivity: acts.length > 0,
      activityCount: acts.length,
      categories: Array.from(catSet).sort(),
      totalDurationSec: acts.reduce((s, a) => s + (a.durationSec ?? 0), 0),
      earliestMoveTs: moveActs.length > 0 ? Math.min(...moveActs.map((a) => a.timestamp)) : null,
      isWeekend: isWeekendDateKey(dk),
    })
  }

  return { days, residuals, moodsByDay }
}

/**
 * Pairs completed child sleep Night D with Parent Day D+1.
 * Synthesizes an explicit zero-activity/zero-mood adult record for D+1 whenever D+1 lies within
 * the observed tracking window (<= maxObservedDateKey), ensuring zero-log wipeout days (e.g. Dec 2)
 * are properly counted as non-exercise days rather than silently omitted.
 */
export function buildCrossStreamPairs(
  cycles: CanonicalSleepCycle[],
  adultDays: NormalizedAdultDay[],
  nowMs?: number,
  timezone: AnalyticsTimezone = 'local',
): CrossStreamPair[] {
  const adultByKey = new Map<string, NormalizedAdultDay>()
  for (const d of adultDays) {
    adultByKey.set(d.dateKey, d)
  }

  const allObservedKeys = [
    ...cycles.map((c) => c.dateKey),
    ...adultDays.map((d) => d.dateKey),
  ]
  if (nowMs !== undefined) {
    allObservedKeys.push(formatDateKeyFromTimestamp(nowMs, timezone))
  }
  const maxObservedKey = allObservedKeys.sort().at(-1) ?? ''

  const pairs: CrossStreamPair[] = []
  for (const cycle of cycles) {
    if (!cycle.isCompleteNight) continue
    const nextKey = addDaysToKey(cycle.dateKey, 1)
    if (nextKey > maxObservedKey) continue

    const adultDay: NormalizedAdultDay = adultByKey.get(nextKey) ?? {
      dateKey: nextKey,
      checkinCount: 0,
      moodMean: null,
      moodMin: null,
      moodMax: null,
      energyMean: null,
      energyMin: null,
      energyMax: null,
      morningMoodMean: null,
      morningEnergyMean: null,
      afternoonMoodMean: null,
      afternoonEnergyMean: null,
      eveningMoodMean: null,
      eveningEnergyMean: null,
      morningToEveningMoodDelta: null,
      morningToEveningEnergyDelta: null,
      uniqueTags: [],
      hasLateNightCheckin: false,
      hasStrength: false,
      hasRun: false,
      hasStretch: false,
      hasMeditation: false,
      hasMove: false,
      hasRestore: false,
      hasAnyActivity: false,
      activityCount: 0,
      categories: [],
      totalDurationSec: 0,
      earliestMoveTs: null,
      isWeekend: isWeekendDateKey(nextKey),
    }

    pairs.push({
      nightDateKey: cycle.dateKey,
      nextDateKey: nextKey,
      childCycle: cycle,
      adultDay,
    })
  }

  return pairs
}
