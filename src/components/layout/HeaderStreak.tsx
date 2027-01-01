import type { ReactNode } from 'react'
import { ChevronLeft, Flame, Settings, Shield } from 'lucide-react'
import type { StreakSummary } from '../../types/wellness'

interface HeaderStreakProps {
  title: string
  userName?: string
  eyebrow?: string
  showGreeting?: boolean
  showStreak?: boolean
  streak?: StreakSummary
  centerSlot?: ReactNode
  rightSlot?: ReactNode
  onStreakClick?: () => void
  onOpenSettings?: () => void
  onBack?: () => void
  backLabel?: string
}

export function HeaderStreak({
  title,
  userName,
  eyebrow: eyebrowProp,
  showGreeting = false,
  showStreak = false,
  streak,
  centerSlot,
  rightSlot,
  onStreakClick,
  onOpenSettings,
  onBack,
  backLabel = 'Today',
}: HeaderStreakProps) {
  const todayFormatted = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })

  const eyebrow =
    eyebrowProp ??
    (showGreeting ? `${todayFormatted}${userName ? ` · ${userName}` : ''}` : undefined)

  const streakContent = streak ? (
    <>
      <span
        id="streak-counter-pill"
        className={`streak-metric ${streak.currentStreak > 0 ? 'is-active' : ''}`}
      >
        <Flame size={13} strokeWidth={2.2} />
        <span className="tnum">{streak.currentStreak}d</span>
      </span>

      <span id="freeze-shield-pill" className="streak-metric is-freeze">
        <Shield size={12} strokeWidth={2.1} />
        <span className="tnum">{streak.freezesAvailable}</span>
      </span>
    </>
  ) : null

  return (
    <header className="top-header">
      <div className="header-left-cluster">
        {onBack ? (
          <button
            id="header-back-btn"
            type="button"
            className="header-back-btn"
            onClick={onBack}
            aria-label={`Back to ${backLabel}`}
          >
            <ChevronLeft size={20} strokeWidth={2.2} />
            <span>{backLabel}</span>
          </button>
        ) : (
          <div className="brand-greeting">
            {eyebrow && <span className="brand-eyebrow">{eyebrow}</span>}
            <h1 className={`page-title ${centerSlot ? 'is-compact' : ''}`}>{title}</h1>
          </div>
        )}
      </div>

      {onBack && <h1 className="header-center-title">{title}</h1>}
      {!onBack && centerSlot && <div className="header-center-slot">{centerSlot}</div>}

      <div className="header-right">
        {rightSlot}

        {showStreak &&
          streak &&
          (onStreakClick ? (
            <button
              type="button"
              className="streak-inline-btn"
              onClick={onStreakClick}
              aria-label={`${streak.currentStreak}-day streak, ${streak.freezesAvailable} freeze shields`}
            >
              {streakContent}
            </button>
          ) : (
            <div
              className="streak-inline"
              aria-label={`${streak.currentStreak}-day streak, ${streak.freezesAvailable} freeze shields`}
            >
              {streakContent}
            </div>
          ))}

        {onOpenSettings && (
          <button
            id="nav-tab-settings"
            type="button"
            className="icon-circle-btn"
            onClick={onOpenSettings}
            aria-label="Open settings"
          >
            <Settings size={18} strokeWidth={1.85} />
          </button>
        )}
      </div>
    </header>
  )
}
