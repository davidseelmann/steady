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
  // Ordered list of dateKeys that have at least 1 mood check-in (newest first)
  const moodDateKeys = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of moods) {
      counts.set(m.dateKey, (counts.get(m.dateKey) || 0) + 1)
    }
    return Array.from(counts.keys()).sort((a, b) => b.localeCompare(a))
  }, [moods])

  // Prefer the most recent day with >=2 check-ins as initial day, else most recent mood day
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
      {/* Before vs. After vs. No Exercise */}
      <section className="surface-card" aria-label="Before, after, and no exercise mood comparison">
        <div className="section-header">
          <h2 className="section-title">Exercise & Mood Timing</h2>
          <span className="section-subtitle mono-num">
            {intraday.totalCheckins} check-in{intraday.totalCheckins === 1 ? '' : 's'}
          </span>
        </div>

        {contextBuckets.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state-text">
              Check in before and after workouts — or on rest days — to compare how exercise shifts your mood and energy.
            </p>
          </div>
        ) : (
          <div className="intraday-stack">
            {pairedShift && (
              <div className="paired-shift-banner">
                <div className="paired-shift-head">
                  <span className="paired-shift-title">Same-Day Pre → Post Exercise</span>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <span
                      className={`corr-delta-pill ${
                        pairedShift.moodLift >= 0.15
                          ? 'positive'
                          : pairedShift.moodLift <= -0.15
                            ? 'negative'
                            : 'neutral'
                      }`}
                    >
                      {pairedShift.moodLift > 0 ? '+' : ''}
                      {pairedShift.moodLift.toFixed(1)} mood
                    </span>
                    {Math.abs(pairedShift.energyLift) >= 0.15 && (
                      <span className="corr-delta-pill neutral">
                        {pairedShift.energyLift > 0 ? '+' : ''}
                        {pairedShift.energyLift.toFixed(1)} energy
                      </span>
                    )}
                  </div>
                </div>
                <p className="paired-shift-sub">
                  Mood moves from <strong className="mono-num">{pairedShift.beforeAvgMood.toFixed(1)}</strong> before exercise to{' '}
                  <strong className="mono-num">{pairedShift.afterAvgMood.toFixed(1)}</strong> after
                  {' · '}lifted on{' '}
                  <strong className="mono-num">
                    {pairedShift.improvedMoodDays}/{pairedShift.pairedDays}
                  </strong>{' '}
                  {pairedShift.pairedDays === 1 ? 'day' : 'days'}.
                </p>
              </div>
            )}

            <div className="corr-bars" style={{ gap: 8 }}>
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
          </div>
        )}
      </section>

      {/* Mood Along the Day (Time-of-Day Rhythm + Day Curve Browser) */}
      <section className="surface-card" aria-label="Mood along the day">
        <div className="section-header">
          <h2 className="section-title">Mood Along the Day</h2>
          <span className="section-subtitle mono-num">
            {intraday.multiCheckinDays} multi-check-in {intraday.multiCheckinDays === 1 ? 'day' : 'days'}
          </span>
        </div>

        <div className="tod-grid">
          {timeOfDayBuckets.map((b) => (
            <div key={b.bucket} className="mini-stat">
              <span className="mini-stat-val">
                {b.avgMood !== null ? b.avgMood.toFixed(1) : '—'}
              </span>
              <span className="mini-stat-lbl">{b.label}</span>
              <span className="tod-sub mono-num">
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
                <ChevronLeft size={16} />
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
                <ChevronRight size={16} />
              </button>
            </div>

            <DayMoodChart moods={activeDayMoods} activities={activeDayActs} />
          </div>
        )}
      </section>
    </>
  )
}
