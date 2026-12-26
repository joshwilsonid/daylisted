import { childrenOf, levelOf, subtreeIds } from './plan'
import { DEFAULT_PRIORITY } from './priority'
import { createId } from './time'
import { MAX_PLAN_LEVEL, MIN_DURATION, type PlanItem, type TimeBlock } from './types'

/** What Copy or Cut picked up: Plan activities (with everything under them) or calendar activities. */
export type Clip = { kind: 'plan'; roots: string[]; items: PlanItem[] } | { kind: 'blocks'; blocks: TimeBlock[] }

/** The picked activities and everything under them; a picked item inside another picked one comes along once. */
export function copyPlan(items: PlanItem[], ids: string[]): Clip | null {
  const picked = new Set(ids)
  const roots = items
    .filter((item) => picked.has(item.id))
    .filter((item) => {
      // Skip it if an activity above it was picked too.
      let parentId = item.parentId
      while (parentId) {
        if (picked.has(parentId)) return false
        parentId = items.find((entry) => entry.id === parentId)?.parentId ?? null
      }
      return true
    })
    .sort((a, b) => position(items, a.id) - position(items, b.id))
  if (roots.length === 0) return null
  const keep = new Set(roots.flatMap((root) => subtreeIds(items, root.id)))
  return { kind: 'plan', roots: roots.map((root) => root.id), items: items.filter((item) => keep.has(item.id)) }
}

/** Where an item sits reading the Plan top to bottom. */
function position(items: PlanItem[], id: string): number {
  const order: string[] = []
  const walk = (parentId: string | null) => {
    for (const child of childrenOf(items, parentId)) {
      order.push(child.id)
      walk(child.id)
    }
  }
  walk(null)
  return order.indexOf(id)
}

function depthIn(items: PlanItem[], id: string): number {
  const children = items.filter((item) => item.parentId === id)
  return 1 + (children.length ? Math.max(...children.map((child) => depthIn(items, child.id))) : 0)
}

/**
 * Put fresh copies of a Plan clip in the Plan, after `afterId` at its level (or at the end as goals).
 * A copy too deep to fit there becomes a goal instead. Copies aren't done and aren't scheduled.
 */
export function pastePlan(items: PlanItem[], clip: Extract<Clip, { kind: 'plan' }>, afterId: string | null): { items: PlanItem[]; added: string[] } {
  const after = afterId ? items.find((item) => item.id === afterId) : undefined
  const fits = (parentId: string | null) =>
    clip.roots.every((root) => parentId === null || levelOf(items, parentId) + depthIn(clip.items, root) <= MAX_PLAN_LEVEL)
  const parentId = after && fits(after.parentId) ? after.parentId : null
  const siblings = childrenOf(items, parentId)
  const at = after && parentId === after.parentId ? siblings.findIndex((item) => item.id === after.id) + 1 : siblings.length
  const now = new Date().toISOString()
  const fresh = new Map(clip.items.map((item) => [item.id, createId()]))
  const copies: PlanItem[] = clip.items.map((item) => {
    const isRoot = clip.roots.includes(item.id)
    const copy: PlanItem = {
      ...item,
      id: fresh.get(item.id) ?? createId(),
      parentId: isRoot ? parentId : (fresh.get(item.parentId ?? '') ?? null),
      done: false,
      createdAt: now,
      origin: 'plan',
    }
    if (isRoot && parentId === null) copy.priority = item.priority ?? DEFAULT_PRIORITY
    if (!(isRoot && parentId === null) && copy.parentId !== null) delete copy.priority
    return copy
  })
  // Roots go in a row at `at`; the siblings after them move down.
  const rootCopies = clip.roots.map((root) => fresh.get(root) ?? '')
  const ordered = [...siblings.slice(0, at).map((item) => item.id), ...rootCopies, ...siblings.slice(at).map((item) => item.id)]
  const order = new Map(ordered.map((id, index) => [id, index]))
  const next = [...items, ...copies].map((item) => (order.has(item.id) ? { ...item, order: order.get(item.id) ?? item.order } : item))
  return { items: next, added: rootCopies }
}

/** Copies of calendar activities for pasting: new ids, not started, linked to the same Plan step unless it was a one-off. */
export function copyBlock(block: TimeBlock, plan: PlanItem[], at: { date: string; startMinutes: number }): TimeBlock {
  const item = block.planItemId ? plan.find((entry) => entry.id === block.planItemId) : undefined
  const now = new Date().toISOString()
  const copy: TimeBlock = {
    ...block,
    id: createId(),
    date: at.date,
    startMinutes: at.startMinutes,
    status: 'open',
    plannedBlockId: undefined,
    finishedEarly: undefined,
    createdAt: now,
    updatedAt: now,
  }
  // A one-off made on the calendar gets its own copy in the Plan; a Plan step gets another session.
  if (!item || (item.origin === 'calendar' && !item.parentId)) delete copy.planItemId
  return copy
}

/** Plain text for other apps: one line per activity, indented by level. */
export function clipText(clip: Clip): string {
  if (clip.kind === 'blocks') return clip.blocks.map((block) => block.title).join('\n')
  const lines: string[] = []
  const walk = (id: string, depth: number) => {
    const item = clip.items.find((entry) => entry.id === id)
    if (!item) return
    lines.push(`${'  '.repeat(depth)}${item.title}`)
    for (const child of childrenOf(clip.items, id)) walk(child.id, depth + 1)
  }
  for (const root of clip.roots) walk(root, 0)
  return lines.join('\n')
}

/**
 * Text pasted from elsewhere (a list in Notes, an email): each line an activity, indenting making
 * steps of the line above, up to three levels. Bullets and numbers are dropped.
 */
export function clipFromText(text: string): Extract<Clip, { kind: 'plan' }> | null {
  const rows = text
    .replace(/\t/g, '  ')
    .split(/\r?\n/)
    .map((line) => ({ indent: line.length - line.trimStart().length, title: line.trim().replace(/^([-*•‣◦–]|\d+[.)]|\[[ xX]?\])\s+/, '').trim() }))
    .filter((row) => row.title)
  if (rows.length === 0) return null
  const items: PlanItem[] = []
  const roots: string[] = []
  const stack: { indent: number; id: string }[] = []
  const now = new Date().toISOString()
  for (const row of rows) {
    while (stack.length && stack[stack.length - 1].indent >= row.indent) stack.pop()
    while (stack.length >= MAX_PLAN_LEVEL) stack.pop()
    const parent = stack[stack.length - 1]
    const item: PlanItem = {
      id: createId(),
      title: row.title.slice(0, 200),
      parentId: parent?.id ?? null,
      order: items.filter((entry) => entry.parentId === (parent?.id ?? null)).length,
      durationMinutes: MIN_DURATION * 6,
      done: false,
      createdAt: now,
      origin: 'plan',
    }
    items.push(item)
    if (!parent) roots.push(item.id)
    stack.push({ indent: row.indent, id: item.id })
  }
  return { kind: 'plan', roots, items }
}
