import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Pencil, SlidersHorizontal, Trash2 } from 'lucide-react'
import type {
  SleepAnalyticsReport,
  SleepEvent,
  SleepEventType,
  SleepNightLog,
} from '../types/wellness'
import {
  SLEEP_EVENT_META,
  WAKING_REASON_OPTIONS,
} from '../db/seedPresets'
import {
  addDays,
  formatFriendlyDate,
  formatTime24h,
  parseLocalDateKey,
  toLocalDateKey,
} from '../domain/dateUtils'
import {
  assignEventsToDisplayCycles,
  dateAndTimeToTimestamp,
  extractContinuousFlow,
  flattenSleepEvents,
  getCurrentSleepState,
  getEventIntervalAnnotation,
  timestampToTimeInput,
  truncateToMinute,
} from '../domain/sleepAnalytics'
import type { RigorousAnalyticsReport } from '../domain/analytics'
import type { DailySleepForecast } from '../domain/dailyForecast'
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { SleepEventSheet } from '../components/sleep/SleepEventSheet'
import {
  SleepBlockSheet,
  type TimelineBlockSelection,
} from '../components/sleep/SleepBlockSheet'
import {
  DayNightRibbon,
  type FlowWindowHours,
} from '../components/sleep/DayNightRibbon'
import { OneThumbSleepDock } from '../components/sleep/OneThumbSleepDock'
import {
  DayStateSheet,
  summarizeDayState,
  type SleepNightMetaPatch,
} from '../components/sleep/DayStateSheet'

interface SleepViewProps {
  todayKey: string
  sleepNights: SleepNightLog[]
  analytics: SleepAnalyticsReport
  rigorousAnalytics: RigorousAnalyticsReport
  forecast: DailySleepForecast
  focusDateKey?: string | null
  onClearFocusDate?: () => void
  onAddEvent: (input: Omit<SleepEvent, 'id'>) => Promise<unknown>
  onUpdateEvent: (
    eventId: string,
    patch: Partial<Omit<SleepEvent, 'id'>>,
    options?: { silent?: boolean },
  ) => Promise<void>
  onRemoveEvent: (eventId: string) => Promise<void>
  onUpdateNightMeta: (nightDateKey: string, patch: SleepNightMetaPatch) => Promise<void>
  onLoadSampleSleep: () => Promise<void>
  onOpenSleepInsights: () => void
  onBack: () => void
}

type SleepMode = 'log' | 'timeline'
type FeedFilter = 'all' | 'naps' | 'night'

function getEventToneClass(type: SleepEventType): string {
  if (type === 'nap_start') return 'sleep'
  if (type === 'nap_end') return 'reflect'
  if (type === 'carried' || type === 'carried_end') return 'move'
  if (type === 'fell_asleep') return 'sleep'
  if (type === 'woke_up') return 'reflect'
  if (type === 'morning_wake') return 'restore'
  return 'sleep'
}

function findPairedNapStart(allSortedEvents: SleepEvent[], fullIdx: number): SleepEvent | null {
  for (let i = fullIdx - 1; i >= 0; i--) {
    const candidate = allSortedEvents[i]
    if (candidate.type === 'nap_start') return candidate
    if (candidate.type === 'nap_end' || candidate.type === 'morning_wake') return null
  }
  return null
}

function formatDividerDate(dateKey: string, todayKey: string): string {
  const friendly = formatFriendlyDate(dateKey, todayKey)
  const dt = parseLocalDateKey(dateKey)
  const full = dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  if (friendly === 'Today' || friendly === 'Yesterday') {
    return `${friendly} · ${full}`
  }
  return full
}

export function SleepView({
  todayKey,
  sleepNights,
  analytics,
  rigorousAnalytics,
  forecast,
  focusDateKey,
  onClearFocusDate,
  onAddEvent,
  onUpdateEvent,
  onRemoveEvent,
  onUpdateNightMeta,
  onLoadSampleSleep,
  onOpenSleepInsights,
  onBack,
}: SleepViewProps) {
  const [activeMode, setActiveMode] = useState<SleepMode>('log')
  const [windowHours, setWindowHours] = useState<FlowWindowHours>(24)
  const [shiftHours, setShiftHours] = useState<number>(0)
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all')
  const [visibleCount, setVisibleCount] = useState<number>(18)
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)
  const [carriedMode, setCarriedMode] = useState<boolean>(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [dayStateSheetOpen, setDayStateSheetOpen] = useState(false)
  const [sheetDefaultType, setSheetDefaultType] = useState<SleepEventType>('fell_asleep')
  const [editingEvent, setEditingEvent] = useState<SleepEvent | null>(null)
  const [selectedBlock, setSelectedBlock] = useState<TimelineBlockSelection | null>(null)
  const [stateDateKey, setStateDateKey] = useState<string>(todayKey)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  // Handle deep-link from Insights chart tap to a specific night on the Timeline
  useEffect(() => {
    if (!focusDateKey) return
    const targetEndMs = parseLocalDateKey(addDays(focusDateKey, 1)).setHours(12, 0, 0, 0)
    const diffHrs = Math.round((targetEndMs - Date.now()) / 3_600_000)
    setShiftHours(Math.min(0, diffHrs))
    setStateDateKey(focusDateKey)
    setActiveMode('timeline')
    onClearFocusDate?.()
  }, [focusDateKey, onClearFocusDate])

  const prevTodayKeyRef = useRef(todayKey)
  useEffect(() => {
    const prevToday = prevTodayKeyRef.current
    prevTodayKeyRef.current = todayKey
    setStateDateKey((prev) => {
      if (prev === prevToday || prev > todayKey) return todayKey
      return prev
    })
  }, [todayKey])

  const allSortedEvents = useMemo(() => flattenSleepEvents(sleepNights), [sleepNights])

  const displayCycles = useMemo(
    () => assignEventsToDisplayCycles(allSortedEvents),
    [allSortedEvents],
  )

  const continuousFlow = useMemo(
    () => extractContinuousFlow(allSortedEvents, nowMs),
    [allSortedEvents, nowMs],
  )

  const liveState = useMemo(
    () => getCurrentSleepState(allSortedEvents, null, nowMs),
    [allSortedEvents, nowMs],
  )

  const filteredFeedEvents = useMemo(() => {
    const filtered = allSortedEvents.filter((ev) => {
      if (feedFilter === 'naps') return ev.type === 'nap_start' || ev.type === 'nap_end'
      if (feedFilter === 'night') return ev.type !== 'nap_start' && ev.type !== 'nap_end'
      return true
    })
    return [...filtered].reverse()
  }, [allSortedEvents, feedFilter])

  const shownFeedEvents = useMemo(
    () => filteredFeedEvents.slice(0, visibleCount),
    [filteredFeedEvents, visibleCount],
  )

  const chronologicalIndexById = useMemo(() => {
    const map = new Map<string, number>()
    allSortedEvents.forEach((ev, idx) => map.set(ev.id, idx))
    return map
  }, [allSortedEvents])

  const currentStateDay = useMemo(
    () => sleepNights.find((n) => n.nightDateKey === stateDateKey) || null,
    [sleepNights, stateDateKey],
  )

  const cycleByDateKey = useMemo(() => {
    const map = new Map<string, (typeof rigorousAnalytics.cycles)[number]>()
    for (const c of rigorousAnalytics.cycles) map.set(c.dateKey, c)
    return map
  }, [rigorousAnalytics.cycles])

  const latestScoredNight = rigorousAnalytics.childSleep.nightScore.latestNight

  const handleDockQuickLog = async (type: SleepEventType, offsetMinutes: number) => {
    const timestamp = truncateToMinute(Date.now() + offsetMinutes * 60_000)
    let carried: boolean | undefined
    if (type === 'fell_asleep') {
      carried = liveState.phase === 'walking' ? true : carriedMode
    } else if (type === 'nap_start') {
      carried = carriedMode
    } else if (type === 'carried') {
      carried = true
    }
    await onAddEvent({ type, timestamp, carried })
    setShiftHours(0)
  }

  const handleOpenCustomSheet = (type: SleepEventType = 'fell_asleep') => {
    setEditingEvent(null)
    setSheetDefaultType(type)
    setSheetOpen(true)
  }

  const handleEditEvent = (ev: SleepEvent) => {
    setEditingEvent(ev)
    setSheetOpen(true)
  }

  const handleNudgeEventTime = async (ev: SleepEvent, deltaMinutes: number) => {
    await onUpdateEvent(
      ev.id,
      { timestamp: truncateToMinute(ev.timestamp + deltaMinutes * 60_000) },
      { silent: true },
    )
  }

  const handleDirectDateChange = async (ev: SleepEvent, nextDateKey: string) => {
    if (!nextDateKey) return
    const currentTimeStr = timestampToTimeInput(ev.timestamp)
    const nextTs = dateAndTimeToTimestamp(nextDateKey, currentTimeStr)
    await onUpdateEvent(ev.id, { timestamp: nextTs }, { silent: true })
  }

  const handleDirectTimeChange = async (ev: SleepEvent, hhmm: string) => {
    if (!hhmm) return
    const currentDateKey = toLocalDateKey(new Date(ev.timestamp))
    const nextTs = dateAndTimeToTimestamp(currentDateKey, hhmm)
    await onUpdateEvent(ev.id, { timestamp: nextTs }, { silent: true })
  }

  const handleSetEventCarried = async (eventId: string, carried: boolean) => {
    await onUpdateEvent(eventId, { carried }, { silent: true })
  }

  const handleSaveSheet = async (data: Omit<SleepEvent, 'id'>, existingId?: string) => {
    if (existingId) {
      await onUpdateEvent(existingId, data)
    } else {
      await onAddEvent(data)
    }
  }

  const dayStateRow = (
    <button
      id="open-day-state-sheet-btn"
      type="button"
      className="day-state-row"
      onClick={() => setDayStateSheetOpen(true)}
    >
      <span className="day-state-lead-icon" aria-hidden="true">
        <SlidersHorizontal size={15} strokeWidth={2.1} />
      </span>
      <span className="day-state-strip-copy">
        <span className="day-state-strip-title">
          Day State · {formatFriendlyDate(stateDateKey, todayKey)}
        </span>
        <span className="day-state-strip-summary">{summarizeDayState(currentStateDay)}</span>
      </span>
      <span className="day-state-edit-cue" aria-hidden="true">
        <span>Edit</span>
        <ChevronRight size={15} />
      </span>
    </button>
  )

  return (
    <>
      <HeaderStreak
        title="Baby Sleep"
        onBack={onBack}
        rightSlot={
          <button
            id="sleep-insights-shortcut-btn"
            type="button"
            className="header-text-btn"
            onClick={onOpenSleepInsights}
          >
            Insights
          </button>
        }
      />

      <main className="view-container animate-view has-sleep-dock">
        {/* Adaptive Today Forecast Banner */}
        <section className="sleep-forecast-stage" aria-label="Live sleep status and forecast">
          <div className="sleep-live-head">
            <span className="sleep-live-pill">
              <span className={`phase-dot phase-${forecast.phase}`} aria-hidden="true" />
              <span>{liveState.statusLabel}</span>
            </span>
            {latestScoredNight && (
              <button
                id="sleep-log-score-banner"
                type="button"
                className={`score-mini-btn tier-${latestScoredNight.tier}`}
                onClick={onOpenSleepInsights}
                aria-label={`Last night score ${latestScoredNight.score} out of 100. Open sleep insights.`}
              >
                <span className="mono-num">{latestScoredNight.score}/100</span>
                <ChevronRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="forecast-strip compact">
            <div className="forecast-col">
              <span className="forecast-kicker">
                {forecast.bestNap.status === 'live'
                  ? 'Wake By'
                  : forecast.bestNap.status === 'done'
                    ? 'Today’s Nap'
                    : 'Best Nap'}
              </span>
              <span
                className={`forecast-time tnum ${
                  forecast.bestNap.status === 'live' || forecast.bestNap.status === 'upcoming'
                    ? 'is-gold'
                    : ''
                }`}
              >
                {forecast.bestNap.windowLabel}
              </span>
              <span className="forecast-sub">{forecast.bestNap.detail}</span>
            </div>

            <span className="forecast-divider" aria-hidden="true" />

            <div className="forecast-col">
              <span className="forecast-kicker">
                {forecast.bestBedtime.status === 'asleep'
                  ? 'Overnight'
                  : forecast.bestBedtime.status === 'exact'
                    ? 'Best Bedtime'
                    : 'Est. Bedtime'}
              </span>
              <span
                className={`forecast-time tnum ${
                  forecast.bestBedtime.status === 'exact'
                    ? 'is-gold'
                    : forecast.bestBedtime.status === 'asleep'
                      ? 'is-sleep'
                      : ''
                }`}
              >
                {forecast.bestBedtime.windowLabel}
              </span>
              <span className="forecast-sub">{forecast.bestBedtime.detail}</span>
            </div>
          </div>

          {forecast.dayProgress.dayOutlook && (
            <p className={`forecast-outlook tone-${forecast.dayProgress.tone} compact`}>
              {forecast.dayProgress.dayOutlook}
            </p>
          )}
        </section>

        {/* Clean 2-Mode Switcher */}
        <div className="subtab-bar">
          <div className="seg-track cols-2" role="tablist" aria-label="Sleep view mode">
            <button
              id="sleep-mode-log"
              type="button"
              role="tab"
              aria-selected={activeMode === 'log'}
              className={`seg-btn ${activeMode === 'log' ? 'active' : ''}`}
              onClick={() => setActiveMode('log')}
            >
              Log
            </button>
            <button
              id="sleep-mode-timeline"
              type="button"
              role="tab"
              aria-selected={activeMode === 'timeline'}
              className={`seg-btn ${activeMode === 'timeline' ? 'active' : ''}`}
              onClick={() => setActiveMode('timeline')}
            >
              Timeline
            </button>
          </div>
        </div>

        {activeMode === 'timeline' && (
          <DayNightRibbon
            allSortedEvents={allSortedEvents}
            flow={continuousFlow}
            analytics={analytics}
            cycles={rigorousAnalytics.cycles}
            windowHours={windowHours}
            onChangeWindowHours={setWindowHours}
            shiftHours={shiftHours}
            onChangeShiftHours={setShiftHours}
            nowMs={nowMs}
            onSelectBlock={setSelectedBlock}
            onSelectPointEvent={handleEditEvent}
            onOpenAnalysis={onOpenSleepInsights}
            onLoadSampleSleep={onLoadSampleSleep}
            dayStateSlot={<section className="band-tight">{dayStateRow}</section>}
          />
        )}

        {activeMode === 'log' && (
          <>
            <section className="band-tight" aria-label="Day state summary">
              {dayStateRow}
            </section>

            <section className="band" aria-label="Sleep log feed">
              {allSortedEvents.length > 0 && (
                <div className="sleep-feed-bar">
                  <div className="feed-filter-row" role="group" aria-label="Filter sleep events">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'night', label: 'Night' },
                        { id: 'naps', label: 'Naps' },
                      ] as { id: FeedFilter; label: string }[]
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`filter-pill ${feedFilter === f.id ? 'active' : ''}`}
                        onClick={() => setFeedFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <span className="section-meta tnum">
                    {filteredFeedEvents.length} {filteredFeedEvents.length === 1 ? 'log' : 'logs'}
                  </span>
                </div>
              )}

              {shownFeedEvents.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-text">
                    {allSortedEvents.length === 0
                      ? 'No sleep events yet. Use the dock below whenever she naps, goes to room, falls asleep, or wakes.'
                      : 'No matching events in this filter.'}
                  </p>
                  {allSortedEvents.length === 0 && (
                    <button
                      id="load-sample-sleep-btn"
                      type="button"
                      className="secondary-btn"
                      onClick={onLoadSampleSleep}
                    >
                      Load 14 Sample Days
                    </button>
                  )}
                </div>
              ) : (
                <div className="timeline-list">
                  {shownFeedEvents.map((ev, idx) => {
                    const evDateKey = toLocalDateKey(new Date(ev.timestamp))
                    const disp = displayCycles.get(ev.id) ?? {
                      cycleKey: evDateKey,
                      part: (ev.type === 'nap_start' || ev.type === 'nap_end' || ev.type === 'morning_wake')
                        ? 'day'
                        : 'night',
                    }
                    const groupId = `${disp.part}:${disp.cycleKey}`
                    const prevDisp =
                      idx > 0
                        ? displayCycles.get(shownFeedEvents[idx - 1].id) ?? {
                            cycleKey: toLocalDateKey(new Date(shownFeedEvents[idx - 1].timestamp)),
                            part:
                              shownFeedEvents[idx - 1].type === 'nap_start' ||
                              shownFeedEvents[idx - 1].type === 'nap_end' ||
                              shownFeedEvents[idx - 1].type === 'morning_wake'
                                ? 'day'
                                : 'night',
                          }
                        : null
                    const prevGroupId = prevDisp ? `${prevDisp.part}:${prevDisp.cycleKey}` : null
                    const showDateDivider = groupId !== prevGroupId
                    const dividerCycle =
                      showDateDivider && disp.part === 'night'
                        ? cycleByDateKey.get(disp.cycleKey)
                        : undefined

                    const fullIdx = chronologicalIndexById.get(ev.id) ?? 0
                    const tone = getEventToneClass(ev.type)
                    const intervalText = getEventIntervalAnnotation(allSortedEvents, fullIdx)
                    const isExpanded = expandedEventId === ev.id
                    const pairedNapStart =
                      ev.type === 'nap_end' ? findPairedNapStart(allSortedEvents, fullIdx) : null
                    const methodTarget =
                      ev.type === 'fell_asleep' || ev.type === 'nap_start'
                        ? ev
                        : pairedNapStart
                    const showMethodBadge =
                      ev.type === 'nap_start' ||
                      Boolean(pairedNapStart) ||
                      (ev.type === 'fell_asleep' && ev.carried !== undefined)
                    const methodIsWalked = Boolean(methodTarget?.carried)
                    const wakingReasonLbl =
                      ev.type === 'woke_up' && ev.wakingReason
                        ? WAKING_REASON_OPTIONS.find((o) => o.id === ev.wakingReason)?.label
                        : null

                    return (
                      <div key={ev.id}>
                        {showDateDivider && (
                          <div className={`flow-date-divider ${disp.part === 'night' ? 'is-night' : ''}`}>
                            <span>
                              {disp.part === 'night'
                                ? `Night of ${formatDividerDate(disp.cycleKey, todayKey)}`
                                : `${formatDividerDate(disp.cycleKey, todayKey)} · Day`}
                            </span>
                            {disp.part === 'night' &&
                              dividerCycle?.nightScore !== null &&
                              dividerCycle?.nightScore !== undefined &&
                              dividerCycle.nightScoreTier && (
                                <button
                                  type="button"
                                  className={`divider-score-pill tier-${dividerCycle.nightScoreTier} mono-num`}
                                  onClick={onOpenSleepInsights}
                                  aria-label={`Night Score ${dividerCycle.nightScore} out of 100`}
                                >
                                  Night {dividerCycle.nightScore}
                                </button>
                              )}
                          </div>
                        )}

                        <div id={`sleep-ev-row-${ev.id}`} className="sleep-log-item">
                          <button
                            type="button"
                            className="sleep-log-main"
                            onClick={() => setExpandedEventId(isExpanded ? null : ev.id)}
                            aria-expanded={isExpanded}
                          >
                            <div className="timeline-left">
                              <span className={`timeline-bar ${tone}`} aria-hidden="true" />
                              <div className="timeline-body">
                                <span className="timeline-title">
                                  {SLEEP_EVENT_META[ev.type].label}
                                  {showMethodBadge && methodTarget && (
                                    <span
                                      className={`sleep-method-tag ${methodIsWalked ? 'carried' : ''}`}
                                    >
                                      · {methodIsWalked ? 'Walked' : 'Solo'}
                                    </span>
                                  )}
                                  {wakingReasonLbl && (
                                    <span className="sleep-method-tag">· {wakingReasonLbl}</span>
                                  )}
                                  {ev.type === 'carried_end' && ev.putDownAwake && (
                                    <span className="sleep-method-tag">· Put down awake</span>
                                  )}
                                </span>
                                <span className="timeline-meta">
                                  {intervalText || SLEEP_EVENT_META[ev.type].hint}
                                </span>
                                {ev.note && <span className="timeline-note">“{ev.note}”</span>}
                              </div>
                            </div>

                            <span className={`sleep-log-time mono-num ${isExpanded ? 'active' : ''}`}>
                              {formatTime24h(ev.timestamp)}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="sleep-inline-editor">
                              <div className="nudge-rail">
                                {[-15, -5, -1, 1, 5, 15].map((delta) => (
                                  <button
                                    key={delta}
                                    type="button"
                                    className="nudge-btn mono-num"
                                    onClick={() => handleNudgeEventTime(ev, delta)}
                                  >
                                    {delta > 0 ? `+${delta}m` : `${delta}m`}
                                  </button>
                                ))}
                              </div>

                              <div className="sleep-inline-inputs">
                                <input
                                  type="time"
                                  lang="en-GB"
                                  className="text-input mono-num"
                                  value={timestampToTimeInput(ev.timestamp)}
                                  onChange={(e) => handleDirectTimeChange(ev, e.target.value)}
                                  aria-label={`Time for ${SLEEP_EVENT_META[ev.type].label}`}
                                />
                                <input
                                  type="date"
                                  className="text-input mono-num"
                                  value={evDateKey}
                                  max={todayKey}
                                  onChange={(e) => handleDirectDateChange(ev, e.target.value)}
                                  aria-label={`Date for ${SLEEP_EVENT_META[ev.type].label}`}
                                />
                              </div>

                              <div className="sets-inline-row">
                                {methodTarget ? (
                                  <div
                                    className="seg-track cols-2 inline-compact"
                                    style={{ width: 164 }}
                                    role="group"
                                    aria-label="Settling method"
                                  >
                                    <button
                                      type="button"
                                      className={`seg-btn ${!methodTarget.carried ? 'active-good' : ''}`}
                                      onClick={() => handleSetEventCarried(methodTarget.id, false)}
                                    >
                                      Solo
                                    </button>
                                    <button
                                      type="button"
                                      className={`seg-btn ${methodTarget.carried ? 'active-alert' : ''}`}
                                      onClick={() => handleSetEventCarried(methodTarget.id, true)}
                                    >
                                      Walked
                                    </button>
                                  </div>
                                ) : null}

                                <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                                  <button
                                    type="button"
                                    className="row-action-btn"
                                    onClick={() => handleEditEvent(ev)}
                                  >
                                    <Pencil size={13} />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="row-action-btn danger"
                                    onClick={() => onRemoveEvent(ev.id)}
                                  >
                                    <Trash2 size={13} />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}

                  {filteredFeedEvents.length > visibleCount && (
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ marginTop: 14, width: '100%' }}
                      onClick={() => setVisibleCount((c) => c + 20)}
                    >
                      Show older ({filteredFeedEvents.length - visibleCount} more)
                    </button>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <OneThumbSleepDock
        liveState={liveState}
        nowMs={nowMs}
        carriedMode={carriedMode}
        onSetCarriedMode={setCarriedMode}
        onQuickLog={handleDockQuickLog}
        onOpenManualAdd={() => handleOpenCustomSheet(liveState.suggestedPrimary)}
      />

      <DayStateSheet
        isOpen={dayStateSheetOpen}
        todayKey={todayKey}
        dateKey={stateDateKey}
        dayLog={currentStateDay}
        nowMs={nowMs}
        onChangeDateKey={setStateDateKey}
        onUpdateNightMeta={onUpdateNightMeta}
        onClose={() => setDayStateSheetOpen(false)}
      />

      <SleepBlockSheet
        block={selectedBlock}
        onUpdateEvent={onUpdateEvent}
        onAddEvent={onAddEvent}
        onRemoveEvent={onRemoveEvent}
        onClose={() => setSelectedBlock(null)}
      />

      <SleepEventSheet
        isOpen={sheetOpen}
        editingEvent={editingEvent}
        defaultType={sheetDefaultType}
        defaultCarried={carriedMode}
        onSave={handleSaveSheet}
        onDelete={onRemoveEvent}
        onClose={() => {
          setSheetOpen(false)
          setEditingEvent(null)
        }}
      />
    </>
  )
}
