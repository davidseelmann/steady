import { useState } from 'react'
import {
  BedDouble,
  CheckCircle2,
  ChevronRight,
  Clock,
  CloudSun,
  DoorClosed,
  Footprints,
  Moon,
  MoreHorizontal,
  Sun,
  Sunrise,
} from 'lucide-react'
import type { SleepEventType } from '../../types/wellness'
import type { NightScorePoint } from '../../domain/analytics'
import type { DailySleepForecast } from '../../domain/dailyForecast'
import {
  dateAndTimeToTimestamp,
  getSmartSleepActions,
  timestampToTimeInput,
  truncateToMinute,
  type LiveSleepState,
} from '../../domain/sleepAnalytics'
import { formatTime24h, toLocalDateKey } from '../../domain/dateUtils'

interface CircadianDayArcProps {
  forecast: DailySleepForecast
  liveState: LiveSleepState
  latestNightScore: NightScorePoint | null
  nowMs?: number
  onQuickLog: (type: SleepEventType, offsetMinutes: number, customTimestamp?: number) => Promise<void>
  onOpenSleep: () => void
  onOpenInsights: () => void
  onOpenMoreActions: () => void
}

const HORIZON_MIN = 18 * 60 // 06:00 -> 24:00
const QUICK_OFFSETS = [
  { label: 'Now', mins: 0 },
  { label: '-5m', mins: -5 },
  { label: '-10m', mins: -10 },
  { label: '-15m', mins: -15 },
]

const BAR_TICKS = [
  { min: 0, label: '06' },
  { min: 360, label: '12' },
  { min: 720, label: '18' },
  { min: 1080, label: '24' },
]

function pct(min: number): number {
  return Math.max(0, Math.min(100, (min / HORIZON_MIN) * 100))
}

function iconForEvent(type: SleepEventType) {
  switch (type) {
    case 'morning_wake':
      return Sun
    case 'nap_start':
      return CloudSun
    case 'nap_end':
      return Sunrise
    case 'went_to_room':
      return DoorClosed
    case 'carried':
      return Footprints
    case 'carried_end':
      return BedDouble
    case 'fell_asleep':
      return Moon
    case 'woke_up':
      return BedDouble
  }
}

export function CircadianDayArc({
  forecast,
  liveState,
  latestNightScore,
  nowMs = Date.now(),
  onQuickLog,
  onOpenSleep,
  onOpenInsights,
  onOpenMoreActions,
}: CircadianDayArcProps) {
  const [offsetMin, setOffsetMin] = useState(0)
  const [customTimeOpen, setCustomTimeOpen] = useState(false)
  const [customTimeStr, setCustomTimeStr] = useState(() => timestampToTimeInput(nowMs))
  const [busyType, setBusyType] = useState<SleepEventType | null>(null)

  const hasAnySleep = forecast.phase !== 'empty'
  const actions = getSmartSleepActions(
    liveState,
    hasAnySleep,
    forecast.todayMorningWakeTs !== null,
    nowMs,
  )

  const PrimaryIcon = iconForEvent(actions.primary.type)
  const SecondaryIcon = iconForEvent(actions.secondary.type)

  const previewTime = customTimeOpen
    ? customTimeStr
    : formatTime24h(truncateToMinute(nowMs + offsetMin * 60_000))

  const handleTap = async (type: SleepEventType) => {
    if (busyType) return
    setBusyType(type)
    try {
      let customTs: number | undefined
      if (customTimeOpen && customTimeStr) {
        const candidateTs = dateAndTimeToTimestamp(toLocalDateKey(new Date(nowMs)), customTimeStr)
        // If someone enters a late-night time while it's just after midnight, roll back one day
        customTs = candidateTs > nowMs + 15 * 60_000 ? candidateTs - 86_400_000 : candidateTs
      }
      await onQuickLog(type, offsetMin, customTs)
      setOffsetMin(0)
      setCustomTimeOpen(false)
    } finally {
      setBusyType(null)
    }
  }

  const handleToggleCustomTime = () => {
    if (!customTimeOpen) {
      setCustomTimeStr(timestampToTimeInput(nowMs + offsetMin * 60_000))
      setCustomTimeOpen(true)
    } else {
      setCustomTimeOpen(false)
    }
  }

  return (
    <section className="home-sleep-card" aria-label="Live sleep status and quick logger">
      {/* 1. Live Status Pill + Last Night Score */}
      <div className="home-sleep-head">
        <button
          type="button"
          className="home-sleep-status-btn"
          onClick={onOpenSleep}
          aria-label="Open Sleep tab"
        >
          <span className={`phase-dot phase-${forecast.phase}`} aria-hidden="true" />
          <span className="home-sleep-status-copy">
            <span className="home-sleep-phase">{forecast.statusHeadline}</span>
            {hasAnySleep && forecast.elapsedLabel && (
              <span className="home-sleep-elapsed tnum">{forecast.elapsedLabel}</span>
            )}
          </span>
        </button>

        {latestNightScore && (
          <button
            id="hub-last-night-score-btn"
            type="button"
            className={`score-mini-btn tier-${latestNightScore.tier}`}
            onClick={onOpenInsights}
            aria-label={`Last night score ${latestNightScore.score} out of 100. Open Insights.`}
          >
            <span className="score-mini-label">Last Night</span>
            <span className="mono-num">· {latestNightScore.score}</span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 2. Read-Only 24h Rhythm Ribbon (glowing hairline tick, never a slider knob) */}
      <div
        className="day-progress-rail-wrap"
        onClick={onOpenSleep}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpenSleep()
          }
        }}
        aria-label="Today's sleep ribbon from 06:00 to 24:00"
      >
        <div className="day-progress-track">
          {hasAnySleep && forecast.arc.nowMin > 0 && (
            <span
              className="day-progress-elapsed"
              style={{ width: `${pct(forecast.arc.nowMin)}%` }}
            />
          )}
          {forecast.arc.spans.map((span) => {
            const left = pct(span.startMin)
            const width = Math.max(2, pct(span.endMin) - left)
            return (
              <span
                key={span.id}
                className={`day-progress-span kind-${span.kind} ${span.isLive ? 'is-live' : ''}`}
                style={{ left: `${left}%`, width: `${width}%` }}
              />
            )
          })}
          <span
            className={`day-progress-now phase-${forecast.phase}`}
            style={{ left: `${pct(forecast.arc.nowMin)}%` }}
          />
        </div>
        <div className="day-progress-ticks mono-num" aria-hidden="true">
          {BAR_TICKS.map((t) => (
            <span key={t.min}>{t.label}</span>
          ))}
        </div>
      </div>

      {/* 3. Forecast Strip OR Warm Empty Guidance */}
      {!hasAnySleep ? (
        <p className="home-empty-guide">
          Tap <strong>Up for the Day</strong> when baby wakes to build today’s nap and bedtime schedule.
        </p>
      ) : (
        <>
          <div className="forecast-strip compact">
            <div className="forecast-col">
              <span className="forecast-kicker">
                {forecast.bestNap.status === 'live'
                  ? 'Wake By'
                  : forecast.bestNap.status === 'done'
                    ? 'Today’s Nap'
                    : 'Next Nap'}
              </span>
              <span
                className={`forecast-time tnum ${
                  forecast.bestNap.status === 'live' || forecast.bestNap.status === 'upcoming'
                    ? 'is-nap'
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
                  forecast.bestBedtime.status === 'exact' || forecast.bestBedtime.status === 'asleep'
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
            <p className={`forecast-outlook tone-${forecast.dayProgress.tone} compact home-outlook`}>
              {forecast.dayProgress.tone === 'good' && (
                <CheckCircle2
                  size={14}
                  style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }}
                  aria-hidden="true"
                />
              )}
              {forecast.dayProgress.dayOutlook}
            </p>
          )}
        </>
      )}

      {/* 4. State-Machine Action Area: Offset Bar + Primary + Secondary + Overflow */}
      <div className="home-action-cluster">
        <div className="home-offset-row">
          <div className="seg-track cols-4 home-offset-seg" role="group" aria-label="Quick log time offset">
            {QUICK_OFFSETS.map((o) => {
              const isSelected = !customTimeOpen && offsetMin === o.mins
              return (
                <button
                  key={o.mins}
                  id={`hub-offset-${o.mins === 0 ? 'now' : Math.abs(o.mins)}`}
                  type="button"
                  className={`seg-btn mono-num ${isSelected ? 'active' : ''}`}
                  onClick={() => {
                    setCustomTimeOpen(false)
                    setOffsetMin(o.mins)
                  }}
                >
                  {o.label}
                </button>
              )
            })}
          </div>
          <button
            id="hub-custom-time-toggle"
            type="button"
            className={`home-offset-clock-btn mono-num ${customTimeOpen ? 'is-active' : ''}`}
            onClick={handleToggleCustomTime}
            aria-expanded={customTimeOpen}
            aria-label={`Log time ${previewTime}. Tap to pick custom time.`}
          >
            <Clock size={13} aria-hidden="true" />
            <span>{previewTime}</span>
          </button>
        </div>

        {customTimeOpen && (
          <div className="home-custom-time-row">
            <input
              id="hub-custom-time-input"
              type="time"
              lang="en-GB"
              className="home-custom-time-input mono-num"
              value={customTimeStr}
              onChange={(e) => setCustomTimeStr(e.target.value)}
              aria-label="Custom log time"
            />
            <button
              type="button"
              className="tonal-chip"
              style={{ minHeight: 36, padding: '0 12px' }}
              onClick={() => {
                setCustomTimeOpen(false)
                setOffsetMin(0)
              }}
            >
              Reset
            </button>
          </div>
        )}

        <div className="home-smart-actions" role="group" aria-label="Sleep quick actions">
          <button
            id={`hub-quick-${actions.primary.type}`}
            type="button"
            disabled={busyType !== null}
            className={`home-smart-primary ${actions.primary.isWalkingTone ? 'is-walking' : ''}`}
            onClick={() => void handleTap(actions.primary.type)}
          >
            <PrimaryIcon size={18} strokeWidth={2.1} aria-hidden="true" />
            <span>{actions.primary.label}</span>
          </button>

          <button
            id={`hub-quick-${actions.secondary.type}`}
            type="button"
            disabled={busyType !== null}
            className={`home-smart-secondary ${actions.secondary.isWalkingTone ? 'is-walking' : ''}`}
            onClick={() => void handleTap(actions.secondary.type)}
          >
            <SecondaryIcon size={16} strokeWidth={2} aria-hidden="true" />
            <span>{actions.secondary.label}</span>
          </button>

          <button
            id="hub-quick-more-btn"
            type="button"
            className="home-smart-more"
            onClick={onOpenMoreActions}
            aria-label="More sleep actions"
          >
            <MoreHorizontal size={19} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  )
}
