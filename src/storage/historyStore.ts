import { withHighPriorityFirst } from '../domain/priority'
import type { AppData } from '../domain/types'

/**
 * The undo history, kept in IndexedDB so it survives a reload. It holds up to 100 copies of the
 * calendar, too many for localStorage (where the calendar itself lives), so it gets its own store.
 * Everything here fails quietly: without it, undo still works until the page reloads.
 */
export interface UndoHistory {
  past: AppData[]
  future: AppData[]
}

const DB = 'daylisted'
const STORE = 'history'
const KEY = 'undo'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('No IndexedDB'))
      return
    }
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function loadHistory(): Promise<UndoHistory | null> {
  try {
    const db = await open()
    return await new Promise((resolve) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY)
      request.onsuccess = () => {
        const value = request.result as UndoHistory | undefined
        resolve(value && Array.isArray(value.past) && Array.isArray(value.future)
          ? { past: value.past.map(withHighPriorityFirst), future: value.future.map(withHighPriorityFirst) }
          : null)
      }
      request.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

export async function saveHistory(history: UndoHistory): Promise<void> {
  try {
    const db = await open()
    db.transaction(STORE, 'readwrite').objectStore(STORE).put(history, KEY)
  } catch {
    // Not saved: undo still works for this visit.
  }
}
