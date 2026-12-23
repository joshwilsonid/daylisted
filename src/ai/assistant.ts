import type { AssistantAction, BlockPatch } from '../domain/assistantActions'
import { addDaysISO, formatClock, parseISODate, todayISO } from '../domain/time'
import { DAY_MINUTES, MIN_DURATION, type BlockStatus, type TimeBlock, type Track } from '../domain/types'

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
  /** Earlier messages in this chat, oldest first, not including the new one. */
  history: AssistantTurn[]
  message: string
}

export interface AssistantPrompt {
  prompt: string
  /** Short ids shown to the model (e1, e2…) mapped to real block ids. */
  refs: Map<string, string>
}

export interface AssistantResult {
  reply: string
  actions: AssistantAction[]
  /** Changes the model asked for that failed the checks and were not made. */
  rejected: number
}

const HISTORY_TURNS = 12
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
- Never worry about overlaps: the app keeps one activity at a time by splitting or moving later plans itself.
- If the user is stuck or procrastinating on something, add a 10-minute planned starter step at the next free time today and encourage them in one sentence.
- For a question about the calendar, answer from the events listed and make no changes.
- Ask one short question and make no changes only when you truly cannot tell what to do, such as two different events matching where the choice matters.

Fields:
- date: YYYY-MM-DD. startTime: 24-hour HH:MM. durationMinutes: whole minutes, at least ${MIN_DURATION}.
- For "add", fill in track, date, title, startTime, durationMinutes and status. id is null.
- For "delete", fill in only id.

Reply:
- One or two short, friendly sentences saying exactly what you changed, or answering the question.
- Use 12-hour times such as 5:00 PM. Name the day when it is not the day being viewed. Never mention ids, tracks or JSON.

Respond with JSON only, in this shape:
{"reply": string, "actions": [{"type": "add"|"update"|"delete", "id": string|null, "track": "planned"|"actual"|null, "date": string|null, "title": string|null, "startTime": string|null, "durationMinutes": number|null, "status": "planned"|"done"|"cancelled"|null, "notes": string|null}]}`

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
      `  ${ref} | ${hhmm(block.startMinutes)}-${hhmm(block.startMinutes + block.durationMinutes)} (${block.durationMinutes} min) | ${block.track} | ${block.title} | ${STATUS_TO_MODEL[block.status]}${notes}`,
    )
  }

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
      },
    }
  }

  const id = typeof raw.id === 'string' ? refs.get(raw.id.trim()) : undefined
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
  return Object.keys(patch).length > 0 ? { kind: 'update', id, patch } : null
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
