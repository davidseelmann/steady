import type { ReactNode } from 'react'
import { ArrowLeft, Flame, Settings, Shield } from 'lucide-react'
import type { StreakSummary } from '../../types/wellness'

interface HeaderStreakProps {
  title: string
  userName?: string
  showGreeting?: boolean
  showStreak?: boolean
  eyebrowOverride?: string
  streak?: StreakSummary
  onStreakClick?: () => void
  headerAction?: ReactNode
  onOpenSettings?: () => void
  onBack?: () => void
}

export function HeaderStreak({
  title,
  userName,
  showGreeting = false,
  showStreak = false,
  eyebrowOverride,
  streak,
  onStreakClick,
  headerAction,
  onOpenSettings,
  onBack,
}: HeaderStreakProps) {
  const todayFormatted = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })

  const eyebrow =
    eyebrowOverride ??
    (showGreeting
      ? `${todayFormatted}${userName ? ` · ${userName}` : ''}`
      : undefined)

  const streakContent = streak ? (
    <>
      <span
        id="streak-counter-pill"
        className={`streak-metric ${streak.currentStreak > 0 ? 'is-active' : ''}`}
      >
        <Flame size={15} strokeWidth={2.2} />
        <span className="mono-num">{streak.currentStreak}d</span>
      </span>

      <span id="freeze-shield-pill" className="streak-metric is-freeze">
        <Shield size={14} strokeWidth={2.1} />
        <span className="mono-num">{streak.freezesAvailable}</span>
      </span>
    </>
  ) : null

  return (
    <header className="top-header">
      <div className="header-left-cluster">
        {onBack && (
          <button
            id="header-back-btn"
            type="button"
            className="icon-ghost-btn"
            onClick={onBack}
            aria-label="Back"
          >
            <ArrowLeft size={20} />
          </button>
        )}
        <div className="brand-greeting">
          {eyebrow && <span className="brand-eyebrow">{eyebrow}</span>}
          <h1 className="page-title">{title}</h1>
        </div>
      </div>

      <div className="header-right">
        {showStreak &&
          streak &&
          (onStreakClick ? (
            <button
              type="button"
              className="streak-inline-btn"
              onClick={onStreakClick}
              aria-label={`${streak.currentStreak}-day streak, ${streak.freezesAvailable} freeze shields`}
              title={
                streak.activeToday
                  ? `${streak.currentStreak}-day streak — active today`
                  : `${streak.currentStreak}-day streak — log today to extend`
              }
            >
              {streakContent}
            </button>
          ) : (
            <div
              className="streak-inline"
              aria-label={`${streak.currentStreak}-day streak, ${streak.freezesAvailable} freeze shields`}
              title={
                streak.activeToday
                  ? `${streak.currentStreak}-day streak — active today`
                  : `${streak.currentStreak}-day streak — log today to extend`
              }
            >
              {streakContent}
            </div>
          ))}

        {headerAction}

        {onOpenSettings && (
          <button
            id="nav-tab-settings"
            type="button"
            className="icon-ghost-btn"
            onClick={onOpenSettings}
            aria-label="Open settings"
          >
            <Settings size={20} strokeWidth={1.9} />
          </button>
        )}
      </div>
    </header>
  )
}
