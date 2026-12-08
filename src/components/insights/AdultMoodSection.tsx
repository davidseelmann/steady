import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ActivityEntry, MoodEntry } from '../../types/wellness'
import type { RigorousAnalyticsReport } from '../../domain/analytics'
import { formatFriendlyDate } from '../../domain/dateUtils'
import { DayMoodChart } from './DayMoodChart'
import { InsightCardView } from './InsightCard'
import { MoodTrendChart } from './MoodTrendChart'

interface AdultMoodSectionProps {
  report: RigorousAnalyticsReport
  todayKey: string
  activities: ActivityEntry[]
  moods: MoodEntry[]
}

export function AdultMoodSection({
  report,
  todayKey,
  activities,
  moods,
}: AdultMoodSectionProps) {
  const { adultMood } = report
  const { baselines, tagFixedEffects } = adultMood
  const [chartTab, setChartTab] = useState<'trend' | 'intraday'>('trend')

  const moodDateKeys = useMemo(() => {
    const set = new Set<string>()
    for (const m of moods) set.add(m.dateKey)
    return Array.from(set).sort((a, b) => b.localeCompare(a))
  }, [moods])

  const defaultDayKey = useMemo(() => {
    const counts = new Map<string, number>()
    for (const m of moods) counts.set(m.dateKey, (counts.get(m.dateKey) ?? 0) + 1)
    return moodDateKeys.find((dk) => (counts.get(dk) ?? 0) >= 2) ?? moodDateKeys[0] ?? null
  }, [moodDateKeys, moods])

  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null)
  const activeDayKey =
    selectedDayKey && moodDateKeys.includes(selectedDayKey) ? selectedDayKey : defaultDayKey
  const activeIdx = activeDayKey ? moodDateKeys.indexOf(activeDayKey) : -1

  const activeDayMoods = useMemo(
    () => (activeDayKey ? moods.filter((m) => m.dateKey === activeDayKey) : []),
    [moods, activeDayKey],
  )
  const activeDayActs = useMemo(
    () => (activeDayKey ? activities.filter((a) => a.dateKey === activeDayKey) : []),
    [activities, activeDayKey],
  )

  const visibleTod = baselines.timeOfDay.filter(
    (t) => t.bucket !== 'late_night' || t.checkinCount > 0,
  )

  const maxTagBeta = useMemo(() => {
    let maxVal = 1.0
    for (const t of tagFixedEffects) {
      maxVal = Math.max(
        maxVal,
        Math.abs(t.moodFeBeta ?? t.dayLevelMoodDelta ?? 0),
        Math.abs(t.energyFeBeta ?? t.dayLevelEnergyDelta ?? 0),
      )
    }
    return maxVal
  }, [tagFixedEffects])

  if (baselines.trackedDays === 0) {
    return (
      <section className="band" aria-label="Your mood, energy and habits">
        <div className="section-header">
          <h2 className="section-kicker">Your Mood, Energy &amp; Habits</h2>
          <span className="section-meta tnum">0 days</span>
        </div>
        <p className="empty-state-text">
          Log mood and energy check-ins on Today to track within-day tag lifts, mood vs. energy dissociation, and workout effects.
        </p>
      </section>
    )
  }

  return (
    <section className="band" aria-label="Your mood, energy and habits">
      <div className="section-header">
        <h2 className="section-kicker">Your Mood, Energy &amp; Habits</h2>
        <span className="section-meta tnum">
          {baselines.trackedDays}d · {baselines.totalCheckins} logs
        </span>
      </div>

      <div className="metric-rail cols-4">
        <div className="metric-cell">
          <span className="metric-val">
            {baselines.dayWeightedMoodMean !== null
              ? baselines.dayWeightedMoodMean.toFixed(2)
              : '—'}
          </span>
          <span className="metric-lbl">Day mood</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">
            {baselines.dayWeightedEnergyMean !== null
              ? baselines.dayWeightedEnergyMean.toFixed(2)
              : '—'}
          </span>
          <span className="metric-lbl">Day energy</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">
            {baselines.morningToEveningEnergyDelta !== null
              ? `${baselines.morningToEveningEnergyDelta >= 0 ? '+' : ''}${baselines.morningToEveningEnergyDelta.toFixed(2)}`
              : '—'}
          </span>
          <span className="metric-lbl">AM &rarr; PM E</span>
        </div>
        <div className="metric-cell">
          <span className="metric-val">{baselines.multiCheckinDays}</span>
          <span className="metric-lbl">Multi-log days</span>
        </div>
      </div>

      {baselines.maxCheckinsPerDay > baselines.minCheckinsPerDay && (
        <p className="normalization-note tnum">
          Uneven sampling normalized ({baselines.minCheckinsPerDay}–{baselines.maxCheckinsPerDay}{' '}
          logs/day weighted 1/day; raw check-in mean:{' '}
          {baselines.rawCheckinMoodMean?.toFixed(2) ?? '—'} mood /{' '}
          {baselines.rawCheckinEnergyMean?.toFixed(2) ?? '—'} energy).
        </p>
      )}

      {tagFixedEffects.length > 0 && (
        <div className="subpanel-block">
          <div className="section-header">
            <h3 className="section-kicker">Within-Day Tag Effects (Mood vs. Energy)</h3>
            <span className="section-meta">Demeaned FE</span>
          </div>

          <div className="dual-tag-matrix">
            {tagFixedEffects.map((t) => {
              const mVal = t.moodFeBeta ?? t.dayLevelMoodDelta ?? 0
              const eVal = t.energyFeBeta ?? t.dayLevelEnergyDelta ?? 0
              const mPct = Math.min(100, (Math.abs(mVal) / maxTagBeta) * 100)
              const ePct = Math.min(100, (Math.abs(eVal) / maxTagBeta) * 100)
              const isDissoc =
                t.dissociationDelta !== null && Math.abs(t.dissociationDelta) >= 0.45
              const scopeText =
                t.contrastDays > 0
                  ? `${t.contrastDays}d FE · ${t.taggedCheckins} logs`
                  : `${t.dayLevelWithCount}d vs ${t.dayLevelWithoutCount}d`

              return (
                <div key={t.tagId} className="dual-tag-row">
                  <div className="dual-tag-head">
                    <span className="dual-tag-name">
                      {t.tagLabel}
                      {isDissoc && <span className="split-pill">Mood–Energy split</span>}
                    </span>
                    <span className="dual-tag-scope mono-num">{scopeText}</span>
                  </div>

                  <div className="dual-bar-line">
                    <span className="dual-bar-lbl">Mood</span>
                    <div className="factor-bar-track">
                      <div className="factor-bar-center" />
                      <div
                        className={`factor-bar-fill ${mVal >= 0 ? 'mood-pos' : 'neg'}`}
                        style={
                          mVal >= 0
                            ? { left: '50%', width: `${mPct / 2}%` }
                            : { right: '50%', width: `${mPct / 2}%` }
                        }
                      />
                    </div>
                    <span
                      className={`dual-bar-num mono-num ${mVal >= 0.2 ? 'positive' : mVal <= -0.2 ? 'negative' : 'neutral'}`}
                    >
                      {mVal >= 0 ? '+' : ''}
                      {mVal.toFixed(2)}
                    </span>
                  </div>

                  <div className="dual-bar-line">
                    <span className="dual-bar-lbl">Energy</span>
                    <div className="factor-bar-track">
                      <div className="factor-bar-center" />
                      <div
                        className={`factor-bar-fill ${eVal >= 0 ? 'pos' : 'neg'}`}
                        style={
                          eVal >= 0
                            ? { left: '50%', width: `${ePct / 2}%` }
                            : { right: '50%', width: `${ePct / 2}%` }
                        }
                      />
                    </div>
                    <span
                      className={`dual-bar-num mono-num ${eVal >= 0.2 ? 'positive' : eVal <= -0.2 ? 'negative' : 'neutral'}`}
                    >
                      {eVal >= 0 ? '+' : ''}
                      {eVal.toFixed(2)}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="subpanel-block">
        <div className="section-header">
          <h3 className="section-kicker">Trajectory &amp; Time of Day</h3>
          <span className="section-meta tnum">Day-weighted</span>
        </div>

        <div
          className="seg-track cols-2"
          role="tablist"
          aria-label="Mood chart mode"
          style={{ marginBottom: 12 }}
        >
          <button
            id="adult-chart-trend-btn"
            type="button"
            role="tab"
            aria-selected={chartTab === 'trend'}
            className={`seg-btn ${chartTab === 'trend' ? 'active' : ''}`}
            onClick={() => setChartTab('trend')}
          >
            14-Day Trend
          </button>
          <button
            id="adult-chart-intraday-btn"
            type="button"
            role="tab"
            aria-selected={chartTab === 'intraday'}
            className={`seg-btn ${chartTab === 'intraday' ? 'active' : ''}`}
            onClick={() => setChartTab('intraday')}
          >
            Time of Day &amp; Log
          </button>
        </div>

        {chartTab === 'trend' ? (
          <MoodTrendChart
            activities={activities}
            moods={moods}
            todayKey={todayKey}
            embedded
          />
        ) : (
          <>
            <div
              className={`metric-rail ${visibleTod.length === 4 ? 'cols-4' : 'cols-3'}`}
            >
              {visibleTod.map((b) => (
                <div key={b.bucket} className="metric-cell">
                  <span className="metric-val">
                    {b.moodMean !== null ? b.moodMean.toFixed(1) : '—'}
                  </span>
                  <span className="metric-lbl">{b.label}</span>
                  <span className="metric-sub mono-num">
                    {b.dayCount > 0
                      ? `${b.dayCount}d · E ${b.energyMean?.toFixed(1)}`
                      : b.windowLabel}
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
                    disabled={!(activeIdx >= 0 && activeIdx < moodDateKeys.length - 1)}
                    onClick={() => setSelectedDayKey(moodDateKeys[activeIdx + 1])}
                    aria-label="Previous tracked day"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <div className="intraday-day-title">
                    <strong>{formatFriendlyDate(activeDayKey, todayKey)}</strong>
                    <span className="tnum">
                      {activeDayMoods.length} check-in{activeDayMoods.length === 1 ? '' : 's'}
                      {activeDayActs.length > 0
                        ? ` · ${activeDayActs.length} session${activeDayActs.length === 1 ? '' : 's'}`
                        : ' · Rest day'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-ghost-btn"
                    disabled={!(activeIdx > 0)}
                    onClick={() => setSelectedDayKey(moodDateKeys[activeIdx - 1])}
                    aria-label="Next tracked day"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>

                <DayMoodChart moods={activeDayMoods} activities={activeDayActs} />
              </div>
            )}
          </>
        )}
      </div>

      {adultMood.insights.length > 0 && (
        <div className="insights-stack" style={{ marginTop: 14 }}>
          {adultMood.insights.map((card) => (
            <InsightCardView key={card.id} card={card} />
          ))}
        </div>
      )}
    </section>
  )
}
