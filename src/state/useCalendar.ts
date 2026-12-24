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
} from '../domain/blocks'
import { createSampleDay } from '../domain/seed'
import {
  completeTask as completeTaskOccurrence,
  createTask,
  describeRecurrence,
  patchTask,
  undoLastCompletion,
  type Recurrence,
  type RecurringTask,
} from '../domain/tasks'
import { missedBlocks, upcomingBlocks } from '../domain/insights'
import { setRepeat } from '../domain/repeat'
import { fitIn, makeRoom, resolveOverlaps } from '../domain/makeRoom'
import { clampPriority, DEFAULT_PRIORITY } from '../domain/priority'
import { calendarReady, nextUnscheduledStep, planPriority, rootOf, syncUniversal, unscheduledRoots } from '../domain/universal'
import { copyBlock, pastePlan, type Clip } from '../domain/clipboard'
import { canMove, childrenOf, leavesOf, levelOf, moveItem, newPlanItem, planStatus, subtreeIds } from '../domain/plan'
import { extendOverruns, finishAtNow, restoreFinished, settleMove } from '../domain/reschedule'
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

export interface ToastMessage {
  id: number
  text: string
  /** Shown as an Undo button; the message then stays up longer. */
  undo?: () => void
  /** Any other one-click follow-up, such as "Break it down with AI". */
  action?: { label: string; run: () => void }
}

export function useCalendar() {
  const [data, setData] = useState<AppData>(() => {
    // One activity at a time, even for plans saved before every path enforced it.
    const loaded = syncUniversal(loadOrSeed())
    const blocks = resolveOverlaps(loaded.blocks)
    return blocks === loaded.blocks ? loaded : syncUniversal({ ...loaded, blocks })
  })
  const [date, setDate] = useState(() => todayISO())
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
  const updateRef = useRef<((recipe: (current: AppData) => AppData) => void) | null>(null)
  // Missed activities moved back by Undo: they stay put in the Missed list.
  const keepMissed = useRef(new Set<string>())
  // Reminders already shown, so each start is told once.
  const reminded = useRef(new Set<string>())
  useEffect(() => {
    const tick = () => {
      const at = new Date()
      setNow(at)
      // Missed today: move to the next free time, highest priority first.
      const missed = rescheduleMissed(latest.current.blocks, latest.current.plan ?? [], at, keepMissed.current)
      if (missed.moved.length > 0 && updateRef.current) {
        const change = updateRef.current
        const before = new Map(missed.moved.map((block) => [block.id, block]))
        change((current) => ({ ...current, blocks: rescheduleMissed(current.blocks, current.plan ?? [], at, keepMissed.current).blocks }))
        const first = missed.blocks.find((block) => block.id === missed.moved[0].id)
        setToast({
          id: Date.now(),
          text:
            missed.moved.length === 1 && first
              ? `Missed “${first.title}”: moved to ${shortClock(first.startMinutes)}.`
              : `${missed.moved.length} missed activities moved to free time later today.`,
          undo: () => {
            for (const id of before.keys()) keepMissed.current.add(id)
            change((current) => ({ ...current, blocks: current.blocks.map((block) => before.get(block.id) ?? block) }))
          },
        })
      }
      // Reminders, when switched on and allowed: as each planned activity starts.
      const remind = latest.current.settings.reminders && 'Notification' in window && Notification.permission === 'granted'
      if (remind) {
        const day = todayISO(at)
        const minute = nowMinutes(at)
        for (const block of latest.current.blocks) {
          const starting =
            block.date === day &&
            block.track === 'planned' &&
            (block.status === 'open' || block.status === 'in_progress') &&
            block.startMinutes <= minute &&
            minute < block.startMinutes + 2
          if (!starting || reminded.current.has(block.id)) continue
          reminded.current.add(block.id)
          new Notification(`Now: ${block.title}`, {
            body: `${shortClock(block.startMinutes)} – ${shortClock(block.startMinutes + block.durationMinutes)}`,
            tag: block.id,
          })
        }
      }
      const { extended } = extendOverruns(latest.current.blocks, at)
      if (extended.length === 0) return
      setData((current) => syncUniversal({ ...current, blocks: extendOverruns(current.blocks, at).blocks }))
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
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [])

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
  const update = useCallback((recipe: (current: AppData) => AppData) => {
    setData((current) => {
      const next = syncUniversal(recipe(current))
      if (next === current) return current
      const at = Date.now()
      // The same `current` can come through twice (React may run this twice): record it once.
      if (at - lastChange.current > UNDO_GROUP_MS && past.current.at(-1) !== current) {
        past.current = [...past.current.slice(-(UNDO_LIMIT - 1)), current]
      }
      lastChange.current = at
      future.current = []
      return next
    })
    keepHistory()
  }, [keepHistory])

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
    }) => {
      const { select = true, ...blockInput } = input
      const block = createBlock({
        date,
        snapMinutes: data.settings.snapMinutes,
        ...blockInput,
      })
      // One activity at a time: anything it lands on is split around it or moved along.
      const room = makeRoom(data.blocks, block)
      update((current) => ({ ...current, blocks: [...makeRoom(current.blocks, block).blocks, block] }))
      if (select) setSelectedId(block.id)
      if (room.split.length > 0) showToast(`Fitted “${block.title}” in: “${room.split[0]}” carries on after it.`)
      return block
    },
    [date, data.blocks, data.settings.snapMinutes, showToast, update],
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
    (id: string, patch: Partial<TimeBlock>) => {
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
      })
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
      update((current) => ({
        ...current,
        // Wherever it lands, it's the only thing happening then: what it covers is split or moved along.
        blocks: fitIn([...current.blocks.map((block) => (block.id === id ? moved : block)), ...(done ? [done] : [])], id),
      }))
      if (done) showToast(`Kept ${done.durationMinutes} min of “${done.title}” as done; the rest is planned for later.`)
    },
    [data.blocks, showToast, update],
  )

  /** Change an event's day or time in one step, as the edit panel does. */
  /** Change an activity's length; if it now runs into the next one, that one moves along. */
  const resizeBlock = useCallback(
    (id: string, durationMinutes: number) => {
      patchBlock(id, { durationMinutes })
      update((current) => ({ ...current, blocks: fitIn(current.blocks, id) }))
    },
    [patchBlock, update],
  )

  const moveBlock = useCallback(
    (id: string, patch: Pick<Partial<TimeBlock>, 'date' | 'startMinutes'>) => {
      const before = data.blocks.find((block) => block.id === id)
      if (!before) return
      const { moved, done } = settleMove(before, touchBlock(before, patch))
      update((current) => ({
        ...current,
        // Wherever it lands, it's the only thing happening then: what it covers is split or moved along.
        blocks: fitIn([...current.blocks.map((block) => (block.id === id ? moved : block)), ...(done ? [done] : [])], id),
      }))
      if (done) showToast(`Kept ${done.durationMinutes} min of “${done.title}” as done; the rest is planned for later.`)
    },
    [data.blocks, showToast, update],
  )

  /**
   * Move several activities together by the same number of minutes, keeping their spacing (one undo
   * step). What they land on makes room for them; they never push each other.
   */
  const moveBlocksBy = useCallback(
    (ids: string[], deltaMinutes: number) => {
      if (!deltaMinutes || !ids.length) return
      const chosen = new Set(ids)
      update((current) => {
        const group = current.blocks.filter((block) => chosen.has(block.id)).map((block) => touchBlock(block, { startMinutes: block.startMinutes + deltaMinutes }))
        let others = current.blocks.filter((block) => !chosen.has(block.id))
        for (const block of group) others = fitIn([...others, block], block.id).filter((entry) => entry.id !== block.id)
        return { ...current, blocks: [...others, ...group] }
      })
    },
    [update],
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
      const running = block.date === today && block.startMinutes <= currentMinutes && currentMinutes < block.startMinutes + block.durationMinutes
      const spent = running ? Math.floor((currentMinutes - block.startMinutes) / 5) * 5 : 0
      const keep = spent >= MIN_DURATION && spent < block.durationMinutes
      const rest = keep ? block.durationMinutes - spent : block.durationMinutes
      update((current) => {
        let plan = current.plan ?? []
        const item = plan.find((entry) => entry.id === block.planItemId)
        if (!item) return current
        let blocks: TimeBlock[]
        if (keep) {
          // The part done stays on the calendar with this step; the rest becomes a new step after it.
          blocks = current.blocks.map((entry) => (entry.id === id ? touchBlock(entry, { durationMinutes: spent, status: 'done' }) : entry))
          const restItem: PlanItem = {
            ...newPlanItem(plan, item.title, item.parentId, rest),
            origin: 'plan',
            priority: item.priority,
          }
          plan = moveItem([...plan, restItem], restItem.id, item.parentId, item.order + 1)
        } else {
          blocks = current.blocks.filter((entry) => entry.id !== id)
          plan = plan.map((entry) => (entry.id === item.id ? { ...entry, origin: 'plan' as const } : entry))
        }
        if (priority !== undefined) {
          const root = rootOf(plan, item.id)
          if (root) plan = plan.map((entry) => (entry.id === root.id ? { ...entry, priority: clampPriority(priority) } : entry))
        }
        return { ...current, blocks, plan }
      })
      setSelectedId((current) => (current === id ? null : current))
      showToast(
        keep
          ? `Kept ${spent} min of “${block.title}” as done; the other ${rest} min is back in Unscheduled.`
          : `Moved “${block.title}” back to Unscheduled${priority !== undefined ? ` at priority ${clampPriority(priority)}` : ''}.`,
      )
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
      const items = new Set(blocks.filter((block) => finishedIds.has(block.id) && block.planItemId).map((block) => block.planItemId))
      const isLaterPart = (block: TimeBlock) =>
        !finishedIds.has(block.id) &&
        !!block.planItemId &&
        items.has(block.planItemId) &&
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
    [currentMinutes, today],
  )

  /**
   * Ticked done before its time: it's done, so it needs no time later. Its slots still to come
   * leave the calendar, its step counts as done in the Plan, and Undo puts it all back.
   */
  const completeAhead = useCallback(
    (block: TimeBlock) => {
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

  const setStatus = useCallback(
    (id: string, status: BlockStatus) => {
      // Done while it's still on: it's finished now, so it ends now and frees the rest of its time.
      const block = data.blocks.find((item) => item.id === id)
      if (status === 'done' && block && block.status !== 'done' && isAheadOfNow(block)) {
        completeAhead(block)
        return
      }
      const finished = status === 'done' && block ? finishAtNow(block) : null
      if (finished) {
        update((current) => ({
          ...current,
          blocks: dropLaterParts(current.blocks.map((item) => (item.id === id ? finished : item)), new Set([id])),
        }))
        return
      }
      if (block?.status === 'done' && status !== 'done' && block.finishedEarly) {
        update((current) => ({
          ...current,
          blocks: restoreFinished(current.blocks, id).map((item) => (item.id === id ? touchBlock(item, { status }) : item)),
        }))
        return
      }
      patchBlock(id, { status })
    },
    [completeAhead, data.blocks, dropLaterParts, isAheadOfNow, patchBlock, update],
  )

  /** Make an assistant turn's changes. Returns what Undo needs, or null if nothing changed. */
  const applyAssistant = useCallback(
    (actions: AssistantAction[]): AssistantUndo | null => {
      if (actions.length === 0) return null
      const result = applyAssistantActions(data.blocks, actions, new Date(), data.plan ?? [])
      if (result.undo.added.length === 0 && result.undo.previous.length === 0 && !result.undo.plan) return null
      update((current) => ({ ...current, blocks: result.blocks, plan: result.plan }))
      setSelectedId(null)
      // Show the day that changed, so the change does not happen out of sight.
      const [onlyDay] = result.dates
      if (result.dates.length === 1 && onlyDay && onlyDay !== date) setDate(onlyDay)
      return result.undo
    },
    [data.blocks, data.plan, date, update],
  )

  const undoAssistant = useCallback(
    (undo: AssistantUndo) => {
      update((current) => ({ ...current, blocks: revertAssistantChanges(current.blocks, undo), plan: undo.plan ?? current.plan }))
      setSelectedId(null)
      showToast('Undid the assistant’s changes.')
    },
    [showToast, update],
  )

  const applyParsedDraft = useCallback(
    (draft: ParsedBlockDraft) => {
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
      })
      showToast(draft.explanation)
      // Show the day the block went on, so it does not vanish from view.
      if (draft.date && draft.date !== date) setDate(draft.date)
      return block
    },
    [addBlock, date, showToast],
  )

  const addCoachStarter = useCallback(
    (result: CoachResult) => {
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
      })
      showToast('Added a 10-minute starter to the planned track.')
      return block
    },
    [addBlock, data.blocks, data.settings.snapMinutes, date, showToast],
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
      update((current) => ({
        ...current,
        reflections: { ...current.reflections, [date]: saved },
      }))
      showToast('Reflection saved for this date.')
    },
    [date, showToast, summary, update],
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
      if (task) showToast(`Done: “${task.title}”. Next one is scheduled.`)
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

  /** Unscheduled: level 1 Plan activities still waiting for a time, highest priority (1) first. */
  const unscheduled = useMemo(() => unscheduledRoots(data.plan ?? [], data.blocks), [data.plan, data.blocks])
  /** On the calendar and not done yet, soonest first. */
  // Activities with a repeat rule: lists show only their next repeat.
  const repeatingIds = useMemo(() => new Set((data.plan ?? []).filter((item) => item.repeat).map((item) => item.id)), [data.plan])
  const upcoming = useMemo(
    () => upcomingBlocks(data.blocks, today, currentMinutes, undefined, repeatingIds),
    [currentMinutes, data.blocks, repeatingIds, today],
  )

  /** Set a level 1 activity's priority, 1 (do first) to 10 (whenever). */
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
      .sort((a, b) => a.priority - b.priority || a.index - b.index)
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
        })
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
      const topMissed = missed.find((item) => item.id !== id)
      const topStep = nextUnscheduledStep(plan, data.blocks)
      const missedFirst = topMissed && (!topStep || priorityOfItem(topMissed.planItemId) <= priorityOfItem(topStep.id))
      const nextMissed = missedFirst ? topMissed : undefined
      const nextActivity = missedFirst ? null : topStep
      const next = nextMissed ?? nextActivity
      if (!next) {
        update((current) => ({
          ...current,
          blocks: dropLaterParts(current.blocks.map((item) => (item.id === id ? finished : item)), new Set([id])),
        }))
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
      })
      showToast(`Done early. Next up: “${next.title}” at ${shortClock(start)}.`)
    },
    [completeAhead, currentMinutes, data.blocks, data.plan, data.settings.snapMinutes, dropLaterParts, isAheadOfNow, missed, patchBlock, showToast, today, update],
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
    (id: string, patch: Partial<Pick<PlanItem, 'title' | 'durationMinutes'>>) => {
      update((current) => ({
        ...current,
        plan: (current.plan ?? []).map((item) => (item.id === id ? { ...item, ...patch } : item)),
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
      }))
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
    (blockId: string, stepId: string, made?: PlanItem) => {
      update((current) => {
        // `made` is a step being created in the same change, so one undo takes both back.
        const plan = made ? [...(current.plan ?? []), made] : (current.plan ?? [])
        const block = current.blocks.find((entry) => entry.id === blockId)
        const step = plan.find((item) => item.id === stepId)
        if (!block || !step || block.planItemId === stepId) return current
        const blocks = current.blocks.map((entry) => (entry.id === blockId ? touchBlock(entry, { planItemId: stepId, title: step.title }) : entry))
        const old = plan.find((item) => item.id === block.planItemId)
        const orphan =
          old &&
          old.origin === 'calendar' &&
          !blocks.some((entry) => entry.planItemId === old.id) &&
          !plan.some((item) => item.parentId === old.id)
        return { ...current, blocks, plan: orphan ? plan.filter((item) => item.id !== old.id) : plan }
      })
    },
    [update],
  )

  /** Name a new step in a milestone and make this calendar activity a session of it (or of the step already called that). */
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
      const step: PlanItem = { ...newPlanItem(plan, name, milestoneId, block.durationMinutes), origin: 'plan' }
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
        at = { date: day, start: start + copy.durationMinutes }
      }
      if (!last) return
      const placed = next
      const placedPlan = nextPlan
      update((current) => ({ ...current, blocks: placed, ...(placedPlan !== plan ? { plan: placedPlan } : {}) }))
      setSelectedId(last.id)
      setPlanPicked(new Set())
      if (last.date !== date) setDate(last.date)
      showToast(`${verb} “${last.title}” at ${shortClock(last.startMinutes)}.`)
    },
    [data.blocks, data.settings.snapMinutes, date, today, currentMinutes, plan, showToast, update],
  )

  /** Drag-and-drop in the Plan: put an item under a new parent (null for level 1) at a position. */
  const movePlanItem = useCallback(
    (id: string, parentId: string | null, index: number) => {
      if (!canMove(plan, id, parentId)) {
        showToast('That would go deeper than level 3.')
        return
      }
      update((current) => ({ ...current, plan: moveItem(current.plan ?? [], id, parentId, index) }))
    },
    [plan, showToast, update],
  )

  /**
   * Make a new goal and/or milestone and put this item under it, in one change: a new goal (with a
   * new milestone inside, when given), or a new milestone under an existing goal.
   */
  const moveToNewPlanItem = useCallback(
    (id: string, made: { goal?: string; milestone?: string; goalId?: string }) => {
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
      update((current) => ({ ...current, plan: moveItem([...(current.plan ?? []), ...fresh], id, target, 0) }))
      showToast(`Made ${[goalTitle && `goal “${goalTitle}”`, milestoneTitle && `milestone “${milestoneTitle}”`].filter(Boolean).join(' and ')}.`)
    },
    [plan, showToast, update],
  )

  const togglePlanDone = useCallback(
    (id: string) => {
      const done = planStatus(plan, data.blocks, id) === 'done'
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
          const next = current.blocks.filter((block) => later.has(block.id)).map((block) => {
            if (!block.planItemId || !ids.has(block.planItemId) || block.status === 'skipped') return block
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
    [data.blocks, dropLaterParts, isAheadOfNow, plan, update],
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
      update((current) => ({ ...current, blocks: placeSteps(current.blocks, steps, onDate, start) }))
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
    update((current) => ({ ...current, blocks: [...current.blocks, ...result.placed] }))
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
      const result = putOff(before, id)
      if (!result) {
        showToast('Only a planned activity that isn’t done can be put off.')
        return
      }
      update((current) => ({ ...current, blocks: putOff(current.blocks, id)?.blocks ?? current.blocks }))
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
    [data.blocks, date, showToast, update],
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
      update((current) => ({ ...current, blocks: moveItemSlots(current.blocks, current.plan ?? [], id, onDate, startMinutes) ?? current.blocks }))
      showToast(`Moved “${item.title}” to ${onDate === today ? 'today' : formatShortDate(onDate)} at ${shortClock(startMinutes)}.`)
    },
    [data.blocks, plan, schedulePlanItem, showToast, today, update],
  )

  /** Colour activities (or goals), or clear theirs (null) so they take their goal's again. One undo step. */
  const setColors = useCallback(
    (ids: string[], color: string | null) => {
      const chosen = new Set(ids)
      update((current) => ({
        ...current,
        plan: (current.plan ?? []).map((item) => (chosen.has(item.id) ? { ...item, color: color ?? undefined } : item)),
      }))
    },
    [update],
  )
  const setGoalColor = useCallback((id: string, color: string | null) => setColors([id], color), [setColors])

  /** Make an activity repeat (or stop), counting from `fromDate`: the day of the one being edited. */
  const setPlanRepeat = useCallback(
    (id: string, rule: Recurrence | null, fromDate: string) => {
      const item = plan.find((entry) => entry.id === id)
      if (!item) return
      update((current) => ({ ...current, ...setRepeat(current.blocks, current.plan ?? [], id, rule, fromDate) }))
      showToast(rule ? `“${item.title}” repeats ${describeRecurrence(rule, fromDate).replace(/^\w/, (letter) => letter.toLowerCase())}.` : `“${item.title}” no longer repeats.`)
    },
    [plan, showToast, update],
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
          const add = (step: (typeof steps)[number], parentId: string) => {
            const created = newPlanItem(items, step.title, parentId, step.minutes)
            items = [...items, created]
            for (const inner of step.steps) add(inner, created.id)
          }
          for (const step of steps) add(step, id)
          return { ...current, plan: items }
        })
        showToast(`Broke “${item.title}” into ${steps.length} steps. Drag them to rearrange.`)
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
      update(() => ({ ...backup, blocks: resolveOverlaps(backup.blocks) }))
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
    setColors,
    linkBlockToStep,
    linkBlockToNewStep,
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
