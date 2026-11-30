import { useEffect, useMemo, useState } from 'react'
import {
  Baby,
  BarChart3,
  BedDouble,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudSun,
  DoorClosed,
  Moon,
  Pencil,
  Sparkles,
  Sun,
  Sunrise,
  Thermometer,
  Trash2,
  Utensils,
} from 'lucide-react'
import type {
  DinnerIntake,
  MoodScore,
  SleepAnalyticsReport,
  SleepEvent,
  SleepEventType,
  SleepNightLog,
} from '../types/wellness'
import {
  DAUGHTER_MOOD_OPTIONS,
  DINNER_INTAKE_OPTIONS,
  SLEEP_CONTEXT_TAGS,
  SLEEP_EVENT_META,
} from '../db/seedPresets'
import {
  addDays,
  formatFriendlyDate,
  formatTimeOfDay,
  parseLocalDateKey,
} from '../domain/dateUtils'
import {
  analyzeSleepNight,
  extractMorningWakeTimestamp,
  formatNightMinutes,
  formatSleepDuration,
  getCurrentSleepState,
  getDefaultNightDateKey,
  getEventIntervalAnnotation,
  sortSleepEvents,
  timeInputToEventTimestamp,
  timestampToTimeInput,
} from '../domain/sleepAnalytics'
import { SleepEventSheet } from '../components/sleep/SleepEventSheet'
import { SleepCharts } from '../components/sleep/SleepCharts'
import { DayNightRibbon, type RibbonScope } from '../components/sleep/DayNightRibbon'
import { OneThumbSleepDock } from '../components/sleep/OneThumbSleepDock'
import { SleepVariableAnalysis } from '../components/sleep/SleepVariableAnalysis'

interface SleepViewProps {
  todayKey: string
  sleepNights: SleepNightLog[]
  analytics: SleepAnalyticsReport
  onAddEvent: (nightDateKey: string, input: Omit<SleepEvent, 'id'>) => Promise<unknown>
  onUpdateEvent: (
    nightDateKey: string,
    eventId: string,
    patch: Partial<Omit<SleepEvent, 'id'>>,
    options?: { silent?: boolean },
  ) => Promise<void>
  onRemoveEvent: (nightDateKey: string, eventId: string) => Promise<void>
  onUpdateNightMeta: (
    nightDateKey: string,
    patch: Partial<
      Pick<
        SleepNightLog,
        | 'bedtimeMood'
        | 'morningMood'
        | 'isSick'
        | 'dinnerIntake'
        | 'isTeething'
        | 'bathBeforeBed'
        | 'activeDay'
        | 'moodTags'
        | 'note'
      >
    >,
  ) => Promise<void>
  onLoadSampleSleep: () => Promise<void>
}

type SleepSubTab = 'log' | 'analysis'

function getEventIcon(type: SleepEventType) {
  switch (type) {
    case 'nap_start':
      return CloudSun
    case 'nap_end':
      return Sunrise
    case 'went_to_room':
      return DoorClosed
    case 'carried':
      return Baby
    case 'fell_asleep':
      return Moon
    case 'woke_up':
      return BedDouble
    case 'morning_wake':
      return Sun
  }
}

function getEventToneClass(type: SleepEventType, carried?: boolean): string {
  if (type === 'nap_start') return 'restore'
  if (type === 'nap_end') return 'reflect'
  if (type === 'carried') return 'move'
  if (type === 'fell_asleep') return carried ? 'move' : 'sleep'
  if (type === 'woke_up') return 'reflect'
  if (type === 'morning_wake') return 'restore'
  return 'sleep'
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
  const defaultNightKey = useMemo(() => getDefaultNightDateKey(), [])
  const [subTab, setSubTab] = useState<SleepSubTab>('log')
  const [selectedNightKey, setSelectedNightKey] = useState<string>(defaultNightKey)
  const [ribbonScope, setRibbonScope] = useState<RibbonScope>('all')
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)
  const [carriedMode, setCarriedMode] = useState<boolean>(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [sheetDefaultType, setSheetDefaultType] = useState<SleepEventType>('fell_asleep')
  const [editingEvent, setEditingEvent] = useState<SleepEvent | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  // Refresh live wake window / sleep stretch timers every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const currentNight = useMemo(
    () => sleepNights.find((n) => n.nightDateKey === selectedNightKey) || null,
    [sleepNights, selectedNightKey],
  )

  const prevNight = useMemo(() => {
    const prevKey = addDays(selectedNightKey, -1)
    return sleepNights.find((n) => n.nightDateKey === prevKey) || null
  }, [sleepNights, selectedNightKey])

  const prevMorningWakeTs = useMemo(() => extractMorningWakeTimestamp(prevNight), [prevNight])

  const [noteDraft, setNoteDraft] = useState(currentNight?.note || '')
  useEffect(() => {
    setNoteDraft(currentNight?.note || '')
    setExpandedEventId(null)
  }, [currentNight?.note, selectedNightKey])

  const sortedEvents = useMemo(
    () => (currentNight ? sortSleepEvents(currentNight.events) : []),
    [currentNight],
  )

  const visibleEvents = useMemo(() => {
    if (ribbonScope === 'all') return sortedEvents
    if (ribbonScope === 'day') {
      return sortedEvents.filter((e) => e.type === 'nap_start' || e.type === 'nap_end')
    }
    return sortedEvents.filter((e) => e.type !== 'nap_start' && e.type !== 'nap_end')
  }, [sortedEvents, ribbonScope])

  const nightMetrics = useMemo(
    () => (currentNight ? analyzeSleepNight(currentNight, prevNight) : null),
    [currentNight, prevNight],
  )

  const liveState = useMemo(
    () => getCurrentSleepState(sortedEvents, prevMorningWakeTs, nowMs),
    [sortedEvents, prevMorningWakeTs, nowMs],
  )

  const isLiveNight = selectedNightKey === defaultNightKey || selectedNightKey === todayKey
  const canGoNext = selectedNightKey < todayKey

  const nightDateLabel = useMemo(() => {
    if (selectedNightKey === todayKey) return 'Today & Tonight'
    if (selectedNightKey === addDays(todayKey, -1)) return 'Yesterday & Last Night'
    return formatFriendlyDate(selectedNightKey, todayKey)
  }, [selectedNightKey, todayKey])

  const fullNightSubtitle = useMemo(() => {
    const dt = parseLocalDateKey(selectedNightKey)
    return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  }, [selectedNightKey])

  const handleDockQuickLog = async (type: SleepEventType, offsetMinutes: number) => {
    const timestamp = Date.now() + offsetMinutes * 60_000
    const supportsCarried = type === 'fell_asleep' || type === 'nap_start'
    await onAddEvent(selectedNightKey, {
      type,
      timestamp,
      carried: supportsCarried ? carriedMode : type === 'carried' ? true : undefined,
    })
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
      selectedNightKey,
      ev.id,
      { timestamp: ev.timestamp + deltaMinutes * 60_000 },
      { silent: true },
    )
  }

  const handleDirectTimeChange = async (ev: SleepEvent, hhmm: string) => {
    if (!hhmm) return
    const nextTs = timeInputToEventTimestamp(selectedNightKey, hhmm, ev.type)
    await onUpdateEvent(selectedNightKey, ev.id, { timestamp: nextTs }, { silent: true })
  }

  const handleToggleEventCarried = async (ev: SleepEvent) => {
    await onUpdateEvent(selectedNightKey, ev.id, { carried: !ev.carried }, { silent: true })
  }

  const handleSaveSheet = async (data: Omit<SleepEvent, 'id'>, existingId?: string) => {
    if (existingId) {
      await onUpdateEvent(selectedNightKey, existingId, data)
    } else {
      await onAddEvent(selectedNightKey, data)
    }
  }

  const handleToggleMood = async (field: 'bedtimeMood' | 'morningMood', score: MoodScore) => {
    const currentVal = currentNight?.[field]
    await onUpdateNightMeta(selectedNightKey, {
      [field]: currentVal === score ? undefined : score,
    })
  }

  const handleSetBinaryModifier = async (
    field: 'isSick' | 'isTeething' | 'bathBeforeBed' | 'activeDay',
    value: boolean,
  ) => {
    const currentVal = currentNight?.[field]
    await onUpdateNightMeta(selectedNightKey, {
      [field]: currentVal === value ? undefined : value,
    })
  }

  const handleSetDinnerIntake = async (level: DinnerIntake) => {
    const currentVal = currentNight?.dinnerIntake
    await onUpdateNightMeta(selectedNightKey, {
      dinnerIntake: currentVal === level ? undefined : level,
    })
  }

  const handleToggleTag = async (tagId: string) => {
    const existingTags = currentNight?.moodTags || []
    const nextTags = existingTags.includes(tagId)
      ? existingTags.filter((t) => t !== tagId)
      : [...existingTags, tagId]
    await onUpdateNightMeta(selectedNightKey, { moodTags: nextTags })
  }

  const handleSaveNote = async () => {
    const trimmed = noteDraft.trim()
    if (trimmed === (currentNight?.note || '')) return
    await onUpdateNightMeta(selectedNightKey, { note: trimmed || undefined })
  }

  const handleSelectRibbonEvent = (eventId: string) => {
    setExpandedEventId((prev) => (prev === eventId ? null : eventId))
    const el = document.getElementById(`sleep-ev-row-${eventId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  return (
    <>
      <header className="top-header">
        <div className="brand-greeting">
          <span className="brand-eyebrow">Sleep Log</span>
          <h1 className="page-title">Daughter’s Sleep</h1>
        </div>
        <div className="streak-cluster">
          <span className="stat-pill sleep-pill">
            <Moon size={15} />
            <span className="mono-num">{analytics.nightsTracked}</span>
            <span>{analytics.nightsTracked === 1 ? 'day' : 'days'}</span>
          </span>
        </div>
      </header>

      {/* Clean Sub-tab Switcher: Log & Overview vs Analysis */}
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
            <span>Log & Overview</span>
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

      <main className={`view-container animate-view ${subTab === 'log' ? 'has-thumb-dock' : ''}`}>
        {subTab === 'log' ? (
          <>
            {/* Day / Night Date Navigator */}
            <section className="night-nav-bar" aria-label="Select sleep day">
              <button
                type="button"
                className="night-nav-arrow"
                onClick={() => setSelectedNightKey((prev) => addDays(prev, -1))}
                aria-label="Previous day"
              >
                <ChevronLeft size={18} />
              </button>

              <div className="night-nav-center">
                <span className="night-nav-title">{nightDateLabel}</span>
                <span className="night-nav-date">{fullNightSubtitle}</span>
              </div>

              <div className="night-nav-right">
                {selectedNightKey !== defaultNightKey && (
                  <button
                    type="button"
                    className="choice-chip"
                    style={{ padding: '4px 10px', minHeight: 28, fontSize: '0.74rem' }}
                    onClick={() => setSelectedNightKey(defaultNightKey)}
                  >
                    Today
                  </button>
                )}
                <button
                  type="button"
                  className="night-nav-arrow"
                  disabled={!canGoNext}
                  onClick={() => canGoNext && setSelectedNightKey((prev) => addDays(prev, 1))}
                  aria-label="Next day"
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            </section>

            {/* Visual Day & Night 24h Interactive Overview Ribbon */}
            <DayNightRibbon
              nightDateKey={selectedNightKey}
              metrics={nightMetrics}
              sortedEvents={sortedEvents}
              scope={ribbonScope}
              onChangeScope={setRibbonScope}
              optimalWindow={analytics.optimalPreBedWindow}
              selectedEventId={expandedEventId}
              onSelectEvent={handleSelectRibbonEvent}
            />

            {/* Interactive Timeline with Inline 1-Thumb Time Adjuster */}
            <section className="surface-card" aria-label="Modular sleep events timeline">
              <div className="section-header" style={{ alignItems: 'center' }}>
                <div>
                  <h2 className="section-title">
                    {ribbonScope === 'day'
                      ? 'Daytime Naps'
                      : ribbonScope === 'night'
                        ? 'Night Timeline'
                        : 'Events Timeline'}
                  </h2>
                  <span className="section-subtitle">
                    {visibleEvents.length > 0
                      ? 'Tap any event to change time'
                      : 'Use the thumb bar below to log'}
                  </span>
                </div>
                <button
                  id="sleep-custom-time-btn"
                  type="button"
                  className="pill-action-btn"
                  onClick={() => handleOpenCustomSheet(liveState.suggestedPrimary)}
                >
                  <Clock size={14} />
                  <span>Add time</span>
                </button>
              </div>

              {visibleEvents.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-state-text">
                    {sortedEvents.length === 0
                      ? `No events logged for ${nightDateLabel.toLowerCase()} yet. Tap the thumb button below to log a nap, bedtime, carry, or waking.`
                      : `No ${ribbonScope === 'day' ? 'daytime nap' : 'night'} events logged yet.`}
                  </p>
                  {analytics.nightsTracked === 0 && (
                    <button
                      id="load-sample-sleep-btn"
                      type="button"
                      className="secondary-btn"
                      onClick={onLoadSampleSleep}
                    >
                      Load 14 Sample Days & Nights
                    </button>
                  )}
                </div>
              ) : (
                <div className="timeline-list">
                  {visibleEvents.map((ev) => {
                    const fullIdx = sortedEvents.findIndex((e) => e.id === ev.id)
                    const Icon = getEventIcon(ev.type)
                    const tone = getEventToneClass(ev.type, ev.carried)
                    const intervalText = getEventIntervalAnnotation(
                      sortedEvents,
                      fullIdx,
                      prevMorningWakeTs,
                    )
                    const isExpanded = expandedEventId === ev.id
                    const supportsCarried = ev.type === 'fell_asleep' || ev.type === 'nap_start'

                    return (
                      <div
                        key={ev.id}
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
                                {supportsCarried && ev.carried !== undefined && (
                                  <span
                                    className={`sleep-inline-badge ${ev.carried ? 'carried' : 'independent'}`}
                                  >
                                    {ev.carried ? 'Carried' : 'Solo'}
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
                            {formatTimeOfDay(ev.timestamp)}
                          </span>
                        </div>

                        {/* Inline One-Thumb Time Adjuster Drawer */}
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
                                <Clock size={13} />
                                <input
                                  type="time"
                                  className="mono-num"
                                  value={timestampToTimeInput(ev.timestamp)}
                                  onChange={(e) => handleDirectTimeChange(ev, e.target.value)}
                                  aria-label={`Exact time for ${SLEEP_EVENT_META[ev.type].label}`}
                                />
                              </label>

                              {supportsCarried && (
                                <button
                                  type="button"
                                  className={`choice-chip ${ev.carried ? 'selected' : ''}`}
                                  style={{ padding: '6px 10px', minHeight: 34, fontSize: '0.76rem' }}
                                  onClick={() => handleToggleEventCarried(ev)}
                                >
                                  <Baby size={13} />
                                  <span>{ev.carried ? 'Carried' : 'Solo'}</span>
                                </button>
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
                                onClick={() => onRemoveEvent(selectedNightKey, ev.id)}
                                aria-label={`Remove ${SLEEP_EVENT_META[ev.type].label}`}
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Day State Modifiers Card (Binary & Dinner Intake) */}
            <section className="surface-card" aria-label="Day state modifiers">
              <div className="section-header">
                <h2 className="section-title">Day State</h2>
                <span className="section-subtitle">1-tap variables</span>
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
                      className={`day-seg-btn ${currentNight?.isSick === false ? 'active-good' : ''}`}
                      onClick={() => handleSetBinaryModifier('isSick', false)}
                    >
                      Not sick
                    </button>
                    <button
                      id="day-state-sick"
                      type="button"
                      className={`day-seg-btn ${currentNight?.isSick === true ? 'active-alert' : ''}`}
                      onClick={() => handleSetBinaryModifier('isSick', true)}
                    >
                      Sick
                    </button>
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
                      const active = currentNight?.dinnerIntake === opt.id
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

                {/* Companion Binary Day Modifiers */}
                <div className="day-binary-list">
                  {(
                    [
                      { key: 'isTeething', label: 'Teething', yesAlert: true },
                      { key: 'bathBeforeBed', label: 'Warm bath', yesAlert: false },
                      { key: 'activeDay', label: 'Active / outdoors', yesAlert: false },
                    ] as const
                  ).map((item) => {
                    const val = currentNight?.[item.key]
                    return (
                      <div key={item.key} className="day-binary-row">
                        <span className="day-binary-row-lbl">{item.label}</span>
                        <div className="day-binary-mini" role="group" aria-label={item.label}>
                          <button
                            type="button"
                            className={`day-mini-btn ${val === false ? 'active-neutral' : ''}`}
                            onClick={() => handleSetBinaryModifier(item.key, false)}
                          >
                            No
                          </button>
                          <button
                            type="button"
                            className={`day-mini-btn ${
                              val === true ? (item.yesAlert ? 'active-alert' : 'active-good') : ''
                            }`}
                            onClick={() => handleSetBinaryModifier(item.key, true)}
                          >
                            Yes
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </section>

            {/* Daughter's Mood & Context Card */}
            <section className="surface-card" aria-label="Daughter mood for this night">
              <div className="section-header">
                <h2 className="section-title">Her Mood & Context</h2>
                <span className="section-subtitle">{fullNightSubtitle}</span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <span className="field-label">Bedtime mood</span>
                  <div className="sleep-mood-row">
                    {DAUGHTER_MOOD_OPTIONS.map((opt) => {
                      const selected = currentNight?.bedtimeMood === opt.score
                      return (
                        <button
                          key={`bed_${opt.score}`}
                          type="button"
                          className={`sleep-mood-btn ${selected ? 'selected' : ''}`}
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
                      const selected = currentNight?.morningMood === opt.score
                      return (
                        <button
                          key={`am_${opt.score}`}
                          type="button"
                          className={`sleep-mood-btn ${selected ? 'selected' : ''}`}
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
                  <span className="field-label">Variables & context tags</span>
                  <div className="chip-group">
                    {SLEEP_CONTEXT_TAGS.map((tag) => {
                      const active = currentNight?.moodTags.includes(tag.id) ?? false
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
            {/* Median Sleep Analysis Summary */}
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
                      ? formatNightMinutes(analytics.medianBedtimeMin)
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

            {/* Automatic Wake-Window Sweet Spot & Multi-Variable Impact Engine */}
            <SleepVariableAnalysis
              analytics={analytics}
              onLoadSampleSleep={onLoadSampleSleep}
            />

            {/* 14-Day Interactive Charts */}
            <SleepCharts
              analytics={analytics}
              todayKey={todayKey}
              onSelectNight={(dk) => {
                setSelectedNightKey(dk)
                setSubTab('log')
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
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

      {/* Inventive Context-Aware One-Thumb Bottom Action Dock */}
      {subTab === 'log' && (
        <OneThumbSleepDock
          liveState={liveState}
          isLiveNight={isLiveNight}
          nightLabel={fullNightSubtitle}
          carriedMode={carriedMode}
          onToggleCarriedMode={() => setCarriedMode((prev) => !prev)}
          onQuickLog={handleDockQuickLog}
          onOpenCustomSheet={handleOpenCustomSheet}
        />
      )}

      <SleepEventSheet
        isOpen={sheetOpen}
        nightDateKey={selectedNightKey}
        editingEvent={editingEvent}
        defaultType={sheetDefaultType}
        defaultCarried={carriedMode}
        onSave={handleSaveSheet}
        onDelete={(evId) => onRemoveEvent(selectedNightKey, evId)}
        onClose={() => {
          setSheetOpen(false)
          setEditingEvent(null)
        }}
      />
    </>
  )
}
