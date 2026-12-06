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
  onBack: () => void
}

export function SettingsView({
  activities,
  moods,
  sleepNights,
  settings,
  storageHealth,
  canInstallPwa,
  onInstallPwa,
  onUpdateSettings,
  onAddCustomPreset,
  onRemoveCustomPreset,
  onLoadDemoData,
  onClearAllData,
  onImportBackup,
  onErrorToast,
  onBack,
}: SettingsViewProps) {
  const [nameDraft, setNameDraft] = useState(settings.userName)
  const [newExName, setNewExName] = useState('')
  const [newExUnit, setNewExUnit] = useState<ExerciseUnit>('reps')
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmLoadSample, setConfirmLoadSample] = useState(false)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const totalRecords = activities.length + moods.length + sleepNights.length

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
      <HeaderStreak title="Settings" onBack={onBack} />

      <main className="view-container animate-view">
        <section className="band" aria-label="Appearance and profile">
          <div className="section-header">
            <h2 className="section-kicker">Profile & Theme</h2>
          </div>

          <div className="settings-stack">
            <div>
              <label className="field-label" htmlFor="user-name-input">
                Name
              </label>
              <input
                id="user-name-input"
                type="text"
                className="text-input"
                placeholder="Optional greeting name"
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

            <div>
              <span className="field-label">Theme</span>
              <div className="inline-pill-pair three-up" role="group" aria-label="Color theme">
                {(['system', 'light', 'dark'] as ThemePreference[]).map((th) => (
                  <button
                    key={th}
                    id={`theme-btn-${th}`}
                    type="button"
                    className={`inline-pill-btn ${settings.theme === th ? 'selected' : ''}`}
                    onClick={() => onUpdateSettings({ theme: th })}
                  >
                    {th === 'system' ? 'Auto' : th === 'light' ? 'Light' : 'Dark'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="band" aria-label="Custom exercises">
          <div className="section-header">
            <h2 className="section-kicker">Custom Exercises</h2>
          </div>

          <form onSubmit={handleAddExercise} className="settings-stack">
            <input
              id="custom-exercise-input"
              type="text"
              className="text-input"
              placeholder="e.g., Side Plank, Burpees"
              value={newExName}
              onChange={(e) => setNewExName(e.target.value)}
              maxLength={40}
            />
            <div className="sets-inline-row">
              <div className="inline-pill-pair">
                <button
                  type="button"
                  className={`inline-pill-btn ${newExUnit === 'reps' ? 'selected' : ''}`}
                  onClick={() => setNewExUnit('reps')}
                >
                  Reps
                </button>
                <button
                  type="button"
                  className={`inline-pill-btn ${newExUnit === 'seconds' ? 'selected' : ''}`}
                  onClick={() => setNewExUnit('seconds')}
                >
                  Hold
                </button>
              </div>
              <button
                id="add-custom-exercise-btn"
                type="submit"
                className="pill-action-btn"
                disabled={!newExName.trim()}
              >
                <Plus size={16} />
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
                      {cp.unit === 'reps' ? 'Reps' : 'Timed hold'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-ghost-btn danger"
                    onClick={() => onRemoveCustomPreset(cp.id)}
                    aria-label={`Remove ${cp.name}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="band" aria-label="Data and backup">
          <div className="section-header">
            <h2 className="section-kicker">Local Data & Backup</h2>
            <span className="section-meta mono-num">
              {totalRecords} records
            </span>
          </div>

          <p className="storage-meta-line">
            Stored on device ({storageHealth.engine === 'indexeddb+mirror' ? 'IndexedDB + Mirror' : 'Local Mirror'}
            {storageHealth.persistedGranted ? ', protected' : ''})
            {storageHealth.lastSavedAt ? ` · Saved ${formatTimeOfDay(storageHealth.lastSavedAt)}` : ''}.
          </p>

          <div className="settings-action-grid">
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

            {!confirmLoadSample ? (
              <button
                id="settings-load-demo-btn"
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setConfirmClear(false)
                  if (totalRecords > 0) {
                    setConfirmLoadSample(true)
                  } else {
                    void onLoadDemoData()
                  }
                }}
              >
                <span>Load Sample</span>
              </button>
            ) : (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setConfirmLoadSample(false)}
              >
                Cancel Sample
              </button>
            )}

            {!confirmClear ? (
              <button
                id="clear-data-btn"
                type="button"
                className="secondary-btn danger-btn"
                onClick={() => {
                  setConfirmLoadSample(false)
                  setConfirmClear(true)
                }}
              >
                <Trash2 size={15} />
                <span>Clear Data</span>
              </button>
            ) : (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </button>
            )}
          </div>

          {confirmLoadSample && (
            <button
              id="confirm-load-sample-btn"
              type="button"
              className="primary-submit-btn"
              style={{ marginTop: 10 }}
              onClick={async () => {
                await onLoadDemoData()
                setConfirmLoadSample(false)
              }}
            >
              Replace {totalRecords} records with sample data
            </button>
          )}

          {confirmClear && (
            <button
              id="confirm-clear-data-btn"
              type="button"
              className="primary-submit-btn danger-btn"
              style={{ marginTop: 10 }}
              onClick={async () => {
                await onClearAllData()
                setConfirmClear(false)
              }}
            >
              Confirm Wipe Everything
            </button>
          )}
        </section>

        <section className="band" aria-label="Install app">
          <div className="section-header">
            <h2 className="section-kicker">Install Offline</h2>
          </div>
          <p className="corr-summary" style={{ marginBottom: canInstallPwa ? 12 : 0 }}>
            iOS Safari: Share → Add to Home Screen. Android Chrome: Menu → Install App.
          </p>
          {canInstallPwa && (
            <button type="button" className="primary-submit-btn" onClick={onInstallPwa}>
              <Smartphone size={18} />
              <span>Install Steady</span>
            </button>
          )}
        </section>
      </main>
    </>
  )
}
