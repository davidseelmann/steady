import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ActivityEntry, IntradayMoodReport, MoodEntry } from '../../types/wellness'
import { formatFriendlyDate } from '../../domain/dateUtils'
import { DayMoodChart } from './DayMoodChart'

interface IntradayMoodPatternsProps {
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
  intraday: IntradayMoodReport
}

export function IntradayMoodPatterns({
  todayKey,
  activities,
  moods,
  intraday,
}: IntradayMoodPatternsProps) {
  const moodDateKeys = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of moods) {
      counts.set(m.dateKey, (counts.get(m.dateKey) || 0) + 1)
    }
    return Array.from(counts.keys()).sort((a, b) => b.localeCompare(a))
  }, [moods])

  const defaultDayKey = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of moods) {
      counts.set(m.dateKey, (counts.get(m.dateKey) || 0) + 1)
    }
    const multi = moodDateKeys.find((dk) => (counts.get(dk) || 0) >= 2)
    return multi ?? moodDateKeys[0] ?? null
  }, [moodDateKeys, moods])

  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null)
  const activeDayKey =
    selectedDayKey && moodDateKeys.includes(selectedDayKey) ? selectedDayKey : defaultDayKey

  const activeDayIndex = activeDayKey ? moodDateKeys.indexOf(activeDayKey) : -1
  const canGoOlder = activeDayIndex >= 0 && activeDayIndex < moodDateKeys.length - 1
  const canGoNewer = activeDayIndex > 0

  const activeDayMoods = useMemo(
    () => (activeDayKey ? moods.filter((m) => m.dateKey === activeDayKey) : []),
    [moods, activeDayKey],
  )
  const activeDayActs = useMemo(
    () => (activeDayKey ? activities.filter((a) => a.dateKey === activeDayKey) : []),
    [activities, activeDayKey],
  )

  const { contextBuckets, pairedShift, timeOfDayBuckets } = intraday

  return (
    <>
      {contextBuckets.length > 0 && (
        <section className="band" aria-label="Exercise and mood timing">
          <div className="section-header">
            <h2 className="section-kicker">Exercise & Mood Timing</h2>
          </div>

          {pairedShift && (
            <div className="shift-callout">
              <div className="shift-callout-head">
                <span className="shift-callout-title">Same-Day Pre → Post</span>
                <span
                  className={`delta-readout ${
                    pairedShift.moodLift >= 0.15
                      ? 'positive'
                      : pairedShift.moodLift <= -0.15
                        ? 'negative'
                        : 'neutral'
                  }`}
                >
                  {pairedShift.moodLift > 0 ? '+' : ''}
                  {pairedShift.moodLift.toFixed(1)} mood
                  {Math.abs(pairedShift.energyLift) >= 0.15
                    ? ` · ${pairedShift.energyLift > 0 ? '+' : ''}${pairedShift.energyLift.toFixed(1)} E`
                    : ''}
                </span>
              </div>
              <p className="shift-callout-sub">
                <strong className="mono-num">{pairedShift.beforeAvgMood.toFixed(1)}</strong> before →{' '}
                <strong className="mono-num">{pairedShift.afterAvgMood.toFixed(1)}</strong> after ·
                lifted on{' '}
                <strong className="mono-num">
                  {pairedShift.improvedMoodDays}/{pairedShift.pairedDays}
                </strong>{' '}
                {pairedShift.pairedDays === 1 ? 'day' : 'days'}
              </p>
            </div>
          )}

          <div className="corr-bars" style={{ gap: 10 }}>
            {contextBuckets.map((bucket) => {
              const fillClass =
                bucket.id === 'after_exercise'
                  ? 'with-factor'
                  : bucket.id === 'before_exercise'
                    ? 'before-factor'
                    : 'without-factor'
              return (
                <div key={bucket.id} className="intraday-bar-row">
                  <div className="intraday-bar-label">
                    <span className="intraday-bar-name">{bucket.label}</span>
                    <span className="intraday-bar-meta mono-num">
                      {bucket.count}× · E {bucket.avgEnergy.toFixed(1)}
                    </span>
                  </div>
                  <div className="corr-bar-track">
                    <div
                      className={`corr-bar-fill ${fillClass}`}
                      style={{ width: `${(bucket.avgMood / 5) * 100}%` }}
                    />
                  </div>
                  <span className="mono-num intraday-bar-val">{bucket.avgMood.toFixed(1)}</span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="band" aria-label="Mood along the day">
        <div className="section-header">
          <h2 className="section-kicker">Mood Along the Day</h2>
          <span className="section-meta mono-num">
            {intraday.multiCheckinDays} multi-log {intraday.multiCheckinDays === 1 ? 'day' : 'days'}
          </span>
        </div>

        <div className="metric-rail cols-3">
          {timeOfDayBuckets.map((b) => (
            <div key={b.bucket} className="metric-cell">
              <span className="metric-val">
                {b.avgMood !== null ? b.avgMood.toFixed(1) : '—'}
              </span>
              <span className="metric-lbl">{b.label}</span>
              <span className="metric-sub mono-num">
                {b.count > 0 ? `${b.count}× · E ${b.avgEnergy?.toFixed(1)}` : b.windowLabel}
              </span>
            </div>
          ))}
        </div>

        {activeDayKey && (
          <div className="intraday-day-browser">
            <div className="intraday-day-nav">
              <button
                type="button"
                className="icon-ghost-btn"
                disabled={!canGoOlder}
                onClick={() => canGoOlder && setSelectedDayKey(moodDateKeys[activeDayIndex + 1])}
                aria-label="Previous tracked day"
              >
                <ChevronLeft size={18} />
              </button>
              <div className="intraday-day-title">
                <strong>{formatFriendlyDate(activeDayKey, todayKey)}</strong>
                <span className="mono-num">
                  {activeDayMoods.length} check-in{activeDayMoods.length === 1 ? '' : 's'}
                  {activeDayActs.length > 0
                    ? ` · ${activeDayActs.length} session${activeDayActs.length === 1 ? '' : 's'}`
                    : ' · Rest day'}
                </span>
              </div>
              <button
                type="button"
                className="icon-ghost-btn"
                disabled={!canGoNewer}
                onClick={() => canGoNewer && setSelectedDayKey(moodDateKeys[activeDayIndex - 1])}
                aria-label="Next tracked day"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <DayMoodChart moods={activeDayMoods} activities={activeDayActs} />
          </div>
        )}
      </section>
    </>
  )
}
