import { useState } from 'react'
import {
  BedDouble,
  ChevronRight,
  CloudSun,
  DoorClosed,
  Footprints,
  Moon,
  SlidersHorizontal,
  Sun,
  Sunrise,
} from 'lucide-react'
import type { SleepEventType, SleepNightLog } from '../../types/wellness'
import type { NightScorePoint } from '../../domain/analytics'
import type { DailySleepForecast } from '../../domain/dailyForecast'
import {
  getHomeQuickHighlightTypes,
  truncateToMinute,
  type LiveSleepState,
} from '../../domain/sleepAnalytics'
import { formatTime24h } from '../../domain/dateUtils'
import { getDayStateCompletion, summarizeDayState } from '../sleep/DayStateSheet'

interface CircadianDayArcProps {
  forecast: DailySleepForecast
  liveState: LiveSleepState
  todayDayState: SleepNightLog | null
  latestNightScore: NightScorePoint | null
  nowMs?: number
  onQuickLog: (type: SleepEventType, offsetMinutes: number) => Promise<void>
  onOpenSleep: () => void
  onOpenDayState: () => void
  onOpenInsights: () => void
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

export function CircadianDayArc({
  forecast,
  liveState,
  todayDayState,
  latestNightScore,
  nowMs = Date.now(),
  onQuickLog,
  onOpenSleep,
  onOpenDayState,
  onOpenInsights,
}: CircadianDayArcProps) {
  const [offsetMin, setOffsetMin] = useState(0)
  const [busyType, setBusyType] = useState<SleepEventType | null>(null)

  const highlights = new Set<SleepEventType>(getHomeQuickHighlightTypes(liveState, nowMs))
  const isNapping = liveState.phase === 'napping'
  const isAwakeNight = liveState.phase === 'awake_night'
  const isWalkingAfterWaking =
    liveState.phase === 'walking' && liveState.suggestedSecondaryLabel === 'Back Asleep'

  const previewTime = formatTime24h(truncateToMinute(nowMs + offsetMin * 60_000))
  const completion = getDayStateCompletion(todayDayState)
  const contextSummary =
    completion.filled === 0
      ? 'Log health, dinner, bath & mood'
      : completion.missingLabels.length > 0 && completion.filled < completion.total
        ? `${summarizeDayState(todayDayState)} · +${completion.missingLabels.slice(0, 2).join(', ')}`
        : summarizeDayState(todayDayState)

  const handleTap = async (type: SleepEventType) => {
    if (busyType) return
    setBusyType(type)
    try {
      await onQuickLog(type, offsetMin)
      setOffsetMin(0)
    } finally {
      setBusyType(null)
    }
  }

  const buttons: {
    id: string
    type: SleepEventType
    label: string
    icon: typeof Sun
    isWalk?: boolean
  }[] = [
    { id: 'morning_wake', type: 'morning_wake', label: 'Up for Day', icon: Sun },
    {
      id: 'nap',
      type: isNapping ? 'nap_end' : 'nap_start',
      label: isNapping ? 'End Nap' : 'Start Nap',
      icon: isNapping ? Sunrise : CloudSun,
    },
    { id: 'went_to_room', type: 'went_to_room', label: 'In Room', icon: DoorClosed },
    { id: 'carried', type: 'carried', label: 'Walking', icon: Footprints, isWalk: true },
    {
      id: 'fell_asleep',
      type: 'fell_asleep',
      label: isAwakeNight || isWalkingAfterWaking ? 'Back Asleep' : 'Asleep',
      icon: Moon,
    },
    { id: 'woke_up', type: 'woke_up', label: 'Woke Up', icon: BedDouble },
  ]

  const hasAnySleep = forecast.phase !== 'empty'

  return (
    <section className="home-sleep-card" aria-label="Live sleep status and quick logger">
      {/* 1. Compact Status Header + Last Night Score */}
      <div className="home-sleep-head">
        <button
          type="button"
          className="home-sleep-status-btn"
          onClick={onOpenSleep}
          aria-label="Open full sleep log and timeline"
        >
          <span className={`phase-dot phase-${forecast.phase}`} aria-hidden="true" />
          <span className="home-sleep-status-copy">
            <span className="home-sleep-phase">{forecast.statusHeadline}</span>
            {forecast.elapsedLabel && (
              <span className={`home-sleep-elapsed ${hasAnySleep ? 'tnum' : 'is-hint'}`}>
                {forecast.elapsedLabel}
              </span>
            )}
          </span>
        </button>

        {latestNightScore && (
          <button
            id="hub-last-night-score-btn"
            type="button"
            className={`score-mini-btn tier-${latestNightScore.tier}`}
            onClick={onOpenInsights}
            aria-label={`Last night score ${latestNightScore.score} out of 100. Open sleep insights.`}
          >
            <span className="score-mini-label">Last night</span>
            <span className="mono-num">{latestNightScore.score}</span>
            <ChevronRight size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 2. Slim Horizontal Circadian Day Progress Bar (06:00 -> 24:00) */}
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
        aria-label="Today's sleep bar from 06:00 to 24:00"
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

      {/* 3. Compact Forecast Strip */}
      <div className="forecast-strip compact">
        <div className="forecast-col">
          <span className="forecast-kicker">
            {forecast.bestNap.status === 'live'
              ? 'Wake From Nap'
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
        <p className={`forecast-outlook tone-${forecast.dayProgress.tone} compact home-outlook`}>
          {forecast.dayProgress.dayOutlook}
        </p>
      )}

      {/* 4. Quick Time Offset Strip */}
      <div className="home-offset-row">
        <div className="seg-track cols-4 home-offset-seg" role="group" aria-label="Quick log time offset">
          {QUICK_OFFSETS.map((o) => (
            <button
              key={o.mins}
              id={`hub-offset-${o.mins === 0 ? 'now' : Math.abs(o.mins)}`}
              type="button"
              className={`seg-btn mono-num ${offsetMin === o.mins ? 'active-accent' : ''}`}
              onClick={() => setOffsetMin(o.mins)}
            >
              {o.label}
            </button>
          ))}
        </div>
        <span className="home-offset-clock mono-num" aria-live="polite">
          {previewTime}
        </span>
      </div>

      {/* 5. Simple 6-Button Sleep Grid (3x2, stable spatial positions) */}
      <div className="home-sleep-grid" role="group" aria-label="One-tap sleep log buttons">
        {buttons.map((btn) => {
          const Icon = btn.icon
          const isSuggested = highlights.has(btn.type)
          const isActiveWalk =
            btn.type === 'carried' && liveState.phase === 'walking'
          return (
            <button
              key={btn.id}
              id={`hub-quick-${btn.type}`}
              type="button"
              disabled={busyType !== null}
              className={[
                'home-sleep-btn',
                isSuggested ? 'is-suggested' : '',
                btn.isWalk && (isSuggested || isActiveWalk) ? 'is-walking' : '',
                isActiveWalk ? 'is-active-phase' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => void handleTap(btn.type)}
            >
              <Icon size={18} strokeWidth={2.05} aria-hidden="true" />
              <span className="home-sleep-btn-lbl">{btn.label}</span>
            </button>
          )
        })}
      </div>

      {/* 6. Compact Today's Context Strip */}
      <button
        id="hub-day-state-btn"
        type="button"
        className="home-context-strip"
        onClick={onOpenDayState}
      >
        <span className="home-context-icon" aria-hidden="true">
          <SlidersHorizontal size={14} strokeWidth={2.1} />
        </span>
        <span className="home-context-copy">
          <span className="home-context-title">
            Today’s Context
            <span className="home-context-count mono-num">
              {completion.filled}/{completion.total}
            </span>
          </span>
          <span className="home-context-sub">{contextSummary}</span>
        </span>
        <ChevronRight size={15} className="home-context-chev" aria-hidden="true" />
      </button>
    </section>
  )
}
