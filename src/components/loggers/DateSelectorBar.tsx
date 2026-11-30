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
    <div className="date-toggle-strip" role="group" aria-label="Entry date">
      <span className="date-toggle-label">Logging for</span>
      <div className="date-toggle-pills">
        <button
          id="log-date-today-btn"
          type="button"
          className={`date-pill ${selectedDateKey === todayKey ? 'selected' : ''}`}
          onClick={() => onSelectDateKey(todayKey)}
        >
          Today
        </button>
        <button
          id="log-date-yesterday-btn"
          type="button"
          className={`date-pill ${selectedDateKey === yesterdayKey ? 'selected' : ''}`}
          onClick={() => onSelectDateKey(yesterdayKey)}
        >
          Yesterday
        </button>
      </div>
    </div>
  )
}
