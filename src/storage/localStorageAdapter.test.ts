import { describe, expect, it } from 'vitest'
import { emptyData, LEGACY_STORAGE_KEY, STORAGE_KEY, loadOrSeed } from './localStorageAdapter'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return {
    data,
    getItem(key: string) {
      return key in data ? data[key] : null
    },
    setItem(key: string, value: string) {
      data[key] = value
    },
    removeItem(key: string) {
      delete data[key]
    },
  }
}

describe('loadOrSeed', () => {
  it('migrates an existing dayline.v1 document into daylisted.v1', () => {
    const legacy = {
      ...emptyData(),
      blocks: [],
      sampleSeeded: true,
      sampleCleared: true,
    }
    const storage = memoryStorage({
      [LEGACY_STORAGE_KEY]: JSON.stringify(legacy),
    })

    const loaded = loadOrSeed(storage, new Date('2026-12-21T15:00:00'))

    expect(loaded.sampleCleared).toBe(true)
    expect(storage.data[STORAGE_KEY]).toBeTruthy()
    expect(storage.data[LEGACY_STORAGE_KEY]).toBeUndefined()
    expect(JSON.parse(storage.data[STORAGE_KEY]).sampleCleared).toBe(true)
  })

  it('keeps daylisted.v1 when both keys exist', () => {
    const current = { ...emptyData(), sampleSeeded: true, sampleCleared: true }
    const legacy = { ...emptyData(), sampleSeeded: false, sampleCleared: false }
    const storage = memoryStorage({
      [STORAGE_KEY]: JSON.stringify(current),
      [LEGACY_STORAGE_KEY]: JSON.stringify(legacy),
    })

    const loaded = loadOrSeed(storage, new Date('2026-12-21T15:00:00'))

    expect(loaded.sampleCleared).toBe(true)
    expect(storage.data[LEGACY_STORAGE_KEY]).toBeTruthy()
  })
})
