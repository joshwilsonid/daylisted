import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createAiProvider, syncProviderBlocks } from '../ai/createProvider'
import { createHttpLlmClient } from '../ai/httpLlmClient'
import {
  fetchModelStatus,
  readSavedModelChoice,
  resolveModelChoice,
  saveModelChoice,
  type HostedModelOption,
  type ModelChoice,
} from '../ai/modelStatus'
import type { CoachResult, ParsedBlockDraft } from '../ai/types'
import {
  applyAssistantActions,
  revertAssistantChanges,
  type AssistantAction,
  type AssistantUndo,
} from '../domain/assistantActions'
import {
  blocksForDate,
  createBlock,
  findNextFreeSlot,
  touchBlock,
  isFixed,
  isUnfinishedPlan,
} from '../domain/blocks'
import { createSampleDay } from '../domain/seed'
import {
  completeTask as completeTaskOccurrence,
  dayProgress,
  createTask,
  describeRecurrence,
  patchTask,
  undoLastCompletion,
  type Recurrence,
  type RecurringTask,
} from '../domain/tasks'
import {
  colourGoals,
  colourKey,
  describeDay,
  describeShifts,
  fileByTitle,
  fixedByTitle,
  repeatHabits,
  repeatKey,
  revertChange,
  startDay,
} from '../domain/automation'
import { logKey, logPast, type Edited, type LoggedPast } from '../domain/logPast'
import { lastDay, loadAutomated, loadOnNow, saveAutomated, saveLastDay, saveOnNow } from '../storage/automationStore'
import { missedBlocks, upcomingBlocks } from '../domain/insights'
import { changeRepeatDays, changeRepeats, isSameSession, repeatFrom, setRepeat, startRepeat } from '../domain/repeat'
import { dropIn, REMINDER_LEAD, settleSchedule } from '../domain/fixed'
import { fitIn, makeRoom, resolveOverlaps } from '../domain/makeRoom'
import { clampPriority, DEFAULT_PRIORITY, withHighPriorityFirst } from '../domain/priority'
import { calendarReady, nextUnscheduledStep, planPriority, rootOf, syncUniversal, unscheduledRoots } from '../domain/universal'
import { copyBlock, pastePlan, type Clip } from '../domain/clipboard'
import { addUnknownStep } from '../domain/unknown'
import { canMove, childrenOf, leavesOf, levelOf, moveItem, newPlanItem, planStatus, predecessorsOf, subtreeIds, waitingOn } from '../domain/plan'
import { activityOn, extendOverruns, finishAtNow, restoreFinished, settleMove } from '../domain/reschedule'
import { summarizeDay } from '../domain/stats'
import { addDaysISO, createId, formatShortDate, nowMinutes, shortClock, todayISO } from '../domain/time'
import type {
  AppData,
  BlockStatus,
  DayFit,
  DayReflection,
  PlanItem,
  SnapMinutes,
  TimeBlock,
  Track,
  ZoomLevel,
} from '../domain/types'
import { DAY_MINUTES, MAX_PLAN_LEVEL, MIN_DURATION, ZOOM_STEPS } from '../domain/types'
import { clearSampleDay, loadOrSeed, saveData } from '../storage/localStorageAdapter'
import { loadHistory, saveHistory } from '../storage/historyStore'
import { liveSlots, moveItemSlots, placeSteps, planDay, putOff, rescheduleMissed } from '../domain/scheduling'

const UNDO_LIMIT = 100
const UNDO_GROUP_MS = 800

/** Marks slots of a ticked Plan item that were still to come, so they come off the calendar. */
const AHEAD_MARK = '\u0000ahead'

/** Something the app did by itself, and how to take it back. A new one with the same key replaces the old. */
export interface Notice {
  id: number
  key: string
  text: string
  /** Missing on a plain answer, which changed nothing. */
  undo?: () => void
  /** The activity it is about: it goes away once that one is finished. */
  about?: string
  /** Stays up until answered or dismissed: a question, or an answer too long to read in passing. */
  stays?: boolean
  /** Answers to a question it asks. */
  choices?: { label: string; run: () => void }[]
  /** Called when it is closed without an answer. */
  onClose?: () => void
}

/** Room for one more message: the oldest makes way, but one still waiting for an answer is kept. */
function withNotice(current: Notice[], notice: Notice): Notice[] {
  const next = [...current.filter((entry) => entry.key !== notice.key), notice]
  if (next.length <= MAX_NOTICES) return next
  const oldest = next.find((entry) => !entry.stays) ?? next[0]
  return next.filter((entry) => entry !== oldest)
}

/** At most this many at once; older ones make way. */
const MAX_NOTICES = 4
/** The assistant's latest answer or question. */
export const REPLY_KEY = 'assistant-reply'
/** Nothing is done automatically before this hour on a new day: late nights belong to the day before. */
const DAY_TURNS = 5 * 60

interface UpdateOptions extends Edited {
  /** false part-way through a drag: nothing else moves until it ends. */
  settle?: boolean
  /** Activities the user moved themselves, so not worth reporting. */
  mine?: string[]
  /** This change reports itself (or needs no report). */
  quiet?: boolean
  /** Something else done along the way, to say with it. */
  note?: string
  /** Groups the message with others like it. */
  key?: string
}

/** What one change was asked to do, to compare with what it ended up doing. */
interface ChangeReport {
  /** Where Undo goes back to. */
  base: AppData
  current: AppData
  asked: AppData
  options: UpdateOptions
  /** What editing the past logged. */
  past?: LoggedPast
}

export interface ToastMessage {
  id: number
  text: string
  /** Shown as an Undo button; the message then stays up longer. */
  undo?: () => void
  /** Any other one-click follow-up, such as "Break it down with AI". */
  action?: { label: string; run: () => void }
}

/** Whole 5-minute steps already spent on something that's on now, if that leaves some over; otherwise 0. */
function spentOn(block: TimeBlock, today: string, minute: number): number {
  const running = block.date === today && block.startMinutes <= minute && minute < block.startMinutes + block.durationMinutes
  const spent = running ? Math.floor((minute - block.startMinutes) / 5) * 5 : 0
  return spent >= MIN_DURATION && spent < block.durationMinutes ? spent : 0
}

/** Take an activity off the calendar, back to Unscheduled. The `spent` minutes stay as done. */
function takeOff(current: AppData, block: TimeBlock, spent: number, priority?: number): AppData {
  let plan = current.plan ?? []
  const item = plan.find((entry) => entry.id === block.planItemId)
  if (!item) return current
  let blocks: TimeBlock[]
  if (spent) {
    // The part done stays on the calendar with this step; the rest becomes a new step after it.
    blocks = current.blocks.map((entry) => (entry.id === block.id ? touchBlock(entry, { durationMinutes: spent, status: 'done' }) : entry))
    const restItem: PlanItem = {
      ...newPlanItem(plan, item.title, item.parentId, block.durationMinutes - spent),
      origin: 'plan',
      priority: item.priority,
    }
    plan = moveItem([...plan, restItem], restItem.id, item.parentId, item.order + 1)
  } else {
    blocks = current.blocks.filter((entry) => entry.id !== block.id)
    plan = plan.map((entry) => (entry.id === item.id ? { ...entry, origin: 'plan' as const } : entry))
  }
  if (priority !== undefined) {
    const root = rootOf(plan, item.id)
    if (root) plan = plan.map((entry) => (entry.id === root.id ? { ...entry, priority: clampPriority(priority) } : entry))
  }
  return { ...current, blocks, plan }
}

/** Ticked while it was on: it was cut short at now. */
const endedNote = (block: TimeBlock) =>
  `${block.overrunMinutes ? 'Done' : 'Done early'}: “${block.title}” ${block.overrunMinutes ? 'ended' : 'now ends'} at ${shortClock(block.startMinutes + block.durationMinutes)}.`

/** When a repeating activity starts each day: all its times, or the one it has. */
const clockTimes = (plan: PlanItem[], id: string, start: number) =>
  (plan.find((item) => item.id === id)?.repeat?.rule.times ?? [start]).map(shortClock).join(', ')

export function useCalendar() {
  const [opened] = useState(() => {
    // Priorities saved the old way round are turned as they load.
    // One activity at a time, even for plans saved before every path enforced it.
    const loaded = syncUniversal(loadOrSeed())
    const blocks = resolveOverlaps(loaded.blocks)
    return { loaded, settled: settleSchedule(blocks === loaded.blocks ? loaded : syncUniversal({ ...loaded, blocks })) }
  })
  const [data, setData] = useState<AppData>(opened.settled)
  // Data from before the priority scale was turned round, already open when the app updated.
  if (!data.highPriorityFirst) setData(withHighPriorityFirst(data))
  const [date, setDate] = useState(() => todayISO())
  /** The day being viewed, for the clock. */
  const showing = useRef(date)
  useEffect(() => {
    showing.current = date
  }, [date])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  /** Rows picked in the Plan (click, Cmd/Shift-click): what Backspace, copy, cut and duplicate act on. */
  const [planPicked, setPlanPicked] = useState<Set<string>>(new Set())
  // The Plan activity whose details card is open over the calendar (Do), if any.
  const [detailsId, setDetailsId] = useState<string | null>(null)
  /** Open an activity's card from a list; a card opened from the calendar closes, so only one is open. */
  const openDetails = useCallback((id: string) => {
    setSelectedId(null)
    setDetailsId(id)
  }, [])
  // "Break it down with AI" from a refused drop, then schedule the new steps where it was dropped.
  const breakDownRef = useRef<((id: string) => Promise<void>) | null>(null)
  const pendingSchedule = useRef<{ id: string; startMinutes?: number; onDate: string } | null>(null)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  /** Goes up each time Now is pressed, so the calendar scrolls back to now even if it is already on today. */
  const [todayJump, setTodayJump] = useState(0)
  /** An activity whose time just ran out: the prompt asks to add time or tick it done. */
  const [timeUpId, setTimeUpId] = useState<string | null>(null)
  /** A fixed activity about to start: its reminder stays up until it's dismissed or under way. */
  const [reminderId, setReminderId] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [hostedModels, setHostedModels] = useState<HostedModelOption[]>([])
  const [modelChoice, setModelChoiceState] = useState<ModelChoice>('local')
  const selectedHosted = hostedModels.find((model) => model.id === modelChoice) ?? null
  const provider = useMemo(() => {
    if (!selectedHosted) return createAiProvider()
    return createAiProvider({
      llm: createHttpLlmClient(selectedHosted.id),
      label: selectedHosted.label,
    })
  }, [selectedHosted])

  useEffect(() => {
    let cancelled = false
    void fetchModelStatus().then((status) => {
      if (cancelled) return
      setHostedModels(status.models)
      setModelChoiceState(resolveModelChoice(readSavedModelChoice(), status.models))
    })
    return () => {
      cancelled = true
    }
  }, [])

  const setModelChoice = useCallback((choice: ModelChoice) => {
    setModelChoiceState(choice)
    saveModelChoice(choice)
  }, [])

  useEffect(() => {
    saveData(data)
  }, [data])

  useEffect(() => {
    syncProviderBlocks(provider, data.blocks)
  }, [provider, data.blocks])

  // Running over: something not ticked when its time is up gets another 5 minutes, and the
  // plans after it move along. Checked as the clock moves on (and once on opening).
  const latest = useRef(data)
  useEffect(() => {
    latest.current = data
  }, [data])
  const toldOverrun = useRef(new Set<string>())
  // Set once `update` exists: the clock uses it for changes that belong in the undo history.
  const updateRef = useRef<((recipe: (current: AppData) => AppData, options?: UpdateOptions) => void) | null>(null)
  // Part-way through a drag nothing is automated: it would move under the pointer.
  const dragging = useRef(false)
  // The calendar as it was when that drag began, so undoing its message takes back the drag and no more.
  const dragBase = useRef<AppData | null>(null)
  useEffect(() => {
    // However a drag ends (dropped, refused, cancelled), once the drop is handled it's over.
    const over = () => window.setTimeout(() => {
      dragging.current = false
    }, 0)
    window.addEventListener('pointerup', over)
    const cancelled = () => {
      dragBase.current = null
      over()
    }
    window.addEventListener('pointercancel', cancelled)
    return () => {
      window.removeEventListener('pointerup', over)
      window.removeEventListener('pointercancel', cancelled)
    }
  }, [])
  // What has been done automatically before: never twice.
  const automated = useRef(loadAutomated())
  const remember = useCallback((keys: string[]) => {
    for (const key of keys) automated.current.add(key)
    saveAutomated(automated.current)
  }, [])
  // Overruns the user took back: those stop growing.
  const noOverrun = useRef(new Set<string>())
  const [notices, setNotices] = useState<Notice[]>([])
  const notify = useCallback((key: string, text: string, undoIt: () => void, about?: string) => {
    setNotices((current) => withNotice(current, { id: Date.now(), key, text, undo: undoIt, about }))
  }, [])
  /** What the assistant has to say. Changes each keep their own message; anything else replaces the last reply. */
  const tell = useCallback((notice: Pick<Notice, 'text' | 'undo' | 'stays' | 'choices' | 'onClose'>) => {
    const id = Date.now()
    setNotices((current) => withNotice(current, { ...notice, id, key: notice.undo ? `assistant-${id}` : REPLY_KEY }))
  }, [])
  const dismissNotice = useCallback((key: string) => setNotices((current) => current.filter((notice) => notice.key !== key)), [])
  /** Take one change back, leaving everything done since. */
  const takeBack = useCallback((before: AppData, after: AppData) => {
    updateRef.current?.((current) => revertChange(current, before, after), { settle: false, quiet: true })
    dragging.current = false
  }, [])
  // Missed activities moved back by Undo: they stay put in the Missed list.
  const keepMissed = useRef(new Set<string>())
  // Reminders already shown, so each start is told once.
  const reminded = useRef(new Set<string>())
  useEffect(() => {
    const tick = () => {
      const at = new Date()
      setNow(at)
      if (dragging.current) return
      const change = updateRef.current
      // A new day: show it, bring over what's unfinished, and plan the rest.
      const newDay = todayISO(at)
      const before = lastDay()
      if (before !== newDay && nowMinutes(at) >= DAY_TURNS && change) {
        saveLastDay(newDay)
        if (before) {
          const from = latest.current
          const start = from.settings.automate === false ? { data: from, carried: 0, planned: 0 } : startDay(from, at)
          const wasShowing = showing.current === before
          if (wasShowing) setDate(newDay)
          // Worked out once, so Undo knows exactly what was added.
          const after = start.data === from ? from : settleSchedule(syncUniversal(start.data), at)
          if (start.data !== from) change((current) => (current === from ? after : current), { quiet: true })
          if (start.data !== from || wasShowing) {
            notify('day', describeDay(start.carried, start.planned), () => {
              if (start.data !== from) takeBack(from, after)
              if (wasShowing) setDate(before)
            })
          }
          // The rest of this round looks at the calendar as it is now, next time.
          if (start.data !== from) return
        }
      }
      // Still on what was on when the app last looked: it carries on to now, and nothing after it was missed.
      const onNow = loadOnNow(newDay)
      const { extended } = extendOverruns(latest.current.blocks, at, noOverrun.current, onNow)
      const still = extended[0] ?? activityOn(latest.current.blocks, at)
      saveOnNow(newDay, still?.id ?? null)
      // Missed today: move to the next free time, highest priority first.
      const missed = rescheduleMissed(latest.current.blocks, latest.current.plan ?? [], at, keepMissed.current)
      if (extended.length === 0 && missed.moved.length > 0 && change) {
        const before = new Map(missed.moved.map((block) => [block.id, block]))
        change((current) => ({ ...current, blocks: rescheduleMissed(current.blocks, current.plan ?? [], at, keepMissed.current).blocks }), { quiet: true })
        const first = missed.blocks.find((block) => block.id === missed.moved[0].id)
        notify(
          'missed',
          missed.moved.length === 1 && first
            ? `Missed “${first.title}”: moved to ${shortClock(first.startMinutes)}.`
            : `${missed.moved.length} missed activities moved to free time later today.`,
          () => {
            for (const id of before.keys()) keepMissed.current.add(id)
            change((current) => ({ ...current, blocks: current.blocks.map((block) => before.get(block.id) ?? block) }), { quiet: true })
          },
        )
      }
      // Reminders, when switched on and allowed: as each planned activity starts.
      // Fixed ones always remind, 10 minutes before as well: in the app, and as a notification if allowed.
      const allowed = 'Notification' in window && Notification.permission === 'granted'
      const remind = latest.current.settings.reminders && allowed
      const day = todayISO(at)
      const minute = nowMinutes(at)
      for (const block of latest.current.blocks) {
        if (!isFixed(block) || block.date !== day) continue
        const away = block.startMinutes - minute
        // Moved by hand to another time: it reminds again for that one.
        const key = `${block.id}@${block.startMinutes}`
        if (away > REMINDER_LEAD || away <= 0 || reminded.current.has(key)) continue
        reminded.current.add(key)
        setReminderId(block.id)
        if (allowed) {
          new Notification(`In ${away} min: ${block.title}`, {
            body: `${shortClock(block.startMinutes)} – ${shortClock(block.startMinutes + block.durationMinutes)}`,
            tag: `${block.id}-soon`,
          })
        }
      }
      if (allowed) {
        for (const block of latest.current.blocks) {
          const starting =
            block.date === day &&
            block.track === 'planned' &&
            (block.status === 'open' || block.status === 'in_progress') &&
            block.startMinutes <= minute &&
            minute < block.startMinutes + 2
          if (!starting || reminded.current.has(block.id) || !(remind || isFixed(block))) continue
          reminded.current.add(block.id)
          new Notification(`Now: ${block.title}`, {
            body: `${shortClock(block.startMinutes)} – ${shortClock(block.startMinutes + block.durationMinutes)}`,
            tag: block.id,
          })
        }
      }
      if (extended.length === 0) return
      const grew = latest.current
      const grown = settleSchedule(syncUniversal({ ...grew, blocks: extendOverruns(grew.blocks, at, noOverrun.current, onNow).blocks }), at)
      setData((current) => (current === grew ? grown : settleSchedule(syncUniversal({ ...current, blocks: extendOverruns(current.blocks, at, noOverrun.current, onNow).blocks }), at)))
      const shifts = describeShifts(grew, grown, grown, new Set(extended.map((block) => block.id)))
      const [over] = extended
      notify('overrun', `“${over.title}” is running over: extended to ${shortClock(Math.min(nowMinutes(at), over.startMinutes + over.durationMinutes))}.${shifts ? ` ${shifts}` : ''}`, () => {
        for (const block of extended) noOverrun.current.add(block.id)
        setTimeUpId(null)
        takeBack(grew, grown)
      }, over.id)
      const fresh = extended.find((block) => !toldOverrun.current.has(block.id))
      if (fresh) {
        // Ask: more time, or done? (Until answered it keeps growing 5 minutes at a time.)
        toldOverrun.current.add(fresh.id)
        setTimeUpId(fresh.id)
        if (remind) new Notification(`Time’s up: ${fresh.title}`, { body: 'Add more time, or tick it done.', tag: `${fresh.id}-over` })
      }
    }
    const first = window.setTimeout(tick, 500)
    const timer = window.setInterval(tick, 30_000)
    // Back to the tab, or the computer woke: catch up straight away.
    const back = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', back)
    return () => {
      document.removeEventListener('visibilitychange', back)
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [notify, takeBack])

  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now(), text })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), toast.undo || toast.action ? 7000 : 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const dayBlocks = useMemo(() => blocksForDate(data.blocks, date), [data.blocks, date])
  const summary = useMemo(() => summarizeDay(data.blocks, date), [data.blocks, date])
  const selected = data.blocks.find((block) => block.id === selectedId) ?? null
  const reflection = data.reflections[date] ?? null
  const today = todayISO(now)
  const currentMinutes = nowMinutes(now)

  // Undo history: the data as it was before each change. Changes close together (typing a title,
  // the parts of one action) count as one step.
  const past = useRef<AppData[]>([])
  const future = useRef<AppData[]>([])
  const lastChange = useRef(0)
  // Kept across reloads: saved a moment after each change, and read back when the app opens.
  const historySave = useRef<number | undefined>(undefined)
  const keepHistory = useCallback(() => {
    window.clearTimeout(historySave.current)
    historySave.current = window.setTimeout(() => void saveHistory({ past: past.current, future: future.current }), 400)
  }, [])
  useEffect(() => {
    let cancelled = false
    void loadHistory().then((saved) => {
      // Anything done before it loaded comes after what was saved.
      if (cancelled || !saved) return
      past.current = [...saved.past, ...past.current].slice(-UNDO_LIMIT)
      if (future.current.length === 0 && past.current.length === saved.past.length) future.current = saved.future
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Every change goes through the Plan sync, so each activity always has its place in the Plan.
  // It is settled too (provisional plans go around fixed ones, ordered steps keep their order),
  // except part-way through a drag, when `settle` is false.
  // Whatever the app did on top of what was asked is reported once the change is in.
  // Kept by the calendar each change gave (React may work one out twice), starting with whatever
  // opening the app had to sort out.
  const [reports] = useState(() => new WeakMap<AppData, ChangeReport>([[opened.settled, { base: opened.loaded, current: opened.loaded, asked: opened.loaded, options: {} }]]))
  const update = useCallback((recipe: (current: AppData) => AppData, options: UpdateOptions = {}) => {
    const { settle = true } = options
    dragging.current = !settle && !options.quiet
    setData((current) => {
      const changed = recipe(current)
      // Editing something in the past logs it. Part-way through a drag it could still end up anywhere.
      const logs = settle && !options.quiet ? logPast(dragBase.current ?? current, changed, options, automated.current) : undefined
      const asked = logs?.data ?? changed
      const synced = syncUniversal(asked)
      const next = settle ? settleSchedule(synced) : synced
      if (next === current) return current
      const at = Date.now()
      // The same `current` can come through twice (React may run this twice): record it once.
      if (at - lastChange.current > UNDO_GROUP_MS && past.current.at(-1) !== current) {
        past.current = [...past.current.slice(-(UNDO_LIMIT - 1)), current]
      }
      lastChange.current = at
      future.current = []
      if (!settle && !options.quiet) dragBase.current ??= current
      // Undoing the message takes back the whole change it came from, a drag included.
      if (settle && !options.quiet) {
        // Two changes at once: the second speaks for both.
        const earlier = reports.get(current)
        reports.set(next, {
          base: earlier?.base ?? dragBase.current ?? current,
          current: earlier?.current ?? current,
          asked,
          past: logs,
          options: earlier
            ? {
                ...options,
                key: options.key ?? earlier.options.key,
                mine: [...(earlier.options.mine ?? []), ...(options.mine ?? [])],
                note: [earlier.options.note, options.note].filter(Boolean).join(' ') || undefined,
              }
            : options,
        })
      }
      return next
    })
    keepHistory()
  }, [keepHistory, reports])

  useEffect(() => {
    const done = reports.get(data)
    if (!done) return
    reports.delete(data)
    dragBase.current = null
    const { base, current, asked, options, past: logs } = done
    const next = data
    const shifts = describeShifts(current, asked, next, new Set(options.mine))
    const text = [options.note, shifts].filter(Boolean).join(' ')
    // Reporting what a change did can only happen once it is in.
    // oxlint-disable-next-line react/set-state-in-effect
    if (text) notify(options.key ?? 'shift', text, () => takeBack(base, next))
    if (logs?.logged.length) {
      const [first] = logs.logged
      // Instead of “Scheduled” or “Moved”.
      setToast(null)
      notify(
        'log',
        logs.logged.length === 1
          ? `Logged “${first.title}” as done, ${shortClock(first.startMinutes)} – ${shortClock(first.startMinutes + first.durationMinutes)}.`
          : `Logged ${logs.logged.length} activities as done.`,
        () => {
          // Only the logging: the edit itself stays, and more edits don't log it again.
          const ids = new Set(logs.logged.map((block) => block.id))
          remember([...ids].map(logKey))
          updateRef.current?.(
            (now) => ({ ...now, blocks: now.blocks.map((block) => (ids.has(block.id) && block.loggedByEdit ? { ...block, status: 'open', loggedByEdit: undefined } : block)) }),
            { quiet: true },
          )
        },
      )
    } else if (logs?.planned.length) {
      notify('log', `“${logs.planned[0].title}” is planned again, for ${shortClock(logs.planned[0].startMinutes)}.`, () => takeBack(base, next))
    } else if (logs?.held) {
      setToast({ id: Date.now(), text: `“${logs.held.title}” isn’t logged: finish “${logs.held.first.title}” first.` })
    }
    const fixed = fixedByTitle(asked, next)
    if (fixed.length) {
      notify(
        'fixed',
        fixed.length === 1
          ? `“${fixed[0].title}” is fixed: it won’t move, and you’ll get a reminder.`
          : `Fixed ${fixed.length} appointments: they won’t move, and you’ll get reminders.`,
        () => {
          const ids = new Set(fixed.map((block) => block.id))
          updateRef.current?.((now) => ({ ...now, blocks: now.blocks.map((block) => (ids.has(block.id) ? { ...block, fixed: false } : block)) }), { quiet: true })
        },
      )
    }
  }, [data, notify, remember, reports, takeBack])

  // Obvious next steps, a moment after things settle: one at a time, each with its own message.
  useEffect(() => {
    if (data.settings.automate === false) return
    const timer = window.setTimeout(() => {
      if (dragging.current) return
      const rules = [
        ['file', fileByTitle],
        ['colour', colourGoals],
        ['repeat', repeatHabits],
      ] as const
      for (const [key, rule] of rules) {
        const result = rule(data, automated.current)
        if (!result) continue
        remember(result.keys)
        // Worked out once, so Undo knows exactly what was added.
        const after = settleSchedule(syncUniversal(result.data))
        // Its own step in the undo history.
        lastChange.current = 0
        update((current) => (current === data ? after : current), { quiet: true })
        notify(key, result.text, () => takeBack(data, after))
        return
      }
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [data, notify, remember, takeBack, update])

  useEffect(() => {
    updateRef.current = update
  }, [update])

  const undo = useCallback(() => {
    const previous = past.current.at(-1)
    if (!previous) {
      setToast({ id: Date.now(), text: 'Nothing to undo.' })
      return
    }
    past.current = past.current.slice(0, -1)
    future.current = [...future.current, latest.current]
    lastChange.current = 0
    setData(previous)
    keepHistory()
    setToast({ id: Date.now(), text: 'Undone. ⌘⇧Z to redo.' })
  }, [keepHistory])

  const redo = useCallback(() => {
    const next = future.current.at(-1)
    if (!next) {
      setToast({ id: Date.now(), text: 'Nothing to redo.' })
      return
    }
    future.current = future.current.slice(0, -1)
    past.current = [...past.current, latest.current]
    lastChange.current = 0
    setData(next)
    keepHistory()
    setToast({ id: Date.now(), text: 'Redone.' })
  }, [keepHistory])

  /**
   * Where an activity really ends up after a change, if that isn't where it was put: it went around
   * something fixed, or had to stay after an earlier step. Null when it stays where it was put.
   */
  const whyMoved = useCallback(
    (put: TimeBlock, blocks: TimeBlock[]): string | null => {
      const settled = settleSchedule(syncUniversal({ ...data, blocks }))
      const end = settled.blocks.find((block) => block.id === put.id)
      if (!end || (end.date === put.date && end.startMinutes === put.startMinutes)) return null
      const when = `${end.date === put.date ? '' : `${formatShortDate(end.date)}, `}${shortClock(end.startMinutes)}`
      const wall = settled.blocks.find(
        (block) =>
          block.id !== put.id &&
          isFixed(block) &&
          block.date === put.date &&
          block.startMinutes < put.startMinutes + put.durationMinutes &&
          put.startMinutes < block.startMinutes + block.durationMinutes,
      )
      if (wall) return `“${wall.title}” is fixed, so “${put.title}” goes after it, at ${when}.`
      // Named after the step just before it, the one it now follows.
      const items = settled.plan ?? []
      const first = put.planItemId
        ? predecessorsOf(items, put.planItemId).filter((item) => planStatus(items, settled.blocks, item.id) !== 'done').at(-1)
        : undefined
      return first ? `“${put.title}” comes after “${first.title}”, so it’s at ${when}.` : null
    },
    [data],
  )

  /** True (and says why) when this step is still waiting for an earlier one in an ordered list. */
  const refuseWaiting = useCallback(
    (itemId: string | null | undefined) => {
      const first = itemId ? waitingOn(data.plan ?? [], data.blocks, itemId) : null
      if (first) showToast(`Finish “${first.title}” first: this list is done in order.`)
      return Boolean(first)
    },
    [data.blocks, data.plan, showToast],
  )

  /**
   * Fix activities at their time (nothing moves them, and they remind you) or make them provisional.
   * A repeating one takes its later repeats with it.
   */
  const setFixed = useCallback(
    (id: string, fixed: boolean) => {
      // Asked here because browsers only allow it right after a click.
      if (fixed && 'Notification' in window && Notification.permission === 'default') void Notification.requestPermission()
      update((current) => {
        const chosen = current.blocks.find((block) => block.id === id)
        if (!chosen) return current
        const repeats = (current.plan ?? []).some((item) => item.id === chosen.planItemId && item.repeat)
        return {
          ...current,
          blocks: current.blocks.map((block) =>
            block.id === id || (repeats && block.planItemId === chosen.planItemId && block.date >= chosen.date && isUnfinishedPlan(block))
              ? touchBlock(block, { fixed })
              : block,
          ),
        }
      }, { mine: [id] })
    },
    [update],
  )

  /** Someone tried to move a fixed activity: say why it stays, with one click to let it move. */
  const tellFixed = useCallback(
    (block: TimeBlock) =>
      setToast({
        id: Date.now(),
        text: `“${block.title}” is fixed at ${shortClock(block.startMinutes)}. Click it to change its time.`,
        action: {
          label: 'Make provisional',
          run: () => {
            setFixed(block.id, false)
            setToast(null)
          },
        },
      }),
    [setFixed],
  )

  const addBlock = useCallback(
    (input: {
      track: Track
      /** Defaults to the day being viewed. */
      date?: string
      title: string
      startMinutes: number
      durationMinutes: number
      source?: TimeBlock['source']
      plannedBlockId?: string
      planItemId?: string
      notes?: string
      status?: BlockStatus
      exact?: boolean
      select?: boolean
      /** Said in a message with Undo, once it's in. */
      note?: string
      /** From the AI prompt: a step whose goal and milestone aren't known. */
      unknown?: boolean
    }) => {
      const { select = true, note, unknown = false, ...blockInput } = input
      const step: PlanItem | null = unknown ? { ...newPlanItem([], input.title, null, input.durationMinutes), origin: 'calendar' } : null
      const block = createBlock({
        date,
        snapMinutes: data.settings.snapMinutes,
        ...blockInput,
        ...(step ? { planItemId: step.id } : {}),
      })
      // One activity at a time: anything it lands on is split around it or moved along.
      const room = makeRoom(data.blocks, block)
      const moved = whyMoved(block, [...room.blocks, block])
      update((current) => ({
        ...current,
        blocks: [...makeRoom(current.blocks, block).blocks, block],
        plan: step ? addUnknownStep(current.plan ?? [], step) : current.plan,
      }), {
        mine: [block.id],
        note: [note, moved].filter(Boolean).join(' ') || undefined,
        ...(note ? { key: `assistant-${block.id}` } : {}),
      })
      if (select) setSelectedId(block.id)
      return block
    },
    [date, data.blocks, data.settings.snapMinutes, update, whyMoved],
  )

  const addQuickBlock = useCallback(
    (track: Track, durationMinutes = 5) => {
      const start = findNextFreeSlot(
        data.blocks,
        date,
        track,
        date === today ? currentMinutes : 9 * 60,
        durationMinutes,
        data.settings.snapMinutes,
      )
      const block = addBlock({
        track,
        title: track === 'actual' ? 'Logged activity' : 'New activity',
        startMinutes: start,
        durationMinutes,
        source: 'manual',
      })
      showToast(
        track === 'actual'
          ? `Logged a ${durationMinutes}-minute activity.`
          : `Planned a ${durationMinutes}-minute activity.`,
      )
      return block
    },
    [addBlock, currentMinutes, data.blocks, data.settings.snapMinutes, date, showToast, today],
  )

  const patchBlock = useCallback(
    (id: string, patch: Partial<TimeBlock>, note?: string) => {
      update((current) => {
        const block = current.blocks.find((item) => item.id === id)
        const renamed = patch.title !== undefined && block?.planItemId && patch.title !== block.title
        const resized =
          patch.durationMinutes !== undefined &&
          block?.planItemId &&
          current.blocks.filter((entry) => entry.planItemId === block.planItemId && entry.status !== 'skipped').length === 1
        return {
          ...current,
          blocks: current.blocks.map((item) => (item.id === id ? touchBlock(item, patch) : item)),
          // Renaming on the calendar renames it in the Plan too.
          plan:
            renamed || resized
              ? (current.plan ?? []).map((item) =>
                  item.id === block?.planItemId
                    ? {
                        ...item,
                        ...(renamed ? { title: patch.title ?? item.title } : {}),
                        ...(resized ? { durationMinutes: patch.durationMinutes ?? item.durationMinutes } : {}),
                      }
                    : item,
                )
              : current.plan,
        }
        // Mid-drag nothing else moves yet: letting go settles it.
      }, { settle: patch.startMinutes === undefined && patch.durationMinutes === undefined, mine: [id], note })
    },
    [update],
  )

  /**
   * Finish moving an event: if it was moved later while unfinished, it goes back to Planned,
   * and any time already spent on it stays behind as a done event.
   */
  const settleMovedBlock = useCallback(
    (id: string, before: TimeBlock) => {
      const after = data.blocks.find((block) => block.id === id)
      if (!after) return
      const { moved, done } = settleMove(before, after)
      const why = whyMoved(moved, dropIn([...data.blocks.map((block) => (block.id === id ? moved : block)), ...(done ? [done] : [])], data.plan ?? [], id))
      update((current) => ({
        ...current,
        // Wherever it lands, it's the only thing happening then: what it covers is split or moved along.
        blocks: dropIn([...current.blocks.map((block) => (block.id === id ? moved : block)), ...(done ? [done] : [])], current.plan ?? [], id),
      }), {
        mine: [id],
        note: why ?? (done ? `Kept ${done.durationMinutes} min of “${done.title}” as done; the rest is planned for later.` : undefined),
      })
    },
    [data.blocks, data.plan, update, whyMoved],
  )

  /** Change an event's day or time in one step, as the edit panel does. */
  /** Change an activity's length; if it now runs into the next one, that one moves along. */
  const resizeBlock = useCallback(
    (id: string, durationMinutes: number) => {
      patchBlock(id, { durationMinutes })
      update((current) => ({ ...current, blocks: fitIn(current.blocks, id) }), { mine: [id] })
    },
    [patchBlock, update],
  )

  const moveBlock = useCallback(
    (id: string, patch: Pick<Partial<TimeBlock>, 'date' | 'startMinutes'>) => {
      const before = data.blocks.find((block) => block.id === id)
      if (!before) return
      const { moved, done } = settleMove(before, touchBlock(before, patch))
      const why = whyMoved(moved, dropIn([...data.blocks.map((block) => (block.id === id ? moved : block)), ...(done ? [done] : [])], data.plan ?? [], id))
      update((current) => ({
        ...current,
        // Wherever it lands, it's the only thing happening then: what it covers is split or moved along.
        blocks: dropIn([...current.blocks.map((block) => (block.id === id ? moved : block)), ...(done ? [done] : [])], current.plan ?? [], id),
      }), {
        mine: [id],
        note: why ?? (done ? `Kept ${done.durationMinutes} min of “${done.title}” as done; the rest is planned for later.` : undefined),
      })
    },
    [data.blocks, data.plan, update, whyMoved],
  )

  /**
   * Move several activities together by the same number of minutes, keeping their spacing (one undo
   * step). What they land on makes room for them; they never push each other.
   */
  const moveBlocksBy = useCallback(
    (ids: string[], deltaMinutes: number) => {
      if (!deltaMinutes || !ids.length) return
      // Fixed ones stay where they are.
      const chosen = new Set(ids.filter((id) => !data.blocks.some((block) => block.id === id && isFixed(block))))
      update((current) => {
        const group = current.blocks.filter((block) => chosen.has(block.id)).map((block) => touchBlock(block, { startMinutes: block.startMinutes + deltaMinutes }))
        let others = current.blocks.filter((block) => !chosen.has(block.id))
        for (const block of group) others = fitIn([...others, block], block.id).filter((entry) => entry.id !== block.id)
        return { ...current, blocks: [...others, ...group] }
      }, { mine: ids })
    },
    [data.blocks, update],
  )

  /**
   * Take an activity off the calendar and put it back in Unscheduled at a priority. If it was
   * running, the minutes already spent stay on the calendar as done; only the rest goes back.
   * Logged and finished activities stay where they are.
   */
  const unscheduleBlock = useCallback(
    (id: string, priority?: number) => {
      const block = data.blocks.find((item) => item.id === id)
      if (!block) return
      if (block.track === 'actual' || block.status === 'done') {
        showToast('Done activities stay on the calendar. Untick it first to move it.')
        return
      }
      const spent = spentOn(block, today, currentMinutes)
      const rest = block.durationMinutes - spent
      update((current) => takeOff(current, block, spent, priority))
      setSelectedId((current) => (current === id ? null : current))
      showToast(
        spent
          ? `Kept ${spent} min of “${block.title}” as done; the other ${rest} min is back in Unscheduled.`
          : `Moved “${block.title}” back to Unscheduled${priority !== undefined ? ` at priority ${clampPriority(priority)}` : ''}.`,
      )
    },
    [currentMinutes, data.blocks, showToast, today, update],
  )

  /** Take several activities off the calendar together, as one change with one Undo. Done ones stay. */
  const unscheduleBlocks = useCallback(
    (ids: string[]) => {
      const chosen = new Set(ids)
      const going = data.blocks.filter((block) => chosen.has(block.id) && isUnfinishedPlan(block))
      if (going.length === 0) {
        showToast('Done activities stay on the calendar. Untick them first to move them.')
        return
      }
      update((current) => going.reduce((next, block) => takeOff(next, block, spentOn(block, today, currentMinutes)), current), {
        mine: ids,
        note: going.length === 1 ? `Moved “${going[0].title}” back to Unscheduled.` : `Moved ${going.length} activities back to Unscheduled.`,
        key: 'unschedule',
      })
      setSelectedId((current) => (current && chosen.has(current) ? null : current))
    },
    [currentMinutes, data.blocks, showToast, today, update],
  )

  const deleteBlock = useCallback(
    (id: string) => {
      update((current) => ({
        ...current,
        blocks: current.blocks
          .filter((block) => block.id !== id)
          .map((block) => (block.plannedBlockId === id ? { ...block, plannedBlockId: undefined } : block)),
      }))
      setSelectedId((current) => (current === id ? null : current))
      const block = data.blocks.find((item) => item.id === id)
      const item = block?.planItemId ? (data.plan ?? []).find((entry) => entry.id === block.planItemId) : undefined
      const others = data.blocks.some((entry) => entry.id !== id && entry.planItemId === block?.planItemId && entry.status !== 'skipped')
      showToast(item && item.origin !== 'calendar' && !others ? `Took “${item.title}” off the calendar; it’s in Unscheduled and the Plan.` : 'Activity deleted.')
    },
    [data.blocks, data.plan, showToast, update],
  )

  /**
   * Finished early: the later, not-yet-started pieces of the same activity (left over from a split)
   * aren't needed any more, so they come off the calendar.
   */
  const dropLaterParts = useCallback(
    (blocks: TimeBlock[], finishedIds: Set<string>) => {
      const finished = blocks.filter((block) => finishedIds.has(block.id))
      const isLaterPart = (block: TimeBlock) =>
        !finishedIds.has(block.id) &&
        // Another day's repeat, or a later time's, isn't a part of this one: it stays.
        finished.some((entry) => isSameSession(data.plan ?? [], entry, block)) &&
        block.track === 'planned' &&
        block.status === 'open' &&
        (block.date > today || (block.date === today && block.startMinutes >= currentMinutes))
      const removed = blocks.filter(isLaterPart)
      if (removed.length === 0) return blocks
      // Remember them on the finished block, so unticking brings them back.
      return blocks
        .filter((block) => !isLaterPart(block))
        .map((block) =>
          finishedIds.has(block.id) && block.finishedEarly
            ? {
                ...block,
                finishedEarly: {
                  ...block.finishedEarly,
                  removed: [...block.finishedEarly.removed, ...removed.filter((piece) => piece.planItemId === block.planItemId)],
                },
              }
            : block,
        )
    },
    [currentMinutes, data.plan, today],
  )

  /**
   * Ticked done before its time: it's done, so it needs no time later. Its slots still to come
   * leave the calendar, its step counts as done in the Plan, and Undo puts it all back.
   */
  const completeAhead = useCallback(
    (block: TimeBlock) => {
      if (block.improve?.trim() || (data.plan ?? []).some((item) => item.id === block.planItemId && item.repeat)) {
        // One of its repeats: just that one is done, and counts for its day. The others stay.
        // One with something written about it stays too, or Insights would lose the answer.
        update((current) => ({ ...current, blocks: current.blocks.map((item) => (item.id === block.id ? touchBlock(item, { status: 'done' }) : item)) }), {
          mine: [block.id],
          note: `Done ahead of time: “${block.title}”, ${shortClock(block.startMinutes)}.`,
        })
        return
      }
      const isAhead = (item: TimeBlock) =>
        item.track === 'planned' &&
        item.status === 'open' &&
        (item.date > today || (item.date === today && item.startMinutes > currentMinutes))
      const gone = data.blocks.filter((item) => item.id === block.id || (block.planItemId && item.planItemId === block.planItemId && isAhead(item)))
      const goneIds = new Set(gone.map((item) => item.id))
      const itemId = block.planItemId
      const fromPlan = itemId ? (data.plan ?? []).find((entry) => entry.id === itemId && entry.origin !== 'calendar') : undefined
      update((current) => ({
        ...current,
        blocks: current.blocks.filter((item) => !goneIds.has(item.id)),
        plan: fromPlan ? (current.plan ?? []).map((entry) => (entry.id === fromPlan.id ? { ...entry, done: true } : entry)) : current.plan,
      }))
      setSelectedId((current) => (current && goneIds.has(current) ? null : current))
      const minutes = gone.reduce((sum, item) => sum + item.durationMinutes, 0)
      setToast({
        id: Date.now(),
        text: `Done ahead of time: “${block.title}”. Freed ${minutes} min on the calendar.`,
        undo: () => {
          update((current) => {
            const ids = new Set(current.blocks.map((item) => item.id))
            let blocks = [...current.blocks, ...gone.filter((item) => !ids.has(item.id))]
            for (const item of gone) blocks = fitIn(blocks, item.id)
            return {
              ...current,
              blocks,
              plan: fromPlan ? (current.plan ?? []).map((entry) => (entry.id === fromPlan.id ? { ...entry, done: false } : entry)) : current.plan,
            }
          })
          setToast({ id: Date.now(), text: `Put “${block.title}” back on the calendar.` })
        },
      })
    },
    [currentMinutes, data.blocks, data.plan, today, update],
  )
  const isAheadOfNow = useCallback(
    (block: TimeBlock) => block.track === 'planned' && (block.date > today || (block.date === today && block.startMinutes > currentMinutes)),
    [currentMinutes, today],
  )

  /** Returns false (having said why) when it has to wait for an earlier step. `note` is said with an Undo. */
  const setStatus = useCallback(
    (id: string, status: BlockStatus, note?: string): boolean => {
      // Done while it's still on: it's finished now, so it ends now and frees the rest of its time.
      const block = data.blocks.find((item) => item.id === id)
      if (status === 'done' && block?.status !== 'done' && refuseWaiting(block?.planItemId)) return false
      if (status === 'done' && block && block.status !== 'done' && isAheadOfNow(block)) {
        completeAhead(block)
        return true
      }
      const finished = status === 'done' && block ? finishAtNow(block) : null
      if (finished) {
        update((current) => ({
          ...current,
          blocks: dropLaterParts(current.blocks.map((item) => (item.id === id ? finished : item)), new Set([id])),
        }), { mine: [id], note: endedNote(finished) })
        return true
      }
      if (block?.status === 'done' && status !== 'done' && block.finishedEarly) {
        update((current) => ({
          ...current,
          blocks: restoreFinished(current.blocks, id).map((item) => (item.id === id ? touchBlock(item, { status }) : item)),
        }))
        return true
      }
      patchBlock(id, { status }, note)
      return true
    },
    [completeAhead, data.blocks, dropLaterParts, isAheadOfNow, patchBlock, refuseWaiting, update],
  )

  /** Make an assistant turn's changes. Returns what Undo needs, or null if nothing changed. */
  const applyAssistant = useCallback(
    (actions: AssistantAction[]): AssistantUndo | null => {
      if (actions.length === 0) return null
      const result = applyAssistantActions(data.blocks, actions, new Date(), data.plan ?? [])
      const [held] = result.waiting
      if (held) showToast(`“${held.title}” isn’t ticked: finish “${held.first}” first.`)
      if (result.undo.added.length === 0 && result.undo.previous.length === 0 && !result.undo.plan) return null
      update((current) => ({ ...current, blocks: result.blocks, plan: result.plan }), { quiet: true })
      setSelectedId(null)
      // Show the day that changed, so the change does not happen out of sight.
      const [onlyDay] = result.dates
      if (result.dates.length === 1 && onlyDay && onlyDay !== date) setDate(onlyDay)
      return result.undo
    },
    [data.blocks, data.plan, date, showToast, update],
  )

  const undoAssistant = useCallback(
    (undo: AssistantUndo) => {
      update((current) => {
        // Only this turn's changes to the Plan: anything added since stays.
        const plan = undo.plan ? revertChange(current, { ...current, plan: undo.plan }, { ...current, plan: undo.planAfter }).plan : current.plan
        return { ...current, blocks: revertAssistantChanges(current.blocks, undo), plan }
      }, { quiet: true })
      setSelectedId(null)
      showToast('Undid the assistant’s changes.')
    },
    [showToast, update],
  )

  const applyParsedDraft = useCallback(
    (draft: ParsedBlockDraft, note: string) => {
      const block = addBlock({
        track: draft.track,
        date: draft.date ?? date,
        title: draft.title,
        startMinutes: draft.startMinutes,
        durationMinutes: draft.durationMinutes,
        source: 'parser',
        status: draft.track === 'actual' ? 'done' : 'open',
        exact: true,
        select: false,
        unknown: true,
        note,
      })
      // Show the day the block went on, so it does not vanish from view.
      if (draft.date && draft.date !== date) setDate(draft.date)
      return block
    },
    [addBlock, date],
  )

  const addCoachStarter = useCallback(
    (result: CoachResult, note: string) => {
      const start = findNextFreeSlot(
        data.blocks,
        date,
        'planned',
        result.startMinutes,
        result.starterMinutes,
        data.settings.snapMinutes,
      )
      const block = addBlock({
        track: 'planned',
        title: result.starterTitle,
        startMinutes: start,
        durationMinutes: result.starterMinutes,
        source: 'coach',
        notes: `Unstick: ${result.task}`,
        select: false,
        unknown: true,
        note,
      })
      return block
    },
    [addBlock, data.blocks, data.settings.snapMinutes, date],
  )

  const saveReflection = useCallback(
    (answers: DayReflection['answers']) => {
      const saved: DayReflection = {
        date,
        answers,
        plannedMinutes: summary.plannedMinutes,
        actualMinutes: summary.actualMinutes,
        completionRate: summary.completionRate,
        savedAt: new Date().toISOString(),
      }
      update(
        (current) => ({ ...current, reflections: { ...current.reflections, [date]: saved } }),
        { note: 'Saved your reflection.', key: 'reflection' },
      )
    },
    [date, summary, update],
  )

  const tasks = useMemo(() => data.tasks ?? [], [data.tasks])

  const updateTasks = useCallback(
    (recipe: (tasks: RecurringTask[]) => RecurringTask[]) => {
      update((current) => ({ ...current, tasks: recipe(current.tasks ?? []) }))
    },
    [update],
  )

  const addTask = useCallback(
    (input: { title: string; notes?: string; recurrence: Recurrence; startDate?: string }) => {
      const task = createTask({ ...input, startDate: input.startDate ?? today })
      updateTasks((current) => [...current, task])
      return task
    },
    [today, updateTasks],
  )

  const editTask = useCallback(
    (id: string, patch: Parameters<typeof patchTask>[1]) => {
      updateTasks((current) => current.map((task) => (task.id === id ? patchTask(task, patch, today) : task)))
    },
    [today, updateTasks],
  )

  const completeTask = useCallback(
    (id: string) => {
      const task = tasks.find((item) => item.id === id)
      updateTasks((current) => current.map((item) => (item.id === id ? completeTaskOccurrence(item, today) : item)))
      if (!task) return
      const { done, of } = dayProgress(task, today)
      showToast(done + 1 < of ? `Done ${done + 1} of ${of}: “${task.title}”.` : `Done: “${task.title}”. Next one is scheduled.`)
    },
    [showToast, tasks, today, updateTasks],
  )

  const undoTask = useCallback(
    (id: string) => {
      updateTasks((current) => current.map((item) => (item.id === id ? undoLastCompletion(item) : item)))
    },
    [updateTasks],
  )

  const deleteTask = useCallback(
    (id: string) => {
      updateTasks((current) => current.filter((item) => item.id !== id))
      showToast('Task deleted.')
    },
    [showToast, updateTasks],
  )

  /** Unscheduled: level 1 Plan activities still waiting for a time, highest priority (10) first. */
  const unscheduled = useMemo(() => unscheduledRoots(data.plan ?? [], data.blocks), [data.plan, data.blocks])
  /** On the calendar and not done yet, soonest first. */
  // Activities with a repeat rule: lists show only their next repeat.
  const repeatingIds = useMemo(() => new Set((data.plan ?? []).filter((item) => item.repeat).map((item) => item.id)), [data.plan])
  const upcoming = useMemo(
    () => upcomingBlocks(data.blocks, today, currentMinutes, undefined, repeatingIds),
    [currentMinutes, data.blocks, repeatingIds, today],
  )

  /** Set a level 1 activity's priority, 10 (do first) to 1 (whenever). */
  const setPlanPriority = useCallback(
    (id: string, priority: number) => {
      update((current) => {
        const plan = current.plan ?? []
        const root = rootOf(plan, id)
        if (!root) return current
        return { ...current, plan: plan.map((item) => (item.id === root.id ? { ...item, priority: clampPriority(priority) } : item)) }
      })
    },
    [update],
  )

  /** Planned events whose time passed without being ticked off: listed at the top of Unscheduled. */
  /** Missed activities, highest priority first (then most recent): the order they get rescheduled in. */
  const missed = useMemo(() => {
    const plan = data.plan ?? []
    const priorityOfBlock = (block: TimeBlock) => {
      const root = block.planItemId ? rootOf(plan, block.planItemId) : undefined
      return root ? planPriority(root) : DEFAULT_PRIORITY
    }
    return missedBlocks(data.blocks, today, currentMinutes, undefined, repeatingIds)
      .map((block, index) => ({ block, index, priority: priorityOfBlock(block) }))
      .sort((a, b) => b.priority - a.priority || a.index - b.index)
      .map(({ block }) => block)
  }, [currentMinutes, data.blocks, data.plan, repeatingIds, today])

  /**
   * Put an activity on the calendar as a planned block; without a start, use the next free slot.
   * A missed event's id moves that event to the day being viewed instead.
   */
  const scheduleActivity = useCallback(
    (id: string, startMinutes?: number) => {
      const missedBlock = missed.find((item) => item.id === id)
      if (missedBlock) {
        const start =
          startMinutes ??
          findNextFreeSlot(
            data.blocks.filter((item) => item.id !== id),
            date,
            'planned',
            date === today ? currentMinutes : 9 * 60,
            missedBlock.durationMinutes,
            data.settings.snapMinutes,
          )
        // A missed event is no longer running, so nothing was spent on it to keep: just move it,
        // making room for it like anything else that is added.
        const moved = touchBlock(missedBlock, { date, startMinutes: start, status: 'open' })
        update((current) => {
          const others = current.blocks.filter((item) => item.id !== id)
          return { ...current, blocks: [...makeRoom(others, moved).blocks, moved] }
        }, { mine: [id] })
        showToast(`Rescheduled “${missedBlock.title}”.`)
        return
      }
    },
    [currentMinutes, data.blocks, data.settings.snapMinutes, date, missed, showToast, today, update],
  )

  /**
   * Tick or untick a planned block. Ticking marks it done (red). Ticking one the clock is inside
   * means it finished early: it is cut off at now, and the top Unscheduled item starts next.
   */
  /** More time for an activity: its planned end (before running over) moves on by `minutes`. */
  const addTime = useCallback(
    (id: string, minutes: number) => {
      const block = data.blocks.find((item) => item.id === id)
      if (!block) return
      // From its planned end, or from now if that has passed (so +5 always means 5 more from here).
      const plannedEnd = block.startMinutes + block.durationMinutes - (block.overrunMinutes ?? 0)
      const fromNow = block.date === today ? Math.ceil(currentMinutes / MIN_DURATION) * MIN_DURATION : 0
      const end = Math.min(24 * 60, Math.max(plannedEnd, fromNow) + minutes)
      resizeBlock(id, end - block.startMinutes)
      setTimeUpId(null)
      showToast(`“${block.title}” now runs until ${shortClock(end)}.`)
    },
    [currentMinutes, data.blocks, resizeBlock, showToast, today],
  )

  const toggleBlockDone = useCallback(
    (id: string) => {
      const block = data.blocks.find((item) => item.id === id)
      if (!block) return
      // Logged (it happened): unticking means it didn't after all, so it becomes an unfinished
      // plan at that time; ticking it again marks it done where it is.
      if (block.track === 'actual') {
        patchBlock(id, block.status === 'done' ? { track: 'planned', status: 'open', plannedBlockId: undefined } : { status: 'done' })
        return
      }
      if (block.status === 'done') {
        // Unticked: back to how it was planned, as if it had never been ticked.
        if (block.finishedEarly) update((current) => ({ ...current, blocks: restoreFinished(current.blocks, id) }))
        else patchBlock(id, { status: 'open' })
        return
      }
      if (refuseWaiting(block.planItemId)) return
      if (isAheadOfNow(block)) {
        completeAhead(block)
        return
      }
      const finished = finishAtNow(block)
      if (!finished) {
        patchBlock(id, { status: 'done' })
        return
      }

      const blocks = dropLaterParts(data.blocks.map((item) => (item.id === id ? finished : item)), new Set([id]))
      // Whatever matters most goes next: the top missed activity or the top unscheduled step,
      // by priority; a missed one wins a tie, since it was already meant to be done.
      const plan = data.plan ?? []
      const priorityOfItem = (itemId: string | undefined) => {
        const root = itemId ? rootOf(plan, itemId) : undefined
        return root ? planPriority(root) : DEFAULT_PRIORITY
      }
      // Not a fixed one (its time has gone), nor a step still waiting for an earlier one.
      const topMissed = missed.find((item) => item.id !== id && !isFixed(item) && !(item.planItemId && waitingOn(plan, blocks, item.planItemId)))
      const topStep = nextUnscheduledStep(plan, blocks)
      const missedFirst = topMissed && (!topStep || priorityOfItem(topMissed.planItemId) >= priorityOfItem(topStep.id))
      const nextMissed = missedFirst ? topMissed : undefined
      const nextActivity = missedFirst ? null : topStep
      const next = nextMissed ?? nextActivity
      if (!next) {
        update((current) => ({
          ...current,
          blocks: dropLaterParts(current.blocks.map((item) => (item.id === id ? finished : item)), new Set([id])),
        }), { mine: [id], note: endedNote(finished) })
        return
      }
      // Start it right away if nothing else is planned then; otherwise in the next free slot.
      const clashes = blocks.some(
        (item) =>
          item.date === today &&
          item.track === 'planned' &&
          item.status !== 'skipped' &&
          item.id !== next.id &&
          item.startMinutes < currentMinutes + next.durationMinutes &&
          currentMinutes < item.startMinutes + item.durationMinutes,
      )
      const start = clashes
        ? findNextFreeSlot(blocks, today, 'planned', currentMinutes, next.durationMinutes, data.settings.snapMinutes)
        : currentMinutes
      update((current) => {
        const withFinished = dropLaterParts(current.blocks.map((item) => (item.id === id ? finished : item)), new Set([id]))
        const note = (extra: Partial<NonNullable<TimeBlock['finishedEarly']>>) => (item: TimeBlock) =>
          item.id === id && item.finishedEarly ? { ...item, finishedEarly: { ...item.finishedEarly, ...extra } } : item
        if (nextMissed) {
          return {
            ...current,
            blocks: withFinished
              .map((item) => (item.id === nextMissed.id ? touchBlock(item, { date: today, startMinutes: start, status: 'open' }) : item))
              .map(note({ moved: { id: nextMissed.id, date: nextMissed.date, startMinutes: nextMissed.startMinutes } })),
          }
        }
        const added = createBlock({
          date: today,
          track: 'planned',
          title: next.title,
          startMinutes: start,
          durationMinutes: next.durationMinutes,
          planItemId: next.id,
          source: 'manual',
          exact: true,
        })
        return { ...current, blocks: [...withFinished.map(note({ started: added.id })), added] }
      }, { mine: [id, next.id], note: `${finished.overrunMinutes ? 'Done' : 'Done early'}, so “${next.title}” is next, at ${shortClock(start)}.` })
    },
    [completeAhead, currentMinutes, data.blocks, data.plan, data.settings.snapMinutes, dropLaterParts, isAheadOfNow, missed, patchBlock, refuseWaiting, today, update],
  )

  // ---- Plan tab: activities in tiers (level 1 > level 2 > level 3) ----
  const plan = useMemo(() => data.plan ?? [], [data.plan])
  const [breakingDown, setBreakingDown] = useState<string | null>(null)

  const addPlanItem = useCallback(
    (title: string, parentId: string | null = null, durationMinutes?: number, priority?: number): PlanItem | null => {
      const trimmed = title.trim()
      if (!trimmed) return null
      if (parentId && levelOf(plan, parentId) >= MAX_PLAN_LEVEL) {
        showToast('Level 3 is the smallest step: it can’t have subtasks of its own.')
        return null
      }
      const item: PlanItem = { ...newPlanItem(plan, trimmed, parentId, durationMinutes), origin: 'plan' }
      if (parentId === null) item.priority = clampPriority(priority ?? DEFAULT_PRIORITY)
      update((current) => {
        const items = current.plan ?? []
        return { ...current, plan: [...items, { ...item, order: childrenOf(items, parentId).length }] }
      })
      return item
    },
    [plan, showToast, update],
  )

  const editPlanItem = useCallback(
    (id: string, patch: Partial<Pick<PlanItem, 'title' | 'durationMinutes'>>, blockId?: string) => {
      update((current) => ({
        ...current,
        plan: (current.plan ?? []).map((item, _, items) =>
          item.id === id
            ? // A goal or milestone given a real name (instead of Unknown) stays, even once it's empty.
              { ...item, ...patch, ...(patch.title !== undefined && items.some((entry) => entry.parentId === id) ? { origin: 'plan' as const } : {}) }
            : item,
        ),
        blocks: current.blocks.map((block) => {
          if (block.planItemId !== id) return block
          let next = patch.title === undefined ? block : touchBlock(block, { title: patch.title })
          // A step on the calendar once (not split, not done) takes the new length there too.
          const single = current.blocks.filter((entry) => entry.planItemId === id && entry.status !== 'skipped').length === 1
          if (patch.durationMinutes !== undefined && single && block.status !== 'done' && block.status !== 'skipped') {
            next = touchBlock(next, { durationMinutes: patch.durationMinutes })
          }
          return next
        }),
      }), { edited: blockId ? [blockId] : [] })
    },
    [update],
  )

  /** Remove Plan activities, with everything under them and their time on the calendar. Undo puts it all back. */
  const deletePlanItems = useCallback(
    (ids: string[]) => {
      const picked = ids.map((id) => plan.find((entry) => entry.id === id)).filter((item): item is PlanItem => Boolean(item))
      if (picked.length === 0) return
      const gone = new Set(picked.flatMap((item) => subtreeIds(plan, item.id)))
      const before = plan
      const removedBlocks = data.blocks.filter((block) => block.planItemId && gone.has(block.planItemId))
      update((current) => ({
        ...current,
        plan: (current.plan ?? []).filter((entry) => !gone.has(entry.id)),
        blocks: current.blocks.filter((block) => !block.planItemId || !gone.has(block.planItemId)),
      }))
      const extra = gone.size - picked.length
      const what = picked.length === 1 ? `“${picked[0].title}”` : `${picked.length} activities`
      setToast({
        id: Date.now(),
        text: `Removed ${what}${extra ? ` and ${extra} step${extra === 1 ? '' : 's'} under ${picked.length === 1 ? 'it' : 'them'}` : ''}.`,
        undo: () => {
          update((current) => {
            const now = current.plan ?? []
            const kept = new Map(now.map((entry) => [entry.id, entry]))
            // Back in their old places; anything added since stays, at the end.
            const restored = before.filter((entry) => gone.has(entry.id) || kept.has(entry.id)).map((entry) => kept.get(entry.id) ?? entry)
            const added = now.filter((entry) => !before.some((old) => old.id === entry.id))
            const ids = new Set(current.blocks.map((block) => block.id))
            return { ...current, plan: [...restored, ...added], blocks: [...current.blocks, ...removedBlocks.filter((block) => !ids.has(block.id))] }
          })
          setToast({ id: Date.now(), text: `Put back ${what}.` })
        },
      })
    },
    [plan, data.blocks, update],
  )
  const deletePlanItem = useCallback((id: string) => deletePlanItems([id]), [deletePlanItems])

  /**
   * Make a calendar activity a session of another Plan step. What it was linked to before goes if it
   * was a one-off made on the calendar and has nothing else left (no other sessions, no steps).
   */
  const linkBlockToStep = useCallback(
    (blockId: string, stepId: string, made?: PlanItem, instead: string[] = []) => {
      update((current) => {
        // `made` is a step being created in the same change, so one undo takes both back.
        const plan = made ? [...(current.plan ?? []), made] : (current.plan ?? [])
        const block = current.blocks.find((entry) => entry.id === blockId)
        const step = plan.find((item) => item.id === stepId)
        if (!block || !step || block.planItemId === stepId) return current
        // `instead`: missed slots of that step, which this one takes the place of.
        const blocks = current.blocks
          .filter((entry) => !instead.includes(entry.id))
          .map((entry) => (entry.id === blockId ? touchBlock(entry, { planItemId: stepId, title: step.title }) : entry))
        const old = plan.find((item) => item.id === block.planItemId)
        const orphan =
          old &&
          old.origin === 'calendar' &&
          !blocks.some((entry) => entry.planItemId === old.id) &&
          !plan.some((item) => item.parentId === old.id)
        return { ...current, blocks, plan: orphan ? plan.filter((item) => item.id !== old.id) : plan }
      }, { mine: [blockId] })
    },
    [update],
  )

  /** Name a new step in a milestone and make this calendar activity a session of it (or of the step already called that). */
  /** This activity is one waiting in Unscheduled: it takes its name and place, and keeps its own time. */
  const fillFromUnscheduled = useCallback(
    (blockId: string, itemId: string) =>
      linkBlockToStep(blockId, itemId, undefined, missed.filter((block) => block.planItemId === itemId && block.id !== blockId).map((block) => block.id)),
    [linkBlockToStep, missed],
  )
  const linkBlockToNewStep = useCallback(
    (blockId: string, milestoneId: string, title: string) => {
      const name = title.trim()
      const block = data.blocks.find((entry) => entry.id === blockId)
      if (!name || !block) return
      const existing = childrenOf(plan, milestoneId).find(
        (entry) => entry.title.trim().toLowerCase() === name.toLowerCase() && childrenOf(plan, entry.id).length === 0,
      )
      if (existing) {
        linkBlockToStep(blockId, existing.id)
        return
      }
      // Still the same activity under another milestone: it keeps the emojis chosen for it.
      const was = plan.find((entry) => entry.id === block.planItemId)
      const emoji = was?.title.trim().toLowerCase() === name.toLowerCase() ? was.emoji : undefined
      const step: PlanItem = { ...newPlanItem(plan, name, milestoneId, block.durationMinutes), origin: 'plan', emoji }
      linkBlockToStep(blockId, step.id, step)
    },
    [data.blocks, linkBlockToStep, plan],
  )

  /** Paste copied Plan activities after `afterId` (or at the end as goals); the copies end up picked. */
  const pastePlanClip = useCallback(
    (clip: Extract<Clip, { kind: 'plan' }>, afterId: string | null, verb = 'Pasted') => {
      const { items, added } = pastePlan(plan, clip, afterId)
      update((current) => ({ ...current, plan: items }))
      setPlanPicked(new Set(added))
      setSelectedId(null)
      const first = clip.items.find((entry) => entry.id === clip.roots[0])
      showToast(added.length === 1 ? `${verb} “${first?.title}”.` : `${verb} ${added.length} activities.`)
      return added
    },
    [plan, showToast, update],
  )

  /**
   * Paste copied calendar activities: straight after `afterId` (later ones move along), or else at
   * the next free time on the day being viewed. The copy ends up selected.
   */
  const pasteBlockClip = useCallback(
    (blocks: TimeBlock[], afterId: string | null, verb = 'Pasted') => {
      const after = afterId ? data.blocks.find((block) => block.id === afterId) : undefined
      let next = data.blocks
      let nextPlan = plan
      let last: TimeBlock | null = null
      const copies: string[] = []
      let at = after ? { date: after.date, start: after.startMinutes + after.durationMinutes } : null
      // A duplicate is its own activity: a Plan step gets a twin beside it in the Plan (otherwise the
      // copy, sharing the step and touching it, would join back onto the original).
      const duplicating = verb === 'Duplicated'
      for (const source of blocks) {
        const day = at?.date ?? date
        const from = at?.start ?? (day === today ? Math.ceil(currentMinutes / MIN_DURATION) * MIN_DURATION : 9 * 60)
        const start = at
          ? Math.min(from, 24 * 60 - source.durationMinutes)
          : findNextFreeSlot(next, day, 'planned', from, source.durationMinutes, data.settings.snapMinutes)
        const copy = copyBlock(source, plan, { date: day, startMinutes: start })
        const original = duplicating && copy.planItemId ? nextPlan.find((item) => item.id === copy.planItemId) : undefined
        if (original) {
          const twin: PlanItem = { ...original, id: createId(), order: original.order + 0.5, done: false, repeat: undefined, createdAt: new Date().toISOString() }
          const siblings = [...nextPlan.filter((item) => item.parentId === original.parentId && item.id !== original.id), twin, original].sort(
            (a, b) => a.order - b.order,
          )
          const order = new Map(siblings.map((item, index) => [item.id, index]))
          nextPlan = [...nextPlan, twin].map((item) => (order.has(item.id) ? { ...item, order: order.get(item.id)! } : item))
          copy.planItemId = twin.id
        }
        const future = day > today || (day === today && start >= currentMinutes)
        if (future) copy.track = 'planned'
        next = [...makeRoom(next, copy).blocks, copy]
        last = copy
        copies.push(copy.id)
        at = { date: day, start: start + copy.durationMinutes }
      }
      if (!last) return
      const placed = next
      const placedPlan = nextPlan
      update((current) => ({ ...current, blocks: placed, ...(placedPlan !== plan ? { plan: placedPlan } : {}) }), { mine: copies })
      setSelectedId(last.id)
      setPlanPicked(new Set())
      if (last.date !== date) setDate(last.date)
      showToast(`${verb} “${last.title}” at ${shortClock(last.startMinutes)}.`)
    },
    [data.blocks, data.settings.snapMinutes, date, today, currentMinutes, plan, showToast, update],
  )

  /** Drag-and-drop in the Plan: put an item under a new parent (null for level 1) at a position. */
  const movePlanItem = useCallback(
    (id: string, parentId: string | null, index: number, blockId?: string) => {
      if (!canMove(plan, id, parentId)) {
        showToast('That would go deeper than level 3.')
        return
      }
      update((current) => ({ ...current, plan: moveItem(current.plan ?? [], id, parentId, index) }), { edited: blockId ? [blockId] : [] })
    },
    [plan, showToast, update],
  )

  /**
   * Make a new goal and/or milestone and put this item under it, in one change: a new goal (with a
   * new milestone inside, when given), or a new milestone under an existing goal.
   */
  const moveToNewPlanItem = useCallback(
    (id: string, made: { goal?: string; milestone?: string; goalId?: string }, blockId?: string) => {
      const goalTitle = made.goal?.trim()
      const milestoneTitle = made.milestone?.trim()
      let items = plan
      const add = (title: string, parentId: string | null) => {
        const entry: PlanItem = { ...newPlanItem(items, title, parentId), origin: 'plan', order: childrenOf(items, parentId).length }
        if (parentId === null) entry.priority = DEFAULT_PRIORITY
        items = [...items, entry]
        return entry
      }
      let parentId = made.goalId ?? null
      if (goalTitle) parentId = add(goalTitle, null).id
      if (milestoneTitle && parentId) parentId = add(milestoneTitle, parentId).id
      if (!parentId) return
      if (!canMove(items, id, parentId)) {
        showToast('That would go deeper than level 3.')
        return
      }
      const fresh = items.filter((entry) => !plan.includes(entry))
      const target = parentId
      update((current) => ({ ...current, plan: moveItem([...(current.plan ?? []), ...fresh], id, target, 0) }), { edited: blockId ? [blockId] : [] })
      showToast(`Made ${[goalTitle && `goal “${goalTitle}”`, milestoneTitle && `milestone “${milestoneTitle}”`].filter(Boolean).join(' and ')}.`)
    },
    [plan, showToast, update],
  )

  const togglePlanDone = useCallback(
    (id: string) => {
      const chosen = plan.find((item) => item.id === id)
      if (chosen?.repeat) {
        // It's never finished for good: this ticks today's next one, or unticks today's last one.
        const own = data.blocks
          .filter((block) => block.planItemId === id && block.track === 'planned' && block.date === today)
          .sort((a, b) => a.startMinutes - b.startMinutes)
        const next = own.find(isUnfinishedPlan) ?? own.findLast((block) => block.status === 'done')
        if (next) toggleBlockDone(next.id)
        else showToast(`“${chosen.title}” isn’t due today.`)
        return
      }
      const done = planStatus(plan, data.blocks, id) === 'done'
      if (!done && refuseWaiting(id)) return
      const ids = new Set(subtreeIds(plan, id))
      // The calendar follows the tick: its slots for these steps become done, or go back to planned.
      update((current) => ({
        ...current,
        plan: (current.plan ?? []).map((item) =>
          item.id === id ? { ...item, done: !done } : done && ids.has(item.id) ? { ...item, done: false } : item,
        ),
        blocks: (() => {
          if (done) {
            // Unticked: anything finished early goes back to its plan; the rest back to planned.
            let next = current.blocks
            for (const block of current.blocks) {
              if (!block.planItemId || !ids.has(block.planItemId) || block.status !== 'done') continue
              next = block.finishedEarly
                ? restoreFinished(next, block.id)
                : next.map((item) => (item.id === block.id ? touchBlock(item, { status: 'open' }) : item))
            }
            return next
          }
          // Steps that are on right now end now; their later split pieces aren't needed, so they go.
          const runningNow = current.blocks.filter(
            (block) => block.planItemId && ids.has(block.planItemId) && block.status !== 'skipped' && finishAtNow(block),
          )
          const later = new Set(dropLaterParts(current.blocks, new Set(runningNow.map((block) => block.id))).map((block) => block.id))
          const finishedNow = new Set<string>()
          const repeats = new Set(plan.filter((item) => item.repeat).map((item) => item.id))
          const next = current.blocks.filter((block) => later.has(block.id)).map((block) => {
            if (!block.planItemId || !ids.has(block.planItemId) || block.status === 'skipped') return block
            // Its repeats on other days, and later today, are still to do.
            if (repeats.has(block.planItemId) && (block.date !== today || isAheadOfNow(block))) return block
            if (!done && block.status !== 'done') {
              // Ticked while it's on: it ends now, not at its planned end.
              const finished = finishAtNow(block)
              if (finished) {
                finishedNow.add(block.id)
                return finished
              }
              // Still to come: done already, so it needs no time; it leaves the calendar below.
              if (isAheadOfNow(block)) return { ...block, status: 'skipped' as const, notes: AHEAD_MARK }
              return touchBlock(block, { status: 'done' })
            }
            if (done && block.status === 'done') return touchBlock(block, { status: 'open' })
            return block
          })
          const kept = next.filter((block) => block.notes !== AHEAD_MARK)
          return finishedNow.size ? dropLaterParts(kept, finishedNow) : kept
        })(),
      }))
    },
    [data.blocks, dropLaterParts, isAheadOfNow, plan, refuseWaiting, showToast, today, toggleBlockDone, update],
  )

  /** Titles above an item, top first. */
  const planPath = useCallback(
    (id: string) => {
      const titles: string[] = []
      let current = plan.find((item) => item.id === id)
      while (current?.parentId) {
        const parentId: string = current.parentId
        const parent = plan.find((item) => item.id === parentId)
        if (!parent) break
        titles.unshift(parent.title)
        current = parent
      }
      return titles
    },
    [plan],
  )

  /**
   * Put a Plan item on the calendar. Its smallest steps go in one after another, in order,
   * skipping any already done or already scheduled; each carries the path above it as a note.
   */
  const schedulePlanItem = useCallback(
    (id: string, startMinutes?: number, onDate: string = date) => {
      const item = plan.find((entry) => entry.id === id)
      if (!item) return
      const live = new Set(
        data.blocks.filter((block) => block.planItemId && block.status !== 'skipped').map((block) => block.planItemId),
      )
      const waiting = leavesOf(plan, id).filter((leaf) => !live.has(leaf.id) && planStatus(plan, data.blocks, leaf.id) !== 'done')
      if (waiting.length === 0) {
        showToast(`Everything in “${item.title}” is already done or on the calendar.`)
        return
      }
      // Only steps go on the calendar: a goal or milestone needs steps under it first.
      const steps = waiting.filter((leaf) => calendarReady(plan, leaf))
      const needSteps = waiting.filter((leaf) => !calendarReady(plan, leaf))
      if (steps.length === 0) {
        const first = needSteps[0]
        const kind = levelOf(plan, first.id) === 1 ? 'goal' : 'milestone'
        setToast({
          id: Date.now(),
          text: `“${first.title}” is a ${kind}: only steps go on the calendar. Add its steps first.`,
          action: provider.breakDown
            ? {
                label: 'Break it down with AI',
                run: () => {
                  // Once the steps arrive, they go on the calendar where this was dropped.
                  pendingSchedule.current = { id, startMinutes, onDate }
                  void breakDownRef.current?.(first.id)
                  setToast(null)
                },
              }
            : undefined,
        })
        return
      }
      const total = steps.reduce((sum, leaf) => sum + leaf.durationMinutes, 0)
      const from = onDate === today ? currentMinutes : 9 * 60
      const start = Math.max(
        0,
        Math.min(
          startMinutes ?? findNextFreeSlot(data.blocks, onDate, 'planned', from, total, data.settings.snapMinutes),
          DAY_MINUTES - total,
        ),
      )
      update((current) => ({ ...current, blocks: placeSteps(current.blocks, steps, onDate, start) }), { placed: steps.map((step) => step.id) })
      const scheduled =
        steps.length === 1
          ? `Scheduled “${steps[0].title}” at ${shortClock(start)}.`
          : `Scheduled “${item.title}”: ${steps.length} steps from ${shortClock(start)}.`
      showToast(
        needSteps.length
          ? `${scheduled} Not “${needSteps[0].title}”${needSteps.length > 1 ? ` and ${needSteps.length - 1} more` : ''}: add steps to it first.`
          : scheduled,
      )
    },
    [currentMinutes, data.blocks, data.settings.snapMinutes, date, plan, provider, showToast, today, update],
  )

  /** Plan my day: fill the free time on the day being viewed with waiting steps, by priority. */
  const planMyDay = useCallback(() => {
    const result = planDay(data.blocks, plan, date)
    if (result.placed.length === 0) {
      showToast(
        unscheduledRoots(plan, data.blocks).length === 0
          ? 'Nothing is waiting in Unscheduled: add goals and steps in Plan first.'
          : result.left
            ? 'No free time left on this day for the waiting steps.'
            : 'Nothing waiting is a step yet: break goals into steps in Plan first.',
      )
      return
    }
    const added = new Set(result.placed.map((block) => block.id))
    update((current) => ({ ...current, blocks: [...current.blocks, ...result.placed] }), { quiet: true })
    const first = result.placed[0]
    setToast({
      id: Date.now(),
      text: `Planned ${result.placed.length} step${result.placed.length === 1 ? '' : 's'} from ${shortClock(first.startMinutes)}${result.left ? `; ${result.left} didn’t fit` : ''}.`,
      undo: () => update((current) => ({ ...current, blocks: current.blocks.filter((block) => !added.has(block.id)) })),
    })
  }, [data.blocks, date, plan, showToast, update])

  /** Not now: put the activity off until after the next thing, and move the plans after it up. */
  const notNow = useCallback(
    (id: string) => {
      const before = data.blocks
      const fixed = before.find((block) => block.id === id && isFixed(block))
      if (fixed) {
        tellFixed(fixed)
        return
      }
      const result = putOff(before, id)
      if (!result) {
        showToast('Only a planned activity that isn’t done can be put off.')
        return
      }
      update((current) => ({ ...current, blocks: putOff(current.blocks, id)?.blocks ?? current.blocks }), { quiet: true })
      setSelectedId(null)
      const when = result.block.date === date ? shortClock(result.block.startMinutes) : `${formatShortDate(result.block.date)}, ${shortClock(result.block.startMinutes)}`
      const moved = new Map(before.map((block) => [block.id, block]))
      setToast({
        id: Date.now(),
        text: `Not now: “${result.block.title}” moved to ${when}.`,
        undo: () =>
          update((current) => ({
            ...current,
            blocks: current.blocks.map((block) => (result.blocks.some((entry) => entry.id === block.id) ? (moved.get(block.id) ?? block) : block)),
          })),
      })
    },
    [data.blocks, date, showToast, tellFixed, update],
  )

  /**
   * Give a Plan activity a day and start. If it's already on the calendar, all its unfinished
   * slots move together, keeping their spacing; if not, its steps are scheduled from there.
   */
  const setPlanItemTime = useCallback(
    (id: string, onDate: string, startMinutes: number) => {
      const item = plan.find((entry) => entry.id === id)
      if (!item) return
      if (liveSlots(data.blocks, plan, id).length === 0) {
        schedulePlanItem(id, startMinutes, onDate)
        return
      }
      update((current) => ({ ...current, blocks: moveItemSlots(current.blocks, current.plan ?? [], id, onDate, startMinutes) ?? current.blocks }), { mine: liveSlots(data.blocks, plan, id).map((block) => block.id) })
      showToast(`Moved “${item.title}” to ${onDate === today ? 'today' : formatShortDate(onDate)} at ${shortClock(startMinutes)}.`)
    },
    [data.blocks, plan, schedulePlanItem, showToast, today, update],
  )

  /** Colour activities (or goals), or clear theirs (null) so they take their goal's again. One undo step. */
  const setColors = useCallback(
    (ids: string[], color: string | null) => {
      const chosen = new Set(ids)
      // Chosen (or cleared) by hand: never given one automatically after that.
      remember(ids.map(colourKey))
      update((current) => ({
        ...current,
        plan: (current.plan ?? []).map((item) => (chosen.has(item.id) ? { ...item, color: color ?? undefined } : item)),
      }))
    },
    [remember, update],
  )
  /** Choose an activity's emojis (empty for none), or go back to ones that fit its title (null). */
  const setEmoji = useCallback(
    (id: string, emoji: string | null) =>
      update((current) => ({ ...current, plan: (current.plan ?? []).map((item) => (item.id === id ? { ...item, emoji: emoji ?? undefined } : item)) })),
    [update],
  )
  /** Do a goal's milestones, or a milestone's steps, in order (each waits for the one before) or in any order. */
  const setOrdered = useCallback(
    (id: string, ordered: boolean) =>
      update((current) => ({ ...current, plan: (current.plan ?? []).map((item) => (item.id === id ? { ...item, ordered } : item)) })),
    [update],
  )
  const setGoalColor = useCallback((id: string, color: string | null) => setColors([id], color), [setColors])

  /** Make an activity repeat (or stop), counting from `fromDate`: the day of the one being edited. */
  const setPlanRepeat = useCallback(
    (id: string, rule: Recurrence | null, fromDate?: string, all = false) => {
      const item = plan.find((entry) => entry.id === id)
      if (!item) return
      if (!fromDate) {
        // No time yet: repeating gives it one.
        const started = rule ? startRepeat(data.blocks, plan, id, rule) : null
        if (!rule) return
        if (!started) {
          showToast(`There’s no free time for “${item.title}”. Give it a time first.`)
          return
        }
        remember([repeatKey(item.title)])
        const { first, ...next } = started
        const day = first.date === today ? 'today' : formatShortDate(first.date)
        update((current) => (current.blocks === data.blocks ? { ...current, ...next } : { ...current, ...(startRepeat(current.blocks, current.plan ?? [], id, rule) ?? {}) }), {
          mine: [first.id],
          note: `“${item.title}” repeats from ${day}, in your first free time: ${clockTimes(next.plan, id, first.startMinutes)}.`,
          key: 'repeat',
        })
        return
      }
      remember([repeatKey(item.title)])
      update((current) => ({ ...current, ...(rule && all ? changeRepeatDays : setRepeat)(current.blocks, current.plan ?? [], id, rule as Recurrence, fromDate) }), {
        mine: data.blocks.filter((block) => block.planItemId === id && block.date >= today).map((block) => block.id),
      })
      showToast(rule ? `“${item.title}” repeats ${describeRecurrence(rule, fromDate).replace(/^\w/, (letter) => letter.toLowerCase())}.` : `“${item.title}” no longer repeats.`)
    },
    [data.blocks, plan, remember, showToast, today, update],
  )

  /** Make an activity picked in Repeating tasks repeat, from that day and time. */
  const repeatExisting = useCallback(
    (id: string, rule: Recurrence, startDate: string, time?: number) => {
      const item = plan.find((entry) => entry.id === id)
      if (!item) return
      const started = repeatFrom(data.blocks, plan, id, rule, startDate, time)
      if (!started) {
        showToast(`There’s no free time for “${item.title}”. Choose a time for it.`)
        return
      }
      remember([repeatKey(item.title)])
      const { first, ...next } = started
      const every = describeRecurrence(rule, first.date).replace(/^\w/, (letter) => letter.toLowerCase())
      const day = first.date === today ? 'today' : formatShortDate(first.date)
      update((current) => ({ ...current, ...(current.blocks === data.blocks ? next : (repeatFrom(current.blocks, current.plan ?? [], id, rule, startDate, time) ?? {})) }), {
        mine: [first.id],
        note: `“${item.title}” repeats ${every}, from ${day} at ${clockTimes(next.plan, id, first.startMinutes)}.`,
        key: 'repeat',
      })
    },
    [data.blocks, plan, remember, showToast, today, update],
  )

  /** Change the time or length of something that repeats, for its next one and all after it. */
  const changePlanRepeats = useCallback(
    (id: string, patch: { startMinutes?: number; durationMinutes?: number }) => {
      update((current) => ({ ...current, ...changeRepeats(current.blocks, current.plan ?? [], id, patch) }), {
        mine: data.blocks.filter((block) => block.planItemId === id).map((block) => block.id),
      })
    },
    [data.blocks, update],
  )

  /** Take a Plan item and its steps off the calendar (anything not done), back to Unscheduled. */
  const unschedulePlanItem = useCallback(
    (id: string, priority?: number) => {
      const item = plan.find((entry) => entry.id === id)
      if (!item) return
      const ids = new Set(subtreeIds(plan, id))
      const removed = data.blocks.filter(
        (block) => block.planItemId && ids.has(block.planItemId) && block.status !== 'done' && block.track === 'planned',
      ).length
      update((current) => {
        let items = (current.plan ?? []).map((entry) => (ids.has(entry.id) ? { ...entry, origin: 'plan' as const } : entry))
        if (priority !== undefined) {
          const root = rootOf(items, id)
          if (root) items = items.map((entry) => (entry.id === root.id ? { ...entry, priority: clampPriority(priority) } : entry))
        }
        return {
          ...current,
          plan: items,
          blocks: current.blocks.filter(
            (block) => !(block.planItemId && ids.has(block.planItemId) && block.status !== 'done' && block.track === 'planned'),
          ),
        }
      })
      showToast(removed ? `Took “${item.title}” off the calendar; it’s in Unscheduled.` : `“${item.title}” is in Unscheduled.`)
    },
    [data.blocks, plan, showToast, update],
  )

  /** "Use AI": ask Claude to break an item into level 2 and level 3 steps. */
  const breakDownPlanItem = useCallback(
    async (id: string) => {
      const item = plan.find((entry) => entry.id === id)
      if (!item) return
      const level = levelOf(plan, id)
      if (level >= MAX_PLAN_LEVEL) {
        showToast('Level 3 is the smallest step: it can’t be broken down further.')
        return
      }
      if (!provider.breakDown) {
        showToast('Use AI needs Claude connected. Add the steps yourself for now.')
        return
      }
      setBreakingDown(id)
      try {
        const steps = await provider.breakDown({
          title: item.title,
          level,
          parents: planPath(id),
          existing: childrenOf(plan, id).map((child) => child.title),
        })
        update((current) => {
          let items = current.plan ?? []
          // The AI gives steps in the order they're done, so a list it wrote on its own is ordered.
          if (childrenOf(items, id).length === 0) items = items.map((item) => (item.id === id ? { ...item, ordered: true } : item))
          const add = (step: (typeof steps)[number], parentId: string) => {
            const created = { ...newPlanItem(items, step.title, parentId, step.minutes), ...(step.steps.length ? { ordered: true } : {}) }
            items = [...items, created]
            for (const inner of step.steps) add(inner, created.id)
          }
          for (const step of steps) add(step, id)
          return { ...current, plan: items }
        }, { note: `Broke “${item.title}” into ${steps.length} steps. Drag them to rearrange.`, key: 'breakdown' })
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'The AI couldn’t break that down.')
      } finally {
        setBreakingDown(null)
      }
    },
    [plan, planPath, provider, showToast, update],
  )

  // "Break it down with AI" from a refused drop: schedule the new steps once they're in the Plan.
  useEffect(() => {
    breakDownRef.current = breakDownPlanItem
  }, [breakDownPlanItem])
  useEffect(() => {
    const pending = pendingSchedule.current
    if (!pending || breakingDown) return
    pendingSchedule.current = null
    if (leavesOf(plan, pending.id).some((leaf) => calendarReady(plan, leaf))) schedulePlanItem(pending.id, pending.startMinutes, pending.onDate)
  }, [plan, breakingDown, schedulePlanItem])

  const setZoom = useCallback(
    (zoom: ZoomLevel) => {
      // Choosing a zoom level leaves the Whole day or ¾ day view.
      update((current) => ({ ...current, settings: { ...current.settings, zoom, fit: undefined, wholeDay: undefined } }))
    },
    [update],
  )

  const setFit = useCallback(
    (fit: DayFit) => update((current) => ({ ...current, settings: { ...current.settings, fit, wholeDay: undefined } })),
    [update],
  )

  /** Where the calendar's zoom is among ZOOM_STEPS (0 = the whole day). */
  const zoomStep = Math.max(0, ZOOM_STEPS.indexOf(data.settings.fit ?? (data.settings.wholeDay ? 'whole' : data.settings.zoom)))
  /** Zoom out (negative) or in (positive) by whole steps, stopping at either end. */
  const zoomBy = useCallback(
    (delta: number) => {
      const step = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, zoomStep + delta))]
      if (step === ZOOM_STEPS[zoomStep]) return
      if (typeof step === 'number') setZoom(step)
      else setFit(step)
    },
    [setFit, setZoom, zoomStep],
  )

  const setSnap = useCallback(
    (snapMinutes: SnapMinutes) => {
      update((current) => ({ ...current, settings: { ...current.settings, snapMinutes } }))
    },
    [update],
  )

  /** Replace everything with a backup file's contents; ⌘Z brings back what was there. */
  const importData = useCallback(
    (backup: AppData) => {
      update(() => ({ ...backup, blocks: resolveOverlaps(backup.blocks) }), { quiet: true })
      setSelectedId(null)
      setDate(todayISO())
      setToast({ id: Date.now(), text: `Restored ${backup.blocks.length} activities and ${(backup.plan ?? []).length} Plan items from the backup. ⌘Z to undo.` })
    },
    [update],
  )

  /** Start fresh: clear the calendar, Plan, tasks and reflections, keeping settings. */
  const startFresh = useCallback(() => {
    update((current) => ({ ...current, blocks: [], plan: [], tasks: [], activities: [], reflections: {}, sampleSeeded: true, sampleCleared: true }))
    setSelectedId(null)
    setToast({ id: Date.now(), text: 'Started fresh: everything is cleared. ⌘Z to undo.' })
  }, [update])

  /** Whether the app does obvious things by itself (planning a new day, filing, repeats, colours). */
  const setAutomate = useCallback(
    (automate: boolean) => update((current) => ({ ...current, settings: { ...current.settings, automate } })),
    [update],
  )

  const setReminders = useCallback(
    (reminders: boolean) => update((current) => ({ ...current, settings: { ...current.settings, reminders } })),
    [update],
  )

  const clearSample = useCallback(() => {
    update((current) => clearSampleDay(current, todayISO()))
    showToast('Sample day cleared.')
  }, [showToast, update])

  const restoreSample = useCallback(() => {
    const todayDate = todayISO()
    update((current) => ({
      ...current,
      blocks: [...current.blocks.filter((block) => block.source !== 'sample'), ...createSampleDay(todayDate)],
      sampleSeeded: true,
      sampleCleared: false,
    }))
    setDate(todayDate)
    showToast('Sample day restored.')
  }, [showToast, update])

  return {
    data,
    date,
    setDate,
    goToday: () => {
      setDate(todayISO())
      setTodayJump((count) => count + 1)
    },
    todayJump,
    // “Running over” goes as soon as that activity is finished: its Undo would open it again.
    notices: notices.filter((notice) => !notice.about || data.blocks.some((block) => block.id === notice.about && isUnfinishedPlan(block))),
    dismissNotice,
    tell,
    setAutomate,
    changePlanRepeats,
    repeatExisting,
    setFixed,
    tellFixed,
    setOrdered,
    reminderId,
    dismissReminder: () => setReminderId(null),
    goPrev: () => setDate((current) => addDaysISO(current, -1)),
    goNext: () => setDate((current) => addDaysISO(current, 1)),
    dayBlocks,
    summary,
    selected,
    selectedId,
    setSelectedId,
    reflection,
    today,
    currentMinutes,
    toast,
    moveToNewPlanItem,
    timeUpId,
    dismissTimeUp: () => setTimeUpId(null),
    addTime,
    provider,
    hostedModels,
    modelChoice,
    setModelChoice,
    addBlock,
    addQuickBlock,
    patchBlock,
    moveBlock,
    resizeBlock,
    settleMovedBlock,
    moveBlocksBy,
    deleteBlock,
    unscheduleBlock,
    unscheduleBlocks,
    setStatus,
    applyParsedDraft,
    applyAssistant,
    undoAssistant,
    addCoachStarter,
    saveReflection,
    tasks,
    addTask,
    editTask,
    completeTask,
    undoTask,
    deleteTask,
    unscheduled,
    upcoming,
    setPlanPriority,
    missed,
    plan,
    breakingDown,
    addPlanItem,
    editPlanItem,
    deletePlanItem,
    deletePlanItems,
    planMyDay,
    notNow,
    undo,
    redo,
    pastePlanClip,
    pasteBlockClip,
    planPicked,
    setPlanPicked,
    detailsId,
    setDetailsId,
    openDetails,
    movePlanItem,
    togglePlanDone,
    schedulePlanItem,
    unschedulePlanItem,
    setPlanItemTime,
    setPlanRepeat,
    setGoalColor,
    setEmoji,
    setColors,
    linkBlockToStep,
    linkBlockToNewStep,
    fillFromUnscheduled,
    breakDownPlanItem,
    scheduleActivity,
    toggleBlockDone,
    setZoom,
    setFit,
    zoomStep,
    zoomBy,
    setSnap,
    clearSample,
    importData,
    startFresh,
    setReminders,
    restoreSample,
    showToast,
    hasSample: data.blocks.some((block) => block.source === 'sample'),
  }
}

export type CalendarController = ReturnType<typeof useCalendar>
