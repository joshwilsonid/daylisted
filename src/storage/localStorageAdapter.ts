import { createSampleDay } from '../domain/seed'
import { todayISO } from '../domain/time'
import type { AppData } from '../domain/types'

export const STORAGE_KEY = 'dayline.v1'

export function emptyData(): AppData {
  return {
    version: 1,
    blocks: [],
    reflections: {},
    settings: {
      zoom: 2,
      snapMinutes: 10,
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

export function loadData(storage: Pick<Storage, 'getItem'> = localStorage): AppData | null {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isAppData(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function saveData(data: AppData, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(data))
}

export function loadOrSeed(storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage, now = new Date()): AppData {
  const existing = loadData(storage)
  if (existing) {
    if (!existing.sampleSeeded && !existing.sampleCleared && existing.blocks.length === 0) {
      const seeded: AppData = {
        ...existing,
        blocks: createSampleDay(todayISO(now), now),
        sampleSeeded: true,
      }
      saveData(seeded, storage)
      return seeded
    }
    return existing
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
