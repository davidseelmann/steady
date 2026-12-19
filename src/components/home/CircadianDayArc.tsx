import { Moon, Sunrise, BedDouble, Footprints, CloudSun, Sun } from 'lucide-react'
import type { SleepEventType } from '../../types/wellness'
import type { DailySleepForecast } from '../../domain/dailyForecast'
import type { LiveSleepState } from '../../domain/sleepAnalytics'

interface CircadianDayArcProps {
  forecast: DailySleepForecast
  liveState: LiveSleepState
  onQuickLog: (type: SleepEventType) => Promise<void>
  onOpenSleep: () => void
}

const ARC_WIDTH = 340
const ARC_CX = ARC_WIDTH / 2
const ARC_CY = 160
const ARC_R = 122
const HORIZON_MIN = 18 * 60 // 06:00 -> 24:00
const START_ANGLE_DEG = 192 // slightly below left horizon
const END_ANGLE_DEG = -12 // slightly below right horizon

function minToPoint(minFromSix: number, radius = ARC_R): { x: number; y: number } {
  const frac = Math.max(0, Math.min(1, minFromSix / HORIZON_MIN))
  const angleDeg = START_ANGLE_DEG + frac * (END_ANGLE_DEG - START_ANGLE_DEG)
  const rad = (angleDeg * Math.PI) / 180
  return {
    x: ARC_CX + radius * Math.cos(rad),
    y: ARC_CY - radius * Math.sin(rad),
  }
}

function describeArc(startMin: number, endMin: number, radius = ARC_R): string {
  const s = Math.max(0, Math.min(HORIZON_MIN, startMin))
  const e = Math.max(s + 2, Math.min(HORIZON_MIN, endMin))
  const p1 = minToPoint(s, radius)
  const p2 = minToPoint(e, radius)
  const spanDeg = ((e - s) / HORIZON_MIN) * Math.abs(END_ANGLE_DEG - START_ANGLE_DEG)
  const largeArc = spanDeg > 180 ? 1 : 0
  return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
}

function quickActionIcon(type: SleepEventType) {
  switch (type) {
    case 'nap_start':
      return CloudSun
    case 'nap_end':
      return Sunrise
    case 'carried':
    case 'carried_end':
      return Footprints
    case 'fell_asleep':
      return Moon
    case 'morning_wake':
      return Sun
    case 'went_to_room':
    case 'woke_up':
    default:
      return BedDouble
  }
}

const HOUR_TICKS: { min: number; label: string }[] = [
  { min: 0, label: '06' },
  { min: 180, label: '09' },
  { min: 360, label: '12' },
  { min: 540, label: '15' },
  { min: 720, label: '18' },
  { min: 900, label: '21' },
  { min: 1080, label: '24' },
]

export function CircadianDayArc({
  forecast,
  liveState,
  onQuickLog,
  onOpenSleep,
}: CircadianDayArcProps) {
  const hasAnySleep = forecast.phase !== 'empty'
  const nowPt = minToPoint(forecast.arc.nowMin, ARC_R)
  const ActionIcon = quickActionIcon(liveState.suggestedPrimary)

  return (
    <section className="arc-hero" aria-label="Today's sleep rhythm and best windows">
      <div className="arc-stage" onClick={onOpenSleep} role="button" tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpenSleep()
          }
        }}
        aria-label="Open baby sleep tracker"
      >
        <svg
          className="circadian-svg"
          viewBox={`0 0 ${ARC_WIDTH} 212`}
          role="img"
          aria-label="Circadian day arc from 06:00 to 24:00 showing sleep, nap target, and bedtime target"
        >
          <defs>
            <linearGradient id="arcBaseGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="var(--ink-primary)" stopOpacity="0.14" />
              <stop offset="50%" stopColor="var(--ink-primary)" stopOpacity="0.2" />
              <stop offset="100%" stopColor="var(--ink-primary)" stopOpacity="0.12" />
            </linearGradient>
            <filter id="arcBeadGlow" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="3.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Outer delicate tick marks */}
          {HOUR_TICKS.map((tick) => {
            const inner = minToPoint(tick.min, ARC_R + 10)
            const outer = minToPoint(tick.min, ARC_R + 14)
            const lbl = minToPoint(tick.min, ARC_R + 24)
            return (
              <g key={tick.min}>
                <line
                  x1={inner.x}
                  y1={inner.y}
                  x2={outer.x}
                  y2={outer.y}
                  stroke="var(--ink-muted)"
                  strokeOpacity="0.45"
                  strokeWidth="1"
                  strokeLinecap="round"
                />
                <text
                  x={lbl.x}
                  y={lbl.y + 3}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontFamily="var(--font-mono)"
                  fill="var(--ink-muted)"
                  opacity="0.72"
                >
                  {tick.label}
                </text>
              </g>
            )
          })}

          {/* Baseline horizon track */}
          <path
            d={describeArc(0, HORIZON_MIN)}
            fill="none"
            stroke="url(#arcBaseGrad)"
            strokeWidth="7"
            strokeLinecap="round"
          />

          {/* Subtle elapsed progress arc */}
          {hasAnySleep && forecast.arc.nowMin > 12 && (
            <path
              d={describeArc(0, forecast.arc.nowMin)}
              fill="none"
              stroke="var(--ink-primary)"
              strokeOpacity="0.16"
              strokeWidth="7"
              strokeLinecap="round"
            />
          )}

          {/* Sleep / nap / target window spans */}
          {forecast.arc.spans.map((span) => {
            if (span.kind === 'sleep' || span.kind === 'nap') {
              return (
                <path
                  key={span.id}
                  d={describeArc(span.startMin, span.endMin)}
                  fill="none"
                  stroke={span.kind === 'nap' ? '#8CC0FF' : 'var(--sleep-solid)'}
                  strokeWidth="9"
                  strokeLinecap="round"
                  opacity={span.isLive ? 1 : 0.9}
                />
              )
            }
            if (span.kind === 'nap_target') {
              return (
                <path
                  key={span.id}
                  d={describeArc(span.startMin, span.endMin)}
                  fill="none"
                  stroke="var(--reflect-solid)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray="2 10"
                  opacity="0.92"
                />
              )
            }
            return (
              <path
                key={span.id}
                d={describeArc(span.startMin, span.endMin)}
                fill="none"
                stroke="var(--reflect-solid)"
                strokeWidth="9"
                strokeLinecap="round"
                opacity="0.92"
              />
            )
          })}

          {/* Current time luminous bead */}
          <g filter="url(#arcBeadGlow)">
            <circle
              cx={nowPt.x}
              cy={nowPt.y}
              r="5.5"
              fill={
                forecast.phase === 'napping' || forecast.phase === 'sleeping'
                  ? 'var(--sleep-solid)'
                  : forecast.phase === 'walking'
                    ? 'var(--move-solid)'
                    : 'var(--ink-primary)'
              }
            />
          </g>
          <circle
            cx={nowPt.x}
            cy={nowPt.y}
            r="2.4"
            fill="var(--bg-canvas)"
          />
        </svg>

        {/* Centered status readout nestled inside the arc */}
        <div className="arc-center-readout">
          <div className="arc-phase-row">
            <span className={`phase-dot phase-${forecast.phase}`} aria-hidden="true" />
            <span className="arc-phase-label">{forecast.statusHeadline}</span>
          </div>
          {forecast.elapsedLabel && (
            <div className={`arc-elapsed-value ${hasAnySleep ? 'tnum' : 'is-hint'}`}>
              {forecast.elapsedLabel}
            </div>
          )}
        </div>
      </div>

      {/* Dual Forecast Strip: Best Nap & Best Bedtime */}
      <div className="forecast-strip">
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
        <p className={`forecast-outlook tone-${forecast.dayProgress.tone}`}>
          {forecast.dayProgress.dayOutlook}
        </p>
      )}

      {/* One-tap quick action right on the landing hero */}
      <div className="arc-action-row">
        <button
          id="hub-quick-sleep-btn"
          type="button"
          className={`hero-action-pill ${
            liveState.suggestedPrimary === 'carried_end' ||
            liveState.suggestedPrimary === 'carried'
              ? 'is-walking'
              : ''
          }`}
          onClick={() => onQuickLog(liveState.suggestedPrimary)}
        >
          <ActionIcon size={15} strokeWidth={2.1} />
          <span>{liveState.suggestedPrimaryLabel}</span>
          <span className="hero-action-now">Now</span>
        </button>
      </div>
    </section>
  )
}
