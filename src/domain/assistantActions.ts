import { createBlock, touchBlock } from './blocks'
import { makeRoom } from './makeRoom'
import { settleMove } from './reschedule'
import type { BlockStatus, TimeBlock, Track } from './types'

/** Fields the assistant may change on an existing event. */
export type BlockPatch = Partial<Pick<TimeBlock, 'date' | 'title' | 'startMinutes' | 'durationMinutes' | 'status' | 'notes'>>

/** A checked change from the assistant, using real block ids. */
export type AssistantAction =
  | {
      kind: 'add'
      block: {
        track: Track
        date: string
        title: string
        startMinutes: number
        durationMinutes: number
        status: BlockStatus
        notes?: string
      }
    }
  | { kind: 'update'; id: string; patch: BlockPatch }
  | { kind: 'delete'; id: string }

/** Enough to reverse one assistant turn without touching later, unrelated edits. */
export interface AssistantUndo {
  /** Blocks the turn created. */
  added: string[]
  /** Blocks the turn changed or deleted, as they were before. */
  previous: TimeBlock[]
}

export interface AppliedChanges {
  blocks: TimeBlock[]
  undo: AssistantUndo
  /** Days the turn added to or changed. */
  dates: string[]
}

export function applyAssistantActions(blocks: TimeBlock[], actions: AssistantAction[], now = new Date()): AppliedChanges {
  let next = [...blocks]
  const added: string[] = []
  const previous = new Map<string, TimeBlock>()
  const dates = new Set<string>()
  const remember = (block: TimeBlock) => {
    if (!previous.has(block.id) && !added.includes(block.id)) previous.set(block.id, block)
  }

  for (const action of actions) {
    if (action.kind === 'add') {
      const block = createBlock({ ...action.block, source: 'assistant', exact: true }, now)
      // One activity at a time, as when adding on the calendar.
      const room = makeRoom(next, block, now)
      for (const before of room.previous) remember(before)
      next = [...room.blocks, block]
      added.push(...room.added, block.id)
      dates.add(block.date)
      continue
    }

    const current = next.find((block) => block.id === action.id)
    if (!current) continue

    if (action.kind === 'delete') {
      remember(current)
      // Logged copies keep their time but lose the link to the deleted plan.
      for (const linked of next.filter((block) => block.plannedBlockId === current.id)) remember(linked)
      next = next
        .filter((block) => block.id !== current.id)
        .map((block) => (block.plannedBlockId === current.id ? { ...block, plannedBlockId: undefined } : block))
      dates.add(current.date)
      continue
    }

    remember(current)
    const patched = touchBlock(current, action.patch, now)
    // Pushing a running event later keeps the time already spent as done, as dragging does.
    const moving = action.patch.startMinutes !== undefined || action.patch.date !== undefined
    const { moved: updated, done } = moving ? settleMove(current, patched, now) : { moved: patched, done: null }
    next = next.map((block) => (block.id === current.id ? updated : block))
    if (done) {
      next.push(done)
      added.push(done.id)
    }
    dates.add(updated.date)
  }

  return { blocks: next, undo: { added, previous: [...previous.values()] }, dates: [...dates] }
}

/** Reverse one assistant turn: drop what it added and put back what it changed. */
export function revertAssistantChanges(blocks: TimeBlock[], undo: AssistantUndo): TimeBlock[] {
  const added = new Set(undo.added)
  const restored = new Map(undo.previous.map((block) => [block.id, block]))
  const kept = blocks.filter((block) => !added.has(block.id)).map((block) => restored.get(block.id) ?? block)
  const present = new Set(kept.map((block) => block.id))
  return [...kept, ...undo.previous.filter((block) => !present.has(block.id))]
}
