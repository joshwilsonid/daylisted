import { withHighPriorityFirst } from '../domain/priority'
import { createSampleDay } from '../domain/seed'
import { todayISO } from '../domain/time'
import type { AppData } from '../domain/types'

export const STORAGE_KEY = 'daylisted.v1'
export const LEGACY_STORAGE_KEY = 'dayline.v1'

export function emptyData(): AppData {
  return {
    version: 1,
    highPriorityFirst: true,
    blocks: [],
    reflections: {},
    tasks: [],
    activities: [],
    settings: {
      zoom: 2,
      snapMinutes: 5,
      fiveMinuteSteps: true,
    },
    sampleSeeded: false,
    sampleCleared: false,
  }
}

function isAppData(value: unknown): value is AppData {
  if (!value || typeof value !== 'object') return false
  const data = value as Partial<AppData>
  return data.version === 1 && Array.isArray(data.blocks) && typeof data.reflections === 'object'
}

type ReadableStorage = Pick<Storage, 'getItem'>
type WritableStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function readStored(storage: ReadableStorage, key: string): AppData | null {
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isAppData(parsed) ? withHighPriorityFirst(parsed) : null
  } catch {
    return null
  }
}

/** A backup file's contents, checked like saved data; null if it isn't a Daylisted backup. */
export function parseBackup(text: string): AppData | null {
  try {
    const parsed: unknown = JSON.parse(text)
    return isAppData(parsed) ? withFiveMinuteSteps(withHighPriorityFirst(parsed)) : null
  } catch {
    return null
  }
}

export function loadData(storage: ReadableStorage = localStorage): AppData | null {
  return readStored(storage, STORAGE_KEY) ?? readStored(storage, LEGACY_STORAGE_KEY)
}

export function saveData(data: AppData, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(data))
}

/** Everything moves in 5-minute steps: no other step size is kept, whatever was saved before. */
function withFiveMinuteSteps(data: AppData): AppData {
  if (data.settings.snapMinutes === 5 && data.settings.fiveMinuteSteps) return data
  return { ...data, settings: { ...data.settings, snapMinutes: 5, fiveMinuteSteps: true } }
}

function withSampleIfNeeded(stored: AppData, storage: WritableStorage, now: Date): AppData {
  const data = withFiveMinuteSteps(stored)
  if (data !== stored) saveData(data, storage)
  if (data.sampleSeeded || data.sampleCleared || data.blocks.length > 0) return data
  const seeded: AppData = {
    ...data,
    blocks: createSampleDay(todayISO(now), now),
    sampleSeeded: true,
  }
  saveData(seeded, storage)
  return seeded
}

export function loadOrSeed(storage: WritableStorage = localStorage, now = new Date()): AppData {
  const current = readStored(storage, STORAGE_KEY)
  if (current) return withSampleIfNeeded(current, storage, now)

  const legacy = readStored(storage, LEGACY_STORAGE_KEY)
  if (legacy) {
    saveData(legacy, storage)
    storage.removeItem(LEGACY_STORAGE_KEY)
    return withSampleIfNeeded(legacy, storage, now)
  }

  const seeded: AppData = {
    ...emptyData(),
    blocks: createSampleDay(todayISO(now), now),
    sampleSeeded: true,
  }
  saveData(seeded, storage)
  return seeded
}

export function clearSampleDay(data: AppData, date: string): AppData {
  return {
    ...data,
    blocks: data.blocks.filter((block) => !(block.date === date && block.source === 'sample')),
    sampleCleared: true,
  }
}
