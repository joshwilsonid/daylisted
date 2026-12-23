import { createBlock, touchBlock } from './blocks'
import { nowMinutes, todayISO } from './time'
import type { BlockStatus, TimeBlock } from './types'

export interface MadeRoom {
  /** Every other activity, with the ones in the way cut or moved. The new one is not included. */
  blocks: TimeBlock[]
  /** The activities that changed, as they were before, for undo. */
  previous: TimeBlock[]
  /** Ids of the second halves created by splitting an activity around the new one. */
  added: string[]
  /** Titles of the activities that were split around the new one. */
  split: string[]
}

const end = (block: TimeBlock) => block.startMinutes + block.durationMinutes

/**
 * Only one activity happens at a time. When `inserted` lands on top of others on its day:
 *
 * - An activity it starts in the middle of is split around it: the first part ends where the new
 *   one starts. If that activity was running, the first part is done.
 * - In the past, time can't stretch: the new one takes its minutes out of whatever it covers, and
 *   the second part resumes where it ends.
 * - Now or later, nothing is lost: the second part resumes after the new one with all its
 *   remaining time, and any later unfinished plans in the way move along until a gap absorbs it.
 */
export function makeRoom(blocks: TimeBlock[], inserted: TimeBlock, now = new Date()): MadeRoom {
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const s = inserted.startMinutes
  const e = end(inserted)
  const isPast = (date: string, at: number) => date < today || (date === today && at <= minute)
  const insertedInPast = isPast(inserted.date, e)
  const running = (block: TimeBlock) =>
    block.date === today && block.startMinutes <= minute && minute < end(block) && isUnfinished(block.status)

  const previous = new Map<string, TimeBlock>()
  const added: string[] = []
  const split: string[] = []
  let next = blocks.slice()
  const replace = (block: TimeBlock, updated: TimeBlock) => {
    if (!previous.has(block.id) && !added.includes(block.id)) previous.set(block.id, block)
    next = next.map((item) => (item.id === block.id ? updated : item))
  }
  const inTheWay = (block: TimeBlock) =>
    block.id !== inserted.id && block.date === inserted.date && block.status !== 'skipped'

  // 1. Split anything the new activity starts in the middle of.
  for (const block of next.filter((item) => inTheWay(item) && item.startMinutes < s && s < end(item))) {
    const wasRunning = running(block)
    const restMinutes = insertedInPast ? end(block) - e : end(block) - s
    replace(
      block,
      touchBlock(block, { durationMinutes: s - block.startMinutes, status: wasRunning ? 'done' : block.status }, now),
    )
    split.push(block.title)
    if (restMinutes <= 0) continue
    const rest = createBlock(
      {
        date: block.date,
        track: block.track,
        title: block.title,
        startMinutes: e,
        durationMinutes: restMinutes,
        status: block.status === 'in_progress' ? 'open' : block.status,
        plannedBlockId: block.plannedBlockId,
        planItemId: block.planItemId,
        notes: block.notes,
        source: block.source,
        exact: true,
      },
      now,
    )
    next.push(rest)
    added.push(rest.id)
  }

  if (insertedInPast) {
    // 2a. In the past, anything that starts inside the new activity just loses those minutes.
    for (const block of next.filter((item) => inTheWay(item) && s <= item.startMinutes && item.startMinutes < e && end(item) > e)) {
      replace(block, touchBlock(block, { startMinutes: e, durationMinutes: end(block) - e }, now))
    }
  } else {
    // 2b. Now or later, unfinished plans in the way move along, one after another, until a gap.
    let cursor = e
    const after = next
      .filter((item) => inTheWay(item) && item.startMinutes >= s)
      .sort((a, b) => a.startMinutes - b.startMinutes)
    for (const block of after) {
      // A real gap ends the chain; an activity that starts right where the last one ends carries it on.
      if (block.startMinutes > cursor) break
      if (block.startMinutes === cursor) {
        cursor = end(block)
        continue
      }
      const movable = isUnfinished(block.status) && !isPast(block.date, block.startMinutes)
      if (movable) {
        const moved = touchBlock(block, { startMinutes: cursor }, now)
        if (added.includes(block.id)) next = next.map((item) => (item.id === block.id ? moved : item))
        else replace(block, moved)
        cursor = end(moved)
      } else {
        cursor = Math.max(cursor, end(block))
      }
    }
  }

  return { blocks: next, previous: [...previous.values()], added, split }
}

function isUnfinished(status: BlockStatus): boolean {
  return status === 'open' || status === 'in_progress'
}

/** Put an existing block back in under the one-at-a-time rule, as if it had just been added. */
export function fitIn(blocks: TimeBlock[], id: string, now = new Date()): TimeBlock[] {
  const block = blocks.find((item) => item.id === id)
  if (!block || block.status === 'skipped') return blocks
  const others = blocks.filter((item) => item.id !== id)
  return [...makeRoom(others, block, now).blocks, block]
}

/**
 * Repair saved overlaps between unfinished plans from now on: the one touched most recently
 * keeps its place and the other is split around it or moved along, as if it had just been added.
 */
export function resolveOverlaps(blocks: TimeBlock[], now = new Date()): TimeBlock[] {
  const today = todayISO(now)
  const minute = nowMinutes(now)
  const live = (block: TimeBlock) =>
    block.track === 'planned' &&
    isUnfinished(block.status) &&
    (block.date > today || (block.date === today && end(block) > minute))
  let current = blocks
  for (let round = 0; round < 50; round += 1) {
    const candidates = current.filter(live)
    let clash: [TimeBlock, TimeBlock] | null = null
    for (const a of candidates) {
      const b = candidates.find(
        (other) => other.id !== a.id && other.date === a.date && other.startMinutes < end(a) && a.startMinutes < end(other),
      )
      if (b) {
        clash = [a, b]
        break
      }
    }
    if (!clash) return current
    const [a, b] = clash
    const winner = (a.updatedAt ?? '') >= (b.updatedAt ?? '') ? a : b
    current = fitIn(current, winner.id, now)
  }
  return current
}

/**
 * Pieces of the same activity that end up touching (after a break between them is removed, say)
 * join back into one.
 */
export function mergeTouching(blocks: TimeBlock[]): TimeBlock[] {
  const sorted = [...blocks].sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  const gone = new Set<string>()
  const grown = new Map<string, TimeBlock>()
  let previous: TimeBlock | null = null
  for (const block of sorted) {
    const last: TimeBlock | null = previous ? (grown.get(previous.id) ?? previous) : null
    if (
      last &&
      block.planItemId &&
      last.planItemId === block.planItemId &&
      last.date === block.date &&
      last.track === block.track &&
      last.status === block.status &&
      last.title === block.title &&
      last.startMinutes + last.durationMinutes === block.startMinutes
    ) {
      grown.set(last.id, { ...last, durationMinutes: last.durationMinutes + block.durationMinutes })
      gone.add(block.id)
      continue
    }
    previous = block
  }
  if (gone.size === 0) return blocks
  return blocks.filter((block) => !gone.has(block.id)).map((block) => grown.get(block.id) ?? block)
}
