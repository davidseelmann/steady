import type { ActivityEntry, MoodEntry, UserSettings } from '../types/wellness'

const DB_NAME = 'steady_wellness_db'
const DB_VERSION = 1
const MIRROR_STORAGE_KEY = 'steady_wellness_mirror_v1'

const STORE_ACTIVITIES = 'activities'
const STORE_MOODS = 'moods'
const STORE_SETTINGS = 'settings'

export const DEFAULT_USER_SETTINGS: UserSettings = {
  id: 'singleton',
  userName: '',
  theme: 'system',
  customPresets: [],
  manualFreezeDates: [],
  demoSeeded: false,
}

export interface LocalStorageHealth {
  engine: 'indexeddb+mirror' | 'localstorage-fallback'
  persistedGranted: boolean
  lastSavedAt: number | null
}

interface MirrorSnapshot {
  updatedAt: number
  activities: ActivityEntry[]
  moods: MoodEntry[]
  settings: UserSettings
}

let cachedDbPromise: Promise<IDBDatabase> | null = null

function readMirrorSnapshot(): MirrorSnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(MIRROR_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MirrorSnapshot>
    if (!Array.isArray(parsed.activities) || !Array.isArray(parsed.moods)) return null
    return {
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      activities: parsed.activities,
      moods: parsed.moods,
      settings: parsed.settings
        ? { ...DEFAULT_USER_SETTINGS, ...parsed.settings, id: 'singleton' }
        : DEFAULT_USER_SETTINGS,
    }
  } catch {
    return null
  }
}

function writeMirrorSnapshot(data: {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  settings: UserSettings
}): number {
  const now = Date.now()
  try {
    if (typeof localStorage !== 'undefined') {
      const snap: MirrorSnapshot = {
        updatedAt: now,
        activities: data.activities,
        moods: data.moods,
        settings: { ...DEFAULT_USER_SETTINGS, ...data.settings, id: 'singleton' },
      }
      localStorage.setItem(MIRROR_STORAGE_KEY, JSON.stringify(snap))
    }
  } catch {
    // Ignore quota or restricted storage errors
  }
  return now
}

export async function requestPersistentPhoneStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted()
      if (already) return true
      return await navigator.storage.persist()
    }
  } catch {
    // Ignore on browsers without StorageManager API
  }
  return false
}

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise

  cachedDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)

    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_ACTIVITIES)) {
        const actStore = db.createObjectStore(STORE_ACTIVITIES, { keyPath: 'id' })
        actStore.createIndex('by_dateKey', 'dateKey', { unique: false })
        actStore.createIndex('by_timestamp', 'timestamp', { unique: false })
      }
      if (!db.objectStoreNames.contains(STORE_MOODS)) {
        const moodStore = db.createObjectStore(STORE_MOODS, { keyPath: 'id' })
        moodStore.createIndex('by_dateKey', 'dateKey', { unique: false })
        moodStore.createIndex('by_timestamp', 'timestamp', { unique: false })
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' })
      }
    }

    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        db.close()
        cachedDbPromise = null
      }
      db.onclose = () => {
        cachedDbPromise = null
      }
      resolve(db)
    }

    req.onerror = () => {
      cachedDbPromise = null
      reject(req.error)
    }
  })

  return cachedDbPromise
}

async function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    const request = fn(store)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function loadAllWellnessData(): Promise<{
  activities: ActivityEntry[]
  moods: MoodEntry[]
  settings: UserSettings
  storageEngine: LocalStorageHealth['engine']
}> {
  const mirror = readMirrorSnapshot()

  try {
    const [activities, moods, rawSettings] = await Promise.all([
      runTx<ActivityEntry[]>(STORE_ACTIVITIES, 'readonly', (s) => s.getAll()),
      runTx<MoodEntry[]>(STORE_MOODS, 'readonly', (s) => s.getAll()),
      runTx<UserSettings | undefined>(STORE_SETTINGS, 'readonly', (s) => s.get('singleton')),
    ])

    if (
      activities.length === 0 &&
      moods.length === 0 &&
      !rawSettings &&
      mirror &&
      (mirror.activities.length > 0 || mirror.moods.length > 0)
    ) {
      await replaceAllWellnessData({
        activities: mirror.activities,
        moods: mirror.moods,
        settings: mirror.settings,
      })
      const actsSorted = [...mirror.activities].sort((a, b) => b.timestamp - a.timestamp)
      const moodsSorted = [...mirror.moods].sort((a, b) => b.timestamp - a.timestamp)
      return {
        activities: actsSorted,
        moods: moodsSorted,
        settings: mirror.settings,
        storageEngine: 'indexeddb+mirror',
      }
    }

    activities.sort((a, b) => b.timestamp - a.timestamp)
    moods.sort((a, b) => b.timestamp - a.timestamp)
    const settings = rawSettings
      ? { ...DEFAULT_USER_SETTINGS, ...rawSettings }
      : DEFAULT_USER_SETTINGS

    writeMirrorSnapshot({ activities, moods, settings })

    return {
      activities,
      moods,
      settings,
      storageEngine: 'indexeddb+mirror',
    }
  } catch {
    const fallback = mirror || {
      activities: [],
      moods: [],
      settings: DEFAULT_USER_SETTINGS,
    }
    const actsSorted = [...fallback.activities].sort((a, b) => b.timestamp - a.timestamp)
    const moodsSorted = [...fallback.moods].sort((a, b) => b.timestamp - a.timestamp)
    return {
      activities: actsSorted,
      moods: moodsSorted,
      settings: fallback.settings,
      storageEngine: 'localstorage-fallback',
    }
  }
}

export async function syncMirrorFromState(payload: {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  settings: UserSettings
}): Promise<number> {
  return writeMirrorSnapshot(payload)
}

export async function putActivity(entry: ActivityEntry): Promise<void> {
  try {
    await runTx(STORE_ACTIVITIES, 'readwrite', (s) => s.put(entry))
  } catch {
    // Mirror handles fallback persistence
  }
}

export async function deleteActivityById(id: string): Promise<void> {
  try {
    await runTx(STORE_ACTIVITIES, 'readwrite', (s) => s.delete(id))
  } catch {
    // Mirror handles fallback persistence
  }
}

export async function putMood(entry: MoodEntry): Promise<void> {
  try {
    await runTx(STORE_MOODS, 'readwrite', (s) => s.put(entry))
  } catch {
    // Mirror handles fallback persistence
  }
}

export async function deleteMoodById(id: string): Promise<void> {
  try {
    await runTx(STORE_MOODS, 'readwrite', (s) => s.delete(id))
  } catch {
    // Mirror handles fallback persistence
  }
}

export async function saveUserSettings(settings: UserSettings): Promise<void> {
  try {
    await runTx(STORE_SETTINGS, 'readwrite', (s) => s.put({ ...settings, id: 'singleton' }))
  } catch {
    // Mirror handles fallback persistence
  }
}

export async function replaceAllWellnessData(payload: {
  activities: ActivityEntry[]
  moods: MoodEntry[]
  settings: UserSettings
}): Promise<void> {
  writeMirrorSnapshot(payload)
  try {
    const db = await openDatabase()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_ACTIVITIES, STORE_MOODS, STORE_SETTINGS], 'readwrite')
      const actStore = tx.objectStore(STORE_ACTIVITIES)
      const moodStore = tx.objectStore(STORE_MOODS)
      const setStore = tx.objectStore(STORE_SETTINGS)

      actStore.clear()
      moodStore.clear()
      setStore.clear()

      for (const act of payload.activities) {
        actStore.put(act)
      }
      for (const mood of payload.moods) {
        moodStore.put(mood)
      }
      setStore.put({ ...DEFAULT_USER_SETTINGS, ...payload.settings, id: 'singleton' })

      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // Mirror already updated above
  }
}
