import { minutesSpent, wasDone } from './history'
import { formatLength } from './time'
import type { PlanItem, TimeBlock } from './types'

/** Asked in the notes of every activity on the calendar; the answers feed Insights. */
export const IMPROVE_QUESTION = 'How can the experience be improved?'

export interface ImproveAnswer {
  blockId: string
  date: string
  startMinutes: number
  durationMinutes: number
  text: string
  /** What else was logged that time, such as what was measured. */
  notes?: string
}

/** One activity with at least one answer, over all the times it was on the calendar. */
export interface ImproveActivity {
  key: string
  title: string
  emoji?: string
  itemId?: string
  /** Latest first. */
  answers: ImproveAnswer[]
  /** What the calendar shows about it, in words. */
  facts: string[]
  overruns: { count: number; average: number }
  moves: number
  /** Changes whenever an answer does, so a saved summary is known to be out of date. */
  signature: string
}

export interface Improvement {
  summary: string
  tips: string[]
}

const times = (count: number) => (count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`)

/** Activities with answers, the one written about last first. */
export function activitiesToImprove(blocks: TimeBlock[], plan: PlanItem[]): ImproveActivity[] {
  const items = new Map(plan.map((item) => [item.id, item]))
  const groups = new Map<string, { title: string; item?: PlanItem; blocks: TimeBlock[] }>()
  for (const block of blocks) {
    const item = block.planItemId ? items.get(block.planItemId) : undefined
    const title = item?.title ?? block.title
    // Something put straight on the calendar has a new Plan item each time: its name is what it has in common.
    const key = item && item.origin !== 'calendar' ? `item:${item.id}` : `title:${title.trim().toLowerCase()}`
    const group = groups.get(key) ?? { title, item, blocks: [] }
    group.blocks.push(block)
    groups.set(key, group)
  }
  const isDone = wasDone(blocks)
  const found: ImproveActivity[] = []
  for (const [key, group] of groups) {
    const answers = group.blocks
      .flatMap((block) => (block.improve?.trim() ? [
              {
                blockId: block.id,
                date: block.date,
                startMinutes: block.startMinutes,
                durationMinutes: block.durationMinutes,
                text: block.improve.trim(),
                ...(block.notes?.trim() ? { notes: block.notes.trim() } : {}),
              },
            ] : []))
      .sort((a, b) => b.date.localeCompare(a.date) || b.startMinutes - a.startMinutes)
    if (answers.length === 0) continue
    // Older saves have a copy of a planned one that was done: it's the same time, not another.
    const own = group.blocks.filter((block) => !block.plannedBlockId)
    const done = group.blocks.filter(isDone)
    const over = own.filter((block) => block.overrunMinutes)
    const average = over.length ? Math.round(over.reduce((sum, block) => sum + (block.overrunMinutes ?? 0), 0) / over.length) : 0
    const moves = own.reduce((sum, block) => sum + (block.moves ?? 0), 0)
    found.push({
      key,
      title: group.title,
      emoji: group.item?.emoji,
      itemId: group.item?.id,
      answers,
      facts: [
        done.length ? `Done ${times(done.length)}, ${formatLength(minutesSpent(done))}${done.length > 1 ? ' in all' : ''}` : '',
        over.length ? `ran over ${times(over.length)}${over.length > 1 ? `, by ${average} min on average` : `, by ${average} min`}` : '',
        moves ? `moved ${times(moves)}` : '',
      ].filter(Boolean),
      overruns: { count: over.length, average },
      moves,
      signature: JSON.stringify([group.title, ...answers.map((answer) => [answer.date, answer.text, ...(answer.notes ? [answer.notes] : [])])]),
    })
  }
  return found.sort((a, b) => b.answers[0].date.localeCompare(a.answers[0].date) || b.answers[0].startMinutes - a.answers[0].startMinutes)
}

/** What answers tend to be about, for a summary without a hosted model. */
const THEMES: { about: string; words: RegExp; tip: string }[] = [
  { about: 'starting earlier', words: /\b(earlier|too late|started late)\b/i, tip: 'Schedule it earlier in the day.' },
  { about: 'starting later', words: /\b(start(ed)? later|later in the day|too early)\b/i, tip: 'Schedule it later in the day.' },
  { about: 'needing more time', words: /\b(more time|longer|rushed|too short|ran out of time)\b/i, tip: 'Give it more time.' },
  { about: 'keeping it shorter', words: /\b(shorter|too long|less time|dragged)\b/i, tip: 'Make it shorter, or split it in two.' },
  { about: 'distractions', words: /\b(phone|distract\w*|notifications?|interrupt\w*|noise|noisy|quiet\w*)\b/i, tip: 'Remove distractions before you start.' },
  { about: 'getting ready beforehand', words: /\b(prepar\w*|prep|beforehand|in advance|night before|lay out|set up)\b/i, tip: 'Get what you need ready beforehand.' },
  { about: 'energy', words: /\b(tired|sleepy?|energy|exhausted|breaks?|hungry)\b/i, tip: 'Do it when you have more energy, or take a break first.' },
  { about: 'doing it with someone', words: /\b(with (a |my )?(friend|partner|someone|others)|together|company)\b/i, tip: 'Do it with someone.' },
]

/** A summary worked out from the words in the answers and the calendar, without a hosted model. */
export function localImprovement(activity: ImproveActivity): Improvement {
  const { answers, overruns, moves } = activity
  const themes = THEMES.map((theme) => ({ ...theme, count: answers.filter((answer) => theme.words.test(answer.text)).length }))
    .filter((theme) => theme.count > 0)
    .sort((a, b) => b.count - a.count)
  const top = themes[0]
  const summary =
    top && answers.length > 1
      ? `You wrote about ${top.about} in ${top.count} of ${answers.length} answers.`
      : `${answers.length > 1 ? 'Your latest idea' : 'Your idea'}: “${answers[0].text}”`
  const tips = themes.slice(0, 3).map((theme) => theme.tip)
  if (overruns.count > 1) tips.push(`Plan about ${Math.max(5, Math.ceil(overruns.average / 5) * 5)} more minutes: it ran over ${times(overruns.count)}.`)
  if (moves > 2) tips.push(`Try another time of day: it was moved ${times(moves)}.`)
  return { summary, tips }
}
