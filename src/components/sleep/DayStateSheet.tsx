import { useEffect, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import type {
  BathTime,
  DaySetting,
  DinnerIntake,
  MoodScore,
  NapLocation,
  ScreenBeforeBed,
  SleepNightLog,
  WindDownStyle,
} from '../../types/wellness'
import {
  BATH_TIME_OPTIONS,
  DAUGHTER_MOOD_OPTIONS,
  DAY_SETTING_OPTIONS,
  DINNER_INTAKE_OPTIONS,
  NAP_LOCATION_OPTIONS,
  SCREEN_BEFORE_BED_OPTIONS,
  SLEEP_CONTEXT_TAGS,
  WIND_DOWN_OPTIONS,
} from '../../db/seedPresets'
import { addDays, formatFriendlyDate, parseLocalDateKey } from '../../domain/dateUtils'
import { resolveBathTime } from '../../domain/sleepAnalytics'
import { BottomSheet } from '../loggers/BottomSheet'

export type SleepNightMetaPatch = Partial<
  Pick<
    SleepNightLog,
    | 'bedtimeMood'
    | 'morningMood'
    | 'isSick'
    | 'daySetting'
    | 'dinnerIntake'
    | 'bathTime'
    | 'activeDay'
    | 'screenBeforeBed'
    | 'bedtimeSnack'
    | 'napLocation'
    | 'windDownStyle'
    | 'moodTags'
    | 'note'
  >
>

function formatDividerDate(dateKey: string, todayKey: string): string {
  const friendly = formatFriendlyDate(dateKey, todayKey)
  const dt = parseLocalDateKey(dateKey)
  const full = dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  if (friendly === 'Today' || friendly === 'Yesterday') {
    return `${friendly} · ${full}`
  }
  return full
}

export function getDayStateCompletion(day: SleepNightLog | null): {
  filled: number
  total: number
  missingLabels: string[]
} {
  const checks: { ok: boolean; label: string }[] = [
    { ok: day?.isSick !== undefined, label: 'health' },
    { ok: day?.daySetting !== undefined, label: 'setting' },
    { ok: day?.activeDay !== undefined, label: 'outdoors' },
    { ok: day?.dinnerIntake !== undefined, label: 'dinner' },
    { ok: resolveBathTime(day) !== undefined, label: 'bath' },
    { ok: day?.bedtimeMood !== undefined, label: 'mood' },
  ]
  const missingLabels = checks.filter((c) => !c.ok).map((c) => c.label)
  return {
    filled: checks.length - missingLabels.length,
    total: checks.length,
    missingLabels,
  }
}

export function summarizeDayState(day: SleepNightLog | null): string {
  if (!day) return 'Health, dinner, bath & mood'
  const parts: string[] = []
  if (day.isSick === true) parts.push('Sick')
  else if (day.isSick === false) parts.push('Healthy')
  if (day.daySetting) {
    const opt = DAY_SETTING_OPTIONS.find((o) => o.id === day.daySetting)
    if (opt) parts.push(opt.label)
  }
  if (day.activeDay === true) parts.push('Outdoors')
  if (day.dinnerIntake) {
    const opt = DINNER_INTAKE_OPTIONS.find((o) => o.id === day.dinnerIntake)
    if (opt) parts.push(`Dinner: ${opt.shortLabel}`)
  }
  const bath = resolveBathTime(day)
  if (bath && bath !== 'none') {
    const opt = BATH_TIME_OPTIONS.find((o) => o.id === bath)
    if (opt) parts.push(`${opt.label} bath`)
  }
  if (day.bedtimeMood) parts.push(`Bed ${day.bedtimeMood}/5`)
  else if (day.morningMood) parts.push(`AM ${day.morningMood}/5`)
  if (day.napLocation) {
    const opt = NAP_LOCATION_OPTIONS.find((o) => o.id === day.napLocation)
    if (opt) parts.push(opt.shortLabel)
  }
  if (day.bedtimeSnack) parts.push('Snack')
  if (day.screenBeforeBed && day.screenBeforeBed !== 'none') {
    const opt = SCREEN_BEFORE_BED_OPTIONS.find((o) => o.id === day.screenBeforeBed)
    if (opt) parts.push(opt.shortLabel)
  }
  if (day.windDownStyle) {
    const opt = WIND_DOWN_OPTIONS.find((o) => o.id === day.windDownStyle)
    if (opt) parts.push(opt.shortLabel)
  }
  return parts.length > 0 ? parts.join(' · ') : 'Health, dinner, bath & mood'
}

function hasAnySecondaryField(day: SleepNightLog | null): boolean {
  if (!day) return false
  return Boolean(
    day.napLocation !== undefined ||
      day.bedtimeSnack !== undefined ||
      day.screenBeforeBed !== undefined ||
      day.windDownStyle !== undefined ||
      (day.moodTags && day.moodTags.length > 0) ||
      day.note?.trim(),
  )
}

interface DayStateSheetProps {
  isOpen: boolean
  todayKey: string
  dateKey: string
  dayLog: SleepNightLog | null
  nowMs?: number
  onChangeDateKey: (nextDateKey: string) => void
  onUpdateNightMeta: (nightDateKey: string, patch: SleepNightMetaPatch) => Promise<void>
  onClose: () => void
}

export function DayStateSheet({
  isOpen,
  todayKey,
  dateKey,
  dayLog,
  nowMs = Date.now(),
  onChangeDateKey,
  onUpdateNightMeta,
  onClose,
}: DayStateSheetProps) {
  const [noteDraft, setNoteDraft] = useState(dayLog?.note || '')
  const [showMore, setShowMore] = useState(() => hasAnySecondaryField(dayLog))

  useEffect(() => {
    setNoteDraft(dayLog?.note || '')
  }, [dayLog?.note, dateKey])

  useEffect(() => {
    if (isOpen) {
      setShowMore(hasAnySecondaryField(dayLog))
    }
  }, [isOpen, dateKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const canAdvanceDate = dateKey < todayKey

  const handleToggleMood = async (field: 'bedtimeMood' | 'morningMood', score: MoodScore) => {
    const currentVal = dayLog?.[field]
    await onUpdateNightMeta(dateKey, {
      [field]: currentVal === score ? undefined : score,
    })
  }

  const handleSetBinaryModifier = async (field: 'isSick' | 'activeDay', value: boolean) => {
    const currentVal = dayLog?.[field]
    await onUpdateNightMeta(dateKey, {
      [field]: currentVal === value ? undefined : value,
    })
  }

  const handleSetDaySetting = async (setting: DaySetting) => {
    const currentVal = dayLog?.daySetting
    await onUpdateNightMeta(dateKey, {
      daySetting: currentVal === setting ? undefined : setting,
    })
  }

  const handleSetDinnerIntake = async (level: DinnerIntake) => {
    const currentVal = dayLog?.dinnerIntake
    await onUpdateNightMeta(dateKey, {
      dinnerIntake: currentVal === level ? undefined : level,
    })
  }

  const handleSetBathTime = async (time: BathTime) => {
    const currentVal = resolveBathTime(dayLog)
    await onUpdateNightMeta(dateKey, {
      bathTime: currentVal === time ? undefined : time,
    })
  }

  const handleSetScreenBeforeBed = async (val: ScreenBeforeBed) => {
    const currentVal = dayLog?.screenBeforeBed
    await onUpdateNightMeta(dateKey, {
      screenBeforeBed: currentVal === val ? undefined : val,
    })
  }

  const handleSetBedtimeSnack = async (val: boolean) => {
    const currentVal = dayLog?.bedtimeSnack
    await onUpdateNightMeta(dateKey, {
      bedtimeSnack: currentVal === val ? undefined : val,
    })
  }

  const handleSetNapLocation = async (val: NapLocation) => {
    const currentVal = dayLog?.napLocation
    await onUpdateNightMeta(dateKey, {
      napLocation: currentVal === val ? undefined : val,
    })
  }

  const handleSetWindDownStyle = async (val: WindDownStyle) => {
    const currentVal = dayLog?.windDownStyle
    await onUpdateNightMeta(dateKey, {
      windDownStyle: currentVal === val ? undefined : val,
    })
  }

  const handleToggleTag = async (tagId: string) => {
    const existingTags = dayLog?.moodTags || []
    const nextTags = existingTags.includes(tagId)
      ? existingTags.filter((t) => t !== tagId)
      : [...existingTags, tagId]
    await onUpdateNightMeta(dateKey, { moodTags: nextTags })
  }

  const handleSaveNote = async () => {
    const trimmed = noteDraft.trim()
    if (trimmed === (dayLog?.note || '')) return
    await onUpdateNightMeta(dateKey, { note: trimmed || undefined })
  }

  const handleClose = () => {
    void handleSaveNote()
    onClose()
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      title="Today’s Context"
      onClose={handleClose}
      headerSlot={
        <div>
          <div className="sheet-day-switcher">
            <button
              type="button"
              className="step-square-btn"
              onClick={() => onChangeDateKey(addDays(dateKey, -1))}
              aria-label="Previous day state"
            >
              <ChevronLeft size={18} />
            </button>
            <strong style={{ fontSize: '0.9rem' }}>
              {formatDividerDate(dateKey, todayKey)}
            </strong>
            <button
              type="button"
              className="step-square-btn"
              disabled={!canAdvanceDate}
              onClick={() => canAdvanceDate && onChangeDateKey(addDays(dateKey, 1))}
              aria-label="Next day state"
            >
              <ChevronRight size={18} />
            </button>
          </div>
          {new Date(nowMs).getHours() < 6 && dateKey === todayKey && (
            <p className="sheet-midnight-hint">
              After midnight: Morning mood here logs the wake-up after last night; Dinner/Bedtime belong to tonight.
            </p>
          )}
        </div>
      }
      footer={
        <button type="button" className="primary-submit-btn" onClick={handleClose}>
          Done
        </button>
      }
    >
      <div className="day-state-section-kicker">Core Daily</div>
      <div className="pref-list">
        <div className="pref-row">
          <span className="pref-row-label">Health</span>
          <div className="seg-track cols-2 inline-compact" style={{ width: 176 }}>
            <button
              id="day-state-not-sick"
              type="button"
              className={`seg-btn ${dayLog?.isSick === false ? 'active-good' : ''}`}
              onClick={() => handleSetBinaryModifier('isSick', false)}
            >
              Healthy
            </button>
            <button
              id="day-state-sick"
              type="button"
              className={`seg-btn ${dayLog?.isSick === true ? 'active-alert' : ''}`}
              onClick={() => handleSetBinaryModifier('isSick', true)}
            >
              Sick
            </button>
          </div>
        </div>

        <div className="pref-row">
          <span className="pref-row-label">Setting</span>
          <div className="seg-track cols-2 inline-compact" style={{ width: 176 }}>
            {DAY_SETTING_OPTIONS.map((opt) => {
              const active = dayLog?.daySetting === opt.id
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
          <div className="seg-track cols-2 inline-compact" style={{ width: 176 }}>
            <button
              type="button"
              className={`seg-btn ${dayLog?.activeDay === false ? 'active-accent' : ''}`}
              onClick={() => handleSetBinaryModifier('activeDay', false)}
            >
              No
            </button>
            <button
              type="button"
              className={`seg-btn ${dayLog?.activeDay === true ? 'active-good' : ''}`}
              onClick={() => handleSetBinaryModifier('activeDay', true)}
            >
              Yes
            </button>
          </div>
        </div>

        <div className="pref-row pref-row-stack">
          <span className="pref-row-label">Dinner</span>
          <div className="seg-track cols-3">
            {DINNER_INTAKE_OPTIONS.map((opt) => {
              const active = dayLog?.dinnerIntake === opt.id
              const activeClass =
                opt.id === 'well' ? 'active-good' : opt.id === 'little' ? 'active-alert' : 'active-accent'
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
          <div className="seg-track cols-3">
            {BATH_TIME_OPTIONS.map((opt) => {
              const active = resolveBathTime(dayLog) === opt.id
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
        <span className="field-label">Morning wake-up mood</span>
        <div className="seg-track cols-5">
          {DAUGHTER_MOOD_OPTIONS.map((opt) => {
            const selected = dayLog?.morningMood === opt.score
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
        <span className="field-label">Tonight’s bedtime mood</span>
        <div className="seg-track cols-5">
          {DAUGHTER_MOOD_OPTIONS.map((opt) => {
            const selected = dayLog?.bedtimeMood === opt.score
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

      <button
        id="day-state-more-toggle"
        type="button"
        className="day-state-more-toggle"
        aria-expanded={showMore}
        onClick={() => setShowMore((prev) => !prev)}
      >
        <span>More details (optional)</span>
        {showMore ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
      </button>

      {showMore && (
        <div className="day-state-more-body">
          <div className="pref-list">
            <div className="pref-row pref-row-stack">
              <span className="pref-row-label">Nap Location</span>
              <div className="seg-track cols-4">
                {NAP_LOCATION_OPTIONS.map((opt) => {
                  const active = dayLog?.napLocation === opt.id
                  return (
                    <button
                      key={opt.id}
                      id={`day-state-naploc-${opt.id}`}
                      type="button"
                      className={`seg-btn compact-tab ${active ? (opt.id === 'car_stroller' ? 'active-alert' : 'active-accent') : ''}`}
                      onClick={() => handleSetNapLocation(opt.id)}
                    >
                      {opt.id === 'car_stroller' ? 'Car' : opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pref-row">
              <span className="pref-row-label">Bedtime milk / snack</span>
              <div className="seg-track cols-2 inline-compact" style={{ width: 176 }}>
                <button
                  type="button"
                  className={`seg-btn ${dayLog?.bedtimeSnack === false ? 'active-accent' : ''}`}
                  onClick={() => handleSetBedtimeSnack(false)}
                >
                  No
                </button>
                <button
                  type="button"
                  className={`seg-btn ${dayLog?.bedtimeSnack === true ? 'active-good' : ''}`}
                  onClick={() => handleSetBedtimeSnack(true)}
                >
                  Yes
                </button>
              </div>
            </div>

            <div className="pref-row pref-row-stack">
              <span className="pref-row-label">Evening Screens</span>
              <div className="seg-track cols-3">
                {SCREEN_BEFORE_BED_OPTIONS.map((opt) => {
                  const active = dayLog?.screenBeforeBed === opt.id
                  const activeClass =
                    opt.id === 'none' ? 'active-good' : opt.id === 'late' ? 'active-alert' : 'active-accent'
                  return (
                    <button
                      key={opt.id}
                      id={`day-state-screen-${opt.id}`}
                      type="button"
                      className={`seg-btn ${active ? activeClass : ''}`}
                      onClick={() => handleSetScreenBeforeBed(opt.id)}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pref-row pref-row-stack">
              <span className="pref-row-label">Wind-Down</span>
              <div className="seg-track cols-4">
                {WIND_DOWN_OPTIONS.map((opt) => {
                  const active = dayLog?.windDownStyle === opt.id
                  const activeClass =
                    opt.id === 'calm_books' || opt.id === 'massage' ? 'active-good' : 'active-accent'
                  return (
                    <button
                      key={opt.id}
                      id={`day-state-winddown-${opt.id}`}
                      type="button"
                      className={`seg-btn compact-tab ${active ? activeClass : ''}`}
                      onClick={() => handleSetWindDownStyle(opt.id)}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div>
            <span className="field-label">Tags</span>
            <div className="chip-group">
              {SLEEP_CONTEXT_TAGS.map((tag) => {
                const active = dayLog?.moodTags.includes(tag.id) ?? false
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
              placeholder="Stroller nap, teething, massage..."
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={handleSaveNote}
              maxLength={120}
            />
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
