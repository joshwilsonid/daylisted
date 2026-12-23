import { createBlock, findNextFreeSlot, touchBlock } from './blocks'
import { makeRoom } from './makeRoom'
import { childrenOf, newPlanItem } from './plan'
import { settleMove } from './reschedule'
import { moveItemSlots, placeSteps, planDay, planningStart, unscheduleItem, waitingSteps } from './scheduling'
import { DAY_MINUTES, MIN_DURATION, type BlockStatus, type PlanItem, type TimeBlock, type Track } from './types'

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
  /** Put a Plan item's waiting steps on the calendar; no start means the next free time. */
  | { kind: 'schedule'; planId: string; date: string; startMinutes?: number }
  | { kind: 'unschedule'; planId: string }
  | { kind: 'plan_add'; title: string; parentId: string | null; durationMinutes?: number; priority?: number }
  | { kind: 'plan_update'; planId: string; title?: string; priority?: number; durationMinutes?: number }
  | { kind: 'plan_done'; planId: string; done: boolean }
  | { kind: 'plan_day'; date: string }

/** Enough to reverse one assistant turn without touching later, unrelated edits. */
export interface AssistantUndo {
  /** Blocks the turn created. */
  added: string[]
  /** Blocks the turn changed or deleted, as they were before. */
  previous: TimeBlock[]
  /** The Plan before the turn, when the turn changed it. */
  plan?: PlanItem[]
}

export interface AppliedChanges {
  blocks: TimeBlock[]
  plan: PlanItem[]
  undo: AssistantUndo
  /** Days the turn added to or changed. */
  dates: string[]
}

export function applyAssistantActions(blocks: TimeBlock[], actions: AssistantAction[], now = new Date(), startPlan: PlanItem[] = []): AppliedChanges {
  let next = [...blocks]
  let plan = startPlan
  const added: string[] = []
  const previous = new Map<string, TimeBlock>()
  const dates = new Set<string>()
  const remember = (block: TimeBlock) => {
    if (!previous.has(block.id) && !added.includes(block.id)) previous.set(block.id, block)
  }

  // Plan actions can change many blocks at once: compare with the blocks before the action.
  const track = (from: TimeBlock[], to: TimeBlock[]) => {
    const old = new Map(from.map((block) => [block.id, block]))
    const kept = new Set(to.map((block) => block.id))
    for (const block of to) {
      const was = old.get(block.id)
      if (!was) added.push(block.id)
      else if (was !== block) remember(was)
      dates.add(block.date)
    }
    for (const block of from) {
      if (!kept.has(block.id)) {
        remember(block)
        dates.add(block.date)
      }
    }
  }

  for (const action of actions) {
    if (action.kind === 'schedule') {
      // Already on the calendar: its slots move there together, as changing its time does.
      const moved = moveItemSlots(next, plan, action.planId, action.date, action.startMinutes, now)
      if (moved) {
        track(next, moved)
        next = moved
        continue
      }
      const { steps } = waitingSteps(plan, next, action.planId)
      if (steps.length === 0) continue
      const total = steps.reduce((sum, leaf) => sum + leaf.durationMinutes, 0)
      const start = Math.max(
        0,
        Math.min(action.startMinutes ?? findNextFreeSlot(next, action.date, 'planned', planningStart(action.date, now), total, MIN_DURATION), DAY_MINUTES - total),
      )
      const after = placeSteps(next, plan, steps, action.date, start, now)
      track(next, after)
      next = after
      continue
    }
    if (action.kind === 'unschedule') {
      const result = unscheduleItem(next, plan, action.planId)
      track(next, result.blocks)
      next = result.blocks
      plan = result.plan
      continue
    }
    if (action.kind === 'plan_day') {
      const result = planDay(next, plan, action.date, now)
      track(next, result.blocks)
      next = result.blocks
      continue
    }
    if (action.kind === 'plan_add') {
      if (action.parentId && !plan.some((item) => item.id === action.parentId)) continue
      const item = newPlanItem(plan, action.title, action.parentId, action.durationMinutes ?? 30)
      plan = [...plan, { ...item, ...(action.parentId === null && action.priority !== undefined ? { priority: action.priority } : {}) }]
      continue
    }
    if (action.kind === 'plan_update') {
      plan = plan.map((item) =>
        item.id === action.planId
          ? {
              ...item,
              ...(action.title ? { title: action.title } : {}),
              ...(action.priority !== undefined && item.parentId === null ? { priority: action.priority } : {}),
              ...(action.durationMinutes !== undefined && childrenOf(plan, item.id).length === 0 ? { durationMinutes: action.durationMinutes } : {}),
            }
          : item,
      )
      continue
    }
    if (action.kind === 'plan_done') {
      plan = plan.map((item) => (item.id === action.planId ? { ...item, done: action.done } : item))
      continue
    }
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

  return {
    blocks: next,
    plan,
    undo: { added, previous: [...previous.values()], ...(plan !== startPlan ? { plan: startPlan } : {}) },
    dates: [...dates],
  }
}

/** Reverse one assistant turn: drop what it added and put back what it changed. */
export function revertAssistantChanges(blocks: TimeBlock[], undo: AssistantUndo): TimeBlock[] {
  const added = new Set(undo.added)
  const restored = new Map(undo.previous.map((block) => [block.id, block]))
  const kept = blocks.filter((block) => !added.has(block.id)).map((block) => restored.get(block.id) ?? block)
  const present = new Set(kept.map((block) => block.id))
  return [...kept, ...undo.previous.filter((block) => !present.has(block.id))]
}
