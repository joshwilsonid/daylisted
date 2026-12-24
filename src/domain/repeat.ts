import { createBlock } from './blocks'
import { normalizeRecurrence, occursOn, type Recurrence } from './tasks'
import { addDaysISO, todayISO } from './time'
import { DAY_MINUTES, type PlanItem, type TimeBlock } from './types'

/** How far ahead repeats are put on the calendar, so the week view and planning can see them. */
export const REPEAT_DAYS_AHEAD = 13

const occupies = (block: TimeBlock) => block.status !== 'skipped'

/** The first start at or after `start` on `date` where `duration` fits without overlapping anything. */
function freeStart(blocks: TimeBlock[], date: string, start: number, duration: number): number {
  const day = blocks.filter((block) => block.date === date && occupies(block)).sort((a, b) => a.startMinutes - b.startMinutes)
  let at = start
  for (const block of day) {
    if (block.startMinutes >= at + duration) break
    if (block.startMinutes + block.durationMinutes > at) at = block.startMinutes + block.durationMinutes
  }
  return at + duration <= DAY_MINUTES ? at : start
}

/**
 * Keep repeating activities filled in on the calendar up to two weeks ahead. Each repeat copies the
 * time and length of its most recent one, moving later that day if something is already there.
 * A repeat that was deleted stays deleted: days already filled are never filled again. An activity
 * with nothing left on the calendar stops repeating.
 */
export function fillRepeats(
  blocks: TimeBlock[],
  plan: PlanItem[],
  today = todayISO(),
): { blocks: TimeBlock[]; plan: PlanItem[]; changed: boolean } {
  const until = addDaysISO(today, REPEAT_DAYS_AHEAD)
  let changed = false
  let nextBlocks = blocks
  const nextPlan = plan.map((item) => {
    if (!item.repeat) return item
    const own = nextBlocks.filter((block) => block.planItemId === item.id && occupies(block))
    if (own.length === 0) {
      changed = true
      return { ...item, repeat: undefined }
    }
    if (item.repeat.filledThrough >= until) return item
    const template = own.reduce((latest, block) => (block.date > latest.date ? block : latest))
    const added: TimeBlock[] = []
    for (let date = addDaysISO(item.repeat.filledThrough, 1); date <= until; date = addDaysISO(date, 1)) {
      if (!occursOn(item.repeat.rule, item.repeat.startDate, date)) continue
      if (own.some((block) => block.date === date)) continue
      const start = freeStart([...nextBlocks, ...added], date, template.startMinutes, template.durationMinutes)
      added.push({
        ...createBlock({
          date,
          track: 'planned',
          title: item.title,
          startMinutes: start,
          durationMinutes: template.durationMinutes,
          status: 'open',
          planItemId: item.id,
          source: 'manual',
          exact: true,
        }),
        repeated: true,
      })
    }
    nextBlocks = [...nextBlocks, ...added]
    changed = true
    return { ...item, repeat: { ...item.repeat, filledThrough: until } }
  })
  return changed ? { blocks: nextBlocks, plan: nextPlan, changed } : { blocks, plan, changed }
}

/**
 * Set or clear an activity's repeat rule, counting from `fromDate` (the day of the one being edited).
 * Repeats already filled in after that day that are still untouched go, and are filled in again by the new rule.
 */
export function setRepeat(
  blocks: TimeBlock[],
  plan: PlanItem[],
  itemId: string,
  rule: Recurrence | null,
  fromDate: string,
): { blocks: TimeBlock[]; plan: PlanItem[] } {
  const nextBlocks = blocks.filter(
    (block) => !(block.planItemId === itemId && block.repeated && block.status === 'open' && block.date > fromDate),
  )
  const nextPlan = plan.map((item) =>
    item.id === itemId
      ? { ...item, repeat: rule ? { rule: normalizeRecurrence(rule, fromDate), startDate: fromDate, filledThrough: fromDate } : undefined }
      : item,
  )
  return { blocks: nextBlocks, plan: nextPlan }
}
