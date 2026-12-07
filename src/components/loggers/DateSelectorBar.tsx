import { addDays } from '../../domain/dateUtils'

interface DateSelectorBarProps {
  todayKey: string
  selectedDateKey: string
  onSelectDateKey: (dateKey: string) => void
}

export function DateSelectorBar({
  todayKey,
  selectedDateKey,
  onSelectDateKey,
}: DateSelectorBarProps) {
  const yesterdayKey = addDays(todayKey, -1)

  return (
    <div className="inline-date-row" role="group" aria-label="Entry date">
      <span className="inline-date-label">Date</span>
      <div className="seg-track cols-2 inline-compact" style={{ width: 204 }}>
        <button
          id="log-date-today-btn"
          type="button"
          className={`seg-btn ${selectedDateKey === todayKey ? 'active-accent' : ''}`}
          onClick={() => onSelectDateKey(todayKey)}
        >
          Today
        </button>
        <button
          id="log-date-yesterday-btn"
          type="button"
          className={`seg-btn ${selectedDateKey === yesterdayKey ? 'active-accent' : ''}`}
          onClick={() => onSelectDateKey(yesterdayKey)}
        >
          Yesterday
        </button>
      </div>
    </div>
  )
}
