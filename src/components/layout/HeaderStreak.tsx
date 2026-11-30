import { Flame, Shield } from 'lucide-react'
import type { StreakSummary } from '../../types/wellness'
import { getGreetingForHour } from '../../domain/dateUtils'

interface HeaderStreakProps {
  title: string
  userName?: string
  showGreeting?: boolean
  streak: StreakSummary
}

export function HeaderStreak({ title, userName, showGreeting, streak }: HeaderStreakProps) {
  const eyebrow = showGreeting
    ? `${getGreetingForHour()}${userName ? `, ${userName}` : ''}`
    : 'Steady Wellness'

  return (
    <header className="top-header">
      <div className="brand-greeting">
        <span className="brand-eyebrow">{eyebrow}</span>
        <h1 className="page-title">{title}</h1>
      </div>

      <div className="streak-cluster" aria-label="Streak and shield status">
        <div
          id="streak-counter-pill"
          className={`stat-pill ${streak.currentStreak > 0 ? 'is-active-streak' : ''}`}
          title={
            streak.activeToday
              ? `${streak.currentStreak}-day streak — active today!`
              : `${streak.currentStreak}-day streak — log today to extend`
          }
        >
          <Flame size={15} strokeWidth={2.3} />
          <span className="mono-num">{streak.currentStreak}d</span>
        </div>

        <div
          id="freeze-shield-pill"
          className="stat-pill is-freeze"
          title={`${streak.freezesAvailable} Streak Freeze${streak.freezesAvailable === 1 ? '' : 's'} banked (earn 1 every 7 active days)`}
        >
          <Shield size={14} strokeWidth={2.2} />
          <span className="mono-num">{streak.freezesAvailable}</span>
        </div>
      </div>
    </header>
  )
}
