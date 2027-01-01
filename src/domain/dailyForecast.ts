import type { SleepAnalyticsReport, SleepNightLog } from '../types/wellness'
import type { RigorousAnalyticsReport } from './analytics'
import { formatTime24h, parseLocalDateKey, toLocalDateKey, truncateToMinute } from './dateUtils'
import { flattenSleepEvents, type LiveSleepState } from './sleepAnalytics'

export type ForecastPhase = 'awake' | 'napping' | 'sleeping' | 'walking' | 'in_room' | 'empty'

export interface ArcSpan {
  id: string
  kind: 'sleep' | 'nap' | 'nap_target' | 'bedtime_target' | 'awake_elapsed'
  startMin: number // minutes from 06:00 local (0 = 06:00, 1080 = 24:00)
  endMin: number
  label?: string
  isLive?: boolean
}

export interface DailySleepForecast {
  phase: ForecastPhase
  statusHeadline: string
  elapsedLabel: string | null
  todayMorningWakeTs: number | null
  todayNapTotalMin: number
  bestNap: {
    status: 'upcoming' | 'live' | 'done' | 'none'
    windowLabel: string
    detail: string
    targetStartTs: number | null
    targetEndTs: number | null
    wakeByTs: number | null
    capMin: number | null
  }
  bestBedtime: {
    status: 'projected' | 'exact' | 'asleep' | 'guide'
    windowLabel: string
    detail: string
    roomStartTs: number | null
    roomEndTs: number | null
    expectedAsleepTs: number | null
    expectedWakeStartTs: number | null
    expectedWakeEndTs: number | null
  }
  dayProgress: {
    dayAwakeMin: number | null
    calmTargetMin: number | null
    napTotalMin: number
    morningWakeTs: number | null
    dayOutlook: string | null
    dayOutlookShort: string | null
    tone: 'good' | 'caution' | 'neutral'
  }
  sleepLoadNote?: string | null
  arc: {
    horizonStartTs: number
    horizonEndTs: number
    nowMin: number
    spans: ArcSpan[]
  }
}

function fmtDurShort(minutes: number): string {
  const r = Math.max(0, Math.round(minutes))
  if (r < 60) return `${r}m`
  const h = Math.floor(r / 60)
  const m = r % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function roundTo5Min(ts: number): number {
  const step = 5 * 60_000
  return Math.round(ts / step) * step
}

function formatRange(startTs: number, endTs: number): string {
  return `${formatTime24h(roundTo5Min(startTs))}–${formatTime24h(roundTo5Min(endTs))}`
}

function mapPhase(livePhase: LiveSleepState['phase'], hasEvents: boolean): ForecastPhase {
  if (!hasEvents) return 'empty'
  switch (livePhase) {
    case 'napping':
      return 'napping'
    case 'asleep_night':
      return 'sleeping'
    case 'walking':
      return 'walking'
    case 'in_room':
      return 'in_room'
    case 'awake_day':
    case 'awake_night':
    case 'morning_up':
    default:
      return 'awake'
  }
}

function toHorizonMin(ts: number, horizonStartTs: number, horizonDurationMin: number): number {
  return Math.max(0, Math.min(horizonDurationMin, (ts - horizonStartTs) / 60_000))
}

/**
 * Computes an adaptive, live-updating daily forecast for Baby Sleep:
 * - Best Nap window (before nap), live Wake-By time (during nap), or completed summary (after nap)
 * - Best Bedtime window (projected dynamically pre-nap/during-nap, exact post-nap, or wake forecast while asleep)
 * - Normalized 06:00 -> 24:00 circadian arc spans for the Landing Hub visualization
 */
export function computeDailySleepForecast(input: {
  todayKey: string
  sleepNights: SleepNightLog[]
  sleepAnalytics: SleepAnalyticsReport
  rigorousAnalytics: RigorousAnalyticsReport
  liveState: LiveSleepState
  nowMs?: number
}): DailySleepForecast {
  const nowMs = truncateToMinute(input.nowMs ?? Date.now())
  const { todayKey, sleepNights, sleepAnalytics, rigorousAnalytics, liveState } = input
  const allEvents = flattenSleepEvents(sleepNights)
  const hasAnyEvents = allEvents.length > 0

  const horizonStartDate = parseLocalDateKey(todayKey)
  horizonStartDate.setHours(6, 0, 0, 0)
  const horizonStartTs = horizonStartDate.getTime()
  const horizonDurationMin = 18 * 60 // 06:00 -> 24:00 (18h)
  const horizonEndTs = horizonStartTs + horizonDurationMin * 60_000
  const nowMin = toHorizonMin(nowMs, horizonStartTs, horizonDurationMin)

  const plan = rigorousAnalytics.childSleep.tonightPlan
  const budget = rigorousAnalytics.childSleep.sleepBudget
  const sp = rigorousAnalytics.childSleep.sleepPressure
  const calmTargetMin =
    plan?.calmDayAwakeThresholdMin ??
    rigorousAnalytics.childSleep.wakingDriverThresholdMin ??
    budget.totalDayAwakeSummary.median ??
    null

  const todayEvents = allEvents.filter((ev) => toLocalDateKey(new Date(ev.timestamp)) === todayKey)
  const morningWakeEv = todayEvents.find((ev) => ev.type === 'morning_wake') ?? null
  const todayMorningWakeTs =
    morningWakeEv?.timestamp ??
    (plan?.dateKey === todayKey ? plan.todayMorningWakeTs : null) ??
    null

  // Extract today's completed and live nap segments
  const completedNaps: { startTs: number; endTs: number; durationMin: number }[] = []
  let openNapStartTs: number | null = null
  for (const ev of todayEvents) {
    if (ev.type === 'nap_start') {
      openNapStartTs = ev.timestamp
    } else if (ev.type === 'nap_end' && openNapStartTs !== null) {
      const dur = Math.max(0, Math.round((ev.timestamp - openNapStartTs) / 60_000))
      completedNaps.push({ startTs: openNapStartTs, endTs: ev.timestamp, durationMin: dur })
      openNapStartTs = null
    }
  }
  const liveNapElapsedMin =
    openNapStartTs !== null ? Math.max(0, Math.round((nowMs - openNapStartTs) / 60_000)) : 0
  const todayNapTotalMin =
    completedNaps.reduce((sum, n) => sum + n.durationMin, 0) +
    (openNapStartTs !== null ? liveNapElapsedMin : 0)

  const lastCompletedNap = completedNaps.length > 0 ? completedNaps[completedNaps.length - 1] : null

  // Extract tonight's bedtime onset if already logged today (or active overnight between 00:00–05:59)
  const nowHour = new Date(nowMs).getHours()
  const isOvernightActive =
    nowHour < 6 &&
    (liveState.phase === 'asleep_night' ||
      liveState.phase === 'awake_night' ||
      liveState.phase === 'walking' ||
      liveState.phase === 'in_room')
  const overnightFallbackAsleepEv = isOvernightActive
    ? [...allEvents]
        .reverse()
        .find(
          (ev) =>
            ev.type === 'fell_asleep' &&
            ev.timestamp <= nowMs &&
            nowMs - ev.timestamp <= 14 * 3_600_000,
        ) ?? null
    : null
  const todayFellAsleepEv =
    todayEvents.find((ev) => ev.type === 'fell_asleep' && ev.timestamp >= horizonStartTs + 10 * 3_600_000) ??
    todayEvents.find(
      (ev) =>
        ev.type === 'fell_asleep' &&
        (todayMorningWakeTs === null || ev.timestamp > todayMorningWakeTs + 4 * 3_600_000),
    ) ??
    overnightFallbackAsleepEv

  // Historical medians with sensible toddler fallbacks
  const histWw1Min = budget.ww1Summary.median ?? sleepAnalytics.medianPreBedWakeWindowMin ?? 240
  const ww1Lo = Math.max(150, Math.round(histWw1Min - 15))
  const ww1Hi = Math.max(ww1Lo + 20, Math.round(histWw1Min + 15))

  const histOptRoomLo =
    sp.optimalRoomEntryMin ??
    (sleepAnalytics.medianPreBedWakeWindowMin !== null
      ? Math.round(sleepAnalytics.medianPreBedWakeWindowMin - 20)
      : 270)
  const histOptRoomHi =
    sp.optimalRoomEntryMax ??
    (sleepAnalytics.medianPreBedWakeWindowMin !== null
      ? Math.round(sleepAnalytics.medianPreBedWakeWindowMin)
      : 300)
  const histSettleFloorMin =
    sp.ww2ToSleepSummary.median ?? Math.round((histOptRoomLo + histOptRoomHi) / 2 + 20)
  const histNapMedMin =
    budget.napSummary.median ?? sleepAnalytics.medianTotalNapMin ?? 90
  const recommendedCapMin =
    plan?.recommendedNapCapMin ??
    Math.max(45, Math.min(150, Math.round(histNapMedMin / 5) * 5))
  const histNightMedMin =
    budget.nightSleepSummary.median ?? sleepAnalytics.medianTotalSleepMin ?? 630

  // Phase & headline
  const phase = mapPhase(liveState.phase, hasAnyEvents)
  let statusHeadline = 'Ready to track'
  let elapsedLabel: string | null = null

  if (!hasAnyEvents) {
    statusHeadline =
      nowHour < 12 ? 'Good morning' : nowHour < 18 ? 'Good afternoon' : 'Good evening'
    elapsedLabel = 'Tap below when baby wakes to build today’s schedule'
  } else {
    switch (liveState.phase) {
      case 'napping':
        statusHeadline = 'Napping'
        elapsedLabel =
          liveState.elapsedMin !== null ? fmtDurShort(liveState.elapsedMin) : 'In progress'
        break
      case 'asleep_night':
        statusHeadline = 'Asleep'
        elapsedLabel =
          liveState.elapsedMin !== null ? fmtDurShort(liveState.elapsedMin) : 'Overnight'
        break
      case 'walking':
        statusHeadline = 'Walking'
        elapsedLabel =
          liveState.elapsedMin !== null ? fmtDurShort(liveState.elapsedMin) : 'In progress'
        break
      case 'in_room':
        statusHeadline = 'In room'
        elapsedLabel =
          liveState.elapsedMin !== null ? fmtDurShort(liveState.elapsedMin) : 'Winding down'
        break
      case 'awake_night':
        statusHeadline = 'Awake overnight'
        elapsedLabel =
          liveState.elapsedMin !== null ? fmtDurShort(liveState.elapsedMin) : 'Up right now'
        break
      case 'morning_up':
      case 'awake_day':
      default:
        statusHeadline = 'Awake'
        elapsedLabel =
          liveState.currentWakeWindowMin !== null
            ? fmtDurShort(liveState.currentWakeWindowMin)
            : liveState.elapsedMin !== null
              ? fmtDurShort(liveState.elapsedMin)
              : null
        break
    }
  }

  // 1. Best Nap Forecast
  let bestNap: DailySleepForecast['bestNap'] = {
    status: 'none',
    windowLabel: hasAnyEvents ? 'Waiting for wake' : 'Waiting for wake',
    detail: hasAnyEvents ? 'Tap Up for the Day to project nap' : 'Builds today’s nap window',
    targetStartTs: null,
    targetEndTs: null,
    wakeByTs: null,
    capMin: null,
  }

  if (openNapStartTs !== null) {
    const capMin = recommendedCapMin
    const wakeByTs =
      (plan?.recommendedNapWakeByTs && plan.recommendedNapWakeByTs > openNapStartTs
        ? plan.recommendedNapWakeByTs
        : openNapStartTs + capMin * 60_000)
    const remainingMin = Math.round((wakeByTs - nowMs) / 60_000)
    bestNap = {
      status: 'live',
      windowLabel: `Wake by ${formatTime24h(roundTo5Min(wakeByTs))}`,
      detail:
        remainingMin > 0
          ? `${fmtDurShort(liveNapElapsedMin)} in · ~${fmtDurShort(remainingMin)} left (target ~${fmtDurShort(capMin)})`
          : `${fmtDurShort(liveNapElapsedMin)} in · past ~${fmtDurShort(capMin)} target`,
      targetStartTs: openNapStartTs,
      targetEndTs: wakeByTs,
      wakeByTs,
      capMin,
    }
  } else if (lastCompletedNap !== null) {
    bestNap = {
      status: 'done',
      windowLabel: `Done · ${fmtDurShort(todayNapTotalMin)}`,
      detail:
        completedNaps.length > 1
          ? `${completedNaps.length} naps · last ended ${formatTime24h(lastCompletedNap.endTs)}`
          : `${formatTime24h(lastCompletedNap.startTs)}–${formatTime24h(lastCompletedNap.endTs)}`,
      targetStartTs: lastCompletedNap.startTs,
      targetEndTs: lastCompletedNap.endTs,
      wakeByTs: null,
      capMin: null,
    }
  } else if (todayMorningWakeTs !== null) {
    const startTs = todayMorningWakeTs + ww1Lo * 60_000
    const endTs = todayMorningWakeTs + ww1Hi * 60_000
    const minsUntil = Math.round((startTs - nowMs) / 60_000)
    const timingNote =
      minsUntil > 15
        ? `In ${fmtDurShort(minsUntil)} · target ~${fmtDurShort(recommendedCapMin)} nap`
        : minsUntil >= -30
          ? `Window open · target ~${fmtDurShort(recommendedCapMin)} nap`
          : `Target ~${fmtDurShort(recommendedCapMin)} nap`
    bestNap = {
      status: 'upcoming',
      windowLabel: formatRange(startTs, endTs),
      detail: timingNote,
      targetStartTs: startTs,
      targetEndTs: endTs,
      wakeByTs: null,
      capMin: recommendedCapMin,
    }
  }

  // 2. Best Bedtime Forecast
  let bestBedtime: DailySleepForecast['bestBedtime'] = {
    status: 'guide',
    windowLabel: hasAnyEvents
      ? `${fmtDurShort(histOptRoomLo)}–${fmtDurShort(histOptRoomHi)}`
      : '—',
    detail: hasAnyEvents
      ? 'Typical awake time after nap'
      : 'Updates after morning wake',
    roomStartTs: null,
    roomEndTs: null,
    expectedAsleepTs: null,
    expectedWakeStartTs: null,
    expectedWakeEndTs: null,
  }

  if (
    todayFellAsleepEv !== null ||
    (liveState.phase === 'asleep_night' && liveState.sinceTs !== null) ||
    overnightFallbackAsleepEv !== null
  ) {
    const asleepTs =
      overnightFallbackAsleepEv?.timestamp ??
      todayFellAsleepEv?.timestamp ??
      liveState.sinceTs!
    const estNight = plan?.expectedNightSleepMin ?? Math.round(histNightMedMin)
    const wakeStartTs = plan?.expectedMorningWakeStartTs ?? asleepTs + (estNight - 15) * 60_000
    const wakeEndTs = plan?.expectedMorningWakeEndTs ?? asleepTs + (estNight + 15) * 60_000
    bestBedtime = {
      status: 'asleep',
      windowLabel: `Asleep ${formatTime24h(asleepTs)}`,
      detail: `Wake ~${formatRange(wakeStartTs, wakeEndTs)}`,
      roomStartTs: null,
      roomEndTs: null,
      expectedAsleepTs: asleepTs,
      expectedWakeStartTs: wakeStartTs,
      expectedWakeEndTs: wakeEndTs,
    }
  } else if (lastCompletedNap !== null && openNapStartTs === null) {
    // Exact post-nap bedtime window
    const roomStartTs =
      (plan?.mode === 'live_post_nap' && plan.dateKey === todayKey && plan.targetRoomStartTs) ||
      lastCompletedNap.endTs + histOptRoomLo * 60_000
    const roomEndTs =
      (plan?.mode === 'live_post_nap' && plan.dateKey === todayKey && plan.targetRoomEndTs) ||
      lastCompletedNap.endTs + histOptRoomHi * 60_000
    const expectedAsleepTs =
      (plan?.mode === 'live_post_nap' && plan.dateKey === todayKey && plan.expectedAsleepTs) ||
      lastCompletedNap.endTs + Math.round(histSettleFloorMin) * 60_000
    bestBedtime = {
      status: 'exact',
      windowLabel: formatRange(roomStartTs, roomEndTs),
      detail: `Asleep ~${formatTime24h(roundTo5Min(expectedAsleepTs))}`,
      roomStartTs,
      roomEndTs,
      expectedAsleepTs,
      expectedWakeStartTs: expectedAsleepTs + (histNightMedMin - 15) * 60_000,
      expectedWakeEndTs: expectedAsleepTs + (histNightMedMin + 15) * 60_000,
    }
  } else if (openNapStartTs !== null) {
    // Dynamic projection while nap is running
    const estNapEnd = Math.max(nowMs + 5 * 60_000, bestNap.wakeByTs ?? openNapStartTs + recommendedCapMin * 60_000)
    const roomStartTs = estNapEnd + histOptRoomLo * 60_000
    const roomEndTs = estNapEnd + histOptRoomHi * 60_000
    const expectedAsleepTs = estNapEnd + Math.round(histSettleFloorMin) * 60_000
    bestBedtime = {
      status: 'projected',
      windowLabel: `~${formatRange(roomStartTs, roomEndTs)}`,
      detail: `Updates when nap ends (~${formatTime24h(roundTo5Min(estNapEnd))})`,
      roomStartTs,
      roomEndTs,
      expectedAsleepTs,
      expectedWakeStartTs: expectedAsleepTs + (histNightMedMin - 15) * 60_000,
      expectedWakeEndTs: expectedAsleepTs + (histNightMedMin + 15) * 60_000,
    }
  } else if (todayMorningWakeTs !== null) {
    // Dynamic projection before nap has started
    const estNapMidStart = todayMorningWakeTs + ((ww1Lo + ww1Hi) / 2) * 60_000
    const estNapMidEnd = estNapMidStart + recommendedCapMin * 60_000
    const roomStartTs = estNapMidEnd + histOptRoomLo * 60_000
    const roomEndTs = estNapMidEnd + histOptRoomHi * 60_000
    const expectedAsleepTs = estNapMidEnd + Math.round(histSettleFloorMin) * 60_000
    bestBedtime = {
      status: 'projected',
      windowLabel: `~${formatRange(roomStartTs, roomEndTs)}`,
      detail: `Based on ~${fmtDurShort(recommendedCapMin)} nap`,
      roomStartTs,
      roomEndTs,
      expectedAsleepTs,
      expectedWakeStartTs: expectedAsleepTs + (histNightMedMin - 15) * 60_000,
      expectedWakeEndTs: expectedAsleepTs + (histNightMedMin + 15) * 60_000,
    }
  } else if (plan?.mode === 'live_post_nap' && plan.targetRoomStartTs && plan.targetRoomEndTs) {
    // Fresh incomplete cycle from analytics (e.g., clock drift / late night edge case)
    bestBedtime = {
      status: 'exact',
      windowLabel: formatRange(plan.targetRoomStartTs, plan.targetRoomEndTs),
      detail: plan.expectedAsleepTs
        ? `Asleep ~${formatTime24h(roundTo5Min(plan.expectedAsleepTs))}`
        : 'Based on last nap',
      roomStartTs: plan.targetRoomStartTs,
      roomEndTs: plan.targetRoomEndTs,
      expectedAsleepTs: plan.expectedAsleepTs,
      expectedWakeStartTs: plan.expectedMorningWakeStartTs,
      expectedWakeEndTs: plan.expectedMorningWakeEndTs,
    }
  }

  // 3. Day Progress & Outlook
  const targetRefTs =
    bestBedtime.roomStartTs && bestBedtime.roomEndTs
      ? (bestBedtime.roomStartTs + bestBedtime.roomEndTs) / 2
      : nowMs
  const computedDayAwakeMin =
    todayMorningWakeTs !== null
      ? Math.max(
          0,
          Math.round((Math.min(targetRefTs, horizonEndTs) - todayMorningWakeTs) / 60_000) -
            todayNapTotalMin,
        )
      : plan?.dateKey === todayKey
        ? plan.projectedDayAwakeMin
        : null

  let tone: DailySleepForecast['dayProgress']['tone'] = 'neutral'
  let dayOutlook: string | null = null
  let dayOutlookShort: string | null = null

  if (plan?.dateKey === todayKey && plan.statusNote) {
    dayOutlook = plan.statusNote
    tone = plan.statusTone
    if (tone === 'good') dayOutlookShort = 'On track for bedtime'
    else if (tone === 'caution') dayOutlookShort = 'Short on awake time'
  } else if (computedDayAwakeMin !== null && calmTargetMin !== null) {
    if (computedDayAwakeMin >= calmTargetMin) {
      tone = 'good'
      dayOutlook = `On track · ${fmtDurShort(computedDayAwakeMin)} total awake today`
      dayOutlookShort = 'On track for bedtime'
    } else {
      tone = 'caution'
      const shortBy = Math.round(calmTargetMin - computedDayAwakeMin)
      dayOutlook = `${fmtDurShort(shortBy)} short of ${fmtDurShort(calmTargetMin)} awake target`
      dayOutlookShort = 'Short on awake time'
    }
  } else if (bestNap.status === 'live' && bestNap.wakeByTs) {
    dayOutlook = `Wake by ${formatTime24h(roundTo5Min(bestNap.wakeByTs))} to protect tonight’s sleep pressure`
    dayOutlookShort = `Wake by ${formatTime24h(roundTo5Min(bestNap.wakeByTs))}`
  } else if (hasAnyEvents && todayMorningWakeTs === null) {
    dayOutlook = 'Tap Up for the Day when baby wakes for live nap & bedtime timing'
    dayOutlookShort = null
  }

  // 4. Build normalized 06:00 -> 24:00 circadian arc spans
  const spans: ArcSpan[] = []

  // Overnight sleep tail leading into morning wake
  const lastNightEndTs = todayMorningWakeTs ?? null
  if (lastNightEndTs !== null && lastNightEndTs > horizonStartTs) {
    spans.push({
      id: 'arc_morning_tail',
      kind: 'sleep',
      startMin: 0,
      endMin: toHorizonMin(lastNightEndTs, horizonStartTs, horizonDurationMin),
      label: `Up ${formatTime24h(lastNightEndTs)}`,
    })
  } else if (todayMorningWakeTs === null && allEvents.length > 0 && liveState.phase === 'asleep_night') {
    spans.push({
      id: 'arc_still_sleeping',
      kind: 'sleep',
      startMin: 0,
      endMin: nowMin,
      isLive: true,
    })
  }

  // Completed naps
  completedNaps.forEach((nap, idx) => {
    const s = toHorizonMin(nap.startTs, horizonStartTs, horizonDurationMin)
    const e = toHorizonMin(nap.endTs, horizonStartTs, horizonDurationMin)
    if (e > s) {
      spans.push({
        id: `arc_nap_${idx}`,
        kind: 'nap',
        startMin: s,
        endMin: e,
        label: fmtDurShort(nap.durationMin),
      })
    }
  })

  // Live open nap
  if (openNapStartTs !== null) {
    const s = toHorizonMin(openNapStartTs, horizonStartTs, horizonDurationMin)
    const e = Math.max(s + 8, nowMin)
    spans.push({
      id: 'arc_nap_live',
      kind: 'nap',
      startMin: s,
      endMin: e,
      isLive: true,
      label: 'Nap',
    })
    if (bestNap.wakeByTs && bestNap.wakeByTs > nowMs) {
      spans.push({
        id: 'arc_nap_cap',
        kind: 'nap_target',
        startMin: e,
        endMin: toHorizonMin(bestNap.wakeByTs, horizonStartTs, horizonDurationMin),
        label: `Cap ${formatTime24h(roundTo5Min(bestNap.wakeByTs))}`,
      })
    }
  } else if (bestNap.status === 'upcoming' && bestNap.targetStartTs && bestNap.targetEndTs) {
    const s = toHorizonMin(bestNap.targetStartTs, horizonStartTs, horizonDurationMin)
    const e = Math.max(s + 24, toHorizonMin(bestNap.targetEndTs, horizonStartTs, horizonDurationMin))
    spans.push({
      id: 'arc_nap_target',
      kind: 'nap_target',
      startMin: s,
      endMin: e,
      label: 'Best nap',
    })
  }

  // Tonight target bedtime or live night sleep
  if (todayFellAsleepEv !== null) {
    const s = toHorizonMin(todayFellAsleepEv.timestamp, horizonStartTs, horizonDurationMin)
    spans.push({
      id: 'arc_night_sleep',
      kind: 'sleep',
      startMin: s,
      endMin: horizonDurationMin,
      isLive: liveState.phase === 'asleep_night',
      label: `Asleep ${formatTime24h(todayFellAsleepEv.timestamp)}`,
    })
  } else if (bestBedtime.roomStartTs && bestBedtime.roomEndTs) {
    const s = toHorizonMin(bestBedtime.roomStartTs, horizonStartTs, horizonDurationMin)
    const e = Math.max(s + 26, toHorizonMin(bestBedtime.roomEndTs, horizonStartTs, horizonDurationMin))
    if (s < horizonDurationMin) {
      spans.push({
        id: 'arc_bedtime_target',
        kind: 'bedtime_target',
        startMin: s,
        endMin: Math.min(horizonDurationMin, e),
        label: 'Bedtime',
      })
    }
  }

  return {
    phase,
    statusHeadline,
    elapsedLabel,
    todayMorningWakeTs,
    todayNapTotalMin,
    bestNap,
    bestBedtime,
    dayProgress: {
      dayAwakeMin: computedDayAwakeMin,
      calmTargetMin,
      napTotalMin: todayNapTotalMin,
      morningWakeTs: todayMorningWakeTs,
      dayOutlook,
      dayOutlookShort,
      tone,
    },
    sleepLoadNote: rigorousAnalytics.childSleep.sleepDebt?.takeaway ?? null,
    arc: {
      horizonStartTs,
      horizonEndTs,
      nowMin,
      spans,
    },
  }
}
