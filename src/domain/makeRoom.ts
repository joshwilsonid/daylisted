import { createBlock, isFixed, touchBlock } from './blocks'
import { addDaysISO, nowMinutes, todayISO } from './time'
import { DAY_MINUTES, type BlockStatus, type TimeBlock } from './types'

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

/** Where a day starts for something carried over from the day before. */
const MORNING = 9 * 60

/** Pushed past midnight: the first free time from the next morning on, rather than piling up at the end of the day. */
export function carryOver(blocks: TimeBlock[], block: TimeBlock, now = new Date()): TimeBlock {
  for (let ahead = 1; ahead <= 14; ahead += 1) {
    const date = addDaysISO(block.date, ahead)
    let at = MORNING
    const day = blocks.filter((item) => item.id !== block.id && item.date === date && item.status !== 'skipped').sort((a, b) => a.startMinutes - b.startMinutes)
    for (const item of day) {
      if (item.startMinutes >= at + block.durationMinutes) break
      at = Math.max(at, end(item))
    }
    if (at + block.durationMinutes <= DAY_MINUTES) return touchBlock(block, { date, startMinutes: at }, now)
  }
  return block
}

/**
 * Only one activity happens at a time. When `inserted` lands on top of others on its day:
 *
 * - An activity it starts in the middle of is split around it: the first part ends where the new
 *   one starts. If that activity was running, the first part is done.
 * - In the past, time can't stretch: the new one takes its minutes out of whatever it covers, and
 *   the second part resumes where it ends.
 * - Fixed activities never move or split for something still to come; it goes around them (clearFixed).
 * - Now or later, nothing is lost: the second part resumes after the new one with all its
 *   remaining time, and any later unfinished plans in the way move along until a gap absorbs it.
 *   What no longer fits before midnight goes to the next morning.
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
  for (const block of next.filter((item) => inTheWay(item) && item.startMinutes < s && s < end(item) && (insertedInPast || !isFixed(item)))) {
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
      const movable = !isFixed(block) && isUnfinished(block.status) && !isPast(block.date, block.startMinutes)
      if (movable) {
        const over = cursor + block.durationMinutes > DAY_MINUTES
        const moved = over ? carryOver(next, block, now) : touchBlock(block, { startMinutes: cursor }, now)
        if (added.includes(block.id)) next = next.map((item) => (item.id === block.id ? moved : item))
        else replace(block, moved)
        // Gone to another day: the space it would have taken is still there for a shorter one.
        if (!over) cursor = end(moved)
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
    !isFixed(block) &&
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

/** Names match ignoring case and spacing at the ends. */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Activities that touch, with the same name, day and status, snap into one: pieces of one activity
 * (after a break between them is removed, say), or a duplicate placed straight after its original.
 * Done and not-done stay apart (finishing early keeps the done part separate from the rest).
 */
export function mergeTouching(blocks: TimeBlock[]): TimeBlock[] {
  return mergeTouchingLinks(blocks).blocks
}

/**
 * As mergeTouching, also saying which Plan item each absorbed activity belonged to and which one it
 * joined (when they differ), so a duplicate's now-empty twin in the Plan can go.
 */
export function mergeTouchingLinks(blocks: TimeBlock[]): { blocks: TimeBlock[]; absorbed: Map<string, string> } {
  const sorted = [...blocks].sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  const gone = new Set<string>()
  const grown = new Map<string, TimeBlock>()
  const absorbed = new Map<string, string>()
  let previous: TimeBlock | null = null
  for (const block of sorted) {
    const last: TimeBlock | null = previous ? (grown.get(previous.id) ?? previous) : null
    if (
      last &&
      block.planItemId &&
      last.planItemId &&
      last.date === block.date &&
      last.track === block.track &&
      last.status === block.status &&
      Boolean(last.fixed) === Boolean(block.fixed) &&
      sameName(last.title, block.title) &&
      last.startMinutes + last.durationMinutes === block.startMinutes
    ) {
      // What was written about either stays.
      const both = (a?: string, b?: string) => [...new Set([a?.trim(), b?.trim()].filter(Boolean))].join('\n')
      const improve = both(last.improve, block.improve)
      const notes = both(last.notes, block.notes)
      grown.set(last.id, { ...last, durationMinutes: last.durationMinutes + block.durationMinutes, ...(improve ? { improve } : {}), ...(notes ? { notes } : {}) })
      gone.add(block.id)
      if (block.planItemId && last.planItemId && block.planItemId !== last.planItemId) absorbed.set(block.planItemId, last.planItemId)
      continue
    }
    previous = block
  }
  if (gone.size === 0) return { blocks, absorbed }
  return { blocks: blocks.filter((block) => !gone.has(block.id)).map((block) => grown.get(block.id) ?? block), absorbed }
}
