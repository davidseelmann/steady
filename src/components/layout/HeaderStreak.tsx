import { Flame, Shield } from 'lucide-react'
import type { StreakSummary } from '../../types/wellness'
import { getGreetingForHour } from '../../domain/dateUtils'

interface HeaderStreakProps {
  title: string
  userName?: string
  showGreeting?: boolean
  showStreak?: boolean
  eyebrowOverride?: string
  streak?: StreakSummary
}

export function HeaderStreak({
  title,
  userName,
  showGreeting = false,
  showStreak = false,
  eyebrowOverride,
  streak,
}: HeaderStreakProps) {
  const todayFormatted = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })

  const eyebrow =
    eyebrowOverride ??
    (showGreeting
      ? `${todayFormatted} · ${getGreetingForHour()}${userName ? `, ${userName}` : ''}`
      : undefined)

  return (
    <header className="top-header">
      <div className="brand-greeting">
        {eyebrow && <span className="brand-eyebrow">{eyebrow}</span>}
        <h1 className="page-title">{title}</h1>
      </div>

      {showStreak && streak && (
        <div className="header-right">
          <div className="streak-inline" aria-label="Streak and shield status">
            <span
              id="streak-counter-pill"
              className={`streak-metric ${streak.currentStreak > 0 ? 'is-active' : ''}`}
              title={
                streak.activeToday
                  ? `${streak.currentStreak}-day streak — active today`
                  : `${streak.currentStreak}-day streak — log today to extend`
              }
            >
              <Flame size={15} strokeWidth={2.2} />
              <span className="mono-num">{streak.currentStreak}d</span>
            </span>

            <span
              id="freeze-shield-pill"
              className="streak-metric is-freeze"
              title={`${streak.freezesAvailable} Freeze Shield${streak.freezesAvailable === 1 ? '' : 's'} banked`}
            >
              <Shield size={14} strokeWidth={2.1} />
              <span className="mono-num">{streak.freezesAvailable}</span>
            </span>
          </div>
        </div>
      )}
    </header>
  )
}
