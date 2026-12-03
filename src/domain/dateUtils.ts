export function toLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0)
}

export function addDays(dateKey: string, deltaDays: number): string {
  const dt = parseLocalDateKey(dateKey)
  dt.setDate(dt.getDate() + deltaDays)
  return toLocalDateKey(dt)
}

export function diffCalendarDays(earlierKey: string, laterKey: string): number {
  const a = parseLocalDateKey(earlierKey)
  const b = parseLocalDateKey(laterKey)
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24))
}

export function getRecentDateKeys(endDateKey: string, count: number): string[] {
  const keys: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    keys.push(addDays(endDateKey, -i))
  }
  return keys
}

export function formatFriendlyDate(dateKey: string, todayKey: string = toLocalDateKey()): string {
  if (dateKey === todayKey) return 'Today'
  if (dateKey === addDays(todayKey, -1)) return 'Yesterday'
  const dt = parseLocalDateKey(dateKey)
  return dt.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

export function formatTimeOfDay(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function truncateToMinute(timestamp: number): number {
  return Math.floor(timestamp / 60_000) * 60_000
}

export function formatTime24h(timestamp: number): string {
  const dt = new Date(timestamp)
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function formatDurationShort(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const mins = Math.floor(seconds / 60)
  const rem = seconds % 60
  if (rem === 0) return `${mins}m`
  return `${mins}m ${rem}s`
}

export function formatClockTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const rem = seconds % 60
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
}

export function getGreetingForHour(hour: number = new Date().getHours()): string {
  if (hour < 5) return 'Quiet night'
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function toTimeInputValue(timestamp: number): string {
  const dt = new Date(timestamp)
  const hh = String(dt.getHours()).padStart(2, '0')
  const mm = String(dt.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function combineDateKeyAndTime(dateKey: string, timeHHMM: string): number {
  const base = parseLocalDateKey(dateKey)
  const [hRaw, mRaw] = timeHHMM.split(':').map(Number)
  const hours = Number.isFinite(hRaw) ? Math.max(0, Math.min(23, hRaw)) : 12
  const minutes = Number.isFinite(mRaw) ? Math.max(0, Math.min(59, mRaw)) : 0
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    hours,
    minutes,
    0,
    0,
  ).getTime()
}

export function getTimeOfDayBucket(timestamp: number): 'morning' | 'afternoon' | 'evening' {
  const hour = new Date(timestamp).getHours()
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 17) return 'afternoon'
  return 'evening'
}
