import { useRef, useState } from 'react'
import { Download, Plus, Smartphone, Trash2, Upload } from 'lucide-react'
import type {
  ActivityEntry,
  ExercisePreset,
  ExerciseUnit,
  MoodEntry,
  SleepNightLog,
  StreakSummary,
  ThemePreference,
  UserSettings,
  WellnessBackupV1,
} from '../types/wellness'
import {
  buildBackupPayload,
  parseAndValidateBackup,
  triggerJsonDownload,
} from '../db/backup'
import type { LocalStorageHealth } from '../db/database'
import { formatTimeOfDay } from '../domain/dateUtils'
import { HeaderStreak } from '../components/layout/HeaderStreak'

interface SettingsViewProps {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  sleepNights: SleepNightLog[]
  settings: UserSettings
  storageHealth: LocalStorageHealth
  streak: StreakSummary
  canInstallPwa: boolean
  onInstallPwa: () => void
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>
  onAddCustomPreset: (preset: Omit<ExercisePreset, 'id' | 'isCustom'>) => Promise<unknown>
  onRemoveCustomPreset: (id: string) => Promise<void>
  onLoadDemoData: () => Promise<void>
  onClearAllData: () => Promise<void>
  onImportBackup: (backup: WellnessBackupV1) => Promise<void>
  onErrorToast: (msg: string) => void
}

export function SettingsView({
  activities,
  moods,
  sleepNights,
  settings,
  storageHealth,
  streak,
  canInstallPwa,
  onInstallPwa,
  onUpdateSettings,
  onAddCustomPreset,
  onRemoveCustomPreset,
  onLoadDemoData,
  onClearAllData,
  onImportBackup,
  onErrorToast,
}: SettingsViewProps) {
  const [nameDraft, setNameDraft] = useState(settings.userName)
  const [newExName, setNewExName] = useState('')
  const [newExUnit, setNewExUnit] = useState<ExerciseUnit>('reps')
  const [confirmClear, setConfirmClear] = useState(false)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const handleAddExercise = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newExName.trim()
    if (!trimmed) return
    await onAddCustomPreset({
      name: trimmed,
      category: 'strength',
      unit: newExUnit,
      defaultAmount: newExUnit === 'reps' ? 15 : 45,
      step: newExUnit === 'reps' ? 5 : 15,
    })
    setNewExName('')
  }

  const handleExport = () => {
    const payload = buildBackupPayload(activities, moods, settings, sleepNights)
    triggerJsonDownload(payload)
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const validated = parseAndValidateBackup(text)
      await onImportBackup(validated)
      setNameDraft(validated.settings.userName)
    } catch (err) {
      onErrorToast(err instanceof Error ? err.message : 'Could not restore backup')
    } finally {
      e.target.value = ''
    }
  }

  return (
    <>
      <HeaderStreak title="Settings" streak={streak} />

      <main className="view-container animate-view">
        {/* Profile & Appearance */}
        <section className="surface-card" aria-label="Appearance and profile">
          <div className="section-header">
            <h2 className="section-title">Personalize</h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label className="field-label" htmlFor="user-name-input">
                Your name (optional greeting)
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="user-name-input"
                  type="text"
                  className="text-input"
                  placeholder="e.g., Sam"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={() => {
                    if (nameDraft.trim() !== settings.userName) {
                      onUpdateSettings({ userName: nameDraft.trim() })
                    }
                  }}
                  maxLength={32}
                />
              </div>
            </div>

            <div>
              <span className="field-label">Color theme</span>
              <div className="chip-group">
                {(['system', 'light', 'dark'] as ThemePreference[]).map((th) => (
                  <button
                    key={th}
                    id={`theme-btn-${th}`}
                    type="button"
                    className={`choice-chip ${settings.theme === th ? 'selected' : ''}`}
                    onClick={() => onUpdateSettings({ theme: th })}
                  >
                    {th === 'system' ? 'Auto' : th === 'light' ? 'Warm Light' : 'Forest Dark'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Custom Home Exercises */}
        <section className="surface-card" aria-label="Custom home exercises">
          <div className="section-header">
            <h2 className="section-title">Custom Exercises</h2>
            <span className="section-subtitle">Bodyweight</span>
          </div>

          <form onSubmit={handleAddExercise} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input
              id="custom-exercise-input"
              type="text"
              className="text-input"
              placeholder="Add exercise (e.g., Side Plank, Burpees)"
              value={newExName}
              onChange={(e) => setNewExName(e.target.value)}
              maxLength={40}
            />
            <div className="sets-inline-row">
              <div className="chip-group">
                <button
                  type="button"
                  className={`choice-chip ${newExUnit === 'reps' ? 'selected' : ''}`}
                  onClick={() => setNewExUnit('reps')}
                >
                  Count Reps
                </button>
                <button
                  type="button"
                  className={`choice-chip ${newExUnit === 'seconds' ? 'selected' : ''}`}
                  onClick={() => setNewExUnit('seconds')}
                >
                  Timed Hold
                </button>
              </div>
              <button
                id="add-custom-exercise-btn"
                type="submit"
                className="pill-action-btn"
                disabled={!newExName.trim()}
              >
                <Plus size={15} />
                <span>Add</span>
              </button>
            </div>
          </form>

          {settings.customPresets.length > 0 && (
            <div className="timeline-list" style={{ marginTop: 14 }}>
              {settings.customPresets.map((cp) => (
                <div key={cp.id} className="timeline-row">
                  <div className="timeline-body">
                    <span className="timeline-title">{cp.name}</span>
                    <span className="timeline-meta">
                      {cp.unit === 'reps' ? 'Repetition exercise' : 'Timed hold'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-ghost-btn"
                    onClick={() => onRemoveCustomPreset(cp.id)}
                    aria-label={`Remove ${cp.name}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Phone Home Screen PWA Install */}
        <section className="surface-card" aria-label="Phone installation">
          <div className="section-header">
            <h2 className="section-title">Phone Home Screen</h2>
            <Smartphone size={18} color="var(--ink-muted)" />
          </div>
          <p className="corr-summary" style={{ marginBottom: canInstallPwa ? 12 : 0 }}>
            Steady works 100% offline. On <strong>iPhone</strong>, tap Share in Safari and choose{' '}
            <em>Add to Home Screen</em>. On <strong>Android</strong>, tap the browser menu and choose{' '}
            <em>Install App</em>.
          </p>
          {canInstallPwa && (
            <button type="button" className="primary-submit-btn" onClick={onInstallPwa}>
              <Smartphone size={18} />
              <span>Install Steady to Home Screen</span>
            </button>
          )}
        </section>

        {/* Offline Data & JSON Backup */}
        <section className="surface-card" aria-label="Backup and data management">
          <div className="section-header">
            <h2 className="section-title">Offline Data & Backup</h2>
            <span className="section-subtitle mono-num">
              {activities.length + moods.length + sleepNights.length} records
            </span>
          </div>

          <div className="instant-repeat-bar" style={{ marginBottom: 12 }}>
            <span className="instant-repeat-label">
              <strong>Saved locally on device</strong> ·{' '}
              {storageHealth.engine === 'indexeddb+mirror'
                ? 'IndexedDB + Local Mirror'
                : 'Local Storage Mirror'}
              {storageHealth.persistedGranted ? ' (Protected)' : ''}
            </span>
            {storageHealth.lastSavedAt && (
              <span
                className="section-subtitle mono-num"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                {formatTimeOfDay(storageHealth.lastSavedAt)}
              </span>
            )}
          </div>

          <p className="corr-summary" style={{ marginBottom: 14 }}>
            Your workouts and mood check-ins persist automatically across reloads and offline sessions on your phone. Export a JSON backup anytime to keep an extra copy.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button
              id="export-backup-btn"
              type="button"
              className="secondary-btn"
              onClick={handleExport}
            >
              <Download size={16} />
              <span>Export JSON</span>
            </button>

            <button
              id="import-backup-btn"
              type="button"
              className="secondary-btn"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={16} />
              <span>Restore JSON</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />

            <button
              id="settings-load-demo-btn"
              type="button"
              className="secondary-btn"
              onClick={onLoadDemoData}
            >
              <span>Load Sample History</span>
            </button>

            {!confirmClear ? (
              <button
                id="clear-data-btn"
                type="button"
                className="secondary-btn danger-btn"
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 size={15} />
                <span>Clear All Data</span>
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 8, width: '100%', marginTop: 4 }}>
                <button
                  id="confirm-clear-data-btn"
                  type="button"
                  className="secondary-btn danger-btn"
                  style={{ flex: 1 }}
                  onClick={async () => {
                    await onClearAllData()
                    setConfirmClear(false)
                  }}
                >
                  Confirm Wipe Everything
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setConfirmClear(false)}
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </section>
      </main>
    </>
  )
}
