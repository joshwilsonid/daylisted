import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { emojisFor } from '../domain/emoji'
import { canMove, childrenOf, leavesOf, levelOf, planStatus, scheduledFor, totalMinutes, type PlanStatus } from '../domain/plan'
import { historyByItem, minutesSpent } from '../domain/history'
import { MAX_PLAN_LEVEL, type PlanItem } from '../domain/types'
import { PRIORITY_HINT } from '../domain/priority'
import { calendarReady, goalColor, hasUnscheduled, planPriority } from '../domain/universal'
import type { CalendarController } from '../state/useCalendar'
import { activityDrag } from './activityDrag'
import { PLAN_MIME, planDrag } from './planDrag'
import { TimeEditor } from './TimeEditor'
import { tierName, tierRowClass } from './tierStyle'

const LENGTHS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240]

type Where = 'before' | 'after' | 'inside'
interface DropTarget {
  id: string | null
  where: Where
}

const OPEN_GROUPS_KEY = 'daylisted.planOpen'

function readOpenGroups(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function PlanPanel({ calendar }: { calendar: CalendarController }) {
  const { plan } = calendar
  // Folded by default: just the goals. Whatever you open stays open next time; anything new starts folded.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    const open = new Set(readOpenGroups())
    return new Set(plan.filter((item) => plan.some((child) => child.parentId === item.id) && !open.has(item.id)).map((item) => item.id))
  })
  useEffect(() => {
    const open = plan.filter((item) => plan.some((child) => child.parentId === item.id) && !collapsed.has(item.id)).map((item) => item.id)
    localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(open))
  }, [collapsed, plan])
  const [adding, setAdding] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [query, setQuery] = useState('')
  // Selected rows: click to pick one, Cmd/Ctrl or Shift-click for more; Backspace or Delete removes them.
  const { planPicked: picked, setPlanPicked: setPicked } = calendar
  const [renaming, setRenaming] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; ids: string[] } | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const allRoots = childrenOf(plan, null)

  // Search works like find-in-page: the list stays whole; it opens up and scrolls to each match.
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const searching = words.length > 0
  const [current, setCurrent] = useState(0)
  const { order, opened } = useMemo(() => {
    const order: string[] = []
    const opened = new Set<string>()
    if (!words.length) return { order, opened }
    // In list order, top to bottom.
    const walk = (parentId: string | null) => {
      for (const item of childrenOf(plan, parentId)) {
        const title = item.title.toLowerCase()
        if (words.every((word) => title.includes(word))) order.push(item.id)
        walk(item.id)
      }
    }
    walk(null)
    for (const id of order) {
      let parentId = plan.find((item) => item.id === id)?.parentId ?? null
      while (parentId) {
        opened.add(parentId)
        parentId = plan.find((item) => item.id === parentId)?.parentId ?? null
      }
    }
    return { order, opened }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, query])
  const matches = useMemo(() => new Set(order), [order])
  const currentId = order.length ? order[Math.min(current, order.length - 1)] : null

  useEffect(() => {
    if (!currentId) return
    const row = document.querySelector<HTMLElement>(`[data-plan-row="${currentId}"]`)
    row?.style.setProperty('scroll-margin-top', '96px')
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [currentId, query])

  function step(by: number) {
    if (!order.length) return
    setCurrent((index) => (Math.min(index, order.length - 1) + by + order.length) % order.length)
  }

  // Only rows that still exist count as picked.
  const pickedIds = plan.filter((item) => picked.has(item.id)).map((item) => item.id)
  const { deletePlanItems, setSelectedId } = calendar

  function pick(id: string, add: boolean) {
    setSelectedId(null) // the calendar's own selection would also answer Backspace
    setPicked((current) => {
      if (!add) return new Set([id])
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // The keyboard in the Plan: arrows move through the rows, Space ticks, Enter renames,
  // Tab and Shift+Tab move a row a level in or out, Alt+arrows reorder, Backspace deletes.
  const keys = useRef({ pickedIds, plan, collapsed, pick, toggleCollapse })
  useEffect(() => {
    keys.current = { pickedIds, plan, collapsed, pick, toggleCollapse }
  })
  const { togglePlanDone, movePlanItem } = calendar
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      if (event.metaKey || event.ctrlKey) return
      const { pickedIds, plan, collapsed, pick, toggleCollapse } = keys.current
      const rows = [...document.querySelectorAll<HTMLElement>('[data-plan-row]')].map((row) => row.dataset.planRow ?? '')
      const focusId = pickedIds.at(-1)
      const show = (id: string) =>
        document.querySelector(`[data-plan-row="${id}"]`)?.scrollIntoView({ block: 'nearest' })
      if (!focusId) {
        // Nothing picked yet: the arrows start at the top (or bottom) of the list.
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && rows.length && !event.altKey) {
          event.preventDefault()
          const id = event.key === 'ArrowDown' ? rows[0] : rows[rows.length - 1]
          pick(id, false)
          show(id)
        }
        return
      }
      const item = plan.find((entry) => entry.id === focusId)
      if (!item) return
      const siblings = plan.filter((entry) => entry.parentId === item.parentId).sort((a, b) => a.order - b.order)
      // Finished ones may be hidden: moving goes by the rows on show.
      const shown = siblings.filter((entry) => rows.includes(entry.id))
      const place = shown.findIndex((entry) => entry.id === item.id)
      const hasChildren = plan.some((entry) => entry.parentId === item.id)
      switch (event.key) {
        case 'Escape':
          setPicked(new Set())
          return
        case 'Backspace':
        case 'Delete':
          if (event.repeat || event.altKey) return
          event.preventDefault()
          deletePlanItems(pickedIds)
          setPicked(new Set())
          return
        case 'ArrowDown':
        case 'ArrowUp': {
          event.preventDefault()
          const down = event.key === 'ArrowDown'
          if (event.altKey) {
            // Reorder among its siblings.
            const next = place < 0 ? undefined : shown[down ? place + 1 : place - 1]
            if (next) movePlanItem(item.id, item.parentId, siblings.indexOf(next))
            return
          }
          const at = rows.indexOf(item.id)
          const id = rows[Math.max(0, Math.min(rows.length - 1, at + (down ? 1 : -1)))]
          if (!id) return
          if (event.shiftKey) setPicked(new Set([...pickedIds, id]))
          else pick(id, false)
          show(id)
          return
        }
        case 'ArrowRight':
          event.preventDefault()
          if (hasChildren && collapsed.has(item.id)) toggleCollapse(item.id)
          else if (hasChildren) {
            const first = plan.filter((entry) => entry.parentId === item.id && rows.includes(entry.id)).sort((a, b) => a.order - b.order)[0]
            if (first) pick(first.id, false)
          }
          return
        case 'ArrowLeft':
          event.preventDefault()
          if (hasChildren && !collapsed.has(item.id)) toggleCollapse(item.id)
          else if (item.parentId) pick(item.parentId, false)
          return
        case ' ':
          event.preventDefault()
          for (const id of pickedIds) togglePlanDone(id)
          return
        case 'Enter':
          event.preventDefault()
          setRenaming(item.id)
          return
        case 'Tab': {
          event.preventDefault()
          if (event.shiftKey) {
            // Out a level: just after its parent.
            const parent = plan.find((entry) => entry.id === item.parentId)
            if (!parent) return
            const parentSiblings = plan.filter((entry) => entry.parentId === parent.parentId).sort((a, b) => a.order - b.order)
            movePlanItem(item.id, parent.parentId, parentSiblings.findIndex((entry) => entry.id === parent.id) + 1)
          } else {
            // In a level: the last step of the row above it.
            const above = shown[place - 1]
            if (!above) return
            movePlanItem(item.id, above.id, plan.filter((entry) => entry.parentId === above.id).length)
            if (collapsed.has(above.id)) toggleCollapse(above.id)
          }
          return
        }
      }
    }
    // A click anywhere that isn't a Plan row (or its details panel) lets go of the selection.
    const onDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('[data-plan-row], [data-plan-menu], [data-testid="toast"], [data-testid="plan-details-panel"], [data-testid="time-editor"]')) return
      setPicked(new Set())
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [deletePlanItems, setPicked, togglePlanDone, movePlanItem])

  useEffect(() => {
    if (!menu) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== 'Escape') return
      if (event.target instanceof HTMLElement && event.target.closest('[data-plan-menu]')) return
      setMenu(null)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', close)
    window.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', close)
      window.removeEventListener('scroll', close, true)
    }
  }, [menu])

  // "/" jumps to the search box, as in many apps.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const statuses = useMemo(() => {
    const map = new Map<string, PlanStatus>()
    for (const item of plan) map.set(item.id, planStatus(plan, calendar.data.blocks, item.id, calendar.today, calendar.currentMinutes))
    return map
  }, [plan, calendar.data.blocks, calendar.today, calendar.currentMinutes])

  const history = useMemo(() => historyByItem(calendar.data.blocks, plan), [calendar.data.blocks, plan])

  // Finished activities stay out of the way unless asked for, at every level. One that repeats is never
  // finished, so it and what it's part of stay. While searching, a match is shown wherever it is.
  const finished = useMemo(() => {
    const keep = new Set<string>()
    for (const item of plan) {
      if (!item.repeat) continue
      for (let at: PlanItem | undefined = item; at && !keep.has(at.id); ) {
        keep.add(at.id)
        const parentId: string | null = at.parentId
        at = parentId ? plan.find((entry) => entry.id === parentId) : undefined
      }
    }
    return new Set(plan.filter((item) => statuses.get(item.id) === 'done' && !keep.has(item.id)).map((item) => item.id))
  }, [plan, statuses])
  const onShow = (item: PlanItem) => showDone || !finished.has(item.id) || matches.has(item.id) || opened.has(item.id)
  // Counted as activities: a finished goal or milestone counts as its steps.
  const doneCount = plan.filter((item) => childrenOf(plan, item.id).length === 0 && finished.has(item.id)).length

  /** Where a drop on this row would put the dragged item; null if it can't go there. */
  function targetFor(event: DragEvent<HTMLElement>, item: PlanItem): DropTarget | null {
    const box = event.currentTarget.getBoundingClientRect()
    const y = (event.clientY - box.top) / box.height
    const where: Where = y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside'
    const draggedId = planDrag.current?.id
    const parentId = where === 'inside' ? item.id : item.parentId
    if (draggedId) {
      if (draggedId === item.id) return null
      if (!canMove(plan, draggedId, parentId)) return null
    } else if (where === 'inside' && levelOf(plan, item.id) >= MAX_PLAN_LEVEL) {
      return { id: item.id, where: 'after' }
    }
    return { id: item.id, where }
  }

  function onRowDragOver(event: DragEvent<HTMLElement>, item: PlanItem) {
    const types = event.dataTransfer.types
    if (!types.includes(PLAN_MIME)) return
    event.stopPropagation()
    const target = targetFor(event, item)
    if (!target) {
      event.dataTransfer.dropEffect = 'none'
      if (dropTarget) setDropTarget(null)
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    if (dropTarget?.id !== target.id || dropTarget.where !== target.where) setDropTarget(target)
  }

  function place(target: DropTarget, event: DragEvent<HTMLElement>) {
    const item = target.id ? plan.find((entry) => entry.id === target.id) : null
    const parentId = !item ? null : target.where === 'inside' ? item.id : item.parentId
    const siblings = childrenOf(plan, parentId)
    let index = siblings.length
    if (item && target.where !== 'inside') {
      index = siblings.findIndex((entry) => entry.id === item.id) + (target.where === 'after' ? 1 : 0)
    }
    const planId = event.dataTransfer.getData(PLAN_MIME)
    if (planId) {
      // Moving down within the same list: the item's own slot disappears first.
      const from = siblings.findIndex((entry) => entry.id === planId)
      calendar.movePlanItem(planId, parentId, from >= 0 && from < index ? index - 1 : index)
      if (parentId) expand(parentId)
    }
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    const target = dropTarget
    setDropTarget(null)
    if (!target) return
    event.preventDefault()
    event.stopPropagation()
    place(target, event)
  }

  function expand(id: string) {
    setCollapsed((current) => {
      if (!current.has(id)) return current
      const next = new Set(current)
      next.delete(id)
      return next
    })
  }

  function toggleCollapse(id: string) {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Everything that has steps can fold away; the button folds all of them, or opens them all again.
  const parentIds = plan.filter((item) => plan.some((child) => child.parentId === item.id)).map((item) => item.id)
  const allCollapsed = parentIds.length > 0 && parentIds.every((id) => collapsed.has(id))

  function renderItem(item: PlanItem, level: number) {
    const allChildren = childrenOf(plan, item.id)
    const children = allChildren.filter(onShow)
    const leaves = allChildren.length ? leavesOf(plan, item.id) : []
    const doneLeaves = leaves.filter((leaf) => statuses.get(leaf.id) === 'done').length
    const status = statuses.get(item.id) ?? 'open'
    const slot = scheduledFor(plan, calendar.data.blocks, item.id)
    const isCollapsed = collapsed.has(item.id) && !opened.has(item.id)
    const isTarget = dropTarget?.id === item.id
    const isPicked = picked.has(item.id)
    const spent = minutesSpent(history.get(item.id) ?? [])
    const goalOf = goalColor(plan, item.id)
    return (
      <li key={item.id} data-testid={`plan-item-${item.title}`} className={level === 1 ? 'pt-2 first:pt-0' : ''}>
        <div
          draggable
          onDragStart={(event) => {
            event.stopPropagation()
            planDrag.current = { id: item.id, title: item.title, durationMinutes: totalMinutes(plan, item.id) }
            activityDrag.current = null
            event.dataTransfer.setData(PLAN_MIME, item.id)
            event.dataTransfer.setData('text/plain', item.title)
            event.dataTransfer.effectAllowed = 'copyMove'
            setDragging(item.id)
          }}
          onDragEnd={() => {
            planDrag.current = null
            setDragging(null)
            setDropTarget(null)
          }}
          onDragOver={(event) => onRowDragOver(event, item)}
          onDragLeave={(event) => {
            if (isTarget && !event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null)
          }}
          onDrop={onDrop}
          className={`group relative flex cursor-grab items-center gap-2 rounded-xl border py-2 pr-2 active:cursor-grabbing ${
            isTarget && dropTarget?.where === 'inside' ? 'border-accent bg-accent/10' : `${level >= 3 ? '' : 'border-transparent'} hover:border-line ${tierRowClass(level)}`
          } ${dragging === item.id ? 'opacity-40' : ''} ${
            isPicked ? 'bg-accent/20 ring-2 ring-accent' : item.id === currentId ? 'ring-2 ring-accent' : matches.has(item.id) ? 'ring-1 ring-accent/50' : ''
          }`}
          onClick={(event) => {
            // Buttons, fields and chips in the row do their own thing.
            if ((event.target as HTMLElement).closest('button, input, select, textarea, a, [role="button"], [data-no-pick]')) return
            pick(item.id, event.metaKey || event.ctrlKey || event.shiftKey)
          }}
          onContextMenu={(event) => {
            event.preventDefault()
            // Right-clicking one of several picked rows acts on all of them.
            const ids = isPicked && pickedIds.length > 1 ? pickedIds : [item.id]
            if (!isPicked) pick(item.id, false)
            setMenu({ x: event.clientX, y: event.clientY, ids })
          }}
          aria-selected={isPicked}
          style={{ marginLeft: (level - 1) * 28, paddingLeft: 8, ...(goalOf ? { borderLeftColor: goalOf } : {}) }}
          data-level={level}
          data-plan-row={item.id}
        >
          {isTarget && dropTarget?.where !== 'inside' ? (
            <div
              className={`pointer-events-none absolute right-0 left-0 h-0.5 rounded bg-accent ${dropTarget?.where === 'before' ? '-top-1' : '-bottom-1'}`}
            />
          ) : null}
          <span className="text-muted" aria-hidden>
            ⋮⋮
          </span>
          {children.length ? (
            <button
              type="button"
              className="grid h-6 w-6 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink"
              onClick={() => toggleCollapse(item.id)}
              aria-label={isCollapsed ? `Show steps of ${item.title}` : `Hide steps of ${item.title}`}
              aria-expanded={!isCollapsed}
            >
              <span className={`inline-block text-xs transition-transform ${isCollapsed ? '' : 'rotate-90'}`}>▶</span>
            </button>
          ) : (
            <span className="w-6" />
          )}
          <StatusTick status={status} title={item.title} onClick={() => calendar.togglePlanDone(item.id)} />
          <div className="min-w-0 flex-1">
            <TitleField
              key={renaming === item.id ? `${item.id}-renaming` : item.id}
              startEditing={renaming === item.id}
              onDone={() => setRenaming(null)}
              value={item.title}
              emoji={item.emoji}
              done={status === 'done'}
              onSave={(title) => calendar.editPlanItem(item.id, { title })}
              // First click picks the row; a click on a picked row's title renames it, as in Finder.
              onPick={(add) => {
                if (add || !isPicked) {
                  pick(item.id, add)
                  return false
                }
                return true
              }}
            />
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
              <span
                className={`rounded-full px-1.5 font-semibold tracking-wide ${
                  level === 1 ? 'bg-accent text-accent-ink' : level === 2 ? 'bg-surface text-ink' : 'border border-line'
                }`}
                title={`Level ${level}`}
              >
                {tierName(level)}
              </span>
              {children.length ? (
                <span className="tabular-nums" title="Steps done">
                  {doneLeaves}/{leaves.length} done
                </span>
              ) : null}
              <TimeEditor
                date={slot?.date ?? null}
                startMinutes={slot?.startMinutes ?? null}
                durationMinutes={children.length ? totalMinutes(plan, item.id) : item.durationMinutes}
                lengthEditable={children.length === 0}
                today={calendar.today}
                defaultDate={calendar.date}
                onTime={(day, start) => calendar.setPlanItemTime(item.id, day, start)}
                onLength={(minutes) => calendar.editPlanItem(item.id, { durationMinutes: minutes })}
                onClear={() => calendar.unschedulePlanItem(item.id)}
                // Steps can repeat; a goal or milestone repeats through its steps.
                repeat={item.repeat?.rule ?? null}
                onRepeat={children.length === 0 && (slot || calendarReady(plan, item)) ? (rule) => calendar.setPlanRepeat(item.id, rule, slot?.date) : undefined}
                testId={`plan-time-${item.title}`}
              />
              {spent ? (
                <span className="tabular-nums" title="Time spent on it so far, from your calendar" data-testid={`plan-spent-${item.title}`}>
                  {formatLength(spent)} spent
                </span>
              ) : null}
              {level === 1 && status !== 'done' ? <span title={PRIORITY_HINT}>P{planPriority(item)}</span> : null}
            </div>
          </div>
          <div className="hidden shrink-0 items-center group-focus-within:flex group-hover:flex">
            {level < MAX_PLAN_LEVEL ? (
              <>
                <RowButton label={`+ ${tierName(level + 1)}`} title={`Add a ${tierName(level + 1).toLowerCase()} under it`} onClick={() => setAdding(adding === item.id ? null : item.id)} />
                <RowButton
                  label={calendar.breakingDown === item.id ? 'Thinking…' : 'Use AI'}
                  title={`Let Claude break “${item.title}” into steps`}
                  onClick={() => void calendar.breakDownPlanItem(item.id)}
                  disabled={calendar.breakingDown !== null}
                  accent
                  testId={`plan-ai-${item.title}`}
                />
              </>
            ) : null}
            {hasUnscheduled(plan, calendar.data.blocks, item.id) ? (
              <RowButton label="Schedule" title="Put it in the next free slot on the day you’re viewing" onClick={() => calendar.schedulePlanItem(item.id)} />
            ) : null}
            {slot && status !== 'done' ? (
              <RowButton
                label="Unschedule"
                title="Take it (and its unfinished steps) off the calendar, back to Unscheduled"
                onClick={() => calendar.unschedulePlanItem(item.id)}
                testId={`plan-unschedule-${item.title}`}
              />
            ) : null}
            <button
              type="button"
              className="grid h-6 w-6 place-items-center rounded-full text-muted hover:bg-surface hover:text-ink"
              onClick={() => calendar.deletePlanItem(item.id)}
              aria-label={`Remove ${item.title}`}
              title="Remove it and its steps"
            >
              ×
            </button>
          </div>
        </div>
        {adding === item.id ? (
          <div style={{ marginLeft: level * 28 }} className="mt-1.5">
            <AddField
              placeholder={`Add a ${tierName(level + 1).toLowerCase()} to “${item.title}”`}
              autoFocus
              onAdd={(title, minutes) => {
                calendar.addPlanItem(title, item.id, minutes)
                expand(item.id)
              }}
              onDone={() => setAdding(null)}
            />
          </div>
        ) : null}
        {children.length && !isCollapsed ? <ul className="mt-1.5 space-y-1.5">{children.map((child) => renderItem(child, level + 1))}</ul> : null}
      </li>
    )
  }

  const roots = allRoots.filter(onShow)
  const rootDrop = dropTarget?.id === null
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5" data-testid="plan-panel">
      {/* Stays at the top while the list scrolls, so search keeps working while it jumps between matches. */}
      <div className="sticky -top-5 z-20 -mx-6 -mt-5 flex items-baseline gap-3 bg-surface px-6 pt-5 pb-3">
        <h2 className="text-xl font-medium">Plan</h2>
        <p className="flex-1 text-sm text-muted">Every activity in its tier: goals, the milestones that reach them, and the steps that make each milestone.</p>
        <label className="relative shrink-0 self-center">
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </span>
          <input
            ref={searchRef}
            type="search"
            className={`w-64 rounded-full border border-line bg-surface py-1.5 pl-8 ${searching ? 'pr-24' : 'pr-3'} text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none`}
            placeholder="Search  /"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setCurrent(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                step(event.shiftKey ? -1 : 1)
              }
              if (event.key === 'Escape') {
                setQuery('')
                event.currentTarget.blur()
              }
            }}
            aria-label="Search activities"
            data-testid="plan-search"
          />
          {searching ? (
            <span className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 text-xs text-muted">
              <span className="px-1 tabular-nums" data-testid="plan-search-count">
                {order.length ? `${Math.min(current, order.length - 1) + 1} of ${order.length}` : 'none'}
              </span>
              <button
                type="button"
                className="grid h-6 w-6 place-items-center rounded-full hover:bg-raised hover:text-ink disabled:opacity-40"
                onClick={() => step(-1)}
                disabled={order.length < 2}
                aria-label="Previous match"
                title="Previous (Shift+Enter)"
              >
                ↑
              </button>
              <button
                type="button"
                className="grid h-6 w-6 place-items-center rounded-full hover:bg-raised hover:text-ink disabled:opacity-40"
                onClick={() => step(1)}
                disabled={order.length < 2}
                aria-label="Next match"
                title="Next (Enter)"
              >
                ↓
              </button>
            </span>
          ) : null}
        </label>
        {parentIds.length ? (
          <button
            type="button"
            className="shrink-0 rounded-full border border-line px-3 py-1 text-xs text-muted hover:bg-raised hover:text-ink"
            onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(parentIds))}
            data-testid="plan-collapse-all"
          >
            {allCollapsed ? 'Expand all' : 'Collapse all'}
          </button>
        ) : null}
        {doneCount ? (
          <button
            type="button"
            className="shrink-0 rounded-full border border-line px-3 py-1 text-xs text-muted hover:bg-raised hover:text-ink"
            onClick={() => setShowDone(!showDone)}
            data-testid="plan-show-done"
          >
            {showDone ? 'Hide done' : `Show done (${doneCount})`}
          </button>
        ) : null}
      </div>
      {menu ? (
        <div
          className="fixed z-[90] min-w-44 overflow-hidden rounded-lg border border-line bg-raised py-1 text-sm shadow-2xl"
          style={{ left: Math.min(menu.x, window.innerWidth - 190), top: Math.min(menu.y, window.innerHeight - 120) }}
          role="menu"
          data-plan-menu
          data-testid="plan-menu"
        >
          {menu.ids.length === 1 && plan.find((entry) => entry.id === menu.ids[0]) ? (
            <button
              type="button"
              role="menuitem"
              className="block w-full px-3 py-1.5 text-left hover:bg-surface"
              onClick={() => {
                calendar.togglePlanDone(menu.ids[0])
                setMenu(null)
              }}
            >
              {statuses.get(menu.ids[0]) === 'done' ? 'Mark not done' : 'Mark done'}
            </button>
          ) : null}
          {menu.ids.some((id) => scheduledFor(plan, calendar.data.blocks, id)) ? (
            <button
              type="button"
              role="menuitem"
              className="block w-full px-3 py-1.5 text-left hover:bg-surface"
              onClick={() => {
                for (const id of menu.ids) calendar.unschedulePlanItem(id)
                setMenu(null)
              }}
            >
              Unschedule
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left text-danger hover:bg-surface"
            onClick={() => {
              deletePlanItems(menu.ids)
              setPicked(new Set())
              setMenu(null)
            }}
            data-testid="plan-menu-delete"
          >
            <span>{menu.ids.length === 1 ? 'Delete' : `Delete ${menu.ids.length} activities`}</span>
            <span className="text-xs text-muted">⌫</span>
          </button>
        </div>
      ) : null}

      <div className="mt-4">
        <AddField placeholder="Add a goal, e.g. Build the Plan tab" onAdd={(title, minutes) => calendar.addPlanItem(title, null, minutes)} />
      </div>

      {roots.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-line p-6 text-center text-sm text-muted">
          {doneCount ? (
            'Everything here is done. Add a goal above to plan what’s next.'
          ) : (
            <>
              Nothing planned yet. Add a big activity above, then press <b className="text-ink">Use AI</b> to break it into steps, or add
              them yourself with <b className="text-ink">+ Step</b>.
            </>
          )}
        </p>
      ) : (
        <ul className="mt-4 space-y-1.5" data-testid="plan-tree">
          {roots.map((item) => renderItem(item, 1))}
        </ul>
      )}

      <div
        className={`mt-3 rounded-xl border border-dashed p-3 text-center text-xs ${rootDrop ? 'border-accent bg-accent/10 text-ink' : 'border-line text-muted'}`}
        onDragOver={(event) => {
          const types = event.dataTransfer.types
          if (!types.includes(PLAN_MIME)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          if (!rootDrop) setDropTarget({ id: null, where: 'after' })
        }}
        onDragLeave={() => rootDrop && setDropTarget(null)}
        onDrop={onDrop}
        data-testid="plan-root-drop"
      >
        Drop here to make it a goal
      </div>

      <p className="mt-4 text-xs leading-relaxed text-muted">
        Drag a row onto another to make it a step of that one, or between rows to reorder. Drag any row onto the calendar to schedule
        its steps in order, or onto Unscheduled on the left to take it off the calendar. Ticking every step ticks the activity above it.
      </p>
    </div>
  )
}

/** Under way shows no circle: its tick only appears while the row is pointed at or focused. */
function StatusTick({ status, title, onClick }: { status: PlanStatus; title: string; onClick: () => void }) {
  const tone =
    status === 'done'
      ? 'border-status-done bg-status-done text-on-light'
      : status === 'in_progress'
        ? 'pointer-events-none border-status-todo text-transparent opacity-0 hover:text-status-todo focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100'
        : 'border-status-todo text-transparent hover:text-status-todo'
  const label = status === 'done' ? 'Done' : status === 'in_progress' ? 'In progress' : 'Not done yet'
  return (
    <button
      type="button"
      className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-[11px] font-bold ${tone}`}
      onClick={onClick}
      aria-label={`${title}: ${label}. ${status === 'done' ? 'Untick' : 'Tick off'}`}
      title={label}
      data-status={status}
    >
      ✓
    </button>
  )
}

function TitleField({
  value,
  emoji,
  done,
  onSave,
  onPick,
  startEditing = false,
  onDone,
}: {
  value: string
  emoji?: string
  done: boolean
  startEditing?: boolean
  onDone?: () => void
  onSave: (title: string) => void
  /** Called on click; returns true to start renaming. */
  onPick?: (add: boolean) => boolean
}) {
  const [editing, setEditing] = useState(startEditing)
  const [draft, setDraft] = useState(value)
  if (editing) {
    return (
      <input
        className="w-full rounded-md border border-line bg-surface px-2 py-0.5 text-sm"
        value={draft}
        aria-label="Title"
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          setEditing(false)
          onDone?.()
          if (draft.trim() && draft.trim() !== value) onSave(draft.trim())
          else setDraft(value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            setDraft(value)
            setEditing(false)
            onDone?.()
          }
        }}
      />
    )
  }
  return (
    <button
      type="button"
      className={`block w-full truncate text-left text-sm ${done ? 'text-muted' : 'text-ink'}`}
      onClick={(event) => {
        if (onPick && !onPick(event.metaKey || event.ctrlKey || event.shiftKey)) return
        setDraft(value)
        setEditing(true)
      }}
      title="Click to select · click again to rename"
    >
      <span className="mr-1" aria-hidden="true">
        {emojisFor(value, emoji)}
      </span>
      {value}
    </button>
  )
}

function AddField({
  placeholder,
  onAdd,
  onDone,
  autoFocus,
}: {
  placeholder: string
  onAdd: (title: string, minutes: number) => void
  onDone?: () => void
  autoFocus?: boolean
}) {
  const [title, setTitle] = useState('')
  const [minutes, setMinutes] = useState(5)
  function submit() {
    if (!title.trim()) return
    onAdd(title, minutes)
    setTitle('')
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <input
        className="min-w-0 flex-1 rounded-full border border-line bg-raised px-4 py-2 text-sm placeholder:text-muted"
        placeholder={placeholder}
        aria-label={placeholder}
        value={title}
        autoFocus={autoFocus}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && onDone?.()}
        data-testid="plan-add-input"
      />
      <select
        className="rounded-full border border-line bg-raised px-2 py-2 text-sm"
        value={minutes}
        onChange={(event) => setMinutes(Number(event.target.value))}
        aria-label="Length"
      >
        {LENGTHS.map((value) => (
          <option key={value} value={value}>
            {formatLength(value)}
          </option>
        ))}
      </select>
      <button type="submit" className="rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-ink disabled:opacity-50" disabled={!title.trim()}>
        Add
      </button>
    </form>
  )
}

function RowButton({
  label,
  title,
  onClick,
  accent,
  disabled,
  testId,
}: {
  label: string
  title: string
  onClick: () => void
  accent?: boolean
  disabled?: boolean
  testId?: string
}) {
  return (
    <button
      type="button"
      className={`rounded-full px-2 py-1 text-xs hover:bg-surface disabled:opacity-50 ${accent ? 'text-accent' : 'text-muted hover:text-ink'}`}
      onClick={onClick}
      title={title}
      disabled={disabled}
      data-testid={testId}
    >
      {label}
    </button>
  )
}

function formatLength(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}
