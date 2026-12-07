import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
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
import { HeaderStreak } from '../components/layout/HeaderStreak'
import { BottomSheet } from '../components/loggers/BottomSheet'
import { SleepEventSheet } from '../components/sleep/SleepEventSheet'
import {
  SleepBlockSheet,
  type TimelineBlockSelection,
} from '../components/sleep/SleepBlockSheet'
import { SleepCharts } from '../components/sleep/SleepCharts'
import {
  DayNightRibbon,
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
  onDockVisibleChange?: (visible: boolean) => void
  onOpenSettings: () => void
}

type SleepTab = 'timeline' | 'log' | 'analysis'
type FeedFilter = 'all' | 'naps' | 'night'
type AnalysisLens = 'overview' | 'drivers' | 'simulator'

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
  onDockVisibleChange,
  onOpenSettings,
}: SleepViewProps) {
  const [activeTab, setActiveTab] = useState<SleepTab>('timeline')
  const [analysisLens, setAnalysisLens] = useState<AnalysisLens>('overview')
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
    onDockVisibleChange?.(activeTab !== 'analysis')
  }, [activeTab, onDockVisibleChange])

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
    setActiveTab('timeline')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const dayStateRow = (
    <section className="band-tight" aria-label="Day state summary">
      <button
        id="open-day-state-sheet-btn"
        type="button"
        className="day-state-row"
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
  )

  const liveNurseryStrip = (
    <div className="live-nursery-strip" aria-label="Live nursery status">
      <div className="live-nursery-left">
        <span className={`thumb-status-dot phase-${liveState.phase}`} aria-hidden="true" />
        <span className="dock-status-text">{liveState.statusLabel}</span>
      </div>
      {playbook.liveTargetChip && (
        <div className="live-nursery-right">
          <button
            id="sleep-target-cue-btn"
            type="button"
            className="nursery-target-btn"
            onClick={() => {
              setActiveTab('analysis')
              setAnalysisLens('overview')
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
            aria-label={`Tonight's target: ${playbook.liveTargetChip}`}
          >
            <span className="mono-num">{playbook.liveTargetChip}</span>
            <ChevronRight size={14} style={{ flexShrink: 0 }} />
          </button>
        </div>
      )}
    </div>
  )

  return (
    <>
      <HeaderStreak title="Sleep" onOpenSettings={onOpenSettings} />

      <div className="sleep-subtab-wrap">
        <div className="seg-track cols-3" role="tablist" aria-label="Sleep section view">
          <button
            id="sleep-mode-timeline"
            type="button"
            role="tab"
            aria-selected={activeTab === 'timeline'}
            className={`seg-btn ${activeTab === 'timeline' ? 'active' : ''}`}
            onClick={() => setActiveTab('timeline')}
          >
            Timeline
          </button>
          <button
            id="sleep-mode-log"
            type="button"
            role="tab"
            aria-selected={activeTab === 'log'}
            className={`seg-btn ${activeTab === 'log' ? 'active' : ''}`}
            onClick={() => setActiveTab('log')}
          >
            Log
          </button>
          <button
            id="sleep-subtab-analysis"
            type="button"
            role="tab"
            aria-selected={activeTab === 'analysis'}
            className={`seg-btn ${activeTab === 'analysis' ? 'active' : ''}`}
            onClick={() => setActiveTab('analysis')}
          >
            Analysis
          </button>
        </div>
      </div>

      <main className={`view-container animate-view ${activeTab !== 'analysis' ? 'has-sleep-dock' : ''}`}>
        {activeTab === 'timeline' && (
          <>
            {liveNurseryStrip}
            <DayNightRibbon
              allSortedEvents={allSortedEvents}
              flow={continuousFlow}
              analytics={analytics}
              windowHours={windowHours}
              onChangeWindowHours={setWindowHours}
              shiftHours={shiftHours}
              onChangeShiftHours={setShiftHours}
              nowMs={nowMs}
              onSelectBlock={setSelectedBlock}
              onSelectPointEvent={handleEditEvent}
              onLoadSampleSleep={onLoadSampleSleep}
              dayStateSlot={dayStateRow}
            />
          </>
        )}

        {activeTab === 'log' && (
          <>
            {liveNurseryStrip}
            {dayStateRow}
            <section className="band" aria-label="Sleep log feed">
              {allSortedEvents.length > 0 && (
                <div className="seg-track cols-3" style={{ marginBottom: 10 }}>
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
                      className={`seg-btn ${feedFilter === f.id ? 'active' : ''}`}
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
                                    style={{ width: 176 }}
                                    role="group"
                                    aria-label="Settling method"
                                  >
                                    <button
                                      type="button"
                                      className={`seg-btn ${!methodTarget.carried ? 'active-good' : ''}`}
                                      onClick={() =>
                                        handleSetEventCarried(methodTarget.id, false)
                                      }
                                    >
                                      Solo
                                    </button>
                                    <button
                                      type="button"
                                      className={`seg-btn ${methodTarget.carried ? 'active-alert' : ''}`}
                                      onClick={() =>
                                        handleSetEventCarried(methodTarget.id, true)
                                      }
                                    >
                                      Walked
                                    </button>
                                  </div>
                                ) : null}

                                <div style={{ display: 'flex', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className="row-action-btn"
                                    onClick={() => handleEditEvent(ev)}
                                    aria-label={`Edit details for ${SLEEP_EVENT_META[ev.type].label}`}
                                  >
                                    <Pencil size={14} />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="row-action-btn danger"
                                    onClick={() => onRemoveEvent(ev.id)}
                                    aria-label={`Remove ${SLEEP_EVENT_META[ev.type].label}`}
                                  >
                                    <Trash2 size={14} />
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
                      style={{ marginTop: 12, width: '100%' }}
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

        {activeTab === 'analysis' && (
          <>
            {!analytics.factorModel.ready ? (
              <SleepOptimizerPanel
                analytics={analytics}
                recommendations={playbook.recommendations}
                mode="overview"
                onLoadSampleSleep={onLoadSampleSleep}
              />
            ) : (
              <>
                <div className="band-tight">
                  <div className="seg-track cols-3" role="tablist" aria-label="Sleep analysis lens">
                    <button
                      id="sleep-analysis-overview"
                      type="button"
                      role="tab"
                      aria-selected={analysisLens === 'overview'}
                      className={`seg-btn ${analysisLens === 'overview' ? 'active' : ''}`}
                      onClick={() => setAnalysisLens('overview')}
                    >
                      Overview
                    </button>
                    <button
                      id="sleep-dive-drivers"
                      type="button"
                      role="tab"
                      aria-selected={analysisLens === 'drivers'}
                      className={`seg-btn ${analysisLens === 'drivers' ? 'active' : ''}`}
                      onClick={() => setAnalysisLens('drivers')}
                    >
                      Drivers
                    </button>
                    <button
                      id="sleep-dive-sim"
                      type="button"
                      role="tab"
                      aria-selected={analysisLens === 'simulator'}
                      className={`seg-btn ${analysisLens === 'simulator' ? 'active' : ''}`}
                      onClick={() => setAnalysisLens('simulator')}
                    >
                      What-If
                    </button>
                  </div>
                </div>

                {analysisLens === 'overview' && (
                  <>
                    <SleepOptimizerPanel
                      analytics={analytics}
                      recommendations={playbook.recommendations}
                      mode="overview"
                      onLoadSampleSleep={onLoadSampleSleep}
                    />

                    <SleepCharts
                      analytics={analytics}
                      todayKey={todayKey}
                      onSelectNight={handleOpenNightFromChart}
                    />

                    <section className="band" aria-label="Median sleep benchmarks">
                      <div className="section-header">
                        <h3 className="section-kicker">Median Benchmarks</h3>
                        <span className="section-meta tnum">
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
                  </>
                )}

                {analysisLens === 'drivers' && (
                  <section className="band" aria-label="Sleep drivers and windows">
                    <div className="settings-stack" style={{ gap: 20 }}>
                      <SleepOptimizerPanel
                        analytics={analytics}
                        recommendations={playbook.recommendations}
                        mode="factors"
                      />

                      <div style={{ paddingTop: 14, borderTop: '1px solid var(--rule)' }}>
                        <SleepVariableAnalysis
                          analytics={analytics}
                          section="wake_dinner"
                          onLoadSampleSleep={onLoadSampleSleep}
                        />
                      </div>

                      <SleepVariableAnalysis analytics={analytics} section="impacts" />
                    </div>
                  </section>
                )}

                {analysisLens === 'simulator' && (
                  <section className="band" aria-label="What-If tonight simulator">
                    <SleepOptimizerPanel
                      analytics={analytics}
                      recommendations={playbook.recommendations}
                      mode="simulator"
                    />
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>

      {activeTab !== 'analysis' && (
        <OneThumbSleepDock
          liveState={liveState}
          nowMs={nowMs}
          carriedMode={carriedMode}
          onSetCarriedMode={setCarriedMode}
          onQuickLog={handleDockQuickLog}
          onOpenManualAdd={() => handleOpenCustomSheet(liveState.suggestedPrimary)}
        />
      )}

      <BottomSheet
        isOpen={dayStateSheetOpen}
        title="Day State & Mood"
        onClose={() => {
          void handleSaveNote()
          setDayStateSheetOpen(false)
        }}
        headerSlot={
          <div className="sheet-day-switcher">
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
        }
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
        <div className="pref-list">
          <div className="pref-row">
            <span className="pref-row-label">Health</span>
            <div className="seg-track cols-2 inline-compact" style={{ width: 176 }} role="group" aria-label="Health status">
              <button
                id="day-state-not-sick"
                type="button"
                className={`seg-btn ${currentStateDay?.isSick === false ? 'active-good' : ''}`}
                onClick={() => handleSetBinaryModifier('isSick', false)}
              >
                Healthy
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

          <div className="pref-row">
            <span className="pref-row-label">Setting</span>
            <div className="seg-track cols-2 inline-compact" style={{ width: 176 }} role="group" aria-label="Daycare or home">
              {DAY_SETTING_OPTIONS.map((opt) => {
                const active = currentStateDay?.daySetting === opt.id
                return (
                  <button
                    key={opt.id}
                    id={`day-state-setting-${opt.id}`}
                    type="button"
                    className={`seg-btn ${active ? (opt.id === 'home' ? 'active-good' : 'active-accent') : ''}`}
                    onClick={() => handleSetDaySetting(opt.id)}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="pref-row">
            <span className="pref-row-label">Outdoors</span>
            <div className="seg-track cols-2 inline-compact" style={{ width: 176 }} role="group" aria-label="Active or outdoors">
              <button
                type="button"
                className={`seg-btn ${currentStateDay?.activeDay === false ? 'active-accent' : ''}`}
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

          <div className="pref-row pref-row-stack">
            <span className="pref-row-label">Dinner</span>
            <div className="seg-track cols-3" role="group" aria-label="Dinner intake">
              {DINNER_INTAKE_OPTIONS.map((opt) => {
                const active = currentStateDay?.dinnerIntake === opt.id
                const activeClass =
                  opt.id === 'well'
                    ? 'active-good'
                    : opt.id === 'little'
                      ? 'active-alert'
                      : 'active-accent'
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

          <div className="pref-row pref-row-stack">
            <span className="pref-row-label">Bath</span>
            <div className="seg-track cols-3" role="group" aria-label="Bath timing">
              {BATH_TIME_OPTIONS.map((opt) => {
                const active = resolveBathTime(currentStateDay) === opt.id
                return (
                  <button
                    key={opt.id}
                    id={`day-state-bath-${opt.id}`}
                    type="button"
                    className={`seg-btn ${active ? (opt.id === 'afternoon' ? 'active-good' : 'active-accent') : ''}`}
                    onClick={() => handleSetBathTime(opt.id)}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        <div>
          <span className="field-label">Bedtime mood</span>
          <div className="seg-track cols-5">
            {DAUGHTER_MOOD_OPTIONS.map((opt) => {
              const selected = currentStateDay?.bedtimeMood === opt.score
              return (
                <button
                  key={`bed_${opt.score}`}
                  type="button"
                  className={`seg-btn scale-seg ${selected ? 'active-accent' : ''}`}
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
          <div className="seg-track cols-5">
            {DAUGHTER_MOOD_OPTIONS.map((opt) => {
              const selected = currentStateDay?.morningMood === opt.score
              return (
                <button
                  key={`am_${opt.score}`}
                  type="button"
                  className={`seg-btn scale-seg ${selected ? 'active-accent' : ''}`}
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
                  className={`tonal-chip ${active ? 'selected' : ''}`}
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
