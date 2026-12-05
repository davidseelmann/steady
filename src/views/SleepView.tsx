import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import type {
  BathTime,
  DaySetting,
  DinnerIntake,
  MoodScore,
  SleepAnalyticsReport,
  SleepEvent,
  SleepEventType,
  SleepNightLog,
} from '../types/wellness'
import {
  BATH_TIME_OPTIONS,
  DAUGHTER_MOOD_OPTIONS,
  DAY_SETTING_OPTIONS,
  DINNER_INTAKE_OPTIONS,
  SLEEP_CONTEXT_TAGS,
  SLEEP_EVENT_META,
} from '../db/seedPresets'
import {
  addDays,
  formatFriendlyDate,
  formatTime24h,
  parseLocalDateKey,
  toLocalDateKey,
} from '../domain/dateUtils'
import {
  dateAndTimeToTimestamp,
  extractContinuousFlow,
  flattenSleepEvents,
  formatNightMinutes24h,
  formatSleepDuration,
  getCurrentSleepState,
  getEventIntervalAnnotation,
  resolveBathTime,
  timestampToTimeInput,
  truncateToMinute,
} from '../domain/sleepAnalytics'
import { buildPrescriptivePlaybook } from '../domain/sleepOptimizer'
import { BottomSheet } from '../components/loggers/BottomSheet'
import { SleepEventSheet } from '../components/sleep/SleepEventSheet'
import {
  SleepBlockSheet,
  type TimelineBlockSelection,
} from '../components/sleep/SleepBlockSheet'
import { SleepCharts } from '../components/sleep/SleepCharts'
import {
  DayNightRibbon,
  type FlowDisplayMode,
  type FlowWindowHours,
} from '../components/sleep/DayNightRibbon'
import { OneThumbSleepDock } from '../components/sleep/OneThumbSleepDock'
import { SleepOptimizerPanel } from '../components/sleep/SleepOptimizerPanel'
import { SleepVariableAnalysis } from '../components/sleep/SleepVariableAnalysis'

interface SleepViewProps {
  todayKey: string
  sleepNights: SleepNightLog[]
  analytics: SleepAnalyticsReport
  onAddEvent: (input: Omit<SleepEvent, 'id'>) => Promise<unknown>
  onUpdateEvent: (
    eventId: string,
    patch: Partial<Omit<SleepEvent, 'id'>>,
    options?: { silent?: boolean },
  ) => Promise<void>
  onRemoveEvent: (eventId: string) => Promise<void>
  onUpdateNightMeta: (
    nightDateKey: string,
    patch: Partial<
      Pick<
        SleepNightLog,
        | 'bedtimeMood'
        | 'morningMood'
        | 'isSick'
        | 'daySetting'
        | 'dinnerIntake'
        | 'bathTime'
        | 'activeDay'
        | 'moodTags'
        | 'note'
      >
    >,
  ) => Promise<void>
  onLoadSampleSleep: () => Promise<void>
}

type SleepSubTab = 'log' | 'analysis'
type FeedFilter = 'all' | 'naps' | 'night'
type DeepDiveTab = 'factors' | 'wake_dinner' | 'simulator'

function getEventToneClass(type: SleepEventType): string {
  if (type === 'nap_start') return 'restore'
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

function summarizeDayState(day: SleepNightLog | null): string {
  if (!day) return 'Health, dinner, bath & mood'
  const parts: string[] = []
  if (day.isSick === true) parts.push('Sick')
  else if (day.isSick === false) parts.push('Healthy')
  if (day.daySetting) {
    const opt = DAY_SETTING_OPTIONS.find((o) => o.id === day.daySetting)
    if (opt) parts.push(opt.label)
  }
  if (day.dinnerIntake) {
    const opt = DINNER_INTAKE_OPTIONS.find((o) => o.id === day.dinnerIntake)
    if (opt) parts.push(`Dinner: ${opt.label}`)
  }
  const bath = resolveBathTime(day)
  if (bath) {
    const opt = BATH_TIME_OPTIONS.find((o) => o.id === bath)
    if (opt) parts.push(`Bath: ${opt.label}`)
  }
  if (day.bedtimeMood) parts.push(`Bed ${day.bedtimeMood}/5`)
  if (day.morningMood) parts.push(`AM ${day.morningMood}/5`)
  return parts.length > 0 ? parts.join(' · ') : 'Health, dinner, bath & mood'
}

export function SleepView({
  todayKey,
  sleepNights,
  analytics,
  onAddEvent,
  onUpdateEvent,
  onRemoveEvent,
  onUpdateNightMeta,
  onLoadSampleSleep,
}: SleepViewProps) {
  const [subTab, setSubTab] = useState<SleepSubTab>('log')
  const [deepDiveTab, setDeepDiveTab] = useState<DeepDiveTab>('factors')
  const [flowView, setFlowView] = useState<FlowDisplayMode>('timeline')
  const [windowHours, setWindowHours] = useState<FlowWindowHours>(24)
  const [shiftHours, setShiftHours] = useState<number>(0)
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all')
  const [visibleCount, setVisibleCount] = useState<number>(16)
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

  const todayNightLog = useMemo(
    () => sleepNights.find((n) => n.nightDateKey === todayKey) || null,
    [sleepNights, todayKey],
  )

  const playbook = useMemo(
    () =>
      buildPrescriptivePlaybook(analytics, liveState, allSortedEvents, todayNightLog, nowMs),
    [analytics, liveState, allSortedEvents, todayNightLog, nowMs],
  )

  const [noteDraft, setNoteDraft] = useState(currentStateDay?.note || '')
  useEffect(() => {
    setNoteDraft(currentStateDay?.note || '')
  }, [currentStateDay?.note, stateDateKey])

  const canAdvanceStateDate = stateDateKey < todayKey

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
    await onAddEvent({
      type,
      timestamp,
      carried,
    })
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

  const handleToggleMood = async (field: 'bedtimeMood' | 'morningMood', score: MoodScore) => {
    const currentVal = currentStateDay?.[field]
    await onUpdateNightMeta(stateDateKey, {
      [field]: currentVal === score ? undefined : score,
    })
  }

  const handleSetBinaryModifier = async (
    field: 'isSick' | 'activeDay',
    value: boolean,
  ) => {
    const currentVal = currentStateDay?.[field]
    await onUpdateNightMeta(stateDateKey, {
      [field]: currentVal === value ? undefined : value,
    })
  }

  const handleSetDaySetting = async (setting: DaySetting) => {
    const currentVal = currentStateDay?.daySetting
    await onUpdateNightMeta(stateDateKey, {
      daySetting: currentVal === setting ? undefined : setting,
    })
  }

  const handleSetDinnerIntake = async (level: DinnerIntake) => {
    const currentVal = currentStateDay?.dinnerIntake
    await onUpdateNightMeta(stateDateKey, {
      dinnerIntake: currentVal === level ? undefined : level,
    })
  }

  const handleSetBathTime = async (time: BathTime) => {
    const currentVal = resolveBathTime(currentStateDay)
    await onUpdateNightMeta(stateDateKey, {
      bathTime: currentVal === time ? undefined : time,
    })
  }

  const handleToggleTag = async (tagId: string) => {
    const existingTags = currentStateDay?.moodTags || []
    const nextTags = existingTags.includes(tagId)
      ? existingTags.filter((t) => t !== tagId)
      : [...existingTags, tagId]
    await onUpdateNightMeta(stateDateKey, { moodTags: nextTags })
  }

  const handleSaveNote = async () => {
    const trimmed = noteDraft.trim()
    if (trimmed === (currentStateDay?.note || '')) return
    await onUpdateNightMeta(stateDateKey, { note: trimmed || undefined })
  }

  const handleOpenNightFromChart = (nightDateKey: string) => {
    const targetEndMs = parseLocalDateKey(addDays(nightDateKey, 1)).setHours(12, 0, 0, 0)
    const diffHrs = Math.round((targetEndMs - Date.now()) / 3_600_000)
    setShiftHours(Math.min(0, diffHrs))
    setStateDateKey(nightDateKey)
    setFlowView('timeline')
    setSubTab('log')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <>
      <header className="top-header">
        <div className="brand-greeting">
          <h1 className="page-title">Daughter’s Sleep</h1>
        </div>
        <div className="header-right">
          <button
            id="sleep-custom-time-btn"
            type="button"
            className="header-action-btn"
            onClick={() => handleOpenCustomSheet(liveState.suggestedPrimary)}
            aria-label="Add manual sleep event"
          >
            <Plus size={16} />
            <span>Add</span>
          </button>
        </div>
      </header>

      {/* Clean Sub-tab Switcher */}
      <div className="sleep-subtab-wrap">
        <div className="seg-control full-width" role="tablist" aria-label="Sleep section view">
          <button
            id="sleep-subtab-log"
            type="button"
            role="tab"
            aria-selected={subTab === 'log'}
            className={`seg-btn ${subTab === 'log' ? 'active' : ''}`}
            onClick={() => setSubTab('log')}
          >
            Flow & Log
          </button>
          <button
            id="sleep-subtab-analysis"
            type="button"
            role="tab"
            aria-selected={subTab === 'analysis'}
            className={`seg-btn ${subTab === 'analysis' ? 'active' : ''}`}
            onClick={() => setSubTab('analysis')}
          >
            Analysis
          </button>
        </div>
      </div>

      <main className={`view-container animate-view ${subTab === 'log' ? 'has-sleep-dock' : ''}`}>
        {subTab === 'log' ? (
          <>
            {/* Unified 24h / 48h Overview with [ Timeline | Log ] Mode */}
            <DayNightRibbon
              allSortedEvents={allSortedEvents}
              flow={continuousFlow}
              analytics={analytics}
              displayMode={flowView}
              onChangeDisplayMode={setFlowView}
              windowHours={windowHours}
              onChangeWindowHours={setWindowHours}
              shiftHours={shiftHours}
              onChangeShiftHours={setShiftHours}
              nowMs={nowMs}
              onSelectBlock={setSelectedBlock}
              onSelectPointEvent={handleEditEvent}
              onLoadSampleSleep={onLoadSampleSleep}
              logContent={
                <>
                  {allSortedEvents.length > 0 && (
                    <div className="chip-group" style={{ marginBottom: 12 }}>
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
                          className={`choice-chip ${feedFilter === f.id ? 'selected' : ''}`}
                          onClick={() => setFeedFilter(f.id)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {shownFeedEvents.length === 0 ? (
                    <div className="empty-state">
                      <p className="empty-state-text">
                        {allSortedEvents.length === 0
                          ? 'No sleep events yet. Use the thumb dock below whenever she naps, goes to room, falls asleep, or wakes.'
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
                        const prevShownDateKey =
                          idx > 0
                            ? toLocalDateKey(new Date(shownFeedEvents[idx - 1].timestamp))
                            : null
                        const showDateDivider = evDateKey !== prevShownDateKey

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

                        return (
                          <div key={ev.id}>
                            {showDateDivider && (
                              <div className="flow-date-divider">
                                {formatDividerDate(evDateKey, todayKey)}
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
                                    </span>
                                    <span className="timeline-meta">
                                      {intervalText || SLEEP_EVENT_META[ev.type].hint}
                                    </span>
                                    {ev.note && <span className="timeline-note">“{ev.note}”</span>}
                                  </div>
                                </div>

                                <span
                                  className={`sleep-log-time mono-num ${isExpanded ? 'active' : ''}`}
                                >
                                  {formatTime24h(ev.timestamp)}
                                </span>
                              </button>

                              {isExpanded && (
                                <div className="sleep-inline-editor">
                                  <div className="sleep-nudge-bar">
                                    {[-15, -5, -1, 1, 5, 15].map((delta) => (
                                      <button
                                        key={delta}
                                        type="button"
                                        className="sleep-nudge-btn mono-num"
                                        onClick={() => handleNudgeEventTime(ev, delta)}
                                      >
                                        {delta > 0 ? `+${delta}m` : `${delta}m`}
                                      </button>
                                    ))}
                                  </div>

                                  <div className="sleep-inline-inputs">
                                    <input
                                      type="date"
                                      className="text-input mono-num"
                                      value={evDateKey}
                                      max={todayKey}
                                      onChange={(e) => handleDirectDateChange(ev, e.target.value)}
                                      aria-label={`Date for ${SLEEP_EVENT_META[ev.type].label}`}
                                    />
                                    <input
                                      type="time"
                                      className="text-input mono-num"
                                      value={timestampToTimeInput(ev.timestamp)}
                                      onChange={(e) => handleDirectTimeChange(ev, e.target.value)}
                                      aria-label={`Time for ${SLEEP_EVENT_META[ev.type].label}`}
                                    />
                                  </div>

                                  <div className="sets-inline-row">
                                    {methodTarget ? (
                                      <div
                                        className="seg-control"
                                        style={{ flex: 1 }}
                                        role="group"
                                        aria-label="Settling method"
                                      >
                                        <button
                                          type="button"
                                          className={`seg-btn ${!methodTarget.carried ? 'active-good' : ''}`}
                                          style={{ flex: 1 }}
                                          onClick={() =>
                                            handleSetEventCarried(methodTarget.id, false)
                                          }
                                        >
                                          Solo
                                        </button>
                                        <button
                                          type="button"
                                          className={`seg-btn ${methodTarget.carried ? 'active-alert' : ''}`}
                                          style={{ flex: 1 }}
                                          onClick={() =>
                                            handleSetEventCarried(methodTarget.id, true)
                                          }
                                        >
                                          Walked
                                        </button>
                                      </div>
                                    ) : (
                                      <span />
                                    )}

                                    <div style={{ display: 'flex', gap: 4 }}>
                                      <button
                                        type="button"
                                        className="icon-ghost-btn"
                                        onClick={() => handleEditEvent(ev)}
                                        aria-label={`Edit details for ${SLEEP_EVENT_META[ev.type].label}`}
                                      >
                                        <Pencil size={16} />
                                      </button>
                                      <button
                                        type="button"
                                        className="icon-ghost-btn danger"
                                        onClick={() => onRemoveEvent(ev.id)}
                                        aria-label={`Remove ${SLEEP_EVENT_META[ev.type].label}`}
                                      >
                                        <Trash2 size={16} />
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
                          style={{ marginTop: 12, width: '100%' }}
                          onClick={() => setVisibleCount((c) => c + 20)}
                        >
                          Show older ({filteredFeedEvents.length - visibleCount} more)
                        </button>
                      )}
                    </div>
                  )}
                </>
              }
            />

            {/* Compact Tappable Day State Summary Strip (Opens Dedicated Sheet) */}
            <section className="band-tight" aria-label="Day state summary">
              <button
                id="open-day-state-sheet-btn"
                type="button"
                className="day-state-strip"
                onClick={() => setDayStateSheetOpen(true)}
              >
                <span className="day-state-strip-copy">
                  <span className="day-state-strip-title">
                    Day State · {formatFriendlyDate(stateDateKey, todayKey)}
                  </span>
                  <span className="day-state-strip-summary">
                    {summarizeDayState(currentStateDay)}
                  </span>
                </span>
                <ChevronRight size={17} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
              </button>
            </section>
          </>
        ) : (
          <>
            {/* 1. Night Quality Score + Tonight's Playbook */}
            <SleepOptimizerPanel
              analytics={analytics}
              recommendations={playbook.recommendations}
              mode="overview"
              onLoadSampleSleep={onLoadSampleSleep}
            />

            {/* 2. 14-Day Pattern Charts */}
            {analytics.nightsTracked > 0 && (
              <>
                <SleepCharts
                  analytics={analytics}
                  todayKey={todayKey}
                  onSelectNight={handleOpenNightFromChart}
                />

                {/* 3. Median Benchmarks Hairline Rail */}
                <section className="band" aria-label="Median sleep benchmarks">
                  <div className="section-header">
                    <h2 className="section-kicker">Median Benchmarks</h2>
                    <span className="section-meta mono-num">
                      {analytics.nightsWithSleep} nights
                    </span>
                  </div>

                  <div className="metric-rail cols-3 grid-2row">
                    <div className="metric-cell">
                      <span className="metric-val">
                        {analytics.medianTotalSleepMin !== null
                          ? formatSleepDuration(analytics.medianTotalSleepMin)
                          : '—'}
                      </span>
                      <span className="metric-lbl">Night sleep</span>
                    </div>
                    <div className="metric-cell">
                      <span className="metric-val">
                        {analytics.medianPreBedWakeWindowMin !== null
                          ? formatSleepDuration(analytics.medianPreBedWakeWindowMin)
                          : '—'}
                      </span>
                      <span className="metric-lbl">Pre-bed WW</span>
                    </div>
                    <div className="metric-cell">
                      <span className="metric-val">
                        {analytics.medianTotalNapMin !== null
                          ? formatSleepDuration(analytics.medianTotalNapMin)
                          : '—'}
                      </span>
                      <span className="metric-lbl">Day naps</span>
                    </div>
                    <div className="metric-cell">
                      <span className="metric-val">
                        {analytics.medianBedtimeMin !== null
                          ? formatNightMinutes24h(analytics.medianBedtimeMin)
                          : '—'}
                      </span>
                      <span className="metric-lbl">In room</span>
                    </div>
                    <div className="metric-cell">
                      <span className="metric-val">
                        {analytics.medianOnsetLatencyMin !== null
                          ? formatSleepDuration(analytics.medianOnsetLatencyMin)
                          : '—'}
                      </span>
                      <span className="metric-lbl">To sleep</span>
                    </div>
                    <div className="metric-cell">
                      <span className="metric-val">
                        {analytics.medianNightWakings !== null
                          ? analytics.medianNightWakings.toFixed(1)
                          : '—'}
                      </span>
                      <span className="metric-lbl">Wakings</span>
                    </div>
                  </div>
                </section>

                {/* 4. Focused Tabbed Deep Dive (Eliminates 6,000px Wall of Duplicate Cards!) */}
                <section className="band" aria-label="Deep sleep analysis">
                  <div className="section-header">
                    <h2 className="section-kicker">Deep Dive</h2>
                  </div>

                  <div
                    className="seg-control full-width"
                    role="tablist"
                    aria-label="Sleep deep dive lens"
                    style={{ marginBottom: 16 }}
                  >
                    <button
                      id="sleep-dive-factors"
                      type="button"
                      role="tab"
                      aria-selected={deepDiveTab === 'factors'}
                      className={`seg-btn ${deepDiveTab === 'factors' ? 'active' : ''}`}
                      onClick={() => setDeepDiveTab('factors')}
                    >
                      Factors
                    </button>
                    <button
                      id="sleep-dive-wake"
                      type="button"
                      role="tab"
                      aria-selected={deepDiveTab === 'wake_dinner'}
                      className={`seg-btn ${deepDiveTab === 'wake_dinner' ? 'active' : ''}`}
                      onClick={() => setDeepDiveTab('wake_dinner')}
                    >
                      Wake & Food
                    </button>
                    <button
                      id="sleep-dive-sim"
                      type="button"
                      role="tab"
                      aria-selected={deepDiveTab === 'simulator'}
                      className={`seg-btn ${deepDiveTab === 'simulator' ? 'active' : ''}`}
                      onClick={() => setDeepDiveTab('simulator')}
                    >
                      Simulator
                    </button>
                  </div>

                  {deepDiveTab === 'factors' && (
                    <div className="settings-stack" style={{ gap: 18 }}>
                      <SleepOptimizerPanel
                        analytics={analytics}
                        recommendations={playbook.recommendations}
                        mode="factors"
                      />
                      <SleepVariableAnalysis analytics={analytics} section="impacts" />
                    </div>
                  )}

                  {deepDiveTab === 'wake_dinner' && (
                    <SleepVariableAnalysis
                      analytics={analytics}
                      section="wake_dinner"
                      onLoadSampleSleep={onLoadSampleSleep}
                    />
                  )}

                  {deepDiveTab === 'simulator' && (
                    <SleepOptimizerPanel
                      analytics={analytics}
                      recommendations={playbook.recommendations}
                      mode="simulator"
                    />
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>

      {/* True Bottom-Anchored One-Thumb Sleep Dock (Flow & Log only) */}
      {subTab === 'log' && (
        <OneThumbSleepDock
          liveState={liveState}
          nowMs={nowMs}
          carriedMode={carriedMode}
          onToggleCarriedMode={() => setCarriedMode((prev) => !prev)}
          onQuickLog={handleDockQuickLog}
          liveTargetChip={playbook.liveTargetChip}
          onOpenPlaybook={() => {
            setSubTab('analysis')
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
        />
      )}

      {/* Day State & Mood Bottom Sheet */}
      <BottomSheet
        isOpen={dayStateSheetOpen}
        title="Day State & Mood"
        onClose={() => {
          void handleSaveNote()
          setDayStateSheetOpen(false)
        }}
        footer={
          <button
            type="button"
            className="primary-submit-btn"
            onClick={() => {
              void handleSaveNote()
              setDayStateSheetOpen(false)
            }}
          >
            Done
          </button>
        }
      >
        <div className="sets-inline-row" style={{ paddingBottom: 10, borderBottom: '1px solid var(--hairline)' }}>
          <button
            type="button"
            className="step-square-btn"
            onClick={() => setStateDateKey((d) => addDays(d, -1))}
            aria-label="Previous day state"
          >
            <ChevronLeft size={18} />
          </button>
          <strong style={{ fontSize: '0.92rem' }}>
            {formatDividerDate(stateDateKey, todayKey)}
          </strong>
          <button
            type="button"
            className="step-square-btn"
            disabled={!canAdvanceStateDate}
            onClick={() => canAdvanceStateDate && setStateDateKey((d) => addDays(d, 1))}
            aria-label="Next day state"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        <div>
          <span className="field-label">Health</span>
          <div className="seg-control full-width" role="group" aria-label="Health status">
            <button
              id="day-state-not-sick"
              type="button"
              className={`seg-btn ${currentStateDay?.isSick === false ? 'active-good' : ''}`}
              onClick={() => handleSetBinaryModifier('isSick', false)}
            >
              Not sick
            </button>
            <button
              id="day-state-sick"
              type="button"
              className={`seg-btn ${currentStateDay?.isSick === true ? 'active-alert' : ''}`}
              onClick={() => handleSetBinaryModifier('isSick', true)}
            >
              Sick
            </button>
          </div>
        </div>

        <div>
          <span className="field-label">Daycare / Home</span>
          <div className="seg-control full-width" role="group" aria-label="Daycare or home">
            {DAY_SETTING_OPTIONS.map((opt) => {
              const active = currentStateDay?.daySetting === opt.id
              return (
                <button
                  key={opt.id}
                  id={`day-state-setting-${opt.id}`}
                  type="button"
                  className={`seg-btn ${active ? (opt.id === 'home' ? 'active-good' : 'active-ink') : ''}`}
                  onClick={() => handleSetDaySetting(opt.id)}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <span className="field-label">Dinner</span>
          <div className="seg-control full-width" role="group" aria-label="Dinner intake">
            {DINNER_INTAKE_OPTIONS.map((opt) => {
              const active = currentStateDay?.dinnerIntake === opt.id
              const activeClass =
                opt.id === 'well'
                  ? 'active-good'
                  : opt.id === 'little'
                    ? 'active-alert'
                    : 'active-ink'
              return (
                <button
                  key={opt.id}
                  id={`day-state-dinner-${opt.id}`}
                  type="button"
                  className={`seg-btn ${active ? activeClass : ''}`}
                  onClick={() => handleSetDinnerIntake(opt.id)}
                >
                  {opt.id === 'little' ? 'Little' : opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <span className="field-label">Bath</span>
          <div className="seg-control full-width" role="group" aria-label="Bath timing">
            {BATH_TIME_OPTIONS.map((opt) => {
              const active = resolveBathTime(currentStateDay) === opt.id
              return (
                <button
                  key={opt.id}
                  id={`day-state-bath-${opt.id}`}
                  type="button"
                  className={`seg-btn ${active ? (opt.id === 'afternoon' ? 'active-good' : 'active-ink') : ''}`}
                  onClick={() => handleSetBathTime(opt.id)}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <span className="field-label">Active / outdoors</span>
          <div className="seg-control full-width" role="group" aria-label="Active or outdoors">
            <button
              type="button"
              className={`seg-btn ${currentStateDay?.activeDay === false ? 'active-ink' : ''}`}
              onClick={() => handleSetBinaryModifier('activeDay', false)}
            >
              No
            </button>
            <button
              type="button"
              className={`seg-btn ${currentStateDay?.activeDay === true ? 'active-good' : ''}`}
              onClick={() => handleSetBinaryModifier('activeDay', true)}
            >
              Yes
            </button>
          </div>
        </div>

        <div>
          <span className="field-label">Bedtime mood</span>
          <div className="scale-row">
            {DAUGHTER_MOOD_OPTIONS.map((opt) => {
              const selected = currentStateDay?.bedtimeMood === opt.score
              return (
                <button
                  key={`bed_${opt.score}`}
                  type="button"
                  className={`scale-btn ${selected ? 'selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => handleToggleMood('bedtimeMood', opt.score)}
                >
                  <span className="scale-num">{opt.score}</span>
                  <span className="scale-word">{opt.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <span className="field-label">Morning wake-up mood</span>
          <div className="scale-row">
            {DAUGHTER_MOOD_OPTIONS.map((opt) => {
              const selected = currentStateDay?.morningMood === opt.score
              return (
                <button
                  key={`am_${opt.score}`}
                  type="button"
                  className={`scale-btn ${selected ? 'selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => handleToggleMood('morningMood', opt.score)}
                >
                  <span className="scale-num">{opt.score}</span>
                  <span className="scale-word">{opt.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <span className="field-label">Context</span>
          <div className="chip-group">
            {SLEEP_CONTEXT_TAGS.map((tag) => {
              const active = currentStateDay?.moodTags.includes(tag.id) ?? false
              return (
                <button
                  key={tag.id}
                  type="button"
                  className={`choice-chip ${active ? 'selected' : ''}`}
                  onClick={() => handleToggleTag(tag.id)}
                >
                  {tag.label}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <label className="field-label" htmlFor="sleep-night-note">
            Note
          </label>
          <input
            id="sleep-night-note"
            type="text"
            className="text-input"
            placeholder="Stroller nap, crib all night..."
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={handleSaveNote}
            maxLength={120}
          />
        </div>
      </BottomSheet>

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
