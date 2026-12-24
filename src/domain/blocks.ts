import {
  clampStart,
  createId,
  normalizeDuration,
  normalizeStart,
  rangesOverlap,
  snapUp,
} from './time'
import {
  DAY_MINUTES,
  MIN_DURATION,
  type BlockSource,
  type BlockStatus,
  type SnapMinutes,
  type TimeBlock,
  type Track,
} from './types'

export interface NewBlockInput {
  date: string
  track: Track
  title: string
  startMinutes: number
  durationMinutes: number
  status?: BlockStatus
  plannedBlockId?: string
  planItemId?: string
  notes?: string
  source?: BlockSource
  snapMinutes?: SnapMinutes
  exact?: boolean
  fixed?: boolean
}

export function createBlock(input: NewBlockInput, now = new Date()): TimeBlock {
  const snap = input.snapMinutes ?? 10
  const durationMinutes = normalizeDuration(input.durationMinutes)
  const startMinutes = input.exact
    ? clampStart(Math.round(input.startMinutes), durationMinutes)
    : normalizeStart(input.startMinutes, snap, durationMinutes)
  const stamp = now.toISOString()
  return {
    id: createId(),
    date: input.date,
    track: input.track,
    title: input.title.trim() || (input.track === 'actual' ? 'Logged activity' : 'New activity'),
    startMinutes,
    durationMinutes,
    status: input.status ?? (input.track === 'actual' ? 'done' : 'open'),
    plannedBlockId: input.plannedBlockId,
    ...(input.planItemId ? { planItemId: input.planItemId } : {}),
    notes: input.notes,
    source: input.source ?? 'manual',
    ...(input.fixed === undefined ? {} : { fixed: input.fixed }),
    createdAt: stamp,
    updatedAt: stamp,
  }
}

export function touchBlock(block: TimeBlock, patch: Partial<TimeBlock>, now = new Date()): TimeBlock {
  const durationMinutes = normalizeDuration(patch.durationMinutes ?? block.durationMinutes)
  const startMinutes = clampStart(patch.startMinutes ?? block.startMinutes, durationMinutes)
  return {
    ...block,
    ...patch,
    durationMinutes,
    startMinutes,
    title: (patch.title ?? block.title).trim() || block.title,
    updatedAt: now.toISOString(),
  }
}

/** Planned and not done or cancelled. */
export function isUnfinishedPlan(block: TimeBlock): boolean {
  return block.track === 'planned' && (block.status === 'open' || block.status === 'in_progress')
}

/** Its time is set: nothing may move it. Once it's done or cancelled that no longer matters. */
export function isFixed(block: TimeBlock): boolean {
  return block.fixed === true && isUnfinishedPlan(block)
}

export function blocksForDate(blocks: TimeBlock[], date: string): TimeBlock[] {
  return blocks
    .filter((block) => block.date === date)
    .sort((a, b) => a.startMinutes - b.startMinutes || a.track.localeCompare(b.track))
}

export function blocksForTrack(blocks: TimeBlock[], date: string, track: Track): TimeBlock[] {
  return blocksForDate(blocks, date).filter((block) => block.track === track)
}

export function findBlock(blocks: TimeBlock[], id: string): TimeBlock | undefined {
  return blocks.find((block) => block.id === id)
}

export function actualForPlanned(blocks: TimeBlock[], plannedId: string): TimeBlock | undefined {
  return blocks.find((block) => block.track === 'actual' && block.plannedBlockId === plannedId)
}

export function findNextFreeSlot(
  blocks: TimeBlock[],
  date: string,
  track: Track,
  fromMinutes: number,
  durationMinutes: number,
  snap: SnapMinutes,
): number {
  const duration = Math.max(MIN_DURATION, durationMinutes)
  let start = clampStart(snapUp(fromMinutes, snap), duration)
  const occupied = blocksForTrack(blocks, date, track)

  while (start + duration <= DAY_MINUTES) {
    const collision = occupied.some((block) =>
      rangesOverlap(start, duration, block.startMinutes, block.durationMinutes),
    )
    if (!collision) return start
    start += snap
  }

  return clampStart(DAY_MINUTES - duration, duration)
}

export interface LaidOutBlock {
  block: TimeBlock
  column: number
  columns: number
}

export function layoutTrack(blocks: TimeBlock[]): LaidOutBlock[] {
  const sorted = [...blocks].sort((a, b) => a.startMinutes - b.startMinutes || b.durationMinutes - a.durationMinutes)
  const result: LaidOutBlock[] = []
  let cluster: TimeBlock[] = []
  let clusterEnd = -1

  const flush = () => {
    if (cluster.length === 0) return
    const columnsEnd: number[] = []
    const placed: { block: TimeBlock; column: number }[] = []
    for (const block of cluster) {
      let column = columnsEnd.findIndex((end) => end <= block.startMinutes)
      if (column === -1) {
        column = columnsEnd.length
        columnsEnd.push(block.startMinutes + block.durationMinutes)
      } else {
        columnsEnd[column] = block.startMinutes + block.durationMinutes
      }
      placed.push({ block, column })
    }
    const columns = Math.max(1, columnsEnd.length)
    for (const item of placed) {
      result.push({ ...item, columns })
    }
    cluster = []
    clusterEnd = -1
  }

  for (const block of sorted) {
    if (cluster.length > 0 && block.startMinutes >= clusterEnd) flush()
    cluster.push(block)
    clusterEnd = Math.max(clusterEnd, block.startMinutes + block.durationMinutes)
  }
  flush()
  return result
}

export interface DayItem {
  id: string
  startMinutes: number
  durationMinutes: number
}

export interface PlacedItem<T extends DayItem> {
  item: T
  /** Left edge and width as percentages of the day column. */
  leftPct: number
  widthPct: number
  /** Stacking depth: items further in are drawn on top. */
  depth: number
}

/** Items starting within this many minutes of each other share a row side by side. */
export const SIDE_BY_SIDE_MINUTES = 30
/** How far each overlapping layer is indented. */
export const CASCADE_INDENT_PCT = 6

/**
 * Lay out a day the way desktop calendars do: items that start together sit
 * side by side; an item that starts later inside another is indented and drawn over it.
 */
export function layoutDay<T extends DayItem>(items: T[]): PlacedItem<T>[] {
  const sorted = [...items].sort(
    (a, b) => a.startMinutes - b.startMinutes || b.durationMinutes - a.durationMinutes || a.id.localeCompare(b.id),
  )
  const groups: { start: number; end: number; depth: number; items: T[] }[] = []

  for (const item of sorted) {
    const end = item.startMinutes + item.durationMinutes
    const shared = [...groups]
      .reverse()
      .find((group) => item.startMinutes - group.start < SIDE_BY_SIDE_MINUTES && item.startMinutes < group.end)
    if (shared) {
      shared.items.push(item)
      shared.end = Math.max(shared.end, end)
      continue
    }
    const under = groups.filter((group) => group.start < end && item.startMinutes < group.end)
    const depth = under.length === 0 ? 0 : Math.max(...under.map((group) => group.depth)) + 1
    groups.push({ start: item.startMinutes, end, depth, items: [item] })
  }

  return groups.flatMap((group) => {
    const left = Math.min(group.depth * CASCADE_INDENT_PCT, 60)
    const width = (100 - left) / group.items.length
    return group.items.map((item, index) => ({
      item,
      leftPct: left + index * width,
      widthPct: width,
      depth: group.depth,
    }))
  })
}
