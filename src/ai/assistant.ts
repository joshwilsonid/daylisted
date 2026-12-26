import type { AssistantAction, BlockPatch } from '../domain/assistantActions'
import { addDaysISO, formatClock, parseISODate, todayISO } from '../domain/time'
import { levelOf, planStatus } from '../domain/plan'
import { clampPriority } from '../domain/priority'
import { DAY_MINUTES, MIN_DURATION, type BlockStatus, type PlanItem, type TimeBlock, type Track } from '../domain/types'
import { planPriority } from '../domain/universal'

export interface AssistantTurn {
  role: 'user' | 'assistant'
  text: string
}

export interface AssistantRequest {
  /** The real date today. */
  today: string
  /** The day the user is looking at. */
  viewing: string
  nowMinutes: number
  blocks: TimeBlock[]
  /** Goals, milestones and steps; the calendar's steps come from here. */
  plan?: PlanItem[]
  /** Earlier messages in this chat, oldest first, not including the new one. */
  history: AssistantTurn[]
  message: string
}

export interface AssistantPrompt {
  prompt: string
  /** Short ids shown to the model (e1, e2… for activities, p1, p2… for Plan items) mapped to real ids. */
  refs: Map<string, string>
}

export interface AssistantResult {
  reply: string
  actions: AssistantAction[]
  /** Changes the model asked for that failed the checks and were not made. */
  rejected: number
}

const HISTORY_TURNS = 12
/** At most this many Plan lines go in the prompt; done items are left out first. */
const PLAN_LINES = 250
const DAYS_BEFORE = 1
const DAYS_AFTER = 7

const STATUS_FROM_MODEL: Record<string, BlockStatus> = {
  planned: 'open',
  // Older replies may still say in_progress: it's simply planned; the clock shows it as under way.
  in_progress: 'open',
  done: 'done',
  cancelled: 'skipped',
}

const STATUS_TO_MODEL: Record<BlockStatus, string> = {
  open: 'planned',
  in_progress: 'planned',
  done: 'done',
  skipped: 'cancelled',
}

const INSTRUCTIONS = `You are the personal assistant inside Daylisted, a day planner. Read the user's latest message, change their calendar to match it, and reply briefly.

The calendar:
- Every event is on the "planned" track (what the user intends to do) or the "actual" track (what they really did).
- Every event has a status: planned, done or cancelled. An event is under way while the current time is inside it; there is no separate status for that.
- The user calls each calendar entry an "activity". In your reply always say activity or activities, never event(s) or block(s).
- Existing events are listed below with short ids (e1, e2, ...). Refer to them only by those ids and never invent one.

How to act:
- Do everything the message asks, even several things at once.
- To move, rename, shorten, lengthen or re-status an event, use "update" with its id and fill in only the fields that change. Leave every other field null.
- "Cancel", "skip" or "not doing" means update the status to cancelled. Delete only when the user says delete or remove.
- Something the user says they already did goes on the actual track with status done. Something they intend to do goes on the planned track with status planned.
- "Mark X done" or "I finished X" for a planned event: update that event's status to done. Do not add a separate actual event for it.
- Pushing an event that is under way to later ("do the rest after lunch", "move it to 4"): just update its date/startTime. The app keeps the time already spent as a done event and shortens the moved one itself; do not add or shorten anything for that.
- "I started X" or "working on X now": move that event's startTime to now (keep its length), so it is under way.
- Only one activity happens at a time. For a break or interruption ("quickly checking the bins", "had a call in the middle of the build"), just add the new activity at its time. The app splits whatever it lands on around it and moves later plans along; do not split, shorten or move anything yourself for that.
- Infer missing details instead of asking:
  - Length: a realistic length for the activity, in 5-minute steps. Most things are short: 5 minutes for a tiny job (check the bins, send a message, take a pill), 10-15 for a quick task, 30 for a call or a walk, 45 for a meal, 60 for exercise or focused work.
  - Time: the time the user gives; otherwise a sensible one (morning 09:00, lunch 12:30, afternoon 14:00, evening 19:00), moved to the next free gap so it does not overlap other planned events.
  - Day: words like "tomorrow", "Friday" or "the 23rd" counted from today; if no day is named, the day being viewed.
  - Which event: the closest match by title and day, preferring the day being viewed, then today, then the soonest upcoming one.
- "Shorten X by 15 minutes" changes only its length. "Push everything after 3pm back an hour" updates each affected event.
- An activity is either fixed or provisional. Fixed means its time is set (an appointment, a meeting, a flight, or the user says "fixed", "can't move" or "has to be at"): the app never moves it and reminds the user. Set fixed to true for those and leave it null otherwise. "X can move" or "make X provisional": update it with fixed false.
- Never worry about overlaps: the app keeps one activity at a time by splitting or moving later plans itself.
- If the user is stuck or procrastinating on something, add a 10-minute planned starter step at the next free time today and encourage them in one sentence.
- For a question about the calendar, answer from the events listed and make no changes.

The Plan:
- The user's goals (level 1) break into milestones (level 2) and steps (level 3). They are listed below with ids p1, p2, ... Goals have a priority from 10 (most important, do first) down to 1 (whenever).
- Steps in an ordered list wait for the one before: they can't be marked done until it is, and the app keeps them after it.
- Only steps go on the calendar. Each Plan line says whether it is done, on the calendar (and when), or waiting.
- "Schedule", "put X on", "do X at 3" for something in the Plan: use "schedule" with its p id (a goal or milestone puts all its waiting steps on, one after another). Give date and startTime when the user says when; leave startTime null for the next free time. Never "add" a new activity for something that is already in the Plan.
- "Take X off the calendar", "unschedule X", "not today" for a Plan item: "unschedule" with its p id; it goes back to waiting.
- "Add X to my plan / goals", "X is a step of Y": "plan_add" with title, parent (the p id of the goal or milestone it belongs under, "unknown" when they don't say, or null only when they call it a goal), durationMinutes for a step and priority for a new goal.
- Treat every task the user mentions as a step. What you "add" to the calendar is filed as a step under a goal and milestone called Unknown; never ask which goal it belongs to.
- "Tick off X" for a Plan item not on the calendar: "plan_done" with its p id and status done (status planned to untick it).
- "Plan my day", "fill my afternoon": "plan_day" with date. The app fills free time with waiting steps by priority.
- "Change the priority of X": "plan_update" with its p id and priority. "Rename X" in the Plan: "plan_update" with title.
- Ask one short question and make no changes only when you truly cannot tell what to do, such as two different events matching where the choice matters.

Fields:
- date: YYYY-MM-DD. startTime: 24-hour HH:MM. durationMinutes: whole minutes, at least ${MIN_DURATION}.
- For "add", fill in track, date, title, startTime, durationMinutes and status; fixed if its time is set. id is null.
- For "delete", fill in only id.
- For "schedule", fill in id (a p id) and date; startTime if given.
- For "unschedule" and "plan_done", fill in id (a p id); plan_done also takes status.
- For "plan_add", fill in title and parent (a p id, "unknown" or null); durationMinutes for a step, priority for a goal.
- For "plan_update", fill in id (a p id) and the fields that change: title, priority, durationMinutes.
- For "plan_day", fill in date.

Reply:
- One or two short, friendly sentences saying exactly what you changed, or answering the question.
- Use 12-hour times such as 5:00 PM. Name the day when it is not the day being viewed. Never mention ids, tracks or JSON.

Respond with JSON only, in this shape:
{"reply": string, "actions": [{"type": "add"|"update"|"delete"|"schedule"|"unschedule"|"plan_add"|"plan_update"|"plan_done"|"plan_day", "id": string|null, "track": "planned"|"actual"|null, "date": string|null, "title": string|null, "startTime": string|null, "durationMinutes": number|null, "status": "planned"|"done"|"cancelled"|null, "notes": string|null, "parent": string|null, "priority": number|null, "fixed": boolean|null}]}`

export function buildAssistantPrompt(request: AssistantRequest): AssistantPrompt {
  const first = addDaysISO(request.today < request.viewing ? request.today : request.viewing, -DAYS_BEFORE)
  const last = addDaysISO(request.today > request.viewing ? request.today : request.viewing, DAYS_AFTER)
  const inRange = request.blocks
    .filter((block) => block.date >= first && block.date <= last)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes || a.track.localeCompare(b.track))

  const refs = new Map<string, string>()
  const lines: string[] = []
  let day = ''
  for (const block of inRange) {
    if (block.date !== day) {
      day = block.date
      lines.push(`${describeDay(day)}:`)
    }
    const ref = `e${refs.size + 1}`
    refs.set(ref, block.id)
    const notes = block.notes?.trim() ? ` | notes: ${block.notes.trim().replace(/\s+/g, ' ').slice(0, 120)}` : ''
    lines.push(
      `  ${ref} | ${hhmm(block.startMinutes)}-${hhmm(block.startMinutes + block.durationMinutes)} (${block.durationMinutes} min) | ${block.track} | ${block.title} | ${STATUS_TO_MODEL[block.status]}${block.fixed ? ' | fixed' : ''}${notes}`,
    )
  }

  const planLines = describePlan(request.plan ?? [], request.blocks, refs)

  const history = request.history
    .slice(-HISTORY_TURNS)
    .map((turn) => `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.text}`)

  const prompt = [
    INSTRUCTIONS,
    '',
    `Today: ${describeDay(request.today)}. Viewing: ${describeDay(request.viewing)}. Time now: ${hhmm(request.nowMinutes)} (${formatClock(request.nowMinutes)}).`,
    '',
    `Events from ${first} to ${last}:`,
    lines.length > 0 ? lines.join('\n') : '  (none)',
    '',
    'Plan:',
    planLines.length > 0 ? planLines.join('\n') : '  (empty)',
    '',
    'Conversation so far:',
    history.length > 0 ? history.join('\n') : '(this is the first message)',
    '',
    `Latest message from the user: ${request.message}`,
  ].join('\n')

  return { prompt, refs }
}

/** Read the model's JSON and keep only changes that make sense for this calendar. */
export function parseAssistantReply(text: string, refs: Map<string, string>, viewing: string): AssistantResult {
  const parsed = extractJson(text)
  if (!isRecord(parsed)) throw new Error('The assistant reply was not an object.')
  const reply = typeof parsed.reply === 'string' ? parsed.reply.trim() : ''
  const rawActions = Array.isArray(parsed.actions) ? parsed.actions : []

  const actions: AssistantAction[] = []
  let rejected = 0
  for (const raw of rawActions) {
    const action = isRecord(raw) ? toAction(raw, refs, viewing) : null
    if (action) actions.push(action)
    else rejected += 1
  }
  if (!reply && actions.length === 0) throw new Error('The assistant reply was empty.')
  return { reply, actions, rejected }
}

function toAction(raw: Record<string, unknown>, refs: Map<string, string>, viewing: string): AssistantAction | null {
  const type = raw.type
  const status = typeof raw.status === 'string' ? STATUS_FROM_MODEL[raw.status] : undefined
  const date = isISODate(raw.date) ? raw.date : undefined
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : undefined
  const startMinutes = parseTime(raw.startTime)
  const durationMinutes = parseDuration(raw.durationMinutes)
  const notes = typeof raw.notes === 'string' ? raw.notes : undefined

  const planRef = (value: unknown) => (typeof value === 'string' && value.trim().startsWith('p') ? refs.get(value.trim()) : undefined)
  const priority = typeof raw.priority === 'number' && Number.isFinite(raw.priority) ? clampPriority(Math.round(raw.priority)) : undefined
  if (type === 'plan_day') return { kind: 'plan_day', date: date ?? viewing }
  if (type === 'plan_add') {
    if (!title) return null
    if (typeof raw.parent === 'string' && raw.parent.trim().toLowerCase() === 'unknown') return { kind: 'plan_add', title, parentId: null, unknown: true, durationMinutes }
    const parent = raw.parent === null || raw.parent === undefined ? null : planRef(raw.parent)
    if (parent === undefined) return null
    return { kind: 'plan_add', title, parentId: parent, durationMinutes, priority }
  }
  if (type === 'schedule' || type === 'unschedule' || type === 'plan_done' || type === 'plan_update') {
    const planId = planRef(raw.id)
    if (!planId) return null
    if (type === 'schedule') return { kind: 'schedule', planId, date: date ?? viewing, startMinutes }
    if (type === 'unschedule') return { kind: 'unschedule', planId }
    if (type === 'plan_done') return { kind: 'plan_done', planId, done: raw.status !== 'planned' }
    if (!title && priority === undefined && durationMinutes === undefined) return null
    return { kind: 'plan_update', planId, title, priority, durationMinutes }
  }

  if (type === 'add') {
    const track: Track = raw.track === 'actual' ? 'actual' : 'planned'
    if (!title || startMinutes === undefined) return null
    const length = durationMinutes ?? 30
    if (startMinutes + length > DAY_MINUTES) return null
    return {
      kind: 'add',
      block: {
        track,
        date: date ?? viewing,
        title,
        startMinutes,
        durationMinutes: length,
        status: status ?? (track === 'actual' ? 'done' : 'open'),
        ...(notes ? { notes } : {}),
        ...(typeof raw.fixed === 'boolean' ? { fixed: raw.fixed } : {}),
      },
    }
  }

  const id = typeof raw.id === 'string' && raw.id.trim().startsWith('e') ? refs.get(raw.id.trim()) : undefined
  if (!id) return null
  if (type === 'delete') return { kind: 'delete', id }
  if (type !== 'update') return null

  const patch: BlockPatch = {}
  if (date) patch.date = date
  if (title) patch.title = title
  if (startMinutes !== undefined) patch.startMinutes = startMinutes
  if (durationMinutes !== undefined) patch.durationMinutes = durationMinutes
  if (status) patch.status = status
  if (notes !== undefined) patch.notes = notes
  if (typeof raw.fixed === 'boolean') patch.fixed = raw.fixed
  return Object.keys(patch).length > 0 ? { kind: 'update', id, patch } : null
}

/**
 * The Plan as indented lines with p ids: goals, their milestones and steps, each with its state.
 * Done goals are left out, and done items under open goals too when the list gets long.
 */
function describePlan(plan: PlanItem[], blocks: TimeBlock[], refs: Map<string, string>): string[] {
  const byParent = new Map<string | null, PlanItem[]>()
  for (const item of plan) byParent.set(item.parentId, [...(byParent.get(item.parentId) ?? []), item])
  for (const list of byParent.values()) list.sort((a, b) => a.order - b.order)
  const goals = (byParent.get(null) ?? []).filter((item) => planStatus(plan, blocks, item.id) !== 'done')
  goals.sort((a, b) => planPriority(b) - planPriority(a) || a.order - b.order)
  const total = plan.length
  const lines: string[] = []
  let count = 0
  const visit = (item: PlanItem, depth: number) => {
    if (lines.length >= PLAN_LINES) return
    const status = planStatus(plan, blocks, item.id)
    if (status === 'done' && depth > 0 && total > PLAN_LINES) return
    count += 1
    const ref = `p${count}`
    refs.set(ref, item.id)
    const level = levelOf(plan, item.id)
    const kind = level === 1 ? 'goal' : level === 2 ? 'milestone' : 'step'
    const children = byParent.get(item.id) ?? []
    const slot = blocks
      .filter((block) => block.planItemId === item.id && block.track === 'planned' && block.status !== 'skipped')
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)[0]
    const state =
      status === 'done' ? 'done' : slot ? `on the calendar ${slot.date} ${hhmm(slot.startMinutes)}` : children.length ? 'has waiting steps' : 'waiting'
    const extra = level === 1 ? ` | priority ${planPriority(item)}` : children.length === 0 ? ` | ${item.durationMinutes} min` : ''
    lines.push(`${'  '.repeat(depth + 1)}${ref} | ${kind} | ${item.title}${extra} | ${state}`)
    for (const child of children) visit(child, depth + 1)
  }
  for (const goal of goals) visit(goal, 0)
  return lines
}

function parseTime(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return undefined
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return undefined
  return hours * 60 + minutes
}

function parseDuration(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  const minutes = Math.round(value)
  return minutes >= MIN_DURATION && minutes <= DAY_MINUTES ? minutes : undefined
}

function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return todayISO(parseISODate(value)) === value
}

function describeDay(iso: string): string {
  return `${parseISODate(iso).toLocaleDateString('en-US', { weekday: 'long' })} ${iso}`
}

function hhmm(totalMinutes: number): string {
  const minutes = Math.max(0, Math.min(DAY_MINUTES, Math.round(totalMinutes)))
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const raw = fenced?.[1] ?? text
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error('No JSON object in the assistant reply.')
  return JSON.parse(raw.slice(start, end + 1)) as unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
