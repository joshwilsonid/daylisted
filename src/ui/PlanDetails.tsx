import { useId, useRef, useState, type ReactNode } from 'react'
import { emojisFor } from '../domain/emoji'
import { canMove, childrenOf, leavesOf, levelOf, planStatus, scheduledFor, subtreeIds, totalMinutes, waitingOn } from '../domain/plan'
import { PRIORITIES, PRIORITY_HINT } from '../domain/priority'
import { isUnnamed, suggestUnscheduled, type Suggestion } from '../domain/suggest'
import { addDaysISO, formatShortDate, shortClock } from '../domain/time'
import type { PlanItem, TimeBlock } from '../domain/types'
import { isFixed, isUnfinishedPlan } from '../domain/blocks'
import { isOver } from '../domain/logPast'
import { describeRecurrence } from '../domain/tasks'
import { calendarReady, goalColor, planPriority, rootOf } from '../domain/universal'
import { ColourPicker } from './ColourPicker'
import type { CalendarController } from '../state/useCalendar'
import { TimeFields } from './TimeEditor'
import { IMPROVE_QUESTION } from '../domain/improve'
import { historyByItem } from '../domain/history'
import { History } from './History'
import { EmojiButton } from './EmojiPicker'
import { PinIcon } from './PinIcon'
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
  onClose,
  onRepeatInPlan,
  onOpenTime,
}: {
  calendar: CalendarController
  itemId: string | null
  /** The calendar slot it was opened from, if any. */
  block?: TimeBlock
  /** Open another activity (a milestone or step listed here). */
  onPick: (id: string) => void
  /** The card over the calendar: more room, and a bar on top with the title and an X that stays put. */
  onClose?: () => void
  /** In Do, which is about today, repeating is only shown: this opens it in Plan. */
  onRepeatInPlan?: (id: string) => void
  /** Open one of its past times on the calendar. */
  onOpenTime: (block: TimeBlock) => void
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
  // Fixed or provisional is about its time, so only something with a time still to come has it.
  const timed = block ?? (children.length === 0 ? slot : null)
  const waitsFor = item && open ? waitingOn(plan, blocks, item.id) : null
  // Past times: on a slot's own card, the others.
  const past = item ? (historyByItem(blocks, plan).get(item.id) ?? []).filter((entry) => entry.id !== block?.id) : []
  const history = past.length ? (
    <Section label={block ? 'Previous times' : 'History'}>
      <History times={past} titled={children.length > 0} today={today} onOpen={onOpenTime} />
    </Section>
  ) : null
  const titleField = (
    <TitleField
      key={title}
      title={title}
      emoji={item?.emoji}
      onEmoji={item ? (emoji) => calendar.setEmoji(item.id, emoji) : undefined}
      suggest={block ? (text) => suggestUnscheduled(plan, blocks, calendar.missed.filter((entry) => entry.id !== block.id), text, item?.id) : undefined}
      onPick={block ? (id) => calendar.fillFromUnscheduled(block.id, id) : undefined}
      onSave={(next) => (item ? calendar.editPlanItem(item.id, { title: next }, block?.id) : calendar.patchBlock(block!.id, { title: next }))}
    />
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col" key={block?.id ?? item?.id}>
      {onClose ? (
        <div className="flex shrink-0 items-start gap-3 border-b border-line py-3 pr-4 pl-7" data-testid="details-card-bar">
          {titleField}
          <button
            type="button"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink hover:bg-raised-hover"
            onClick={onClose}
            aria-label="Close"
            title="Close (Enter or Esc)"
            data-testid="details-card-close"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      ) : null}
      <div className={`min-h-0 flex-1 overflow-y-auto ${onClose ? 'px-7 pt-3 pb-7' : 'p-5'}`} data-testid="plan-details">
        {onClose ? null : titleField}

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="relative flex items-center gap-1.5 rounded-full bg-raised px-2 py-0.5 font-medium text-ink hover:bg-raised-hover">
            {item && goalColor(plan, item.id) ? (
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: goalColor(plan, item.id) }} aria-hidden />
            ) : null}
            {tierName(level)}
            {item && !block ? (
              <>
                <span aria-hidden className="text-[10px] opacity-60">▾</span>
                {/* Change what it is: a goal of its own, or a milestone under its goal. */}
                <select
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label="Goal, milestone or step"
                  value={level}
                  onChange={(event) => {
                    const to = Number(event.target.value)
                    if (to === 1) calendar.movePlanItem(item.id, null, childrenOf(plan, null).length)
                    else if (to === 2 && root && root.id !== item.id) calendar.movePlanItem(item.id, root.id, childrenOf(plan, root.id).length)
                  }}
                  data-testid="plan-details-level"
                >
                  <option value={1}>Goal</option>
                  <option value={2} disabled={level !== 2 && (!root || root.id === item.id || !canMove(plan, item.id, root.id))}>
                    Milestone{level === 1 ? ' (pick a goal below)' : ''}
                  </option>
                  <option value={3} disabled={level !== 3}>
                    Step{level !== 3 ? ' (pick a milestone below)' : ''}
                  </option>
                </select>
              </>
            ) : null}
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

        {/* In the Plan, what it has taken so far comes first; on a slot's card, after its own notes. */}
        {block ? null : history}

        {item ? (
          <Section label="Part of">
            <PartOf
              plan={plan}
              item={item}
              onMove={(parentId) => calendar.movePlanItem(item.id, parentId, childrenOf(plan, parentId).length, block?.id)}
              onMoveToNew={(made) => calendar.moveToNewPlanItem(item.id, made, block?.id)}
              needsStep={Boolean(block)}
              onLink={block ? (stepId) => calendar.linkBlockToStep(block.id, stepId) : undefined}
              onLinkNew={block ? (milestoneId, title) => calendar.linkBlockToNewStep(block.id, milestoneId, title) : undefined}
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
              onRepeat={!onRepeatInPlan && children.length === 0 && (slot || calendarReady(plan, item!)) ? (rule) => calendar.setPlanRepeat(item!.id, rule, slot?.date) : undefined}
            />
          )}
          {onRepeatInPlan && item && children.length === 0 && (item.repeat || calendarReady(plan, item)) ? (
            <p className="mt-3 text-xs text-muted" data-testid="repeat-note">
              {item.repeat ? `↻ Repeats: ${describeRecurrence(item.repeat.rule, item.repeat.startDate).toLowerCase()}. ` : 'Doesn’t repeat. '}
              <button type="button" className="text-xs text-accent underline underline-offset-2" onClick={() => onRepeatInPlan(item.id)} data-testid="repeat-in-plan">
                {item.repeat ? 'Change in Plan' : 'Set it in Plan'}
              </button>
            </p>
          ) : null}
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

        {timed && isUnfinishedPlan(timed) && !isOver(timed) ? (
          <Section label="Schedule">
            <div className="inline-flex rounded-full border border-line p-0.5 text-sm" role="radiogroup" aria-label="Schedule">
              {([false, true] as const).map((value) => (
                <button
                  key={String(value)}
                  type="button"
                  role="radio"
                  aria-checked={isFixed(timed) === value}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1 ${
                    isFixed(timed) === value ? 'bg-accent font-medium text-accent-ink' : 'text-muted hover:text-ink'
                  }`}
                  onClick={() => calendar.setFixed(timed.id, value)}
                  data-testid={value ? 'schedule-fixed' : 'schedule-provisional'}
                >
                  {value ? <PinIcon /> : null}
                  {value ? 'Fixed' : 'Provisional'}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-muted" data-testid="schedule-note">
              {isFixed(timed)
                ? 'Stays at this time; other plans go around it. Reminds you 10 minutes before and when it starts.'
                : waitsFor
                  ? `Waits for “${waitsFor.title}” to be done, and moves back if that does.`
                  : 'Can move later to make room for other things.'}
            </p>
          </Section>
        ) : null}

        {root ? (
          <Section label={level === 1 ? 'Priority' : `Priority (from ${root.title})`}>
            <select
              className="rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink"
              value={planPriority(root)}
              onChange={(event) => calendar.setPlanPriority(item!.id, Number(event.target.value))}
              aria-label={PRIORITY_HINT}
              data-testid="plan-details-priority"
            >
              {PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                  {value === 10 ? ' · do first' : value === 1 ? ' · whenever' : ''}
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
            {children.length > 1 ? (
              <label className="mb-2 flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--color-accent)]"
                  checked={Boolean(item!.ordered)}
                  onChange={(event) => calendar.setOrdered(item!.id, event.target.checked)}
                  data-testid="plan-details-ordered"
                />
                Do these in order
                <span className="text-xs text-muted">Each waits for the one before</span>
              </label>
            ) : null}
            <ul className="space-y-1">
              {children.map((child, index) => {
                const childDone = planStatus(plan, blocks, child.id) === 'done'
                return (
                  <li key={child.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-raised"
                      onClick={() => onPick(child.id)}
                    >
                      <span className={`min-w-0 flex-1 truncate ${childDone ? 'text-muted line-through' : ''}`}>
                        {item!.ordered && children.length > 1 ? <span className="mr-1.5 text-muted tabular-nums">{index + 1}.</span> : null}
                        <span aria-hidden className="mr-1">
                          {emojisFor(child.title, child.emoji)}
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
              className="h-20 w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none! focus:border-accent"
              value={block.notes ?? ''}
              onChange={(event) => calendar.patchBlock(block.id, { notes: event.target.value })}
              placeholder="What metrics did you measure? Distance, pages, reps…"
              aria-label="Notes"
              data-testid="plan-details-notes"
            />
            <label className="mt-3 block text-sm">
              {IMPROVE_QUESTION}
              <textarea
                className="mt-1.5 h-20 w-full resize-none rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none! focus:border-accent"
                value={block.improve ?? ''}
                onChange={(event) => calendar.patchBlock(block.id, { improve: event.target.value })}
                placeholder="How would you guide yourself if you were to do it again?"
                data-testid="plan-details-improve"
              />
            </label>
          </Section>
        ) : null}

        {block ? history : null}

        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-full bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink"
            onClick={() => (block ? calendar.setStatus(block.id, status === 'done' ? 'open' : 'done') : calendar.togglePlanDone(item!.id))}
            data-testid="plan-details-done"
          >
            {status === 'done' ? 'Not done' : 'Mark done'}
          </button>
          {block && planned && open && !isFixed(block) ? (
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

/**
 * The title as a field: Enter or clicking away saves, Escape puts it back. On the calendar, what's
 * waiting in Unscheduled is suggested while typing: ↓ and Enter, or a click, makes it that one.
 */
function TitleField({
  title,
  emoji,
  onEmoji,
  onSave,
  suggest,
  onPick,
}: {
  title: string
  /** Chosen for it; missing when they come from its title. */
  emoji?: string
  onEmoji?: (emoji: string | null) => void
  onSave: (title: string) => void
  suggest?: (text: string) => Suggestion[]
  onPick?: (id: string) => void
}) {
  const [draft, setDraft] = useState(title)
  const [focused, setFocused] = useState(false)
  const [active, setActive] = useState(-1)
  // Picked or cancelled: leaving the field mustn't save what was typed.
  const settled = useRef(false)
  const listId = useId()
  // While naming it: a name it already has isn't a search.
  const options = focused && suggest && (draft !== title || isUnnamed(title)) ? suggest(draft) : []
  const save = () => {
    setFocused(false)
    setActive(-1)
    if (settled.current) return
    const next = draft.replace(/\s+/g, ' ').trim()
    if (next && next !== title) onSave(next)
    else setDraft(title)
  }
  const pick = (option: Suggestion) => {
    settled.current = true
    setDraft(option.title)
    setFocused(false)
    onPick?.(option.id)
  }
  return (
    <div className="relative flex min-w-0 flex-1 items-start gap-2">
      <EmojiButton title={draft} chosen={emoji} onChange={onEmoji} />
      {/* Grows onto more lines, so a long title is never cut off. */}
      <textarea
        rows={1}
        className="field-sizing-content min-w-0 flex-1 resize-none rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-xl font-medium text-ink outline-none hover:border-line focus:border-accent"
        value={draft}
        onChange={(event) => {
          settled.current = false
          setFocused(true)
          setActive(-1)
          setDraft(event.target.value)
        }}
        onFocus={(event) => {
          settled.current = false
          setFocused(true)
          // Not named yet: typing replaces the placeholder name.
          if (isUnnamed(title)) event.currentTarget.select()
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (options.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            const by = event.key === 'ArrowDown' ? 1 : -1
            // From the text down through the list, and round again.
            setActive(((active + 1 + by + options.length + 1) % (options.length + 1)) - 1)
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            if (options[active]) pick(options[active])
            event.currentTarget.blur()
          }
          if (event.key === 'Escape') {
            settled.current = true
            setDraft(title)
            event.currentTarget.blur()
          }
        }}
        aria-label="Title"
        role={suggest ? 'combobox' : undefined}
        aria-expanded={suggest ? options.length > 0 : undefined}
        aria-controls={options.length ? listId : undefined}
        aria-autocomplete={suggest ? 'list' : undefined}
        aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
        data-testid="plan-details-title"
      />
      {options.length ? (
        <div
          className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-line bg-raised py-1 shadow-2xl"
          // Pressing it keeps the field focused, so what was typed isn't saved first.
          onPointerDown={(event) => event.preventDefault()}
          onMouseDown={(event) => event.preventDefault()}
        >
          <div className="px-3 pt-1 pb-1.5 text-xs text-muted">From Unscheduled</div>
          <ul id={listId} role="listbox" aria-label="From Unscheduled" data-testid="title-suggestions">
            {options.map((option, index) => (
              <li
                key={option.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === active}
                className={`cursor-pointer px-3 py-1.5 hover:bg-raised-hover ${index === active ? 'bg-raised-hover' : ''}`}
                onClick={(event) => {
                  pick(option)
                  event.currentTarget.closest('.relative')?.querySelector('textarea')?.blur()
                }}
                data-testid={`suggest-${option.title}`}
              >
                <div className="truncate text-sm text-ink">{option.title}</div>
                {option.missed || option.path ? (
                  <div className="truncate text-xs text-muted">{[option.missed ? 'Missed' : '', option.path].filter(Boolean).join(' · ')}</div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

/**
 * The goal or milestone it belongs to, as a menu in Plan order. Choosing another moves it there
 * (at the end); only places it can go without passing level 3 are offered.
 */
const NEW = '__new'

/** A name for a new goal, milestone or step: Enter makes it, Esc or leaving it empty cancels. */
function NewName({
  what,
  placeholder,
  onDone,
  onCancel,
}: {
  what: string
  placeholder?: string
  onDone: (title: string) => void
  /** Esc, where an empty name means something else (otherwise Esc is the same as empty). */
  onCancel?: () => void
}) {
  const [title, setTitle] = useState('')
  return (
    <input
      autoFocus
      className="mt-1 w-full rounded-lg border border-accent bg-surface px-2 py-1.5 text-sm text-ink"
      placeholder={placeholder ?? `Name the new ${what}, then Enter`}
      value={title}
      onChange={(event) => setTitle(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') onDone(title.trim())
        if (event.key === 'Escape') (onCancel ?? (() => onDone('')))()
      }}
      onBlur={() => onDone(title.trim())}
      data-testid={`part-of-new-${what}`}
    />
  )
}

function PartOf({
  plan,
  item,
  onMove,
  onLink,
  onLinkNew,
  onMoveToNew,
  needsStep,
}: {
  plan: PlanItem[]
  item: PlanItem
  /** Put it under another goal or milestone (null: a goal of its own). */
  onMove: (parentId: string | null) => void
  /** Make this calendar activity a session of another step (only for something on the calendar). */
  onLink?: (stepId: string) => void
  /** Make a new step in a milestone, and make this calendar activity a session of it. */
  onLinkNew?: (milestoneId: string, title: string) => void
  /** Make a new goal and/or milestone, and put it there. */
  onMoveToNew: (made: { goal?: string; milestone?: string; goalId?: string }) => void
  /** On the calendar it has to stay a step, so a new goal also needs a milestone. */
  needsStep: boolean
}) {
  // Naming a new goal, milestone or step, picked from the end of its menu.
  const [making, setMaking] = useState<'goal' | 'milestone' | 'step' | null>(null)
  // A new goal waiting for its milestone's name (on the calendar).
  const [newGoal, setNewGoal] = useState<string | null>(null)
  const find = (id: string | null | undefined) => (id ? plan.find((entry) => entry.id === id) : undefined)
  const parent = find(item.parentId)
  const grand = find(parent?.parentId)
  // Where it sits: its goal and milestone (a step's parent and grandparent; a milestone's goal).
  const goal = grand ?? parent
  const milestone = grand ? parent : undefined
  const inside = new Set(subtreeIds(plan, item.id))
  // Finished ones are left out unless it is already in one; it can't go inside itself.
  const listed = (entry: PlanItem) => !inside.has(entry.id) && (!entry.done || entry.id === goal?.id || entry.id === milestone?.id)
  const goals = childrenOf(plan, null).filter(listed)
  const milestones = goal ? childrenOf(plan, goal.id).filter(listed) : []
  const steps = milestone ? childrenOf(plan, milestone.id).filter((entry) => entry.id !== item.id && !entry.done && childrenOf(plan, entry.id).length === 0) : []
  // Three levels at most: places it can't go are greyed with the reason.
  const blocked = (id: string) => !canMove(plan, item.id, id)
  const field = 'mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink disabled:opacity-50'
  const label = 'min-w-0 text-xs text-muted'
  return (
    <div className="grid max-w-2xl grid-cols-1 gap-2 sm:grid-cols-3" data-testid="plan-details-parent">
      <label className={label}>
        Goal
        <select
          className={field}
          value={goal?.id ?? ''}
          onChange={(event) => (event.target.value === NEW ? setMaking('goal') : onMove(event.target.value || null))}
          data-testid="part-of-goal"
        >
          <option value="">None (it's a goal)</option>
          {goals.map((entry) => (
            <option key={entry.id} value={entry.id} disabled={blocked(entry.id) && entry.id !== goal?.id}>
              {entry.title}
              {blocked(entry.id) && entry.id !== goal?.id ? ' (too many levels)' : ''}
            </option>
          ))}
          <option value={NEW}>+ New goal…</option>
        </select>
        {making === 'goal' ? (
          <NewName
            what="goal"
            onDone={(title) => {
              setMaking(null)
              if (!title) return
              if (needsStep) setNewGoal(title)
              else onMoveToNew({ goal: title })
            }}
          />
        ) : null}
      </label>
      <label className={label}>
        Milestone
        <select
          className={field}
          value={milestone?.id ?? ''}
          disabled={!goal && newGoal === null}
          onChange={(event) => (event.target.value === NEW ? setMaking('milestone') : onMove(event.target.value || goal?.id || null))}
          data-testid="part-of-milestone"
        >
          <option value="">{goal ? 'None (straight under the goal)' : 'Pick a goal first'}</option>
          {milestones.map((entry) => (
            <option key={entry.id} value={entry.id} disabled={blocked(entry.id) && entry.id !== milestone?.id}>
              {entry.title}
              {blocked(entry.id) && entry.id !== milestone?.id ? ' (too many levels)' : ''}
            </option>
          ))}
          {goal ? <option value={NEW}>+ New milestone…</option> : null}
        </select>
        {making === 'milestone' && goal ? (
          <NewName what="milestone" onDone={(title) => (setMaking(null), title && onMoveToNew({ milestone: title, goalId: goal.id }))} />
        ) : null}
        {newGoal !== null ? (
          <NewName
            what="milestone"
            placeholder={`A milestone in “${newGoal}”, then Enter`}
            onCancel={() => setNewGoal(null)}
            onDone={(title) => {
              setNewGoal(null)
              // Without a milestone name, the goal's own name is used.
              onMoveToNew({ goal: newGoal, milestone: title || newGoal })
            }}
          />
        ) : null}
      </label>
      <label className={label}>
        Step
        <select
          className={field}
          value={item.id}
          disabled={!milestone || !onLink}
          onChange={(event) => {
            if (event.target.value === NEW) setMaking('step')
            else if (event.target.value !== item.id) onLink?.(event.target.value)
          }}
          data-testid="part-of-step"
        >
          <option value={item.id}>{milestone ? item.title : 'Pick a milestone first'}</option>
          {steps.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
          {milestone && onLinkNew ? <option value={NEW}>+ New step…</option> : null}
        </select>
        {making === 'step' && milestone ? (
          <NewName what="step" onDone={(title) => (setMaking(null), title && onLinkNew?.(milestone.id, title))} />
        ) : null}
      </label>
    </div>
  )
}
