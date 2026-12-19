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
    <div className="sets-inline-row" role="group" aria-label="Entry date">
      <span className="field-label" style={{ marginBottom: 0 }}>Date</span>
      <div className="seg-track cols-2 inline-compact" style={{ width: 204 }}>
        <button
          id="log-date-today-btn"
          type="button"
          className={`seg-btn ${selectedDateKey === todayKey ? 'active' : ''}`}
          onClick={() => onSelectDateKey(todayKey)}
        >
          Today
        </button>
        <button
          id="log-date-yesterday-btn"
          type="button"
          className={`seg-btn ${selectedDateKey === yesterdayKey ? 'active' : ''}`}
          onClick={() => onSelectDateKey(yesterdayKey)}
        >
          Yesterday
        </button>
      </div>
    </div>
  )
}
