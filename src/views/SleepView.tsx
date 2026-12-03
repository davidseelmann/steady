import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  BedDouble,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CircleStop,
  Clock,
  CloudSun,
  DoorClosed,
  Droplets,
  Footprints,
  Home,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Sunrise,
  Thermometer,
  Trash2,
  Utensils,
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

function getEventIcon(type: SleepEventType) {
  switch (type) {
    case 'nap_start':
      return CloudSun
    case 'nap_end':
      return Sunrise
    case 'went_to_room':
      return DoorClosed
    case 'carried':
      return Footprints
    case 'carried_end':
      return CircleStop
    case 'fell_asleep':
      return Moon
    case 'woke_up':
      return BedDouble
    case 'morning_wake':
      return Sun
  }
}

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
  const [flowView, setFlowView] = useState<FlowDisplayMode>('timeline')
  const [windowHours, setWindowHours] = useState<FlowWindowHours>(24)
  const [shiftHours, setShiftHours] = useState<number>(0)
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all')
  const [visibleCount, setVisibleCount] = useState<number>(16)
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)
  const [carriedMode, setCarriedMode] = useState<boolean>(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetDefaultType, setSheetDefaultType] = useState<SleepEventType>('fell_asleep')
  const [editingEvent, setEditingEvent] = useState<SleepEvent | null>(null)
  const [selectedBlock, setSelectedBlock] = useState<TimelineBlockSelection | null>(null)
  const [stateDateKey, setStateDateKey] = useState<string>(todayKey)
  const [nowMs, setNowMs] = useState(() => Date.now())

  // Refresh live wake window / sleep stretch timers every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  // Keep stateDateKey synced when today rolls over at midnight so yesterday's mood/state isn't stuck on screen
  const prevTodayKeyRef = useRef(todayKey)
  useEffect(() => {
    const prevToday = prevTodayKeyRef.current
    prevTodayKeyRef.current = todayKey
    setStateDateKey((prev) => {
      if (prev === prevToday || prev > todayKey) return todayKey
      return prev
    })
  }, [todayKey])

  // Unified chronological stream across ALL stored sessions (zero split, zero data loss!)
  const allSortedEvents = useMemo(() => flattenSleepEvents(sleepNights), [sleepNights])

  // Continuous flow segments & wake bands for the rolling 24h / 48h ribbon
  const continuousFlow = useMemo(
    () => extractContinuousFlow(allSortedEvents, nowMs),
    [allSortedEvents, nowMs],
  )

  // Live current state derived from the entire continuous stream
  const liveState = useMemo(
    () => getCurrentSleepState(allSortedEvents, null, nowMs),
    [allSortedEvents, nowMs],
  )

  // Reverse-chronological feed (newest at top for instant 1-thumb inspection & time editing)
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

  // Index lookup for interval annotations against the full chronological stream
  const chronologicalIndexById = useMemo(() => {
    const map = new Map<string, number>()
    allSortedEvents.forEach((ev, idx) => map.set(ev.id, idx))
    return map
  }, [allSortedEvents])

  // Day State & Mood record for stateDateKey
  const currentStateDay = useMemo(
    () => sleepNights.find((n) => n.nightDateKey === stateDateKey) || null,
    [sleepNights, stateDateKey],
  )

  const todayNightLog = useMemo(
    () => sleepNights.find((n) => n.nightDateKey === todayKey) || null,
    [sleepNights, todayKey],
  )

  // Live prescriptive playbook ("What should I do tonight?")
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
    // Shift the continuous ribbon so the selected night is in view, and set Day State date to it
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
          <span className="brand-eyebrow">Sleep Log</span>
          <h1 className="page-title">Daughter’s Sleep</h1>
        </div>
        <div className="streak-cluster">
          <button
            id="sleep-custom-time-btn"
            type="button"
            className="pill-action-btn"
            onClick={() => handleOpenCustomSheet(liveState.suggestedPrimary)}
            aria-label="Add manual sleep event"
          >
            <Plus size={15} />
            <span>Add</span>
          </button>
        </div>
      </header>

      {/* Clean Sub-tab Switcher: Log & Flow vs Analysis */}
      <div className="sleep-subtab-wrap">
        <div className="sleep-subtab-bar" role="tablist" aria-label="Sleep section view">
          <button
            id="sleep-subtab-log"
            type="button"
            role="tab"
            aria-selected={subTab === 'log'}
            className={`sleep-subtab-btn ${subTab === 'log' ? 'active' : ''}`}
            onClick={() => setSubTab('log')}
          >
            <Clock size={15} />
            <span>Flow & Log</span>
          </button>
          <button
            id="sleep-subtab-analysis"
            type="button"
            role="tab"
            aria-selected={subTab === 'analysis'}
            className={`sleep-subtab-btn ${subTab === 'analysis' ? 'active' : ''}`}
            onClick={() => setSubTab('analysis')}
          >
            <BarChart3 size={15} />
            <span>Analysis & Graphs</span>
          </button>
        </div>
      </div>

      <main className="view-container animate-view">
        {subTab === 'log' ? (
          <>
            {/* Compact Top-Docked Live Status & Quick Log Card (no double-stacked footer!) */}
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

            {/* Unified 24h / 48h Overview Card with Embedded [ Timeline | Log ] Mode */}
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
                    <div className="chip-group" style={{ marginBottom: 10 }}>
                      {(
                        [
                          { id: 'all', label: 'All flow' },
                          { id: 'night', label: 'Bedtime & Night' },
                          { id: 'naps', label: 'Naps' },
                        ] as { id: FeedFilter; label: string }[]
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className={`choice-chip ${feedFilter === f.id ? 'selected' : ''}`}
                          style={{ padding: '4px 11px', minHeight: 30, fontSize: '0.75rem' }}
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
                          ? 'No sleep events logged yet. Tap the quick bar above whenever she naps, goes to room, is walked, falls asleep, or wakes up.'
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
                        const Icon = getEventIcon(ev.type)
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
                          (ev.type === 'nap_start' || Boolean(pairedNapStart)) ||
                          (ev.type === 'fell_asleep' && ev.carried !== undefined)
                        const methodIsWalked = Boolean(methodTarget?.carried)

                        return (
                          <div key={ev.id}>
                            {showDateDivider && (
                              <div className="flow-date-divider">
                                <span>{formatDividerDate(evDateKey, todayKey)}</span>
                              </div>
                            )}

                            <div
                              id={`sleep-ev-row-${ev.id}`}
                              className={`sleep-timeline-item ${isExpanded ? 'expanded' : ''}`}
                            >
                              <div
                                className="sleep-timeline-main"
                                role="button"
                                tabIndex={0}
                                onClick={() => setExpandedEventId(isExpanded ? null : ev.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    setExpandedEventId(isExpanded ? null : ev.id)
                                  }
                                }}
                                aria-expanded={isExpanded}
                              >
                                <div className="timeline-left">
                                  <span className={`timeline-marker ${tone}`}>
                                    <Icon size={16} />
                                  </span>
                                  <div className="timeline-body">
                                    <span className="timeline-title">
                                      {SLEEP_EVENT_META[ev.type].label}
                                      {showMethodBadge && methodTarget && (
                                        <span
                                          className={`sleep-inline-badge ${methodIsWalked ? 'carried' : 'independent'}`}
                                        >
                                          {methodIsWalked ? 'Walked' : 'By herself'}
                                        </span>
                                      )}
                                    </span>
                                    <span className="timeline-meta">
                                      {intervalText || SLEEP_EVENT_META[ev.type].hint}
                                    </span>
                                    {ev.note && <span className="timeline-note">“{ev.note}”</span>}
                                  </div>
                                </div>

                                <span className={`sleep-time-pill mono-num ${isExpanded ? 'active' : ''}`}>
                                  {formatTime24h(ev.timestamp)}
                                </span>
                              </div>

                          {/* Inline One-Thumb Date & Time Adjuster Drawer */}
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

                              <div className="sleep-inline-controls">
                                <label className="sleep-inline-time-picker">
                                  <Calendar size={13} />
                                  <input
                                    type="date"
                                    className="mono-num"
                                    value={evDateKey}
                                    max={todayKey}
                                    onChange={(e) => handleDirectDateChange(ev, e.target.value)}
                                    aria-label={`Date for ${SLEEP_EVENT_META[ev.type].label}`}
                                  />
                                </label>

                                <label className="sleep-inline-time-picker">
                                  <Clock size={13} />
                                  <input
                                    type="time"
                                    className="mono-num"
                                    value={timestampToTimeInput(ev.timestamp)}
                                    onChange={(e) => handleDirectTimeChange(ev, e.target.value)}
                                    aria-label={`Time for ${SLEEP_EVENT_META[ev.type].label}`}
                                  />
                                </label>
                              </div>

                              <div className="sleep-inline-controls">
                                {methodTarget && (
                                  <div
                                    className="day-binary-control"
                                    role="group"
                                    aria-label={
                                      methodTarget.type === 'nap_start'
                                        ? 'How she fell asleep for this nap'
                                        : 'How she fell asleep'
                                    }
                                    style={{ flex: 1, padding: 3 }}
                                  >
                                    <button
                                      type="button"
                                      className={`day-seg-btn ${!methodTarget.carried ? 'active-neutral' : ''}`}
                                      style={{ height: 32, fontSize: '0.75rem' }}
                                      onClick={() => handleSetEventCarried(methodTarget.id, false)}
                                    >
                                      By herself
                                    </button>
                                    <button
                                      type="button"
                                      className={`day-seg-btn ${methodTarget.carried ? 'active-alert' : ''}`}
                                      style={{ height: 32, fontSize: '0.75rem' }}
                                      onClick={() => handleSetEventCarried(methodTarget.id, true)}
                                    >
                                      Walked
                                    </button>
                                  </div>
                                )}

                                <button
                                  type="button"
                                  className="icon-ghost-btn sleep-edit-btn"
                                  onClick={() => handleEditEvent(ev)}
                                  aria-label={`Edit details for ${SLEEP_EVENT_META[ev.type].label}`}
                                >
                                  <Pencil size={15} />
                                </button>

                                <button
                                  type="button"
                                  className="icon-ghost-btn"
                                  onClick={() => onRemoveEvent(ev.id)}
                                  aria-label={`Remove ${SLEEP_EVENT_META[ev.type].label}`}
                                >
                                  <Trash2 size={15} />
                                </button>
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
                      style={{ marginTop: 10, width: '100%', justifyContent: 'center' }}
                      onClick={() => setVisibleCount((c) => c + 20)}
                    >
                      Show older events ({filteredFeedEvents.length - visibleCount} more)
                    </button>
                  )}
                    </div>
                  )}
                </>
              }
            />

            {/* Day State Modifiers & Mood Card (Simple calendar date selector, decoupled from sleep flow) */}
            <section className="surface-card" aria-label="Day state modifiers and mood">
              <div className="section-header" style={{ alignItems: 'center' }}>
                <div>
                  <h2 className="section-title">Day State & Mood</h2>
                  <span className="section-subtitle">
                    {formatDividerDate(stateDateKey, todayKey)}
                  </span>
                </div>
                <div className="flow-header-controls">
                  <button
                    type="button"
                    className="flow-step-btn"
                    onClick={() => setStateDateKey((d) => addDays(d, -1))}
                    aria-label="Previous day state"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  {stateDateKey !== todayKey && (
                    <button
                      type="button"
                      className="flow-live-btn"
                      onClick={() => setStateDateKey(todayKey)}
                    >
                      Today
                    </button>
                  )}
                  <button
                    type="button"
                    className="flow-step-btn"
                    disabled={!canAdvanceStateDate}
                    onClick={() => canAdvanceStateDate && setStateDateKey((d) => addDays(d, 1))}
                    aria-label="Next day state"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>

              <div className="day-modifiers-stack">
                {/* Health Binary Toggle: Not sick vs Sick */}
                <div className="day-modifier-block">
                  <span className="day-modifier-label">
                    <Thermometer size={14} />
                    <span>Health</span>
                  </span>
                  <div className="day-binary-control" role="group" aria-label="Health status">
                    <button
                      id="day-state-not-sick"
                      type="button"
                      className={`day-seg-btn ${currentStateDay?.isSick === false ? 'active-good' : ''}`}
                      onClick={() => handleSetBinaryModifier('isSick', false)}
                    >
                      Not sick
                    </button>
                    <button
                      id="day-state-sick"
                      type="button"
                      className={`day-seg-btn ${currentStateDay?.isSick === true ? 'active-alert' : ''}`}
                      onClick={() => handleSetBinaryModifier('isSick', true)}
                    >
                      Sick
                    </button>
                  </div>
                </div>

                {/* Day Setting Binary Toggle: Home vs Daycare */}
                <div className="day-modifier-block">
                  <span className="day-modifier-label">
                    <Home size={14} />
                    <span>Daycare / Home</span>
                  </span>
                  <div className="day-binary-control" role="group" aria-label="Daycare or home">
                    {DAY_SETTING_OPTIONS.map((opt) => {
                      const active = currentStateDay?.daySetting === opt.id
                      const activeClass = opt.id === 'home' ? 'active-good' : 'active-neutral'
                      return (
                        <button
                          key={opt.id}
                          id={`day-state-setting-${opt.id}`}
                          type="button"
                          className={`day-seg-btn ${active ? activeClass : ''}`}
                          onClick={() => handleSetDaySetting(opt.id)}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Dinner Intake 3-Level Selector: Little/nothing vs Normal vs Ate well */}
                <div className="day-modifier-block">
                  <span className="day-modifier-label">
                    <Utensils size={14} />
                    <span>Dinner</span>
                  </span>
                  <div className="day-tri-control" role="group" aria-label="Dinner intake">
                    {DINNER_INTAKE_OPTIONS.map((opt) => {
                      const active = currentStateDay?.dinnerIntake === opt.id
                      const activeClass =
                        opt.id === 'well'
                          ? 'active-good'
                          : opt.id === 'little'
                            ? 'active-alert'
                            : 'active-neutral'
                      return (
                        <button
                          key={opt.id}
                          id={`day-state-dinner-${opt.id}`}
                          type="button"
                          className={`day-seg-btn ${active ? activeClass : ''}`}
                          onClick={() => handleSetDinnerIntake(opt.id)}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Bath 3-Option Selector: Morning vs Afternoon vs None */}
                <div className="day-modifier-block">
                  <span className="day-modifier-label">
                    <Droplets size={14} />
                    <span>Bath</span>
                  </span>
                  <div className="day-tri-control" role="group" aria-label="Bath timing">
                    {BATH_TIME_OPTIONS.map((opt) => {
                      const active = resolveBathTime(currentStateDay) === opt.id
                      const activeClass =
                        opt.id === 'afternoon'
                          ? 'active-good'
                          : opt.id === 'morning'
                            ? 'active-neutral'
                            : 'active-neutral'
                      return (
                        <button
                          key={opt.id}
                          id={`day-state-bath-${opt.id}`}
                          type="button"
                          className={`day-seg-btn ${active ? activeClass : ''}`}
                          onClick={() => handleSetBathTime(opt.id)}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Companion Binary Day Modifier */}
                <div className="day-binary-list">
                  <div className="day-binary-row">
                    <span className="day-binary-row-lbl">Active / outdoors</span>
                    <div className="day-binary-mini" role="group" aria-label="Active / outdoors">
                      <button
                        type="button"
                        className={`day-mini-btn ${currentStateDay?.activeDay === false ? 'active-neutral' : ''}`}
                        onClick={() => handleSetBinaryModifier('activeDay', false)}
                      >
                        No
                      </button>
                      <button
                        type="button"
                        className={`day-mini-btn ${currentStateDay?.activeDay === true ? 'active-good' : ''}`}
                        onClick={() => handleSetBinaryModifier('activeDay', true)}
                      >
                        Yes
                      </button>
                    </div>
                  </div>
                </div>

                <div style={{ paddingTop: 6, borderTop: '1px solid var(--hairline)' }}>
                  <span className="field-label">Bedtime mood</span>
                  <div className="sleep-mood-row">
                    {DAUGHTER_MOOD_OPTIONS.map((opt) => {
                      const selected = currentStateDay?.bedtimeMood === opt.score
                      return (
                        <button
                          key={`bed_${opt.score}`}
                          type="button"
                          className={`sleep-mood-btn ${selected ? 'selected' : ''}`}
                          aria-pressed={selected}
                          onClick={() => handleToggleMood('bedtimeMood', opt.score)}
                        >
                          <span className="sleep-mood-num mono-num">{opt.score}</span>
                          <span className="sleep-mood-lbl">{opt.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <span className="field-label">Morning wake-up mood</span>
                  <div className="sleep-mood-row">
                    {DAUGHTER_MOOD_OPTIONS.map((opt) => {
                      const selected = currentStateDay?.morningMood === opt.score
                      return (
                        <button
                          key={`am_${opt.score}`}
                          type="button"
                          className={`sleep-mood-btn ${selected ? 'selected' : ''}`}
                          aria-pressed={selected}
                          onClick={() => handleToggleMood('morningMood', opt.score)}
                        >
                          <span className="sleep-mood-num mono-num">{opt.score}</span>
                          <span className="sleep-mood-lbl">{opt.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div>
                  <span className="field-label">Context tags</span>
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
                    Note (optional)
                  </label>
                  <input
                    id="sleep-night-note"
                    type="text"
                    className="text-input"
                    placeholder="e.g., stroller nap, slept in crib all night"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    onBlur={handleSaveNote}
                    maxLength={120}
                  />
                </div>
              </div>
            </section>
          </>
        ) : (
          <>
            {/* Deep Prescriptive Optimizer: Night Quality Score, Tonight's Playbook, Multivariate Factor Model, Blueprint & What-If Simulator */}
            <SleepOptimizerPanel
              analytics={analytics}
              recommendations={playbook.recommendations}
              onLoadSampleSleep={onLoadSampleSleep}
            />

            {/* 14-Day Interactive Charts (Score / Schedule / Hours) */}
            <SleepCharts
              analytics={analytics}
              todayKey={todayKey}
              onSelectNight={handleOpenNightFromChart}
            />

            {/* Median Sleep Analysis Summary (24h unified) */}
            <section className="surface-card" aria-label="Median sleep analysis">
              <div className="section-header">
                <h2 className="section-title">Median Benchmarks</h2>
                <span className="section-subtitle">
                  {analytics.nightsWithSleep > 0
                    ? `${analytics.nightsWithSleep} completed ${analytics.nightsWithSleep === 1 ? 'night' : 'nights'}`
                    : 'All tracked days'}
                </span>
              </div>

              <div className="stats-summary-strip" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                <div className="mini-stat">
                  <span className="mini-stat-val mono-num">
                    {analytics.medianTotalSleepMin !== null
                      ? formatSleepDuration(analytics.medianTotalSleepMin)
                      : '—'}
                  </span>
                  <span className="mini-stat-lbl">Med. night</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-val mono-num">
                    {analytics.medianPreBedWakeWindowMin !== null
                      ? formatSleepDuration(analytics.medianPreBedWakeWindowMin)
                      : '—'}
                  </span>
                  <span className="mini-stat-lbl">Med. pre-bed WW</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-val mono-num">
                    {analytics.medianTotalNapMin !== null
                      ? formatSleepDuration(analytics.medianTotalNapMin)
                      : '—'}
                  </span>
                  <span className="mini-stat-lbl">Med. day naps</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-val mono-num">
                    {analytics.medianBedtimeMin !== null
                      ? formatNightMinutes24h(analytics.medianBedtimeMin)
                      : '—'}
                  </span>
                  <span className="mini-stat-lbl">Med. in room</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-val mono-num">
                    {analytics.medianOnsetLatencyMin !== null
                      ? formatSleepDuration(analytics.medianOnsetLatencyMin)
                      : '—'}
                  </span>
                  <span className="mini-stat-lbl">Med. to sleep</span>
                </div>
                <div className="mini-stat">
                  <span className="mini-stat-val mono-num">
                    {analytics.medianNightWakings !== null
                      ? analytics.medianNightWakings.toFixed(1)
                      : '—'}
                  </span>
                  <span className="mini-stat-lbl">Med. wakings</span>
                </div>
              </div>
            </section>

            {/* Automatic Wake-Window Sweet Spot, Dinner Breakdown & Multi-Variable Impact Engine */}
            <SleepVariableAnalysis
              analytics={analytics}
              onLoadSampleSleep={onLoadSampleSleep}
            />

            {/* Additional Summary Patterns */}
            {analytics.patterns.length > 0 && (
              <section className="surface-card" aria-label="Sleep pattern highlights">
                <div className="section-header">
                  <h2 className="section-title">Night Highlights</h2>
                  <Sparkles size={16} color="var(--sleep-solid)" />
                </div>

                <div className="sleep-patterns-list">
                  {analytics.patterns.map((p) => (
                    <div key={p.id} className="sleep-pattern-card">
                      <div className="sleep-pattern-top">
                        <span className="sleep-pattern-title">{p.title}</span>
                        <span className={`sleep-pattern-badge ${p.tone} mono-num`}>
                          {p.metricLabel}
                        </span>
                      </div>
                      <p className="corr-summary">{p.summary}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>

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
