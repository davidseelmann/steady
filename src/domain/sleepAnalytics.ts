import type {
  BathTime,
  DinnerIntake,
  DinnerIntakeBucket,
  SleepAnalyticsReport,
  SleepEvent,
  SleepEventType,
  SleepNightLog,
  SleepNightMetrics,
  SleepPatternInsight,
  SleepSegment,
  SleepVariableImpact,
  WakeWindowBucket,
  WakeWindowSegment,
  WalkingSegment,
} from '../types/wellness'
import { addDays, parseLocalDateKey, toLocalDateKey, truncateToMinute } from './dateUtils'
import {
  computeNightQualityScore,
  computeSleepFactorModel,
  formatClockMinutes24h,
  formatNightMinutes24h,
} from './sleepOptimizer'

export { formatClockMinutes24h, formatNightMinutes24h, truncateToMinute }

export type LiveSleepPhase =
  | 'awake_day'
  | 'napping'
  | 'in_room'
  | 'walking'
  | 'asleep_night'
  | 'awake_night'
  | 'morning_up'

export interface LiveSleepState {
  phase: LiveSleepPhase
  statusLabel: string
  sinceTs: number | null
  elapsedMin: number | null
  currentWakeWindowMin: number | null
  suggestedPrimary: SleepEventType
  suggestedPrimaryLabel: string
  suggestedSecondary: SleepEventType | null
  suggestedSecondaryLabel: string | null
}

/**
 * Returns the default sleep day/night key for the current moment:
 * before 08:00 AM it defaults to last night (yesterday's cycle) so overnight wakings & morning wake-up
 * automatically land on the right night; from 08:00 AM onward it defaults to today for daytime naps & tonight.
 */
export function getDefaultNightDateKey(now: Date = new Date()): string {
  const today = toLocalDateKey(now)
  return now.getHours() < 8 ? addDays(today, -1) : today
}

/**
 * Returns epoch ms for 12:00:00 (noon) on the given nightDateKey in local time.
 */
export function getNightNoonAnchorMs(nightDateKey: string): number {
  const dt = parseLocalDateKey(nightDateKey)
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 12, 0, 0, 0).getTime()
}

/**
 * Returns epoch ms for 00:00:00 (midnight start) on the given nightDateKey in local time.
 */
export function getDayStartAnchorMs(nightDateKey: string): number {
  const dt = parseLocalDateKey(nightDateKey)
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, 0, 0, 0).getTime()
}

/**
 * Converts a local HH:MM string into an epoch timestamp belonging to `nightDateKey`.
 * Hours 12:00..23:59 belong to `nightDateKey`; hours 00:00..11:59 belong to `nightDateKey + 1 day`.
 */
export function timeInputToNightTimestamp(nightDateKey: string, hhmm: string): number {
  const [rawH, rawM] = hhmm.split(':').map(Number)
  const hours = Number.isFinite(rawH) ? Math.max(0, Math.min(23, rawH)) : 20
  const mins = Number.isFinite(rawM) ? Math.max(0, Math.min(59, rawM)) : 0
  const targetKey = hours < 12 ? addDays(nightDateKey, 1) : nightDateKey
  const dt = parseLocalDateKey(targetKey)
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), hours, mins, 0, 0).getTime()
}

/**
 * Event-type-aware timestamp resolver:
 * Daytime nap events (`nap_start`, `nap_end`) always map to `nightDateKey` itself (e.g., 09:30 AM is same-day morning nap).
 * Night/bedtime events map 12:00..23:59 -> `nightDateKey` and 00:00..11:59 -> `nightDateKey + 1`.
 */
export function timeInputToEventTimestamp(
  nightDateKey: string,
  hhmm: string,
  type: SleepEventType,
): number {
  if (type === 'nap_start' || type === 'nap_end') {
    const [rawH, rawM] = hhmm.split(':').map(Number)
    const hours = Number.isFinite(rawH) ? Math.max(0, Math.min(23, rawH)) : 13
    const mins = Number.isFinite(rawM) ? Math.max(0, Math.min(59, rawM)) : 0
    const dt = parseLocalDateKey(nightDateKey)
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), hours, mins, 0, 0).getTime()
  }
  return timeInputToNightTimestamp(nightDateKey, hhmm)
}

/**
 * Converts an explicit calendar date (YYYY-MM-DD) and local HH:MM string into an epoch timestamp.
 * Completely unambiguous across midnight.
 */
export function dateAndTimeToTimestamp(dateKey: string, hhmm: string): number {
  const [rawH, rawM] = hhmm.split(':').map(Number)
  const hours = Number.isFinite(rawH) ? Math.max(0, Math.min(23, rawH)) : 20
  const mins = Number.isFinite(rawM) ? Math.max(0, Math.min(59, rawM)) : 0
  const dt = parseLocalDateKey(dateKey)
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), hours, mins, 0, 0).getTime()
}

/**
 * Formats an epoch timestamp as HH:MM (24h) for `<input type="time" />`.
 */
export function timestampToTimeInput(timestamp: number): string {
  const dt = new Date(timestamp)
  const h = String(dt.getHours()).padStart(2, '0')
  const m = String(dt.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

/**
 * Flattens all modular sleep events across every stored SleepNightLog into a single
 * deduplicated, chronologically sorted continuous stream (preserving 100% of legacy & new data).
 */
export function flattenSleepEvents(nights: SleepNightLog[]): SleepEvent[] {
  const seen = new Map<string, SleepEvent>()
  for (const night of nights) {
    for (const ev of night.events) {
      if (!seen.has(ev.id)) {
        seen.set(ev.id, ev)
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.timestamp - b.timestamp)
}

/**
 * Converts a timestamp to minutes elapsed since `nightDateKey` 12:00 (noon).
 * Example: 9:30 AM same day -> -150, 7:30 PM -> 450, 12:00 AM -> 720, 6:45 AM next day -> 1125.
 */
export function timestampToNightMinutes(nightDateKey: string, timestamp: number): number {
  const anchor = getNightNoonAnchorMs(nightDateKey)
  return Math.round((timestamp - anchor) / 60_000)
}

/**
 * Converts a timestamp to minutes elapsed since `nightDateKey` 00:00.
 * Example: 7:00 AM same day -> 420, 1:00 PM -> 780, 7:30 PM -> 1170, next day 6:45 AM -> 1845.
 */
export function timestampToDayClockMinutes(nightDateKey: string, timestamp: number): number {
  const anchor = getDayStartAnchorMs(nightDateKey)
  return Math.round((timestamp - anchor) / 60_000)
}

/**
 * Formats minutes-since-noon as a human-friendly 12-hour clock time (e.g., "7:45 PM", "2:15 AM").
 */
export function formatNightMinutes(minFromNoon: number): string {
  const rounded = Math.round(minFromNoon)
  const totalDayMin = (((12 * 60 + rounded) % 1440) + 1440) % 1440
  const hour24 = Math.floor(totalDayMin / 60)
  const minute = totalDayMin % 60
  const suffix = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`
}

/**
 * Formats a duration in minutes cleanly (e.g., 625 -> "10h 25m", 18 -> "18m").
 */
export function formatSleepDuration(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes))
  if (rounded < 60) return `${rounded}m`
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  if (m === 0) return `${h}h`
  return `${h}h ${m}m`
}

/**
 * Formats a compact hour decimal (e.g. 225 -> "3.8h").
 */
export function formatHoursCompact(minutes: number): string {
  return `${(minutes / 60).toFixed(1)}h`
}

/**
 * Computes the statistical median of a numeric array, or null if empty.
 */
export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]
  return (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Sorts a night's modular sleep events chronologically.
 */
export function sortSleepEvents(events: SleepEvent[]): SleepEvent[] {
  return [...events].sort((a, b) => a.timestamp - b.timestamp)
}

/**
 * Computes per-event interval labels for displaying on the continuous timeline
 * (e.g., "1h 15m nap", "3h 40m wake window", "18m to sleep", "5h 40m stretch").
 */
export function getEventIntervalAnnotation(
  sortedEvents: SleepEvent[],
  index: number,
  prevMorningWakeTs?: number | null,
): string | null {
  const curr = sortedEvents[index]

  if (index === 0) {
    if (
      prevMorningWakeTs &&
      (curr.type === 'nap_start' || curr.type === 'went_to_room' || curr.type === 'fell_asleep')
    ) {
      const diffMin = Math.round(
        (truncateToMinute(curr.timestamp) - truncateToMinute(prevMorningWakeTs)) / 60_000,
      )
      if (diffMin >= 30 && diffMin <= 16 * 60) {
        return `${formatSleepDuration(diffMin)} wake window`
      }
    }
    return null
  }

  const prev = sortedEvents[index - 1]
  const diffMin = Math.round(
    (truncateToMinute(curr.timestamp) - truncateToMinute(prev.timestamp)) / 60_000,
  )
  if (diffMin <= 0 || diffMin > 24 * 60) return null

  if (curr.type === 'nap_end' && prev.type === 'nap_start') {
    return `${formatSleepDuration(diffMin)} nap`
  }
  if (
    (curr.type === 'nap_start' || curr.type === 'went_to_room' || curr.type === 'fell_asleep') &&
    (prev.type === 'nap_end' || prev.type === 'morning_wake')
  ) {
    if (diffMin <= 16 * 60) {
      return `${formatSleepDuration(diffMin)} wake window`
    }
    return null
  }
  if (curr.type === 'carried_end' && prev.type === 'carried') {
    return `${formatSleepDuration(diffMin)} walked`
  }
  if (curr.type === 'fell_asleep' && prev.type === 'carried_end') {
    return `${formatSleepDuration(diffMin)} after walking`
  }
  if (curr.type === 'fell_asleep' && (prev.type === 'went_to_room' || prev.type === 'carried')) {
    return `${formatSleepDuration(diffMin)} to sleep`
  }
  if (curr.type === 'fell_asleep' && prev.type === 'woke_up') {
    return `${formatSleepDuration(diffMin)} awake`
  }
  if ((curr.type === 'woke_up' || curr.type === 'morning_wake') && prev.type === 'fell_asleep') {
    return `${formatSleepDuration(diffMin)} stretch`
  }
  return `${formatSleepDuration(diffMin)} later`
}

export interface ContinuousFlowSegment {
  startEventId: string
  endEventId?: string
  startTs: number
  endTs: number
  durationMin: number
  carried: boolean
  isNap: boolean
  isLive?: boolean
}

export interface ContinuousWakeBand {
  startTs: number
  endTs: number
  durationMin: number
  isPreBed: boolean
  isLive?: boolean
}

export interface ContinuousNightWakingBand {
  startEventId: string
  endEventId?: string
  startTs: number
  endTs: number
  durationMin: number
  isLive?: boolean
}

export interface ContinuousFlowSummary {
  segments: ContinuousFlowSegment[]
  walkingSegments: WalkingSegment[]
  wakeBands: ContinuousWakeBand[]
  nightWakingBands: ContinuousNightWakingBand[]
  totalSleepLast24hMin: number
  totalNapsLast24hMin: number
  wakingsLast24h: number
}

function diffMinutesExact(startTs: number, endTs: number): number {
  return Math.max(0, Math.round((truncateToMinute(endTs) - truncateToMinute(startTs)) / 60_000))
}

/**
 * Extracts continuous sleep/nap segments, walking stretches, night waking gaps, and wake windows
 * across any span of timestamps without artificial day/night splits, including live in-progress states.
 */
export function extractContinuousFlow(
  allSortedEvents: SleepEvent[],
  nowMs: number = Date.now(),
): ContinuousFlowSummary {
  const segments: ContinuousFlowSegment[] = []
  const walkingSegments: WalkingSegment[] = []
  const wakeBands: ContinuousWakeBand[] = []
  const nightWakingBands: ContinuousNightWakingBand[] = []

  const normNowMs = truncateToMinute(nowMs)

  let currentNap: SleepEvent | null = null
  let currentNightSleep: { event: SleepEvent; carried: boolean } | null = null
  let currentNightWaking: SleepEvent | null = null
  let currentWalk: SleepEvent | null = null
  let pendingCarried = false
  let lastDayWakeTs: number | null = null

  const closeCurrentWalk = (endTs: number, endEventId?: string) => {
    if (!currentWalk) return
    const durationMin = diffMinutesExact(currentWalk.timestamp, endTs)
    if (durationMin > 0 && durationMin <= 4 * 60) {
      walkingSegments.push({
        startEventId: currentWalk.id,
        endEventId,
        startTs: truncateToMinute(currentWalk.timestamp),
        endTs: truncateToMinute(endTs),
        durationMin,
      })
    }
    currentWalk = null
  }

  const closeCurrentNightWaking = (endTs: number, endEventId?: string) => {
    if (!currentNightWaking) return
    const durationMin = diffMinutesExact(currentNightWaking.timestamp, endTs)
    if (durationMin > 0 && durationMin <= 8 * 60) {
      nightWakingBands.push({
        startEventId: currentNightWaking.id,
        endEventId,
        startTs: truncateToMinute(currentNightWaking.timestamp),
        endTs: truncateToMinute(endTs),
        durationMin,
      })
    }
    currentNightWaking = null
  }

  for (const ev of allSortedEvents) {
    const evTs = truncateToMinute(ev.timestamp)

    if (ev.type === 'nap_start') {
      closeCurrentWalk(evTs, ev.id)
      currentNightWaking = null
      if (lastDayWakeTs !== null) {
        const wwMin = diffMinutesExact(lastDayWakeTs, evTs)
        if (wwMin >= 20 && wwMin <= 16 * 60) {
          wakeBands.push({
            startTs: lastDayWakeTs,
            endTs: evTs,
            durationMin: wwMin,
            isPreBed: false,
          })
        }
        lastDayWakeTs = null
      }
      if (!currentNap) currentNap = ev
      pendingCarried = false
    } else if (ev.type === 'nap_end') {
      if (currentNap) {
        const durationMin = diffMinutesExact(currentNap.timestamp, evTs)
        if (durationMin > 0 && durationMin <= 8 * 60) {
          segments.push({
            startEventId: currentNap.id,
            endEventId: ev.id,
            startTs: truncateToMinute(currentNap.timestamp),
            endTs: evTs,
            durationMin,
            carried: Boolean(currentNap.carried),
            isNap: true,
          })
        }
        currentNap = null
      }
      lastDayWakeTs = evTs
      pendingCarried = false
    } else if (ev.type === 'went_to_room') {
      pendingCarried = false
    } else if (ev.type === 'carried') {
      if (!currentWalk) currentWalk = ev
      pendingCarried = true
    } else if (ev.type === 'carried_end') {
      closeCurrentWalk(evTs, ev.id)
      pendingCarried = false
    } else if (ev.type === 'fell_asleep') {
      const wasWalkingIntoSleep = currentWalk !== null
      closeCurrentWalk(evTs, ev.id)
      closeCurrentNightWaking(evTs, ev.id)
      const wasCarried =
        ev.carried !== undefined ? ev.carried : pendingCarried || wasWalkingIntoSleep
      if (lastDayWakeTs !== null) {
        const wwMin = diffMinutesExact(lastDayWakeTs, evTs)
        if (wwMin >= 30 && wwMin <= 16 * 60) {
          wakeBands.push({
            startTs: lastDayWakeTs,
            endTs: evTs,
            durationMin: wwMin,
            isPreBed: true,
          })
        }
        lastDayWakeTs = null
      }
      if (!currentNightSleep) {
        currentNightSleep = { event: ev, carried: wasCarried }
      }
      pendingCarried = false
    } else if (ev.type === 'woke_up') {
      if (currentNightSleep) {
        const durationMin = diffMinutesExact(currentNightSleep.event.timestamp, evTs)
        if (durationMin > 0 && durationMin <= 16 * 60) {
          segments.push({
            startEventId: currentNightSleep.event.id,
            endEventId: ev.id,
            startTs: truncateToMinute(currentNightSleep.event.timestamp),
            endTs: evTs,
            durationMin,
            carried: currentNightSleep.carried,
            isNap: false,
          })
        }
        currentNightSleep = null
      }
      currentNightWaking = ev
      pendingCarried = false
    } else if (ev.type === 'morning_wake') {
      closeCurrentWalk(evTs, ev.id)
      closeCurrentNightWaking(evTs, ev.id)
      if (currentNightSleep) {
        const durationMin = diffMinutesExact(currentNightSleep.event.timestamp, evTs)
        if (durationMin > 0 && durationMin <= 16 * 60) {
          segments.push({
            startEventId: currentNightSleep.event.id,
            endEventId: ev.id,
            startTs: truncateToMinute(currentNightSleep.event.timestamp),
            endTs: evTs,
            durationMin,
            carried: currentNightSleep.carried,
            isNap: false,
          })
        }
        currentNightSleep = null
      }
      currentNap = null
      lastDayWakeTs = evTs
      pendingCarried = false
    }
  }

  // Add live ongoing walking stretch if currently walking
  if (currentWalk && normNowMs > truncateToMinute(currentWalk.timestamp)) {
    const walkMin = diffMinutesExact(currentWalk.timestamp, normNowMs)
    if (walkMin >= 1 && walkMin <= 4 * 60) {
      walkingSegments.push({
        startEventId: currentWalk.id,
        startTs: truncateToMinute(currentWalk.timestamp),
        endTs: normNowMs,
        durationMin: walkMin,
        isLive: true,
      })
    }
  }

  // Add live ongoing night waking gap if currently awake in the middle of the night
  if (currentNightWaking && normNowMs > truncateToMinute(currentNightWaking.timestamp)) {
    const wakeMin = diffMinutesExact(currentNightWaking.timestamp, normNowMs)
    if (wakeMin >= 1 && wakeMin <= 8 * 60) {
      nightWakingBands.push({
        startEventId: currentNightWaking.id,
        startTs: truncateToMinute(currentNightWaking.timestamp),
        endTs: normNowMs,
        durationMin: wakeMin,
        isLive: true,
      })
    }
  }

  // Add live ongoing nap or night sleep segment if currently in progress (within sensible bounds)
  if (currentNap && normNowMs > truncateToMinute(currentNap.timestamp)) {
    const durationMin = diffMinutesExact(currentNap.timestamp, normNowMs)
    if (durationMin >= 1 && durationMin <= 6 * 60) {
      segments.push({
        startEventId: currentNap.id,
        startTs: truncateToMinute(currentNap.timestamp),
        endTs: normNowMs,
        durationMin,
        carried: Boolean(currentNap.carried),
        isNap: true,
        isLive: true,
      })
    }
  } else if (currentNightSleep && normNowMs > truncateToMinute(currentNightSleep.event.timestamp)) {
    const durationMin = diffMinutesExact(currentNightSleep.event.timestamp, normNowMs)
    if (durationMin >= 1 && durationMin <= 15 * 60) {
      segments.push({
        startEventId: currentNightSleep.event.id,
        startTs: truncateToMinute(currentNightSleep.event.timestamp),
        endTs: normNowMs,
        durationMin,
        carried: currentNightSleep.carried,
        isNap: false,
        isLive: true,
      })
    }
  } else if (lastDayWakeTs !== null && normNowMs > lastDayWakeTs) {
    const wwMin = diffMinutesExact(lastDayWakeTs, normNowMs)
    if (wwMin >= 5 && wwMin <= 16 * 60) {
      wakeBands.push({
        startTs: lastDayWakeTs,
        endTs: normNowMs,
        durationMin: wwMin,
        isPreBed: false,
        isLive: true,
      })
    }
  }

  const windowStart = normNowMs - 24 * 60 * 60_000
  let totalSleepLast24hMin = 0
  let totalNapsLast24hMin = 0
  for (const seg of segments) {
    const overlapStart = Math.max(seg.startTs, windowStart)
    const overlapEnd = Math.min(seg.endTs, normNowMs)
    if (overlapEnd > overlapStart) {
      const mins = Math.round((overlapEnd - overlapStart) / 60_000)
      totalSleepLast24hMin += mins
      if (seg.isNap) totalNapsLast24hMin += mins
    }
  }

  const wakingsLast24h = allSortedEvents.filter(
    (e) => e.type === 'woke_up' && e.timestamp >= windowStart && e.timestamp <= nowMs,
  ).length

  return {
    segments,
    walkingSegments,
    wakeBands,
    nightWakingBands,
    totalSleepLast24hMin,
    totalNapsLast24hMin,
    wakingsLast24h,
  }
}

/**
 * Determines her live state for the context-aware One-Thumb Action Dock from the continuous event stream.
 */
export function getCurrentSleepState(
  sortedEvents: SleepEvent[],
  prevMorningWakeTs: number | null = null,
  nowMs: number = Date.now(),
): LiveSleepState {
  const last = sortedEvents[sortedEvents.length - 1]
  const nowHour = new Date(nowMs).getHours()
  const normNowMs = truncateToMinute(nowMs)

  if (!last) {
    const wwMin =
      prevMorningWakeTs && normNowMs > truncateToMinute(prevMorningWakeTs)
        ? diffMinutesExact(prevMorningWakeTs, normNowMs)
        : null
    const validWw = wwMin !== null && wwMin <= 16 * 60 ? wwMin : null
    if (validWw === null) {
      return {
        phase: 'awake_day',
        statusLabel: 'Ready for morning wake',
        sinceTs: prevMorningWakeTs,
        elapsedMin: null,
        currentWakeWindowMin: null,
        suggestedPrimary: 'morning_wake',
        suggestedPrimaryLabel: 'Up for the Day',
        suggestedSecondary: 'nap_start',
        suggestedSecondaryLabel: 'Start Nap',
      }
    }
    const isBedtimeHours = nowHour >= 17 || nowHour < 5
    return {
      phase: 'awake_day',
      statusLabel: `Awake ${formatSleepDuration(validWw)}`,
      sinceTs: prevMorningWakeTs,
      elapsedMin: validWw,
      currentWakeWindowMin: validWw,
      suggestedPrimary: isBedtimeHours ? 'went_to_room' : 'nap_start',
      suggestedPrimaryLabel: isBedtimeHours ? 'In Room' : 'Start Nap',
      suggestedSecondary: isBedtimeHours ? 'fell_asleep' : 'went_to_room',
      suggestedSecondaryLabel: isBedtimeHours ? 'Fell Asleep' : 'In Room',
    }
  }

  const elapsedMin =
    normNowMs >= truncateToMinute(last.timestamp)
      ? diffMinutesExact(last.timestamp, normNowMs)
      : null

  if (last.type === 'nap_start') {
    return {
      phase: 'napping',
      statusLabel: elapsedMin !== null ? `Napping ${formatSleepDuration(elapsedMin)}` : 'Napping',
      sinceTs: last.timestamp,
      elapsedMin,
      currentWakeWindowMin: null,
      suggestedPrimary: 'nap_end',
      suggestedPrimaryLabel: 'End Nap',
      suggestedSecondary: 'carried',
      suggestedSecondaryLabel: 'Walking',
    }
  }

  if (last.type === 'nap_end') {
    const isBedtimeHours = nowHour >= 16 || (elapsedMin !== null && elapsedMin >= 180)
    return {
      phase: 'awake_day',
      statusLabel:
        elapsedMin !== null ? `Awake ${formatSleepDuration(elapsedMin)}` : 'Awake after nap',
      sinceTs: last.timestamp,
      elapsedMin,
      currentWakeWindowMin: elapsedMin,
      suggestedPrimary: isBedtimeHours ? 'went_to_room' : 'nap_start',
      suggestedPrimaryLabel: isBedtimeHours ? 'In Room' : 'Start Nap',
      suggestedSecondary: isBedtimeHours ? 'fell_asleep' : 'went_to_room',
      suggestedSecondaryLabel: isBedtimeHours ? 'Fell Asleep' : 'In Room',
    }
  }

  if (last.type === 'went_to_room') {
    const lastDayWake = [...sortedEvents]
      .reverse()
      .find((e) => e.type === 'nap_end' || e.type === 'morning_wake')
    const wakeAnchor = lastDayWake?.timestamp ?? prevMorningWakeTs
    const wwMin =
      wakeAnchor && nowMs > wakeAnchor ? Math.round((nowMs - wakeAnchor) / 60_000) : null
    return {
      phase: 'in_room',
      statusLabel:
        elapsedMin !== null ? `In room ${formatSleepDuration(elapsedMin)}` : 'In room',
      sinceTs: last.timestamp,
      elapsedMin,
      currentWakeWindowMin: wwMin !== null && wwMin <= 16 * 60 ? wwMin : null,
      suggestedPrimary: 'fell_asleep',
      suggestedPrimaryLabel: 'Fell Asleep',
      suggestedSecondary: 'carried',
      suggestedSecondaryLabel: 'Walking',
    }
  }

  if (last.type === 'carried') {
    const prevNonWalk = [...sortedEvents]
      .slice(0, -1)
      .reverse()
      .find((e) => e.type !== 'carried' && e.type !== 'carried_end')
    const isMiddleOfNight = prevNonWalk?.type === 'woke_up'
    return {
      phase: 'walking',
      statusLabel:
        elapsedMin !== null ? `Walking ${formatSleepDuration(elapsedMin)}` : 'Walking',
      sinceTs: last.timestamp,
      elapsedMin,
      currentWakeWindowMin: null,
      suggestedPrimary: 'carried_end',
      suggestedPrimaryLabel: 'Put Down Awake',
      suggestedSecondary: 'fell_asleep',
      suggestedSecondaryLabel: isMiddleOfNight ? 'Back Asleep' : 'Fell Asleep',
    }
  }

  if (last.type === 'carried_end') {
    const prevNonWalk = [...sortedEvents]
      .slice(0, -1)
      .reverse()
      .find((e) => e.type !== 'carried' && e.type !== 'carried_end')
    if (prevNonWalk?.type === 'woke_up') {
      return {
        phase: 'awake_night',
        statusLabel:
          elapsedMin !== null
            ? `Awake overnight ${formatSleepDuration(elapsedMin)}`
            : 'Awake overnight',
        sinceTs: last.timestamp,
        elapsedMin,
        currentWakeWindowMin: null,
        suggestedPrimary: 'fell_asleep',
        suggestedPrimaryLabel: 'Back Asleep',
        suggestedSecondary: 'carried',
        suggestedSecondaryLabel: 'Walking',
      }
    }
    if (prevNonWalk?.type === 'went_to_room') {
      return {
        phase: 'in_room',
        statusLabel:
          elapsedMin !== null
            ? `In room ${formatSleepDuration(elapsedMin)}`
            : 'In room',
        sinceTs: last.timestamp,
        elapsedMin,
        currentWakeWindowMin: null,
        suggestedPrimary: 'fell_asleep',
        suggestedPrimaryLabel: 'Fell Asleep',
        suggestedSecondary: 'carried',
        suggestedSecondaryLabel: 'Walking',
      }
    }
    const isBedtimeHours = nowHour >= 17 || nowHour < 5
    return {
      phase: 'awake_day',
      statusLabel:
        elapsedMin !== null
          ? `Awake ${formatSleepDuration(elapsedMin)}`
          : 'Awake',
      sinceTs: last.timestamp,
      elapsedMin,
      currentWakeWindowMin: null,
      suggestedPrimary: isBedtimeHours ? 'fell_asleep' : 'nap_start',
      suggestedPrimaryLabel: isBedtimeHours ? 'Fell Asleep' : 'Start Nap',
      suggestedSecondary: 'carried',
      suggestedSecondaryLabel: 'Walking',
    }
  }

  if (last.type === 'fell_asleep') {
    const isMorningHours = nowHour >= 5 && nowHour < 11 && (elapsedMin ?? 0) >= 60
    return {
      phase: 'asleep_night',
      statusLabel:
        elapsedMin !== null ? `Asleep ${formatSleepDuration(elapsedMin)}` : 'Asleep',
      sinceTs: last.timestamp,
      elapsedMin,
      currentWakeWindowMin: null,
      suggestedPrimary: isMorningHours ? 'morning_wake' : 'woke_up',
      suggestedPrimaryLabel: isMorningHours ? 'Up for the Day' : 'Woke Up',
      suggestedSecondary: isMorningHours ? 'woke_up' : 'morning_wake',
      suggestedSecondaryLabel: isMorningHours ? 'Woke Up' : 'Up for the Day',
    }
  }

  if (last.type === 'woke_up') {
    return {
      phase: 'awake_night',
      statusLabel:
        elapsedMin !== null ? `Awake overnight ${formatSleepDuration(elapsedMin)}` : 'Awake overnight',
      sinceTs: last.timestamp,
      elapsedMin,
      currentWakeWindowMin: null,
      suggestedPrimary: 'fell_asleep',
      suggestedPrimaryLabel: 'Back Asleep',
      suggestedSecondary: 'carried',
      suggestedSecondaryLabel: 'Walking',
    }
  }

  // morning_wake
  const isBedtimeHours = nowHour >= 17 || nowHour < 5
  const validWw = elapsedMin !== null && elapsedMin <= 16 * 60 ? elapsedMin : null
  return {
    phase: 'morning_up',
    statusLabel:
      validWw !== null ? `Awake ${formatSleepDuration(validWw)}` : 'Up for the day',
    sinceTs: last.timestamp,
    elapsedMin: validWw,
    currentWakeWindowMin: validWw,
    suggestedPrimary: isBedtimeHours ? 'went_to_room' : 'nap_start',
    suggestedPrimaryLabel: isBedtimeHours ? 'In Room' : 'Start Nap',
    suggestedSecondary: isBedtimeHours ? 'fell_asleep' : 'went_to_room',
    suggestedSecondaryLabel: isBedtimeHours ? 'Fell Asleep' : 'In Room',
  }
}

export interface SmartSleepAction {
  type: SleepEventType
  label: string
  isWalkingTone?: boolean
}

export interface SmartSleepActions {
  primary: SmartSleepAction
  secondary: SmartSleepAction
}

/**
 * Single source of truth for the state-machine Primary + Secondary quick sleep actions
 * shared across Home (`Today`) and the `Sleep` floating dock.
 */
export function getSmartSleepActions(
  liveState: LiveSleepState,
  hasAnyEvents: boolean,
  hasTodayMorningWake: boolean,
  nowMs: number = Date.now(),
): SmartSleepActions {
  if (!hasAnyEvents) {
    return {
      primary: { type: 'morning_wake', label: 'Up for the Day' },
      secondary: { type: 'nap_start', label: 'Start Nap' },
    }
  }

  const nowHour = new Date(nowMs).getHours()
  switch (liveState.phase) {
    case 'napping':
      return {
        primary: { type: 'nap_end', label: 'End Nap' },
        secondary: { type: 'carried', label: 'Walking', isWalkingTone: true },
      }
    case 'in_room':
      return {
        primary: { type: 'fell_asleep', label: 'Fell Asleep' },
        secondary: { type: 'carried', label: 'Walking', isWalkingTone: true },
      }
    case 'walking':
      return {
        primary: {
          type: 'fell_asleep',
          label: liveState.suggestedSecondaryLabel === 'Back Asleep' ? 'Back Asleep' : 'Fell Asleep',
        },
        secondary: { type: 'carried_end', label: 'Put Down Awake' },
      }
    case 'awake_night':
      return {
        primary: { type: 'fell_asleep', label: 'Back Asleep' },
        secondary: { type: 'carried', label: 'Walking', isWalkingTone: true },
      }
    case 'asleep_night':
      if (nowHour >= 5 && nowHour < 11 && (liveState.elapsedMin ?? 0) >= 60) {
        return {
          primary: { type: 'morning_wake', label: 'Up for the Day' },
          secondary: { type: 'woke_up', label: 'Woke Up' },
        }
      }
      return {
        primary: { type: 'woke_up', label: 'Woke Up' },
        secondary: { type: 'morning_wake', label: 'Up for the Day' },
      }
    case 'morning_up':
    case 'awake_day':
    default:
      if (!hasTodayMorningWake && nowHour >= 5 && nowHour < 12) {
        return {
          primary: { type: 'morning_wake', label: 'Up for the Day' },
          secondary: { type: 'nap_start', label: 'Start Nap' },
        }
      }
      if (liveState.suggestedPrimary === 'went_to_room') {
        return {
          primary: { type: 'went_to_room', label: 'In Room' },
          secondary: { type: 'fell_asleep', label: 'Fell Asleep' },
        }
      }
      return {
        primary: { type: 'nap_start', label: 'Start Nap' },
        secondary: { type: 'went_to_room', label: 'In Room' },
      }
  }
}

/**
 * Returns the 1–2 most likely next sleep event buttons to highlight on the Home quick-log grid.
 * Reflects real night flow (`went_to_room` -> `carried`/`fell_asleep`, `carried` -> `fell_asleep`,
 * `woke_up` -> `carried`/`fell_asleep`, early morning `asleep_night` -> `morning_wake` & `woke_up`)
 * without altering `getCurrentSleepState` for existing dock callers and tests.
 */
export function getHomeQuickHighlightTypes(
  liveState: LiveSleepState,
  nowMs: number = Date.now(),
): SleepEventType[] {
  const nowHour = new Date(nowMs).getHours()
  if (!liveState.sinceTs) {
    return ['morning_wake']
  }
  switch (liveState.phase) {
    case 'napping':
      return ['nap_end']
    case 'walking':
      return ['fell_asleep']
    case 'in_room':
    case 'awake_night':
      return ['carried', 'fell_asleep']
    case 'asleep_night':
      if (nowHour >= 5 && nowHour < 11 && (liveState.elapsedMin ?? 0) >= 60) {
        return ['morning_wake', 'woke_up']
      }
      return ['woke_up']
    case 'morning_up':
    case 'awake_day':
    default:
      return liveState.suggestedPrimary === 'went_to_room' ? ['went_to_room'] : ['nap_start']
  }
}

/**
 * Extracts the final morning wake-up timestamp from a night log (used to calculate the next day's WW1).
 */
export function extractMorningWakeTimestamp(night: SleepNightLog | null | undefined): number | null {
  if (!night) return null
  const sorted = sortSleepEvents(night.events)
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].type === 'morning_wake') return sorted[i].timestamp
  }
  return null
}

/**
 * Analyzes a single 24h sleep day/night's modular events into structured naps, wake windows,
 * night sleep segments, and summary metrics.
 */
export function analyzeSleepNight(
  night: SleepNightLog,
  prevNight?: SleepNightLog | null,
): SleepNightMetrics {
  const sorted = sortSleepEvents(night.events)
  const { nightDateKey } = night

  let wentToRoomMin: number | null = null
  let firstAsleepMin: number | null = null
  let firstAsleepTs: number | null = null
  let finalWakeMin: number | null = null
  let carriedFirstSleep: boolean | null = null

  const sleepSegments: SleepSegment[] = []
  const napSegments: SleepSegment[] = []
  const walkingSegments: WalkingSegment[] = []
  const wakingTimesMin: number[] = []
  let totalAwakeNightMin = 0
  let nightWakings = 0
  let briefSoloWakings = 0
  let carriedEventsCount = 0

  let currentSleepStart: SleepEvent | null = null
  let currentSleepCarried = false
  let currentNapStart: SleepEvent | null = null
  let currentWalkStart: SleepEvent | null = null
  let pendingCarriedBeforeSleep = false
  let lastNightWakeTs: number | null = null

  const closeWalk = (endTs: number, endEventId?: string) => {
    if (!currentWalkStart) return
    const durationMin = Math.max(0, Math.round((endTs - currentWalkStart.timestamp) / 60_000))
    if (durationMin > 0 && durationMin <= 4 * 60) {
      walkingSegments.push({
        startEventId: currentWalkStart.id,
        endEventId,
        startTs: currentWalkStart.timestamp,
        endTs,
        durationMin,
      })
    }
    currentWalkStart = null
  }

  for (const ev of sorted) {
    const minFromNoon = timestampToNightMinutes(nightDateKey, ev.timestamp)

    if (ev.type === 'nap_start') {
      closeWalk(ev.timestamp, ev.id)
      if (!currentNapStart) {
        currentNapStart = ev
      }
      if (ev.carried === true) {
        carriedEventsCount++
      }
    } else if (ev.type === 'nap_end') {
      if (currentNapStart) {
        const durationMin = Math.max(0, Math.round((ev.timestamp - currentNapStart.timestamp) / 60_000))
        if (durationMin > 0) {
          napSegments.push({
            startEventId: currentNapStart.id,
            endEventId: ev.id,
            startTs: currentNapStart.timestamp,
            endTs: ev.timestamp,
            startMinFromNoon: timestampToNightMinutes(nightDateKey, currentNapStart.timestamp),
            endMinFromNoon: minFromNoon,
            durationMin,
            carried: Boolean(currentNapStart.carried),
            isNap: true,
          })
        }
        currentNapStart = null
      }
    } else if (ev.type === 'went_to_room') {
      if (wentToRoomMin === null) wentToRoomMin = minFromNoon
      pendingCarriedBeforeSleep = false
    } else if (ev.type === 'carried') {
      carriedEventsCount++
      if (!currentWalkStart) currentWalkStart = ev
      pendingCarriedBeforeSleep = true
    } else if (ev.type === 'carried_end') {
      closeWalk(ev.timestamp, ev.id)
      pendingCarriedBeforeSleep = false
    } else if (ev.type === 'fell_asleep') {
      const wasWalkingIntoSleep = currentWalkStart !== null
      closeWalk(ev.timestamp, ev.id)
      const wasCarried =
        ev.carried !== undefined ? ev.carried : pendingCarriedBeforeSleep || wasWalkingIntoSleep
      if (ev.carried === true && !pendingCarriedBeforeSleep && !wasWalkingIntoSleep) {
        carriedEventsCount++
      }
      if (firstAsleepMin === null) {
        firstAsleepMin = minFromNoon
        firstAsleepTs = ev.timestamp
        carriedFirstSleep = wasCarried
      }
      if (lastNightWakeTs !== null) {
        const awakeMin = Math.max(0, Math.round((ev.timestamp - lastNightWakeTs) / 60_000))
        totalAwakeNightMin += awakeMin
        if (awakeMin <= 10 && !wasCarried && !wasWalkingIntoSleep) {
          briefSoloWakings++
        }
        lastNightWakeTs = null
      }
      if (!currentSleepStart) {
        currentSleepStart = ev
        currentSleepCarried = wasCarried
      }
      pendingCarriedBeforeSleep = false
    } else if (ev.type === 'woke_up') {
      nightWakings++
      wakingTimesMin.push(minFromNoon)
      pendingCarriedBeforeSleep = false
      if (currentSleepStart) {
        const durationMin = Math.max(0, Math.round((ev.timestamp - currentSleepStart.timestamp) / 60_000))
        if (durationMin > 0) {
          sleepSegments.push({
            startEventId: currentSleepStart.id,
            endEventId: ev.id,
            startTs: currentSleepStart.timestamp,
            endTs: ev.timestamp,
            startMinFromNoon: timestampToNightMinutes(nightDateKey, currentSleepStart.timestamp),
            endMinFromNoon: minFromNoon,
            durationMin,
            carried: currentSleepCarried,
            isNap: false,
          })
        }
        currentSleepStart = null
      }
      lastNightWakeTs = ev.timestamp
    } else if (ev.type === 'morning_wake') {
      finalWakeMin = minFromNoon
      pendingCarriedBeforeSleep = false
      if (currentSleepStart) {
        const durationMin = Math.max(0, Math.round((ev.timestamp - currentSleepStart.timestamp) / 60_000))
        if (durationMin > 0) {
          sleepSegments.push({
            startEventId: currentSleepStart.id,
            endEventId: ev.id,
            startTs: currentSleepStart.timestamp,
            endTs: ev.timestamp,
            startMinFromNoon: timestampToNightMinutes(nightDateKey, currentSleepStart.timestamp),
            endMinFromNoon: minFromNoon,
            durationMin,
            carried: currentSleepCarried,
            isNap: false,
          })
        }
        currentSleepStart = null
      }
      lastNightWakeTs = null
    }
  }

  if (finalWakeMin === null && wakingTimesMin.length > 0 && currentSleepStart === null) {
    finalWakeMin = wakingTimesMin[wakingTimesMin.length - 1]
  }

  // Build wake windows across the day using previous night's morning_wake + naps + bedtime sleep
  const prevMorningWakeTs = extractMorningWakeTimestamp(prevNight)
  const wakeWindows: WakeWindowSegment[] = []
  let wwCounter = 0

  if (prevMorningWakeTs && napSegments.length > 0) {
    const ww1Min = Math.round((napSegments[0].startTs - prevMorningWakeTs) / 60_000)
    if (ww1Min >= 30 && ww1Min <= 14 * 60) {
      wwCounter++
      wakeWindows.push({
        index: wwCounter,
        label: `WW ${wwCounter}`,
        isPreBed: false,
        startTs: prevMorningWakeTs,
        endTs: napSegments[0].startTs,
        durationMin: ww1Min,
      })
    }
  }

  for (let i = 1; i < napSegments.length; i++) {
    const gapMin = Math.round((napSegments[i].startTs - napSegments[i - 1].endTs) / 60_000)
    if (gapMin >= 20 && gapMin <= 14 * 60) {
      wwCounter++
      wakeWindows.push({
        index: wwCounter,
        label: `WW ${wwCounter}`,
        isPreBed: false,
        startTs: napSegments[i - 1].endTs,
        endTs: napSegments[i].startTs,
        durationMin: gapMin,
      })
    }
  }

  let preBedWakeWindowMin: number | null = null
  const bedtimeTargetTs =
    firstAsleepTs ??
    (wentToRoomMin !== null ? getNightNoonAnchorMs(nightDateKey) + wentToRoomMin * 60_000 : null)

  if (bedtimeTargetTs !== null) {
    const lastDayWakeTs =
      napSegments.length > 0 ? napSegments[napSegments.length - 1].endTs : prevMorningWakeTs
    if (lastDayWakeTs !== null) {
      const preBedMin = Math.round((bedtimeTargetTs - lastDayWakeTs) / 60_000)
      if (preBedMin >= 45 && preBedMin <= 16 * 60) {
        preBedWakeWindowMin = preBedMin
        wwCounter++
        wakeWindows.push({
          index: wwCounter,
          label: 'Pre-bed WW',
          isPreBed: true,
          startTs: lastDayWakeTs,
          endTs: bedtimeTargetTs,
          durationMin: preBedMin,
        })
      }
    }
  }

  const totalSleepMin = sleepSegments.reduce((sum, seg) => sum + seg.durationMin, 0)
  const longestStretchMin = sleepSegments.reduce((max, seg) => Math.max(max, seg.durationMin), 0)
  const totalNapMin = napSegments.reduce((sum, seg) => sum + seg.durationMin, 0)
  const totalWalkingMin = walkingSegments.reduce((sum, w) => sum + w.durationMin, 0)
  const overnightWalkingMin =
    firstAsleepTs !== null
      ? walkingSegments
          .filter((w) => w.startTs >= firstAsleepTs)
          .reduce((sum, w) => sum + w.durationMin, 0)
      : 0
  const bedtimeWalkingMin = Math.max(0, totalWalkingMin - overnightWalkingMin)
  const lastNapEndMin =
    napSegments.length > 0 ? napSegments[napSegments.length - 1].endMinFromNoon : null

  const avgWakeWindowMin =
    wakeWindows.length > 0
      ? Math.round(wakeWindows.reduce((s, w) => s + w.durationMin, 0) / wakeWindows.length)
      : null

  const onsetLatencyMin =
    wentToRoomMin !== null && firstAsleepMin !== null && firstAsleepMin >= wentToRoomMin
      ? firstAsleepMin - wentToRoomMin
      : null

  const anyCarried = carriedEventsCount > 0 || carriedFirstSleep === true

  let prevMorningWakeMin: number | null = null
  if (prevMorningWakeTs !== null) {
    const dt = new Date(prevMorningWakeTs)
    prevMorningWakeMin = dt.getHours() * 60 + dt.getMinutes()
  }

  const scoreResult = computeNightQualityScore({
    totalSleepMin,
    nightWakings,
    briefSoloWakings,
    totalAwakeNightMin,
    longestStretchMin,
    onsetLatencyMin,
    carriedFirstSleep,
    totalWalkingMin,
    bedtimeWalkingMin,
    overnightWalkingMin,
  })

  return {
    nightDateKey,
    wentToRoomMin,
    firstAsleepMin,
    finalWakeMin,
    prevMorningWakeMin,
    onsetLatencyMin,
    totalSleepMin,
    longestStretchMin,
    nightWakings,
    briefSoloWakings,
    totalAwakeNightMin,
    carriedEventsCount,
    totalWalkingMin,
    bedtimeWalkingMin,
    overnightWalkingMin,
    walkingSegments,
    anyCarried,
    carriedFirstSleep,
    sleepSegments,
    napSegments,
    totalNapMin,
    napCount: napSegments.length,
    lastNapEndMin,
    wakeWindows,
    preBedWakeWindowMin,
    avgWakeWindowMin,
    prevMorningWakeTs,
    wakingTimesMin,
    bedtimeMood: night.bedtimeMood,
    morningMood: night.morningMood,
    isSick: night.isSick,
    daySetting: night.daySetting,
    dinnerIntake: night.dinnerIntake,
    bathTime: resolveBathTime(night),
    activeDay: night.activeDay,
    moodTags: night.moodTags || [],
    hasSleepData: sleepSegments.length > 0 || napSegments.length > 0 || sorted.length > 0,
    nightScore: scoreResult.score,
    nightScoreTier: scoreResult.tier,
    nightScoreBreakdown: scoreResult.breakdown,
  }
}

export function resolveBathTime(
  night: Pick<SleepNightLog, 'bathTime' | 'bathBeforeBed'> | null | undefined,
): BathTime | undefined {
  if (!night) return undefined
  if (night.bathTime) return night.bathTime
  if (night.bathBeforeBed === true) return 'afternoon'
  if (night.bathBeforeBed === false) return 'none'
  return undefined
}

function avgOf(values: number[]): number | null {
  if (values.length === 0) return null
  return values.reduce((s, v) => s + v, 0) / values.length
}

/**
 * Helper to score a group of nights (higher is better sleep quality:
 * longer night sleep, fewer night wakings, faster sleep onset).
 */
function scoreNightGroup(group: SleepNightMetrics[]): number {
  const medSleep = computeMedian(group.map((m) => m.totalSleepMin).filter((v) => v > 0)) ?? 600
  const medWakings = computeMedian(group.map((m) => m.nightWakings)) ?? 1
  const medOnset =
    computeMedian(group.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null)) ?? 20
  return medSleep / 60 - medWakings * 1.15 - medOnset / 22
}

/**
 * Builds 3 adaptive wake-window buckets (Shorter / Middle / Longer) and identifies her Sweet Spot.
 */
function computeWakeWindowBuckets(metrics: SleepNightMetrics[]): {
  buckets: WakeWindowBucket[]
  optimal: SleepAnalyticsReport['optimalPreBedWindow']
} {
  const withWw = metrics.filter((m) => m.preBedWakeWindowMin !== null && m.totalSleepMin > 0)
  if (withWw.length < 4) return { buckets: [], optimal: null }

  const sortedWw = [...withWw]
    .map((m) => m.preBedWakeWindowMin!)
    .sort((a, b) => a - b)

  const span = sortedWw[sortedWw.length - 1] - sortedWw[0]
  if (span < 25) return { buckets: [], optimal: null }

  // Split into 3 balanced bands (tertiles) rounded to nearest 15m for human-friendly labels
  const t1Raw = sortedWw[Math.floor(sortedWw.length / 3)]
  const t2Raw = sortedWw[Math.floor((sortedWw.length * 2) / 3)]
  const cut1 = Math.round(t1Raw / 15) * 15
  const cut2 = Math.max(cut1 + 15, Math.round(t2Raw / 15) * 15)

  const shortGroup = withWw.filter((m) => m.preBedWakeWindowMin! < cut1)
  const midGroup = withWw.filter(
    (m) => m.preBedWakeWindowMin! >= cut1 && m.preBedWakeWindowMin! <= cut2,
  )
  const longGroup = withWw.filter((m) => m.preBedWakeWindowMin! > cut2)

  const rawBands: {
    id: string
    label: string
    minMinutes: number
    maxMinutes: number
    group: SleepNightMetrics[]
  }[] = [
    {
      id: 'ww_short',
      label: `< ${formatHoursCompact(cut1)}`,
      minMinutes: sortedWw[0],
      maxMinutes: cut1,
      group: shortGroup,
    },
    {
      id: 'ww_mid',
      label: `${formatHoursCompact(cut1)}–${formatHoursCompact(cut2)}`,
      minMinutes: cut1,
      maxMinutes: cut2,
      group: midGroup,
    },
    {
      id: 'ww_long',
      label: `> ${formatHoursCompact(cut2)}`,
      minMinutes: cut2,
      maxMinutes: sortedWw[sortedWw.length - 1],
      group: longGroup,
    },
  ].filter((b) => b.group.length > 0)

  if (rawBands.length < 2) return { buckets: [], optimal: null }

  let bestId = rawBands[0].id
  let bestScore = -Infinity
  for (const band of rawBands) {
    if (band.group.length >= 2) {
      const s = scoreNightGroup(band.group)
      if (s > bestScore) {
        bestScore = s
        bestId = band.id
      }
    }
  }

  const buckets: WakeWindowBucket[] = rawBands.map((band) => {
    const onsets = band.group
      .map((m) => m.onsetLatencyMin)
      .filter((v): v is number => v !== null)
    const moods = band.group
      .map((m) => m.morningMood)
      .filter((v): v is 1 | 2 | 3 | 4 | 5 => v !== undefined)
    return {
      id: band.id,
      label: band.label,
      minMinutes: band.minMinutes,
      maxMinutes: band.maxMinutes,
      nightCount: band.group.length,
      medianOnsetMin: computeMedian(onsets),
      medianWakings: computeMedian(band.group.map((m) => m.nightWakings)),
      medianNightSleepMin: computeMedian(band.group.map((m) => m.totalSleepMin)),
      avgMorningMood: avgOf(moods),
      isSweetSpot: band.id === bestId,
    }
  })

  const bestBucket = buckets.find((b) => b.isSweetSpot) || null
  const optimal = bestBucket
    ? {
        label: bestBucket.label,
        minMinutes: bestBucket.minMinutes,
        maxMinutes: bestBucket.maxMinutes,
        medianOnsetMin: bestBucket.medianOnsetMin,
        medianWakings: bestBucket.medianWakings,
        medianNightSleepMin: bestBucket.medianNightSleepMin,
      }
    : null

  return { buckets, optimal }
}

const TAG_LABELS: Record<string, string> = {
  calm_evening: 'Calm evening',
  good_nap: 'Good nap day',
  skipped_nap: 'Skipped nap',
  overtired: 'Overtired',
  unwell: 'Unwell',
}

/**
 * Reconstructs natural 24h analytical cycles (evening bedtime + overnight wakings + next morning wake + same-day naps)
 * from the unified continuous event stream, regardless of which calendar date record stored each event.
 * Guarantees 100% backward compatibility with legacy night-bucketed logs AND new calendar-date continuous logs.
 */
function reconstructCyclesFromContinuousStream(nights: SleepNightLog[]): SleepNightLog[] {
  const allEvents = flattenSleepEvents(nights)
  const metaByKey = new Map<string, SleepNightLog>()
  for (const n of nights) {
    metaByKey.set(n.nightDateKey, n)
  }

  const eventsByCycle = new Map<string, SleepEvent[]>()
  const pushToCycle = (cycleKey: string, ev: SleepEvent) => {
    const arr = eventsByCycle.get(cycleKey)
    if (arr) arr.push(ev)
    else eventsByCycle.set(cycleKey, [ev])
  }

  let activeNightCycleKey: string | null = null
  let lastNightEventTs: number | null = null

  for (const ev of allEvents) {
    const dt = new Date(ev.timestamp)
    const calKey = toLocalDateKey(dt)
    const hour = dt.getHours()

    if (ev.type === 'nap_start' || ev.type === 'nap_end') {
      pushToCycle(calKey, ev)
      continue
    }

    const defaultNightKey = hour < 12 ? addDays(calKey, -1) : calKey
    const withinActiveNight: boolean =
      activeNightCycleKey !== null &&
      lastNightEventTs !== null &&
      ev.timestamp - lastNightEventTs <= 16 * 60 * 60_000

    if (ev.type === 'went_to_room') {
      activeNightCycleKey = defaultNightKey
      lastNightEventTs = ev.timestamp
      pushToCycle(activeNightCycleKey, ev)
    } else if (ev.type === 'carried' || ev.type === 'carried_end') {
      const targetKey: string =
        withinActiveNight && activeNightCycleKey ? activeNightCycleKey : defaultNightKey
      if (withinActiveNight) lastNightEventTs = ev.timestamp
      pushToCycle(targetKey, ev)
    } else if (ev.type === 'fell_asleep') {
      if (!withinActiveNight || !activeNightCycleKey) {
        activeNightCycleKey = defaultNightKey
      }
      lastNightEventTs = ev.timestamp
      pushToCycle(activeNightCycleKey, ev)
    } else if (ev.type === 'woke_up') {
      const targetKey: string =
        withinActiveNight && activeNightCycleKey ? activeNightCycleKey : defaultNightKey
      activeNightCycleKey = targetKey
      lastNightEventTs = ev.timestamp
      pushToCycle(targetKey, ev)
    } else if (ev.type === 'morning_wake') {
      const targetKey: string =
        withinActiveNight && activeNightCycleKey ? activeNightCycleKey : defaultNightKey
      pushToCycle(targetKey, ev)
      activeNightCycleKey = null
      lastNightEventTs = null
    }
  }

  const allCycleKeys = new Set<string>([...eventsByCycle.keys(), ...metaByKey.keys()])
  const hasAnyModernSplitWake = nights.some((n) =>
    n.events.some((ev) => ev.type === 'morning_wake' && toLocalDateKey(new Date(ev.timestamp)) === n.nightDateKey),
  )
  const reconstructed: SleepNightLog[] = []

  for (const key of allCycleKeys) {
    const meta = metaByKey.get(key)
    const nextMeta = metaByKey.get(addDays(key, 1))
    const evs = eventsByCycle.get(key) || []
    const hasMeta =
      meta !== undefined &&
      (meta.bedtimeMood !== undefined ||
        meta.morningMood !== undefined ||
        meta.isSick !== undefined ||
        meta.daySetting !== undefined ||
        meta.dinnerIntake !== undefined ||
        meta.bathTime !== undefined ||
        meta.bathBeforeBed !== undefined ||
        meta.activeDay !== undefined ||
        meta.screenBeforeBed !== undefined ||
        meta.bedtimeSnack !== undefined ||
        meta.napLocation !== undefined ||
        meta.windDownStyle !== undefined ||
        (meta.moodTags && meta.moodTags.length > 0) ||
        Boolean(meta.note?.trim()))

    if (evs.length === 0 && !hasMeta) continue

    const hasNextMorningWake = evs.some((ev) => ev.type === 'morning_wake')
    const alignedMorningMood = hasAnyModernSplitWake
      ? hasNextMorningWake
        ? nextMeta?.morningMood
        : undefined
      : meta?.morningMood

    reconstructed.push({
      id: key,
      nightDateKey: key,
      events: evs,
      bedtimeMood: meta?.bedtimeMood,
      morningMood: alignedMorningMood,
      isSick: meta?.isSick,
      daySetting: meta?.daySetting,
      dinnerIntake: meta?.dinnerIntake,
      bathTime: resolveBathTime(meta),
      activeDay: meta?.activeDay,
      screenBeforeBed: meta?.screenBeforeBed,
      bedtimeSnack: meta?.bedtimeSnack,
      napLocation: meta?.napLocation,
      windDownStyle: meta?.windDownStyle,
      moodTags: meta?.moodTags || [],
      note: meta?.note,
      updatedAt: meta?.updatedAt ?? Date.now(),
    })
  }

  return reconstructed.sort((a, b) => a.nightDateKey.localeCompare(b.nightDateKey))
}

export interface DisplayCycleAssignment {
  cycleKey: string
  part: 'day' | 'night'
}

/**
 * Assigns every sleep event in a chronologically sorted stream to its true display cycle
 * (`day` for morning_wake / nap_start / nap_end; `night` for went_to_room / carried /
 * carried_end / fell_asleep / woke_up) so overnight 00:00–07:59 wakings stay grouped under
 * "Night of D" alongside Night D's score pill.
 */
export function assignEventsToDisplayCycles(
  allSortedEvents: SleepEvent[],
): Map<string, DisplayCycleAssignment> {
  const map = new Map<string, DisplayCycleAssignment>()
  let activeNightCycleKey: string | null = null
  let lastNightEventTs: number | null = null

  for (const ev of allSortedEvents) {
    const dt = new Date(ev.timestamp)
    const calKey = toLocalDateKey(dt)
    const hour = dt.getHours()

    if (ev.type === 'morning_wake') {
      activeNightCycleKey = null
      lastNightEventTs = null
      map.set(ev.id, { cycleKey: calKey, part: 'day' })
      continue
    }

    if (ev.type === 'nap_start' || ev.type === 'nap_end') {
      map.set(ev.id, { cycleKey: calKey, part: 'day' })
      continue
    }

    const defaultNightKey = hour < 12 ? addDays(calKey, -1) : calKey
    const withinActiveNight: boolean =
      activeNightCycleKey !== null &&
      lastNightEventTs !== null &&
      ev.timestamp - lastNightEventTs <= 16 * 60 * 60_000

    if (ev.type === 'went_to_room') {
      activeNightCycleKey = defaultNightKey
      lastNightEventTs = ev.timestamp
      map.set(ev.id, { cycleKey: activeNightCycleKey, part: 'night' })
    } else if (ev.type === 'carried' || ev.type === 'carried_end') {
      const targetKey: string =
        withinActiveNight && activeNightCycleKey ? activeNightCycleKey : defaultNightKey
      if (withinActiveNight) lastNightEventTs = ev.timestamp
      map.set(ev.id, { cycleKey: targetKey, part: 'night' })
    } else if (ev.type === 'fell_asleep') {
      if (!withinActiveNight || !activeNightCycleKey) {
        activeNightCycleKey = defaultNightKey
      }
      lastNightEventTs = ev.timestamp
      map.set(ev.id, { cycleKey: activeNightCycleKey, part: 'night' })
    } else if (ev.type === 'woke_up') {
      const targetKey: string =
        withinActiveNight && activeNightCycleKey ? activeNightCycleKey : defaultNightKey
      activeNightCycleKey = targetKey
      lastNightEventTs = ev.timestamp
      map.set(ev.id, { cycleKey: targetKey, part: 'night' })
    }
  }

  return map
}

/**
 * Computes aggregate medians, wake-window sweet-spot buckets, multi-variable impacts,
 * and automated pattern insights across all tracked days/nights from the continuous stream.
 */
export function computeSleepAnalytics(nights: SleepNightLog[]): SleepAnalyticsReport {
  const ordered = reconstructCyclesFromContinuousStream(nights)
  const byKey = new Map<string, SleepNightLog>()
  for (const n of ordered) {
    byKey.set(n.nightDateKey, n)
  }

  const metrics = ordered.map((night) => {
    const prevKey = addDays(night.nightDateKey, -1)
    const prevNight = byKey.get(prevKey) || null
    return analyzeSleepNight(night, prevNight)
  })

  const withSleep = metrics.filter((m) => m.totalSleepMin > 0)
  const totalSleepVals = withSleep.map((m) => m.totalSleepMin)
  const napVals = metrics.filter((m) => m.totalNapMin > 0).map((m) => m.totalNapMin)
  const preBedWwVals = metrics
    .map((m) => m.preBedWakeWindowMin)
    .filter((v): v is number => v !== null)
  const bedtimeVals = metrics.map((m) => m.wentToRoomMin).filter((v): v is number => v !== null)
  const fellAsleepVals = metrics.map((m) => m.firstAsleepMin).filter((v): v is number => v !== null)
  const onsetVals = metrics.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null)
  const wakeVals = metrics.map((m) => m.finalWakeMin).filter((v): v is number => v !== null)
  const wakingsVals = withSleep.map((m) => m.nightWakings)
  const stretchVals = withSleep.map((m) => m.longestStretchMin).filter((v) => v > 0)
  const allWakingHours = metrics.flatMap((m) => m.wakingTimesMin)

  const nightsWithEvents = metrics.filter((m) => m.hasSleepData)
  const carriedNightsCount = nightsWithEvents.filter((m) => m.anyCarried).length
  const carriedPct =
    nightsWithEvents.length > 0
      ? Math.round((carriedNightsCount / nightsWithEvents.length) * 100)
      : null

  const bedtimeMoods = metrics
    .map((m) => m.bedtimeMood)
    .filter((v): v is 1 | 2 | 3 | 4 | 5 => v !== undefined)
  const morningMoods = metrics
    .map((m) => m.morningMood)
    .filter((v): v is 1 | 2 | 3 | 4 | 5 => v !== undefined)

  const avgBedtimeMood = avgOf(bedtimeMoods)
  const avgMorningMood = avgOf(morningMoods)
  const medianWakingHourMin = computeMedian(allWakingHours)

  const { buckets: wakeWindowBuckets, optimal: optimalPreBedWindow } =
    computeWakeWindowBuckets(metrics)

  const variableImpacts: SleepVariableImpact[] = []
  const patterns: SleepPatternInsight[] = []

  // 1. Pre-Bed Wake Window Impact (Sweet Spot vs Outside Sweet Spot)
  if (optimalPreBedWindow && wakeWindowBuckets.length >= 2) {
    const inSweetSpot = withSleep.filter(
      (m) =>
        m.preBedWakeWindowMin !== null &&
        m.preBedWakeWindowMin >= optimalPreBedWindow.minMinutes &&
        m.preBedWakeWindowMin <= optimalPreBedWindow.maxMinutes,
    )
    const outsideSpot = withSleep.filter(
      (m) =>
        m.preBedWakeWindowMin !== null &&
        (m.preBedWakeWindowMin < optimalPreBedWindow.minMinutes ||
          m.preBedWakeWindowMin > optimalPreBedWindow.maxMinutes),
    )

    if (inSweetSpot.length >= 2 && outsideSpot.length >= 2) {
      const medSleepIn = computeMedian(inSweetSpot.map((m) => m.totalSleepMin)) ?? 0
      const medSleepOut = computeMedian(outsideSpot.map((m) => m.totalSleepMin)) ?? 0
      const sleepDelta = Math.round(medSleepIn - medSleepOut)

      const medOnsetIn = computeMedian(
        inSweetSpot.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
      )
      const medOnsetOut = computeMedian(
        outsideSpot.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
      )
      const onsetDelta =
        medOnsetIn !== null && medOnsetOut !== null ? Math.round(medOnsetIn - medOnsetOut) : 0

      const avgWakesIn = avgOf(inSweetSpot.map((m) => m.nightWakings)) ?? 0
      const avgWakesOut = avgOf(outsideSpot.map((m) => m.nightWakings)) ?? 0
      const wakeDelta = avgWakesIn - avgWakesOut

      const primaryBadge =
        Math.abs(sleepDelta) >= 15
          ? `${sleepDelta > 0 ? '+' : ''}${sleepDelta}m night sleep`
          : `${onsetDelta <= 0 ? '' : '+'}${onsetDelta}m to sleep`
      const secondaryBadge =
        Math.abs(wakeDelta) >= 0.25
          ? `${wakeDelta <= 0 ? '' : '+'}${wakeDelta.toFixed(1)} wakings`
          : undefined

      variableImpacts.push({
        id: 'impact_prebed_ww',
        variableLabel: 'Pre-Bed Wake Window',
        category: 'wake_window',
        headline: `Sweet spot is ${optimalPreBedWindow.label} before bed`,
        summary: `When bedtime falls ${optimalPreBedWindow.label} after her last nap, she averages ${avgWakesIn.toFixed(1)} wakings (vs ${avgWakesOut.toFixed(1)}) and ${formatSleepDuration(medSleepIn)} night sleep (vs ${formatSleepDuration(medSleepOut)}).`,
        impactBadge: primaryBadge,
        secondaryBadge,
        sampleLabel: `${inSweetSpot.length} vs ${outsideSpot.length} nights`,
        effectScore: Math.abs(sleepDelta) / 8 + Math.abs(wakeDelta) * 5 + Math.abs(onsetDelta) / 4,
        tone: 'positive',
      })
    }
  }

  // 2. Last Nap Cutoff Time Impact
  const withNapEnd = withSleep.filter((m) => m.lastNapEndMin !== null)
  if (withNapEnd.length >= 4) {
    const medNapEnd = computeMedian(withNapEnd.map((m) => m.lastNapEndMin!))!
    const earlierEnd = withNapEnd.filter((m) => m.lastNapEndMin! <= medNapEnd)
    const laterEnd = withNapEnd.filter((m) => m.lastNapEndMin! > medNapEnd)
    if (earlierEnd.length >= 2 && laterEnd.length >= 2) {
      const onsetEarly = computeMedian(
        earlierEnd.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
      )
      const onsetLate = computeMedian(
        laterEnd.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
      )
      const sleepEarly = computeMedian(earlierEnd.map((m) => m.totalSleepMin)) ?? 0
      const sleepLate = computeMedian(laterEnd.map((m) => m.totalSleepMin)) ?? 0
      const sleepDiff = Math.round(sleepEarly - sleepLate)
      const onsetDiff =
        onsetEarly !== null && onsetLate !== null ? Math.round(onsetLate - onsetEarly) : 0

      if (Math.abs(onsetDiff) >= 3 || Math.abs(sleepDiff) >= 12) {
        const cutoffLabel = formatNightMinutes24h(medNapEnd)
        variableImpacts.push({
          id: 'impact_nap_cutoff',
          variableLabel: 'Last Nap Cutoff',
          category: 'naps',
          headline:
            onsetDiff >= 3
              ? `Naps ending before ${cutoffLabel} ease bedtime`
              : `Later nap end (after ${cutoffLabel}) still works well`,
          summary:
            onsetDiff >= 3
              ? `Finishing her last nap by ${cutoffLabel} cuts sleep onset by ${onsetDiff}m (${Math.round(onsetEarly!)}m vs ${Math.round(onsetLate!)}m median) with ${formatSleepDuration(sleepEarly)} night sleep.`
              : `Naps ending after ${cutoffLabel} average ${formatSleepDuration(sleepLate)} night sleep vs ${formatSleepDuration(sleepEarly)} when ending earlier.`,
          impactBadge:
            Math.abs(onsetDiff) >= 3
              ? `${onsetDiff > 0 ? '-' : '+'}${Math.abs(onsetDiff)}m onset`
              : `${sleepDiff >= 0 ? '+' : ''}${sleepDiff}m sleep`,
          sampleLabel: `${earlierEnd.length} vs ${laterEnd.length} nights`,
          effectScore: Math.abs(onsetDiff) / 3 + Math.abs(sleepDiff) / 10,
          tone: onsetDiff >= 3 ? 'positive' : 'neutral',
        })
      }
    }
  }

  // 3. Total Daytime Nap Sleep Impact
  const withNapTotal = withSleep.filter((m) => m.totalNapMin > 0)
  if (withNapTotal.length >= 4) {
    const medNap = computeMedian(withNapTotal.map((m) => m.totalNapMin))!
    const highNap = withNapTotal.filter((m) => m.totalNapMin >= medNap)
    const lowNap = withNapTotal.filter((m) => m.totalNapMin < medNap)
    if (highNap.length >= 2 && lowNap.length >= 2) {
      const sleepHigh = computeMedian(highNap.map((m) => m.totalSleepMin)) ?? 0
      const sleepLow = computeMedian(lowNap.map((m) => m.totalSleepMin)) ?? 0
      const sleepDiff = Math.round(sleepHigh - sleepLow)
      const wakesHigh = avgOf(highNap.map((m) => m.nightWakings)) ?? 0
      const wakesLow = avgOf(lowNap.map((m) => m.nightWakings)) ?? 0
      const wakeDiff = wakesHigh - wakesLow

      variableImpacts.push({
        id: 'impact_day_naps',
        variableLabel: 'Daytime Nap Total',
        category: 'naps',
        headline:
          sleepDiff >= 10
            ? `Solid naps (${formatSleepDuration(medNap)}+) protect night sleep`
            : sleepDiff <= -10
              ? `Longer naps (${formatSleepDuration(medNap)}+) trim night sleep`
              : `Night sleep stays balanced around ${formatSleepDuration(medNap)} of naps`,
        summary: `Days with ${formatSleepDuration(medNap)}+ of naps average ${formatSleepDuration(sleepHigh)} night sleep and ${wakesHigh.toFixed(1)} wakings vs ${formatSleepDuration(sleepLow)} and ${wakesLow.toFixed(1)} wakings on lighter nap days.`,
        impactBadge: `${sleepDiff >= 0 ? '+' : ''}${sleepDiff}m night sleep`,
        secondaryBadge:
          Math.abs(wakeDiff) >= 0.25
            ? `${wakeDiff <= 0 ? '' : '+'}${wakeDiff.toFixed(1)} wakings`
            : undefined,
        sampleLabel: `${highNap.length} vs ${lowNap.length} nights`,
        effectScore: Math.abs(sleepDiff) / 10 + Math.abs(wakeDiff) * 4,
        tone: sleepDiff >= 10 || wakeDiff <= -0.3 ? 'positive' : sleepDiff <= -15 ? 'attention' : 'neutral',
      })
    }
  }

  // 4. Bedtime Timing Impact (Earlier vs Later)
  const withBedtime = withSleep.filter((m) => m.wentToRoomMin !== null)
  if (withBedtime.length >= 4) {
    const medBed = computeMedian(withBedtime.map((m) => m.wentToRoomMin!))!
    const earlyBed = withBedtime.filter((m) => m.wentToRoomMin! <= medBed)
    const lateBed = withBedtime.filter((m) => m.wentToRoomMin! > medBed)
    if (earlyBed.length >= 2 && lateBed.length >= 2) {
      const sleepEarly = computeMedian(earlyBed.map((m) => m.totalSleepMin)) ?? 0
      const sleepLate = computeMedian(lateBed.map((m) => m.totalSleepMin)) ?? 0
      const sleepDiff = Math.round(sleepEarly - sleepLate)
      const wakesEarly = avgOf(earlyBed.map((m) => m.nightWakings)) ?? 0
      const wakesLate = avgOf(lateBed.map((m) => m.nightWakings)) ?? 0
      const wakeDiff = wakesEarly - wakesLate

      if (Math.abs(sleepDiff) >= 10 || Math.abs(wakeDiff) >= 0.3) {
        const medBedLbl = formatNightMinutes24h(medBed)
        variableImpacts.push({
          id: 'impact_bedtime',
          variableLabel: 'Bedtime Timing',
          category: 'routine',
          headline:
            sleepDiff >= 10
              ? `In room by ${medBedLbl} gives longer nights`
              : `Later bedtime (after ${medBedLbl}) works better`,
          summary: `Starting bedtime at or before ${medBedLbl} yields ${formatSleepDuration(sleepEarly)} night sleep and ${wakesEarly.toFixed(1)} wakings vs ${formatSleepDuration(sleepLate)} and ${wakesLate.toFixed(1)} wakings on later nights.`,
          impactBadge: `${sleepDiff >= 0 ? '+' : ''}${sleepDiff}m sleep`,
          secondaryBadge:
            Math.abs(wakeDiff) >= 0.25
              ? `${wakeDiff <= 0 ? '' : '+'}${wakeDiff.toFixed(1)} wakings`
              : undefined,
          sampleLabel: `${earlyBed.length} vs ${lateBed.length} nights`,
          effectScore: Math.abs(sleepDiff) / 9 + Math.abs(wakeDiff) * 4,
          tone: sleepDiff >= 10 ? 'positive' : 'neutral',
        })
      }
    }
  }

  // 5. Carried vs Not Carried (Independent Settling)
  const carriedSleepNights = withSleep.filter((m) => m.carriedFirstSleep === true)
  const independentSleepNights = withSleep.filter((m) => m.carriedFirstSleep === false)
  if (carriedSleepNights.length >= 2 && independentSleepNights.length >= 2) {
    const medOnsetCarried = computeMedian(
      carriedSleepNights.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const medOnsetIndep = computeMedian(
      independentSleepNights.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const avgWakesCarried = avgOf(carriedSleepNights.map((m) => m.nightWakings)) ?? 0
    const avgWakesIndep = avgOf(independentSleepNights.map((m) => m.nightWakings)) ?? 0
    const medStretchCarried = computeMedian(carriedSleepNights.map((m) => m.longestStretchMin)) ?? 0
    const medStretchIndep = computeMedian(independentSleepNights.map((m) => m.longestStretchMin)) ?? 0

    const wakeDiff = avgWakesIndep - avgWakesCarried
    const stretchDiff = Math.round(medStretchIndep - medStretchCarried)

    if (medOnsetCarried !== null && medOnsetIndep !== null) {
      const onsetDiff = Math.round(medOnsetCarried - medOnsetIndep)
      variableImpacts.push({
        id: 'impact_carried_vs_solo',
        variableLabel: 'Carried vs. Not Carried',
        category: 'method',
        headline:
          wakeDiff <= -0.25
            ? 'Not carried leads to fewer night wakings'
            : onsetDiff < -3
              ? 'Carrying speeds up falling asleep'
              : 'Similar night sleep whether carried or not',
        summary: `Carried onset takes ${Math.round(medOnsetCarried)}m (median) with ${avgWakesCarried.toFixed(1)} avg wakings and ${formatSleepDuration(medStretchCarried)} longest stretch; not carried takes ${Math.round(medOnsetIndep)}m with ${avgWakesIndep.toFixed(1)} wakings and ${formatSleepDuration(medStretchIndep)} stretch.`,
        impactBadge:
          Math.abs(wakeDiff) >= 0.25
            ? `${wakeDiff <= 0 ? '' : '+'}${wakeDiff.toFixed(1)} wakings (solo)`
            : `${onsetDiff <= 0 ? '' : '+'}${onsetDiff}m onset`,
        secondaryBadge:
          Math.abs(stretchDiff) >= 20
            ? `${stretchDiff > 0 ? '+' : ''}${formatSleepDuration(Math.abs(stretchDiff))} ${stretchDiff > 0 ? 'longer' : 'shorter'} stretch`
            : undefined,
        sampleLabel: `${carriedSleepNights.length} carried vs ${independentSleepNights.length} solo`,
        effectScore: Math.abs(wakeDiff) * 5 + Math.abs(onsetDiff) / 3 + Math.abs(stretchDiff) / 25,
        tone: wakeDiff <= -0.25 ? 'positive' : 'neutral',
      })

      const medWakesCarried = computeMedian(carriedSleepNights.map((m) => m.nightWakings)) ?? 0
      const medWakesIndep = computeMedian(independentSleepNights.map((m) => m.nightWakings)) ?? 0
      const wakeNote =
        medWakesIndep < medWakesCarried
          ? `and fewer night wakings (${medWakesIndep.toFixed(1)} vs ${medWakesCarried.toFixed(1)} median)`
          : medWakesCarried < medWakesIndep
            ? `with ${medWakesCarried.toFixed(1)} vs ${medWakesIndep.toFixed(1)} median wakings`
            : `with similar night wakings (${medWakesIndep.toFixed(1)} median)`

      patterns.push({
        id: 'carried_vs_independent',
        title: 'Carried vs. Not Carried',
        metricLabel: `${Math.round(medOnsetCarried)}m vs ${Math.round(medOnsetIndep)}m`,
        summary:
          onsetDiff < -3
            ? `She falls asleep ${Math.abs(onsetDiff)}m faster when carried (${Math.round(medOnsetCarried)}m vs ${Math.round(medOnsetIndep)}m median), ${wakeNote}.`
            : onsetDiff > 3
              ? `She settles ${onsetDiff}m faster without carrying (${Math.round(medOnsetIndep)}m vs ${Math.round(medOnsetCarried)}m median), ${wakeNote}.`
              : `Sleep onset is similar whether carried (${Math.round(medOnsetCarried)}m) or not carried (${Math.round(medOnsetIndep)}m), ${wakeNote}.`,
        tone: medWakesIndep <= medWakesCarried ? 'positive' : 'neutral',
      })
    }
  }

  // 6. Bedtime Mood Impact
  const bedtimeMoodOnset = withSleep.filter(
    (m) => m.bedtimeMood !== undefined && m.onsetLatencyMin !== null,
  )
  if (bedtimeMoodOnset.length >= 4) {
    const calmBedtimes = bedtimeMoodOnset.filter((m) => (m.bedtimeMood || 0) >= 3)
    const fussyBedtimes = bedtimeMoodOnset.filter((m) => (m.bedtimeMood || 0) <= 2)
    if (calmBedtimes.length >= 2 && fussyBedtimes.length >= 2) {
      const medCalm = computeMedian(calmBedtimes.map((m) => m.onsetLatencyMin!))!
      const medFussy = computeMedian(fussyBedtimes.map((m) => m.onsetLatencyMin!))!
      const diff = Math.round(medFussy - medCalm)
      const wakesCalm = avgOf(calmBedtimes.map((m) => m.nightWakings)) ?? 0
      const wakesFussy = avgOf(fussyBedtimes.map((m) => m.nightWakings)) ?? 0
      const wakeDiff = wakesFussy - wakesCalm

      if (Math.abs(diff) >= 3 || Math.abs(wakeDiff) >= 0.3) {
        variableImpacts.push({
          id: 'impact_bedtime_mood',
          variableLabel: 'Bedtime Mood',
          category: 'mood',
          headline:
            diff > 0
              ? 'Calm evenings cut bedtime settling time'
              : 'Settles consistently even on fussy evenings',
          summary: `When she goes to bed Calm/Happy (3–5), onset is ${Math.round(medCalm)}m with ${wakesCalm.toFixed(1)} wakings vs ${Math.round(medFussy)}m and ${wakesFussy.toFixed(1)} wakings when Fussy/Tired (1–2).`,
          impactBadge: `${diff > 0 ? '-' : '+'}${Math.abs(diff)}m onset`,
          secondaryBadge:
            Math.abs(wakeDiff) >= 0.3
              ? `${wakeDiff > 0 ? '-' : '+'}${Math.abs(wakeDiff).toFixed(1)} wakings`
              : undefined,
          sampleLabel: `${calmBedtimes.length} calm vs ${fussyBedtimes.length} fussy`,
          effectScore: Math.abs(diff) / 3 + Math.abs(wakeDiff) * 4,
          tone: diff > 0 ? 'attention' : 'positive',
        })

        patterns.push({
          id: 'bedtime_mood_onset',
          title: 'Bedtime Mood & Settling',
          metricLabel: `${Math.round(medCalm)}m vs ${Math.round(medFussy)}m`,
          summary:
            diff > 0
              ? `On calm/happy evenings she falls asleep in ${Math.round(medCalm)}m (median) vs ${Math.round(medFussy)}m when fussy or tired.`
              : `Even on fussy/tired evenings she settles quickly (${Math.round(medFussy)}m vs ${Math.round(medCalm)}m median).`,
          tone: diff > 0 ? 'attention' : 'positive',
        })
      }
    }
  }

  // 7. Day State Modifiers: Health (Sick vs. Not Sick), Dinner Intake, Bath Timing, Active Day
  const dinnerLevels: { level: DinnerIntake; label: string }[] = [
    { level: 'little', label: 'Little / nothing' },
    { level: 'normal', label: 'Normal' },
    { level: 'well', label: 'Ate well' },
  ]
  const dinnerBreakdown: DinnerIntakeBucket[] = dinnerLevels.map(({ level, label }) => {
    const group = withSleep.filter((m) => m.dinnerIntake === level)
    return {
      level,
      label,
      nightCount: group.length,
      medianNightSleepMin: computeMedian(group.map((m) => m.totalSleepMin)),
      medianWakings: computeMedian(group.map((m) => m.nightWakings)),
      medianLongestStretchMin: computeMedian(
        group.map((m) => m.longestStretchMin).filter((v) => v > 0),
      ),
    }
  })

  // 7a. Health: Sick vs. Not Sick (binary)
  const sickNights = withSleep.filter((m) => m.isSick === true)
  const explicitHealthyNights = withSleep.filter((m) => m.isSick === false)
  const healthyNights =
    explicitHealthyNights.length >= 2
      ? explicitHealthyNights
      : withSleep.filter((m) => m.isSick !== true)

  if (sickNights.length >= 2 && healthyNights.length >= 2) {
    const sleepSick = computeMedian(sickNights.map((m) => m.totalSleepMin)) ?? 0
    const sleepHealthy = computeMedian(healthyNights.map((m) => m.totalSleepMin)) ?? 0
    const sleepDiff = Math.round(sleepSick - sleepHealthy)
    const wakesSick = avgOf(sickNights.map((m) => m.nightWakings)) ?? 0
    const wakesHealthy = avgOf(healthyNights.map((m) => m.nightWakings)) ?? 0
    const wakeDiff = wakesSick - wakesHealthy

    variableImpacts.push({
      id: 'impact_state_sick',
      variableLabel: 'Health (Sick vs. Not Sick)',
      category: 'state',
      headline:
        wakeDiff >= 0.3 || sleepDiff <= -15
          ? 'Sick days bring more wake-ups and shorter sleep'
          : 'Sleep stays resilient even on sick days',
      summary: `When sick, she averages ${formatSleepDuration(sleepSick)} sleep and ${wakesSick.toFixed(1)} wakings vs ${formatSleepDuration(sleepHealthy)} and ${wakesHealthy.toFixed(1)} wakings when not sick.`,
      impactBadge:
        Math.abs(sleepDiff) >= 12
          ? `${sleepDiff > 0 ? '+' : ''}${sleepDiff}m sleep`
          : `${wakeDiff >= 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`,
      secondaryBadge:
        Math.abs(sleepDiff) >= 12 && Math.abs(wakeDiff) >= 0.25
          ? `${wakeDiff >= 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`
          : undefined,
      sampleLabel: `${sickNights.length} sick vs ${healthyNights.length} healthy`,
      effectScore: Math.abs(sleepDiff) / 8 + Math.abs(wakeDiff) * 5 + 1.5,
      tone: wakeDiff >= 0.3 || sleepDiff <= -15 ? 'attention' : 'positive',
    })
  }

  // 7b. Dinner Intake: Ate well vs Normal vs Little or nothing
  const ateWellNights = withSleep.filter((m) => m.dinnerIntake === 'well')
  const normalDinnerNights = withSleep.filter((m) => m.dinnerIntake === 'normal')
  const littleDinnerNights = withSleep.filter((m) => m.dinnerIntake === 'little')
  const hasWellAndLittle = ateWellNights.length >= 2 && littleDinnerNights.length >= 2
  const hasWellAndOther =
    ateWellNights.length >= 2 && normalDinnerNights.length + littleDinnerNights.length >= 2
  const hasLittleAndOther =
    littleDinnerNights.length >= 2 && normalDinnerNights.length + ateWellNights.length >= 2

  if (hasWellAndLittle || hasWellAndOther || hasLittleAndOther) {
    const highGroup = hasWellAndLittle
      ? ateWellNights
      : hasWellAndOther
        ? ateWellNights
        : [...ateWellNights, ...normalDinnerNights]
    const lowGroup = hasWellAndLittle
      ? littleDinnerNights
      : hasLittleAndOther
        ? littleDinnerNights
        : [...normalDinnerNights, ...littleDinnerNights]

    const highLbl = hasWellAndLittle || hasWellAndOther ? 'ate well' : 'ate normal/well'
    const lowLbl = hasWellAndLittle || hasLittleAndOther ? 'ate little/nothing' : 'ate normal/little'

    const sleepHigh = computeMedian(highGroup.map((m) => m.totalSleepMin)) ?? 0
    const sleepLow = computeMedian(lowGroup.map((m) => m.totalSleepMin)) ?? 0
    const sleepDiff = Math.round(sleepHigh - sleepLow)
    const wakesHigh = avgOf(highGroup.map((m) => m.nightWakings)) ?? 0
    const wakesLow = avgOf(lowGroup.map((m) => m.nightWakings)) ?? 0
    const wakeDiff = wakesHigh - wakesLow
    const stretchHigh = computeMedian(highGroup.map((m) => m.longestStretchMin)) ?? 0
    const stretchLow = computeMedian(lowGroup.map((m) => m.longestStretchMin)) ?? 0
    const stretchDiff = Math.round(stretchHigh - stretchLow)

    variableImpacts.push({
      id: 'impact_state_dinner',
      variableLabel: 'Dinner Intake',
      category: 'state',
      headline:
        sleepDiff >= 12 || wakeDiff <= -0.3
          ? 'Eating well at dinner supports longer, calmer sleep'
          : 'Dinner amount has a mild effect on overnight sleep',
      summary: `When she ${highLbl}, she sleeps ${formatSleepDuration(sleepHigh)} (${formatSleepDuration(stretchHigh)} longest stretch, ${wakesHigh.toFixed(1)} wakings) vs ${formatSleepDuration(sleepLow)} (${formatSleepDuration(stretchLow)} stretch, ${wakesLow.toFixed(1)} wakings) when she ${lowLbl}.`,
      impactBadge:
        Math.abs(sleepDiff) >= 12
          ? `${sleepDiff > 0 ? '+' : ''}${sleepDiff}m night sleep`
          : Math.abs(stretchDiff) >= 20
            ? `${stretchDiff > 0 ? '+' : ''}${stretchDiff}m stretch`
            : `${wakeDiff <= 0 ? '' : '+'}${wakeDiff.toFixed(1)} wakings`,
      secondaryBadge:
        Math.abs(wakeDiff) >= 0.25 && (Math.abs(sleepDiff) >= 12 || Math.abs(stretchDiff) >= 20)
          ? `${wakeDiff <= 0 ? '' : '+'}${wakeDiff.toFixed(1)} wakings`
          : undefined,
      sampleLabel: `${highGroup.length} vs ${lowGroup.length} nights`,
      effectScore: Math.abs(sleepDiff) / 8 + Math.abs(wakeDiff) * 5 + Math.abs(stretchDiff) / 30 + 1,
      tone: sleepDiff >= 12 || wakeDiff <= -0.3 ? 'positive' : 'neutral',
    })
  }

  // 7c. Bath Timing (Morning vs. Afternoon vs. None)
  const afternoonBath = withSleep.filter((m) => m.bathTime === 'afternoon')
  const morningBath = withSleep.filter((m) => m.bathTime === 'morning')
  const noBath = withSleep.filter((m) => m.bathTime === 'none')
  const anyBath = [...afternoonBath, ...morningBath]

  const compareBathGroups = (
    primary: SleepNightMetrics[],
    baseline: SleepNightMetrics[],
    primaryLbl: string,
    baselineLbl: string,
  ) => {
    const sleepA = computeMedian(primary.map((m) => m.totalSleepMin)) ?? 0
    const sleepB = computeMedian(baseline.map((m) => m.totalSleepMin)) ?? 0
    const sleepDiff = Math.round(sleepA - sleepB)
    const wakesA = avgOf(primary.map((m) => m.nightWakings)) ?? 0
    const wakesB = avgOf(baseline.map((m) => m.nightWakings)) ?? 0
    const wakeDiff = wakesA - wakesB
    const onsetA = computeMedian(
      primary.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const onsetB = computeMedian(
      baseline.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const onsetDiff = onsetA !== null && onsetB !== null ? Math.round(onsetA - onsetB) : 0

    if (Math.abs(sleepDiff) >= 12 || Math.abs(wakeDiff) >= 0.3 || Math.abs(onsetDiff) >= 4) {
      const isGood = sleepDiff >= 12 || wakeDiff <= -0.3 || onsetDiff <= -4
      variableImpacts.push({
        id: 'impact_state_bathTime',
        variableLabel: 'Bath Timing',
        category: 'state',
        headline: isGood
          ? `${primaryLbl} links to smoother nights than ${baselineLbl}`
          : `${baselineLbl} shows slightly calmer nights than ${primaryLbl}`,
        summary: `${primaryLbl}: ${formatSleepDuration(sleepA)} sleep, ${wakesA.toFixed(1)} wakings${onsetA !== null ? `, ${Math.round(onsetA)}m onset` : ''} vs ${formatSleepDuration(sleepB)}, ${wakesB.toFixed(1)} wakings${onsetB !== null ? `, ${Math.round(onsetB)}m onset` : ''} (${baselineLbl}).`,
        impactBadge:
          Math.abs(onsetDiff) >= 4
            ? `${onsetDiff > 0 ? '+' : ''}${onsetDiff}m onset`
            : Math.abs(sleepDiff) >= 12
              ? `${sleepDiff > 0 ? '+' : ''}${sleepDiff}m sleep`
              : `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`,
        secondaryBadge:
          Math.abs(onsetDiff) >= 4 && Math.abs(sleepDiff) >= 12
            ? `${sleepDiff > 0 ? '+' : ''}${sleepDiff}m sleep`
            : Math.abs(wakeDiff) >= 0.3
              ? `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`
              : undefined,
        sampleLabel: `${primary.length} vs ${baseline.length} nights`,
        effectScore: Math.abs(sleepDiff) / 9 + Math.abs(wakeDiff) * 4 + Math.abs(onsetDiff) / 3.5,
        tone: isGood ? 'positive' : 'neutral',
      })
    }
  }

  if (afternoonBath.length >= 2 && (morningBath.length >= 2 || noBath.length >= 2)) {
    const compareBase =
      morningBath.length >= 2 && noBath.length >= 2
        ? [...morningBath, ...noBath]
        : noBath.length >= 2
          ? noBath
          : morningBath
    const baseLabel =
      morningBath.length >= 2 && noBath.length >= 2
        ? 'morning or no bath'
        : noBath.length >= 2
          ? 'no bath'
          : 'morning bath'
    compareBathGroups(afternoonBath, compareBase, 'Afternoon bath', baseLabel)
  } else if (anyBath.length >= 2 && noBath.length >= 2) {
    compareBathGroups(anyBath, noBath, 'Bath day', 'no bath')
  }

  // 7d. Active / Outdoors Day (binary)
  const activeYes = withSleep.filter((m) => m.activeDay === true)
  const activeExplicitNo = withSleep.filter((m) => m.activeDay === false)
  const activeNo =
    activeExplicitNo.length >= 2
      ? activeExplicitNo
      : withSleep.filter((m) => m.activeDay !== true)
  if (activeYes.length >= 2 && activeNo.length >= 2) {
    const sleepYes = computeMedian(activeYes.map((m) => m.totalSleepMin)) ?? 0
    const sleepNo = computeMedian(activeNo.map((m) => m.totalSleepMin)) ?? 0
    const sleepDiff = Math.round(sleepYes - sleepNo)
    const wakesYes = avgOf(activeYes.map((m) => m.nightWakings)) ?? 0
    const wakesNo = avgOf(activeNo.map((m) => m.nightWakings)) ?? 0
    const wakeDiff = wakesYes - wakesNo
    const onsetYes = computeMedian(
      activeYes.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const onsetNo = computeMedian(
      activeNo.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const onsetDiff = onsetYes !== null && onsetNo !== null ? Math.round(onsetYes - onsetNo) : 0

    if (Math.abs(sleepDiff) >= 12 || Math.abs(wakeDiff) >= 0.3 || Math.abs(onsetDiff) >= 4) {
      const isGood = sleepDiff >= 12 || wakeDiff <= -0.3 || onsetDiff <= -4
      variableImpacts.push({
        id: 'impact_state_activeDay',
        variableLabel: 'Active / Outdoors',
        category: 'state',
        headline: isGood
          ? 'Active / Outdoors days help her sleep better'
          : 'Active / Outdoors days make nights choppier',
        summary: `On active days: ${formatSleepDuration(sleepYes)} sleep, ${wakesYes.toFixed(1)} wakings${onsetYes !== null ? `, ${Math.round(onsetYes)}m onset` : ''} vs ${formatSleepDuration(sleepNo)}, ${wakesNo.toFixed(1)} wakings${onsetNo !== null ? `, ${Math.round(onsetNo)}m onset` : ''} (quiet days).`,
        impactBadge:
          Math.abs(sleepDiff) >= 12
            ? `${sleepDiff > 0 ? '+' : ''}${sleepDiff}m sleep`
            : Math.abs(onsetDiff) >= 4
              ? `${onsetDiff > 0 ? '+' : ''}${onsetDiff}m onset`
              : `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`,
        secondaryBadge:
          Math.abs(sleepDiff) >= 12 && Math.abs(wakeDiff) >= 0.3
            ? `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`
            : undefined,
        sampleLabel: `${activeYes.length} vs ${activeNo.length} nights`,
        effectScore: Math.abs(sleepDiff) / 9 + Math.abs(wakeDiff) * 4 + Math.abs(onsetDiff) / 4,
        tone: isGood ? 'positive' : 'attention',
      })
    }
  }

  // 7e. Day Setting: Daycare vs. Home
  const daycareNights = withSleep.filter((m) => m.daySetting === 'daycare')
  const homeNights = withSleep.filter((m) => m.daySetting === 'home')
  if (daycareNights.length >= 2 && homeNights.length >= 2) {
    const sleepDaycare = computeMedian(daycareNights.map((m) => m.totalSleepMin)) ?? 0
    const sleepHome = computeMedian(homeNights.map((m) => m.totalSleepMin)) ?? 0
    const sleepDiff = Math.round(sleepDaycare - sleepHome)
    const wakesDaycare = avgOf(daycareNights.map((m) => m.nightWakings)) ?? 0
    const wakesHome = avgOf(homeNights.map((m) => m.nightWakings)) ?? 0
    const wakeDiff = wakesDaycare - wakesHome
    const onsetDaycare = computeMedian(
      daycareNights.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const onsetHome = computeMedian(
      homeNights.map((m) => m.onsetLatencyMin).filter((v): v is number => v !== null),
    )
    const onsetDiff =
      onsetDaycare !== null && onsetHome !== null ? Math.round(onsetDaycare - onsetHome) : 0

    const daycareBetter = sleepDiff >= 12 || wakeDiff <= -0.3 || onsetDiff <= -4
    const homeBetter = sleepDiff <= -12 || wakeDiff >= 0.3 || onsetDiff >= 4

    variableImpacts.push({
      id: 'impact_state_daySetting',
      variableLabel: 'Daycare vs. Home',
      category: 'state',
      headline: daycareBetter
        ? 'Daycare days link to smoother, longer night sleep'
        : homeBetter
          ? 'Home days bring calmer nights than daycare days'
          : 'Night sleep stays consistent between daycare and home days',
      summary: `After daycare: ${formatSleepDuration(sleepDaycare)} sleep, ${wakesDaycare.toFixed(1)} wakings${onsetDaycare !== null ? `, ${Math.round(onsetDaycare)}m onset` : ''} vs ${formatSleepDuration(sleepHome)}, ${wakesHome.toFixed(1)} wakings${onsetHome !== null ? `, ${Math.round(onsetHome)}m onset` : ''} on home days.`,
      impactBadge:
        Math.abs(sleepDiff) >= 12
          ? `${sleepDiff > 0 ? '+' : ''}${sleepDiff}m sleep (daycare)`
          : Math.abs(wakeDiff) >= 0.25
            ? `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings (daycare)`
            : `${onsetDiff > 0 ? '+' : ''}${onsetDiff}m onset`,
      secondaryBadge:
        Math.abs(sleepDiff) >= 12 && Math.abs(wakeDiff) >= 0.25
          ? `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`
          : undefined,
      sampleLabel: `${daycareNights.length} daycare vs ${homeNights.length} home`,
      effectScore: Math.abs(sleepDiff) / 9 + Math.abs(wakeDiff) * 4.5 + Math.abs(onsetDiff) / 4 + 0.8,
      tone: daycareBetter ? 'positive' : homeBetter ? 'attention' : 'neutral',
    })
  }

  // 8. Context Tag Impacts (overtired, good_nap, skipped_nap, calm_evening, etc.)
  for (const [tagId, tagLabel] of Object.entries(TAG_LABELS)) {
    const withTag = withSleep.filter((m) => m.moodTags.includes(tagId))
    const withoutTag = withSleep.filter((m) => !m.moodTags.includes(tagId))
    if (withTag.length >= 2 && withoutTag.length >= 2) {
      const sleepWith = computeMedian(withTag.map((m) => m.totalSleepMin)) ?? 0
      const sleepWithout = computeMedian(withoutTag.map((m) => m.totalSleepMin)) ?? 0
      const sleepDiff = Math.round(sleepWith - sleepWithout)
      const wakesWith = avgOf(withTag.map((m) => m.nightWakings)) ?? 0
      const wakesWithout = avgOf(withoutTag.map((m) => m.nightWakings)) ?? 0
      const wakeDiff = wakesWith - wakesWithout

      if (Math.abs(sleepDiff) >= 15 || Math.abs(wakeDiff) >= 0.4) {
        const isGood = sleepDiff >= 15 || wakeDiff <= -0.4
        variableImpacts.push({
          id: `impact_tag_${tagId}`,
          variableLabel: tagLabel,
          category: 'context',
          headline: isGood
            ? `${tagLabel} links to calmer nights`
            : `${tagLabel} disrupts sleep quality`,
          summary: `On "${tagLabel}" nights she averages ${formatSleepDuration(sleepWith)} sleep and ${wakesWith.toFixed(1)} wakings vs ${formatSleepDuration(sleepWithout)} and ${wakesWithout.toFixed(1)} wakings otherwise.`,
          impactBadge:
            Math.abs(sleepDiff) >= 15
              ? `${sleepDiff > 0 ? '+' : ''}${sleepDiff}m sleep`
              : `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`,
          secondaryBadge:
            Math.abs(sleepDiff) >= 15 && Math.abs(wakeDiff) >= 0.35
              ? `${wakeDiff > 0 ? '+' : ''}${wakeDiff.toFixed(1)} wakings`
              : undefined,
          sampleLabel: `${withTag.length} vs ${withoutTag.length} nights`,
          effectScore: Math.abs(sleepDiff) / 10 + Math.abs(wakeDiff) * 4,
          tone: isGood ? 'positive' : 'attention',
        })
      }
    }
  }

  // Sort impacts strongest-first and cap to top 8 so day state + wake windows all shine
  variableImpacts.sort((a, b) => b.effectScore - a.effectScore)

  // Pattern: Typical Night Waking Window
  if (allWakingHours.length >= 3 && medianWakingHourMin !== null) {
    patterns.push({
      id: 'median_waking_window',
      title: 'Typical Night Waking Time',
      metricLabel: formatNightMinutes24h(medianWakingHourMin),
      summary: `Across ${allWakingHours.length} logged night wakings, her median wake-up happens around ${formatNightMinutes24h(medianWakingHourMin)}.`,
      tone: 'neutral',
    })
  }

  // Pattern: Sleep Duration & Morning Mood
  const moodAndSleep = withSleep.filter((m) => m.morningMood !== undefined)
  if (moodAndSleep.length >= 4) {
    const medSleep = computeMedian(moodAndSleep.map((m) => m.totalSleepMin)) ?? 600
    const longerNights = moodAndSleep.filter((m) => m.totalSleepMin >= medSleep)
    const shorterNights = moodAndSleep.filter((m) => m.totalSleepMin < medSleep)
    if (longerNights.length >= 2 && shorterNights.length >= 2) {
      const avgLongMood =
        longerNights.reduce((s, m) => s + (m.morningMood || 0), 0) / longerNights.length
      const avgShortMood =
        shorterNights.reduce((s, m) => s + (m.morningMood || 0), 0) / shorterNights.length
      const delta = avgLongMood - avgShortMood
      patterns.push({
        id: 'sleep_morning_mood',
        title: 'Sleep & Morning Mood',
        metricLabel: `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} mood`,
        summary:
          delta >= 0.3
            ? `Nights above ${formatSleepDuration(medSleep)} average ${avgLongMood.toFixed(1)}/5 morning mood vs ${avgShortMood.toFixed(1)}/5 on shorter nights.`
            : `Her morning mood stays steady (${avgLongMood.toFixed(1)} vs ${avgShortMood.toFixed(1)}/5) across longer and shorter nights.`,
        tone: delta >= 0.3 ? 'positive' : 'neutral',
      })
    }
  }

  const factorModel = computeSleepFactorModel(metrics, optimalPreBedWindow)

  return {
    nightsTracked: ordered.length,
    nightsWithSleep: withSleep.length,
    medianTotalSleepMin: computeMedian(totalSleepVals),
    medianTotalNapMin: computeMedian(napVals),
    medianPreBedWakeWindowMin: computeMedian(preBedWwVals),
    medianBedtimeMin: computeMedian(bedtimeVals),
    medianFellAsleepMin: computeMedian(fellAsleepVals),
    medianOnsetLatencyMin: computeMedian(onsetVals),
    medianWakeTimeMin: computeMedian(wakeVals),
    medianNightWakings: computeMedian(wakingsVals),
    medianLongestStretchMin: computeMedian(stretchVals),
    medianWakingHourMin,
    carriedPct,
    avgBedtimeMood,
    avgMorningMood,
    optimalPreBedWindow,
    wakeWindowBuckets,
    dinnerBreakdown,
    variableImpacts,
    factorModel,
    nightMetrics: metrics,
    patterns,
  }
}
