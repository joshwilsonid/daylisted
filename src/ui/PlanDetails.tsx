import { useState, type ReactNode } from 'react'
import { titleEmojis } from '../domain/emoji'
import { canMove, childrenOf, leavesOf, levelOf, planStatus, scheduledFor, subtreeIds, totalMinutes } from '../domain/plan'
import { PRIORITIES } from '../domain/priority'
import { addDaysISO, formatShortDate, shortClock } from '../domain/time'
import type { PlanItem, TimeBlock } from '../domain/types'
import { goalColor, isOnCalendar, planPriority, rootOf } from '../domain/universal'
import { ColourPicker } from './ColourPicker'
import type { CalendarController } from '../state/useCalendar'
import { TimeFields } from './TimeEditor'
import { tierName } from './tierStyle'

/**
 * Everything about one activity, so lists can stay just titles: beside the Plan, or as the card over
 * the calendar. Opened from the calendar it is about that one slot (its time, status and notes);
 * opened from a list, about the activity as a whole.
 */
export function PlanDetails({
  calendar,
  itemId,
  block,
  onPick,
  large = false,
}: {
  calendar: CalendarController
  itemId: string | null
  /** The calendar slot it was opened from, if any. */
  block?: TimeBlock
  /** Open another activity (a milestone or step listed here). */
  onPick: (id: string) => void
  /** The card over the calendar: bigger text and more room. */
  large?: boolean
}) {
  const { plan, today } = calendar
  const item = itemId ? plan.find((entry) => entry.id === itemId) : undefined

  if (!item && !block) {
    return (
      <div className="grid flex-1 place-items-center p-8 text-center text-sm text-muted" data-testid="plan-details-empty">
        Click an activity to see its details here.
      </div>
    )
  }

  const blocks = calendar.data.blocks
  const level = item ? levelOf(plan, item.id) : 3
  const children = item ? childrenOf(plan, item.id) : []
  const leaves = item ? leavesOf(plan, item.id) : []
  const doneLeaves = leaves.filter((leaf) => planStatus(plan, blocks, leaf.id) === 'done').length
  const status = block
    ? block.status === 'done'
      ? 'done'
      : block.status === 'skipped'
        ? 'skipped'
        : block.date === today && block.startMinutes <= calendar.currentMinutes && calendar.currentMinutes < block.startMinutes + block.durationMinutes
          ? 'in_progress'
          : 'open'
    : planStatus(plan, blocks, item!.id, today, calendar.currentMinutes)
  const slot = block ?? (item ? scheduledFor(plan, blocks, item.id) : null)
  const root = item ? (rootOf(plan, item.id) ?? item) : undefined
  const title = item?.title ?? block!.title
  const path: string[] = []
  for (let parentId = item?.parentId ?? null; parentId; ) {
    const parent = plan.find((entry) => entry.id === parentId)
    if (!parent) break
    path.unshift(parent.title)
    parentId = parent.parentId
  }
  // When it's on the calendar, soonest first (done ones and cancelled ones left out).
  const ids = new Set(item ? subtreeIds(plan, item.id) : [])
  const slots = blocks
    .filter((entry) => entry.planItemId && ids.has(entry.planItemId) && entry.status === 'open' && entry.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
  const dayName = (date: string) => (date === today ? 'Today' : date === addDaysISO(today, 1) ? 'Tomorrow' : formatShortDate(date))
  const open = status !== 'done' && status !== 'skipped'
  const planned = !block || block.track === 'planned'

  return (
    <div className={`min-h-0 flex-1 overflow-y-auto ${large ? 'p-7' : 'p-5'}`} data-testid="plan-details" key={block?.id ?? item?.id}>
      <TitleField
        key={title}
        title={title}
        onSave={(next) => (item ? calendar.editPlanItem(item.id, { title: next }) : calendar.patchBlock(block!.id, { title: next }))}
      />

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="flex items-center gap-1.5 rounded-full bg-raised px-2 py-0.5 font-medium text-ink">
          {item && goalColor(plan, item.id) ? (
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: goalColor(plan, item.id) }} aria-hidden />
          ) : null}
          {tierName(level)}
        </span>
        <span data-testid="plan-details-status">
          {status === 'done' ? 'Done' : status === 'skipped' ? 'Cancelled' : status === 'in_progress' ? (block ? 'On now' : 'Under way') : 'Not done yet'}
        </span>
        {leaves.length > 1 || children.length ? (
          <span className="tabular-nums">
            · {doneLeaves}/{leaves.length} steps done
          </span>
        ) : null}
      </div>

      {item ? (
        <Section label="Part of">
          <PartOf
            plan={plan}
            blocks={blocks}
            item={item}
            onChange={(parentId) => calendar.movePlanItem(item.id, parentId, childrenOf(plan, parentId).length)}
          />
        </Section>
      ) : path.length ? (
        <div className="mt-2 truncate text-xs text-muted">{path.join(' › ')}</div>
      ) : null}

      <Section label="When">
        {/* Flat in the card, not a pop-up inside it. Taking it off the calendar is a button below. */}
        {block ? (
          <TimeFields
            wide
            date={block.date}
            startMinutes={block.startMinutes}
            durationMinutes={block.durationMinutes}
            defaultDate={calendar.date}
            onTime={(day, start) => calendar.moveBlock(block.id, { date: day, startMinutes: start })}
            onLength={(minutes) => calendar.resizeBlock(block.id, minutes)}
            repeat={item?.repeat?.rule ?? null}
            onRepeat={item && children.length === 0 ? (rule) => calendar.setPlanRepeat(item.id, rule, block.date) : undefined}
          />
        ) : (
          <TimeFields
            wide
            date={slot?.date ?? null}
            startMinutes={slot?.startMinutes ?? null}
            durationMinutes={children.length ? totalMinutes(plan, item!.id) : item!.durationMinutes}
            lengthEditable={children.length === 0}
            defaultDate={calendar.date}
            onTime={(day, start) => calendar.setPlanItemTime(item!.id, day, start)}
            onLength={(minutes) => calendar.editPlanItem(item!.id, { durationMinutes: minutes })}
            repeat={item!.repeat?.rule ?? null}
            onRepeat={children.length === 0 && slot ? (rule) => calendar.setPlanRepeat(item!.id, rule, slot.date) : undefined}
          />
        )}
        {!block && slots.length > 1 ? (
          <ul className="mt-3 space-y-0.5 text-xs text-muted">
            {slots.slice(0, 8).map((entry) => (
              <li key={entry.id} className="flex justify-between gap-2">
                <span className="truncate">{entry.title}</span>
                <span className="shrink-0 tabular-nums">
                  {dayName(entry.date)} {shortClock(entry.startMinutes)}
                </span>
              </li>
            ))}
            {slots.length > 8 ? <li>and {slots.length - 8} more</li> : null}
          </ul>
        ) : null}
      </Section>

      {root ? (
        <Section label={level === 1 ? 'Priority' : `Priority (from ${root.title})`}>
          <select
            className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink"
            value={planPriority(root)}
            onChange={(event) => calendar.setPlanPriority(item!.id, Number(event.target.value))}
            aria-label="Priority: 1 is do first, 10 is whenever"
            data-testid="plan-details-priority"
          >
            {PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {value}
                {value === 1 ? ' · do first' : value === 10 ? ' · whenever' : ''}
              </option>
            ))}
          </select>
        </Section>
      ) : null}

      {item ? (
        <Section label="Colour">
          <ColourPicker
            value={item.color}
            inherited={level > 1 ? goalColor(plan, item.parentId ?? undefined) : undefined}
            onChange={(color) => calendar.setColors([item.id], color)}
          />
        </Section>
      ) : null}

      {children.length ? (
        <Section label={level === 1 ? 'Milestones' : 'Steps'}>
          <ul className="space-y-1">
            {children.map((child) => {
              const childDone = planStatus(plan, blocks, child.id) === 'done'
              return (
                <li key={child.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-raised"
                    onClick={() => onPick(child.id)}
                  >
                    <span className={`min-w-0 flex-1 truncate ${childDone ? 'text-muted line-through' : ''}`}>
                      <span aria-hidden className="mr-1">
                        {titleEmojis(child.title)}
                      </span>
                      {child.title}
                    </span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">{lengthLabel(totalMinutes(plan, child.id))}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Section>
      ) : null}

      {block ? (
        <Section label="Notes">
          <textarea
            className="h-20 w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-accent"
            value={block.notes ?? ''}
            onChange={(event) => calendar.patchBlock(block.id, { notes: event.target.value })}
            placeholder="Anything to remember"
            aria-label="Notes"
            data-testid="plan-details-notes"
          />
        </Section>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink"
          onClick={() => (block ? calendar.setStatus(block.id, status === 'done' ? 'open' : 'done') : calendar.togglePlanDone(item!.id))}
          data-testid="plan-details-done"
        >
          {status === 'done' ? 'Not done' : 'Mark done'}
        </button>
        {block && planned && open ? (
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1.5 text-sm text-ink hover:bg-raised"
            onClick={() => calendar.notNow(block.id)}
            title="Do it later: it moves after the next thing, and what follows moves up (L)"
            data-testid="plan-details-not-now"
          >
            Not now
          </button>
        ) : null}
        {slot && planned && open ? (
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1.5 text-sm text-ink hover:bg-raised"
            onClick={() => (block ? calendar.unscheduleBlock(block.id) : calendar.unschedulePlanItem(item!.id))}
          >
            Take off calendar
          </button>
        ) : null}
        {block && open ? (
          <button
            type="button"
            className="rounded-full border border-line px-3 py-1.5 text-sm text-ink hover:bg-raised"
            onClick={() => calendar.setStatus(block.id, 'skipped')}
            data-testid="plan-details-cancel"
          >
            Cancel it
          </button>
        ) : null}
        <button
          type="button"
          className="rounded-full border border-line px-3 py-1.5 text-sm text-danger hover:bg-raised"
          onClick={() => (block ? calendar.deleteBlock(block.id) : calendar.deletePlanItem(item!.id))}
          data-testid="plan-details-delete"
        >
          Delete
        </button>
      </div>
    </div>
  )
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="mb-1.5 text-xs text-muted">{label}</h3>
      {children}
    </section>
  )
}

function lengthLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const rest = minutes % 60
  return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${minutes / 60}h`
}

/** The title as a field: Enter or clicking away saves, Escape puts it back. */
function TitleField({ title, onSave }: { title: string; onSave: (title: string) => void }) {
  const [draft, setDraft] = useState(title)
  const save = () => {
    const next = draft.trim()
    if (next && next !== title) onSave(next)
    else setDraft(title)
  }
  return (
    <div className="mt-1 flex items-center gap-2 pr-20">
      <span aria-hidden className="text-xl">
        {titleEmojis(draft)}
      </span>
      <input
        className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-xl font-medium text-ink outline-none hover:border-line focus:border-accent"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            setDraft(title)
            event.currentTarget.blur()
          }
        }}
        aria-label="Title"
        data-testid="plan-details-title"
      />
    </div>
  )
}

/**
 * The goal or milestone it belongs to, as a menu in Plan order. Choosing another moves it there
 * (at the end); only places it can go without passing level 3 are offered.
 */
function PartOf({
  plan,
  blocks,
  item,
  onChange,
}: {
  plan: PlanItem[]
  blocks: TimeBlock[]
  item: PlanItem
  onChange: (parentId: string | null) => void
}) {
  const inside = new Set(subtreeIds(plan, item.id))
  // Finished ones are left out unless it is already in one; it can't go inside itself.
  const open = (entry: PlanItem) => !inside.has(entry.id) && (!entry.done || entry.id === item.parentId)
  const tops = childrenOf(plan, null).filter(open)
  const goals = tops.filter((entry) => childrenOf(plan, entry.id).length > 0)
  // Single activities with no steps and no time yet: the Unscheduled list.
  const unscheduled = tops.filter((entry) => childrenOf(plan, entry.id).length === 0 && (!isOnCalendar(blocks, entry.id) || entry.id === item.parentId))
  const milestones = tops.flatMap((goal) => childrenOf(plan, goal.id).filter(open).map((entry) => ({ entry, goal })))
  // Three levels at most: places it can't go stay listed, greyed, with the reason.
  const tooDeep = (id: string) => !canMove(plan, item.id, id)
  const option = (entry: PlanItem, label: string) => (
    <option key={entry.id} value={entry.id} disabled={tooDeep(entry.id) && entry.id !== item.parentId}>
      {label}
      {tooDeep(entry.id) && entry.id !== item.parentId ? ' (too many levels)' : ''}
    </option>
  )
  return (
    <select
      className="w-full max-w-sm rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
      value={item.parentId ?? ''}
      onChange={(event) => onChange(event.target.value || null)}
      aria-label="Part of"
      data-testid="plan-details-parent"
    >
      <option value="">Nothing (it's a goal of its own)</option>
      {goals.length ? <optgroup label="Goals">{goals.map((entry) => option(entry, entry.title))}</optgroup> : null}
      {milestones.length ? (
        <optgroup label="Milestones">{milestones.map(({ entry, goal }) => option(entry, `${goal.title} › ${entry.title}`))}</optgroup>
      ) : null}
      {unscheduled.length ? (
        <optgroup label="Unscheduled activities">{unscheduled.map((entry) => option(entry, entry.title))}</optgroup>
      ) : null}
    </select>
  )
}
