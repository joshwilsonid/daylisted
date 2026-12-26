import { isFixed, isUnfinishedPlan, touchBlock } from './blocks'
import { nextGoalColour } from './colours'
import { childrenOf, levelOf, moveItem, planStatus, waitingOn } from './plan'
import { DEFAULT_PRIORITY } from './priority'
import { setRepeat } from './repeat'
import { DAY_END, DAY_START, freeGaps, pathOf, planDay, planningStart } from './scheduling'
import type { Recurrence } from './tasks'
import { isUnnamed } from './suggest'
import { addDaysISO, formatShortDate, nowMinutes, parseISODate, shortClock, todayISO } from './time'
import { MAX_PLAN_LEVEL, type AppData, type TimeBlock } from './types'
import { planPriority, rootOf } from './universal'
import { isUnknownGoal, unknownMilestone } from './unknown'

/** Something done for you: the new data, what to say, and a key so it's never done twice. */
export interface Automation {
  data: AppData
  text: string
  keys: string[]
}

const norm = (title: string) => title.trim().toLowerCase()
/** Names the app gives before you do: they say nothing about what it is. */

export const colourKey = (goalId: string) => `colour:${goalId}`
export const repeatKey = (title: string) => `repeat:${norm(title)}`

/** Give goals (with anything under them) that have no colour one of their own. */
export function colourGoals(data: AppData, done: ReadonlySet<string>): Automation | null {
  const plan = data.plan ?? []
  const roots = childrenOf(plan, null)
  const bare = roots.filter((goal) => !goal.color && !isUnknownGoal(goal) && childrenOf(plan, goal.id).length > 0 && !done.has(colourKey(goal.id)))
  if (bare.length === 0) return null
  const used = roots.flatMap((goal) => (goal.color ? [goal.color] : []))
  const given = new Map<string, string>()
  for (const goal of bare) {
    const colour = nextGoalColour(used)
    used.push(colour)
    given.set(goal.id, colour)
  }
  return {
    data: { ...data, plan: plan.map((item) => (given.has(item.id) ? { ...item, color: given.get(item.id) } : item)) },
    text: bare.length === 1 ? `Gave “${bare[0].title}” its own colour.` : `Gave ${bare.length} goals their own colours.`,
    keys: bare.map((goal) => colourKey(goal.id)),
  }
}

/**
 * An activity added on the calendar (or from the AI prompt, so its goal is Unknown) with the same name as a step in the Plan goes where that one is:
 * as time spent on it, or as a new step beside it when that one is already finished.
 */
export function fileByTitle(data: AppData, done: ReadonlySet<string>): Automation | null {
  const plan = data.plan ?? []
  const lastUsed = (id: string) =>
    data.blocks.reduce((latest, block) => (block.planItemId === id && block.date > latest ? block.date : latest), '')
  const unknown = unknownMilestone(plan)
  for (const item of [...childrenOf(plan, null), ...(unknown ? childrenOf(plan, unknown.id) : [])]) {
    const key = `file:${item.id}`
    if (item.origin !== 'calendar' || item.repeat || done.has(key) || isUnnamed(item.title)) continue
    if (childrenOf(plan, item.id).length > 0) continue
    const [match] = plan
      .filter((step) => step.id !== item.id && step.parentId && step.parentId !== unknown?.id && !step.repeat && norm(step.title) === norm(item.title) && levelOf(plan, step.id) === MAX_PLAN_LEVEL)
      .sort((a, b) => lastUsed(b.id).localeCompare(lastUsed(a.id)))
    if (!match) continue
    const own = data.blocks.filter((block) => block.planItemId === item.id)
    const finished = planStatus(plan, data.blocks, match.id) === 'done'
    const text = `Filed “${item.title}” under ${pathOf(plan, match.id).join(' › ')}.`
    if (!finished || (!match.done && own.every((block) => block.status === 'done'))) {
      if (waitingOn(plan, data.blocks, match.id)) continue
      return {
        data: {
          ...data,
          plan: plan.filter((entry) => entry.id !== item.id),
          blocks: data.blocks.map((block) => (block.planItemId === item.id ? { ...block, planItemId: match.id } : block)),
        },
        text,
        keys: [key],
      }
    }
    // A finished step stays finished. In an ordered list a new one would have to wait, so leave it.
    const parent = plan.find((entry) => entry.id === match.parentId)
    if (!parent || parent.ordered) continue
    return { data: { ...data, plan: moveItem(plan, item.id, parent.id, childrenOf(plan, parent.id).length) }, text, keys: [key] }
  }
  return null
}

/** How many times in a row makes a habit, and how close together the start times have to be. */
const HABIT_TIMES = 3
const HABIT_SPREAD = 30

/**
 * Done at about the same time three days running, or on the same weekday three weeks running, up to
 * today: it repeats from now on. Three days that were all weekdays repeat on weekdays only.
 */
export function repeatHabits(data: AppData, done: ReadonlySet<string>, now = new Date()): Automation | null {
  const plan = data.plan ?? []
  const today = todayISO(now)
  const repeating = new Set(plan.filter((item) => item.repeat).map((item) => norm(item.title)))
  for (const block of data.blocks) {
    const title = norm(block.title)
    if (block.date !== today || block.status !== 'done' || isUnnamed(title) || repeating.has(title) || done.has(repeatKey(title))) continue
    const item = plan.find((entry) => entry.id === block.planItemId)
    if (!item || childrenOf(plan, item.id).length > 0 || plan.some((entry) => entry.id === item.parentId && entry.ordered)) continue
    // Already planned again by hand: leave it to them.
    if (data.blocks.some((entry) => entry.date > today && entry.status !== 'skipped' && norm(entry.title) === title)) continue
    const ran = (step: number) =>
      Array.from({ length: HABIT_TIMES - 1 }, (_, index) => addDaysISO(today, -step * (index + 1))).every((date) =>
        data.blocks.some(
          (entry) => entry.date === date && entry.status === 'done' && norm(entry.title) === title && Math.abs(entry.startMinutes - block.startMinutes) <= HABIT_SPREAD,
        ),
      )
    const weekday = (offset: number) => parseISODate(addDaysISO(today, offset)).getDay()
    const working = [0, -1, -2].every((offset) => weekday(offset) >= 1 && weekday(offset) <= 5)
    const daily = ran(1)
    if (!daily && !ran(7)) continue
    const rule: Recurrence = daily
      ? working
        ? { every: 1, unit: 'week', weekdays: [1, 2, 3, 4, 5] }
        : { every: 1, unit: 'day', weekdays: [] }
      : { every: 1, unit: 'week', weekdays: [weekday(0)] }
    const often = daily ? (working ? 'every weekday' : 'every day') : 'every week'
    return {
      data: { ...data, ...setRepeat(data.blocks, plan, item.id, rule, today) },
      text: `You’ve done “${block.title}” three ${daily ? 'days' : 'weeks'} running, so it now repeats ${often}.`,
      keys: [repeatKey(title)],
    }
  }
  return null
}

/** Unfinished plans come along for this many days; anything older waits in Missed. */
const CARRY_DAYS = 3

/**
 * A new day: what wasn't finished in the last few days moves into today's free time, most important
 * first, then the rest of the day is filled as Plan my day does. Nothing already planned moves.
 */
export function startDay(data: AppData, now = new Date()): { data: AppData; carried: number; planned: number } {
  const plan = data.plan ?? []
  const today = todayISO(now)
  // Opened early: the day still starts at its usual time.
  const at = new Date(now)
  if (nowMinutes(now) < DAY_START) at.setHours(Math.floor(DAY_START / 60), DAY_START % 60, 0, 0)
  const from = planningStart(today, at)
  const priority = (block: TimeBlock) => {
    const root = block.planItemId ? rootOf(plan, block.planItemId) : undefined
    return root ? planPriority(root) : DEFAULT_PRIORITY
  }
  const repeats = new Set(plan.filter((item) => item.repeat).map((item) => item.id))
  const left = data.blocks
    .filter(
      (block) =>
        block.date < today &&
        block.date >= addDaysISO(today, -CARRY_DAYS) &&
        isUnfinishedPlan(block) &&
        !isFixed(block) &&
        !(block.planItemId && repeats.has(block.planItemId)),
    )
    .sort((a, b) => priority(b) - priority(a) || a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  let blocks = data.blocks
  let carried = 0
  for (const block of left) {
    const gap = freeGaps(blocks, today, from, DAY_END).find((slot) => slot.end - slot.start >= block.durationMinutes)
    if (!gap) continue
    carried += 1
    blocks = blocks.map((entry) =>
      entry.id === block.id ? touchBlock(entry, { date: today, startMinutes: gap.start, status: 'open', moves: (entry.moves ?? 0) + 1 }, now) : entry,
    )
  }
  const day = planDay(blocks, plan, today, at)
  if (carried === 0 && day.placed.length === 0) return { data, carried: 0, planned: 0 }
  return { data: { ...data, blocks: day.blocks }, carried, planned: day.placed.length }
}

/** What a new day's changes amount to, in words. */
export function describeDay(carried: number, planned: number): string {
  const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`
  const parts = [
    carried ? `brought over ${many(carried, 'unfinished activity', 'unfinished activities')}` : '',
    planned ? `planned ${many(planned, 'step', 'steps')}` : '',
  ].filter(Boolean)
  return parts.length ? `New day: ${parts.join(' and ')}.` : 'It’s a new day: showing today.'
}

/**
 * What a change moved, split, joined or fixed besides the activities the user changed themselves
 * (`mine`), in one line. `asked` is what the user's change alone gave, before the app settled it.
 */
export function describeShifts(before: AppData, asked: AppData, after: AppData, mine: ReadonlySet<string> = new Set()): string | null {
  const old = new Map(before.blocks.map((block) => [block.id, block]))
  const now = new Map(after.blocks.map((block) => [block.id, block]))
  const parts: string[] = []

  const split = before.blocks.find((block) => {
    const kept = now.get(block.id)
    return (
      kept &&
      !mine.has(block.id) &&
      kept.durationMinutes < block.durationMinutes &&
      after.blocks.some((entry) => !old.has(entry.id) && entry.planItemId === block.planItemId && entry.title === block.title && entry.date === block.date)
    )
  })
  if (split) parts.push(`split “${split.title}” around it`)

  const moved = after.blocks
    .filter((block) => {
      const was = old.get(block.id)
      return was && !mine.has(block.id) && isUnfinishedPlan(block) && (was.date !== block.date || was.startMinutes !== block.startMinutes)
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  const when = (block: TimeBlock) => (block.date === old.get(block.id)?.date ? shortClock(block.startMinutes) : `${formatShortDate(block.date)}, ${shortClock(block.startMinutes)}`)
  if (moved.length > 2) parts.push(`moved ${moved.length} activities to make room`)
  else if (moved.length) parts.push(`moved ${moved.map((block) => `“${block.title}” to ${when(block)}`).join(' and ')}`)

  const joined = before.blocks.find(
    (block) =>
      !now.has(block.id) &&
      asked.blocks.some((entry) => {
        const grown = now.get(entry.id)
        return grown && entry.id !== block.id && !mine.has(entry.id) && norm(entry.title) === norm(block.title) && grown.durationMinutes > (old.get(entry.id)?.durationMinutes ?? Infinity)
      }),
  )
  if (joined) parts.push(`joined “${joined.title}” into one`)

  const text = parts.join(', and ')
  return text ? `${text[0].toUpperCase()}${text.slice(1)}.` : null
}

/** Activities the app fixed because of their title in this change. */
export function fixedByTitle(asked: AppData, after: AppData): TimeBlock[] {
  const before = new Map(asked.blocks.map((block) => [block.id, block]))
  return after.blocks.filter((block) => block.fixed && before.has(block.id) && before.get(block.id)?.fixed === undefined)
}

/**
 * Take back one change, wherever things have got to since: whatever it altered, added or removed goes
 * back to how it was, and everything else stays as it is now.
 */
export function revertChange(current: AppData, before: AppData, after: AppData): AppData {
  const back = <T extends { id: string }>(now: T[], was: T[], then: T[]): T[] => {
    const old = new Map(was.map((entry) => [entry.id, entry]))
    const made = new Map(then.map((entry) => [entry.id, entry]))
    const changed = (id: string) => old.get(id) !== made.get(id)
    const kept = now.filter((entry) => !(changed(entry.id) && !old.has(entry.id))).map((entry) => (changed(entry.id) ? (old.get(entry.id) ?? entry) : entry))
    const present = new Set(kept.map((entry) => entry.id))
    return [...kept, ...was.filter((entry) => !made.has(entry.id) && !present.has(entry.id))]
  }
  // A goal or milestone made then but used since (Unknown, say) stays for what's in it now.
  let plan = back(current.plan ?? [], before.plan ?? [], after.plan ?? [])
  for (;;) {
    const ids = new Set(plan.map((item) => item.id))
    const needed = new Set(plan.flatMap((item) => (item.parentId && !ids.has(item.parentId) ? [item.parentId] : [])))
    const parents = (current.plan ?? []).filter((item) => needed.has(item.id))
    if (parents.length === 0) break
    plan = [...plan, ...parents]
  }
  return {
    ...current,
    blocks: back(current.blocks, before.blocks, after.blocks),
    plan,
    reflections: before.reflections === after.reflections ? current.reflections : before.reflections,
  }
}

