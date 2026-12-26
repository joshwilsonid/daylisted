import type { CSSProperties, PointerEvent } from 'react'
import { emojisFor } from '../domain/emoji'
import type { TaskOnDate } from '../domain/tasks'
import { formatLength, shortClock, shortRange } from '../domain/time'
import type { TimeBlock } from '../domain/types'
import { isFixed } from '../domain/blocks'
import { activityFill } from './goalFill'
import { PinIcon } from './PinIcon'

interface BlockCardProps {
  block: TimeBlock
  /** "Goal › Milestone" for a step in the Plan, shown in the card. */
  parents?: string
  /** Its goal's colour: the fill (neutral grey without one). */
  goal?: string
  /** Emojis chosen for it; missing when they come from its title. */
  emoji?: string
  /** The step it's waiting for, in an ordered list. */
  waitsFor?: string
  /** It has ended (an earlier day, or earlier today): not done by now means missed. */
  past?: boolean
  top: number
  height: number
  left: string
  width: string
  zIndex: number
  selected: boolean
  /** The current time falls inside this event: an unfinished one shows amber, as if in progress. */
  happeningNow?: boolean
  /** `toggle`: ⌘/Ctrl-click, adding it to (or taking it out of) a selection of several. */
  onSelect: (toggle?: boolean) => void
  onMoveStart: (event: PointerEvent<HTMLDivElement>) => void
  onResizeStart: (event: PointerEvent<HTMLButtonElement>) => void
  /** Dragging its top edge: starts earlier or later, ending when it did. */
  onStartEdge: (event: PointerEvent<HTMLButtonElement>) => void
  onToggleDone?: () => void
  /** Cancel it (shown with Done on anything not yet done). */
  onCancel?: () => void
}

export function BlockCard({
  block,
  parents = '',
  goal,
  emoji,
  waitsFor,
  past = false,
  top,
  height,
  left,
  width,
  zIndex,
  selected,
  happeningNow = false,
  onSelect,
  onMoveStart,
  onResizeStart,
  onStartEdge,
  onToggleDone,
  onCancel,
}: BlockCardProps) {
  const planned = block.track === 'planned'
  const done = block.status === 'done'
  const skipped = block.status === 'skipped'
  const inProgress = block.status === 'in_progress' || (happeningNow && block.status === 'open')
  // Planned, its time has gone and it wasn't done or cancelled.
  const missed = planned && past && !inProgress && block.status === 'open'
  // Name the status on the card unless it is the usual one for its track.
  const statusNote = skipped
    ? 'cancelled'
    : happeningNow && block.status === 'open'
      ? 'now'
      : inProgress
        ? 'in progress'
        : !planned && block.status === 'open'
          ? 'planned'
          : ''
  const fixed = isFixed(block)
  const waits = waitsFor && !done && !skipped ? `after “${waitsFor}”` : ''
  const boxHeight = Math.max(height, 20)
  const oneLine = boxHeight < 44
  // Tall enough for its goal and milestone on a line of their own, above the title.
  const parentsLine = Boolean(parents) && boxHeight >= 60

  // The fill is its goal's colour. Status is marked on top: done is ticked and grey, now has an
  // amber outline, cancelled is faint, dashed and struck through.
  const tone = skipped
    ? 'border-dashed border-line-strong bg-surface text-muted'
    : inProgress
      ? 'border-status-doing ring-2 ring-status-doing ring-inset'
      : 'border-surface'
  // Only finished things go grey: one ticked early keeps its colour while its time is still running.
  const fill: CSSProperties = skipped ? {} : activityFill(goal, done && !happeningNow)
  // Every activity has buttons to settle it: Done and Cancel, or Not done once ticked (none once cancelled).
  const settle = !skipped && Boolean(onToggleDone)
  const pill = 'shrink-0 rounded-full bg-black/25 px-2 text-[11px] leading-[18px] font-medium hover:bg-black/40'
  const stop = (event: PointerEvent<HTMLElement>) => event.stopPropagation()
  const actions = settle ? (
    <div className={`z-10 flex shrink-0 items-center gap-1 ${oneLine ? 'ml-auto pl-2' : 'absolute top-1 right-1.5'}`} data-testid="block-settle">
      <button
        type="button"
        className={pill}
        onPointerDown={stop}
        onClick={(event) => {
          event.stopPropagation()
          onToggleDone?.()
        }}
        data-testid="block-done-toggle"
      >
        {done ? 'Not done' : 'Done'}
      </button>
      {!done && onCancel ? (
        <button
          type="button"
          className={pill}
          onPointerDown={stop}
          onClick={(event) => {
            event.stopPropagation()
            onCancel()
          }}
          data-testid="block-cancel"
        >
          Cancel
        </button>
      ) : null}
    </div>
  ) : null

  return (
    <div
      className={`block-card absolute box-border cursor-pointer overflow-hidden rounded-md px-2 text-left ${
        skipped ? 'border-[1.5px]' : 'border'
      } ${oneLine ? 'flex items-center py-0' : 'py-1'} ${tone} ${skipped ? 'opacity-70' : ''} ${
        selected ? 'outline-2 outline-accent' : ''
      }`}
      data-status={block.status}
      data-block-id={block.id}
      data-missed={missed ? 'true' : undefined}
      style={{ top, height: boxHeight, left, width, zIndex, ...fill }}
      data-testid={`block-${block.track}-${block.title}`}
      title={parents ? `${parents} › ${block.title}` : block.title}
      data-done={done ? 'true' : 'false'}
      // Reachable with the keyboard: Tab to it, Enter to select (then the calendar keys apply).
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${parents ? `${parents} › ` : ''}${block.title}, ${shortRange(block.startMinutes, block.durationMinutes)}, ${
        done ? 'done' : skipped ? 'cancelled' : inProgress ? 'happening now' : missed ? 'missed' : 'not done'
      }${fixed ? ', fixed' : ''}${waits ? `, ${waits}` : ''}`}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || selected) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
      onPointerDown={onMoveStart}
      onClick={(event) => {
        event.stopPropagation()
        onSelect(event.metaKey || event.ctrlKey)
      }}
    >
      {parentsLine ? (
        <div className="truncate text-[11px] leading-4 opacity-80" data-testid="block-parents">
          {parents}
        </div>
      ) : null}
      <div className={`flex min-w-0 items-center gap-1.5 ${oneLine ? 'w-full' : ''}`}>
        {onToggleDone ? (
          <CheckCircle
            done={done}
            label={done ? `Mark “${block.title}” not done` : `Mark “${block.title}” done`}
            onToggle={onToggleDone}
          />
        ) : null}
        <div className={`min-w-0 truncate text-[13px] leading-5 font-medium ${skipped ? 'line-through' : ''}`}>
          {fixed ? <PinIcon className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" /> : null}
          <Emojis title={block.title} chosen={emoji} />
          {block.title}
          {oneLine ? (
            <span className={`font-normal ${skipped ? '' : 'opacity-90'}`}>
              , {shortClock(block.startMinutes)} · {formatLength(block.durationMinutes)}
              {statusNote ? ` · ${statusNote}` : ''}
              {waits ? ` · ${waits}` : ''}
              {parents ? ` · ${parents}` : ''}
            </span>
          ) : null}
        </div>
        {oneLine ? actions : null}
      </div>
      {oneLine ? null : actions}
      {!oneLine ? (
        <div className={`truncate text-xs leading-4 ${skipped ? 'line-through' : 'opacity-90'}`}>
          {shortRange(block.startMinutes, block.durationMinutes)} · {formatLength(block.durationMinutes)}
          {statusNote ? ` · ${statusNote}` : ''}
          {waits ? ` · ${waits}` : ''}
          {block.track === 'actual' && !block.plannedBlockId ? ' · unplanned' : ''}
          {parents && !parentsLine ? ` · ${parents}` : ''}
        </div>
      ) : null}
      {/* Its edges: drag the top for when it starts, the bottom for when it ends. Marked once selected.
          A very short one keeps its middle for moving, so its top edge works once selected. */}
      {selected || boxHeight >= 30 ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={`Change when ${block.title} starts`}
          title="Drag to change when it starts"
          className="group/edge absolute inset-x-0 top-0 h-1.5 cursor-ns-resize"
          onPointerDown={onStartEdge}
          data-testid="block-start-edge"
        >
          <EdgeMark shown={selected} className="top-0.5" />
        </button>
      ) : null}
      <button
        type="button"
        aria-label={`Resize ${block.title}`}
        title="Drag to change when it ends"
        className="group/edge absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
        onPointerDown={onResizeStart}
        data-testid="block-end-edge"
      >
        <EdgeMark shown={selected} className="bottom-0.5" />
      </button>
    </div>
  )
}

function EdgeMark({ shown, className }: { shown: boolean; className: string }) {
  return (
    <span
      className={`absolute left-1/2 h-[3px] w-8 -translate-x-1/2 rounded-full bg-current group-hover/edge:opacity-80 ${shown ? 'opacity-60' : 'opacity-0'} ${className}`}
      aria-hidden
    />
  )
}

interface TaskChipProps {
  entry: TaskOnDate
  style?: CSSProperties
  className?: string
  onToggle: () => void
  onOpen: () => void
}

/** A task on the calendar: the default colour with a round checkbox; ticked and grey once done. */
export function TaskChip({ entry, style, className = '', onToggle, onOpen }: TaskChipProps) {
  const { task, done, actionable, progress } = entry
  return (
    <div
      className={`flex items-center gap-1.5 overflow-hidden rounded-md border border-surface px-2 text-[13px] leading-5 ${className}`}
      style={{ ...activityFill(undefined, done), ...style }}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
      onPointerDown={(event) => event.stopPropagation()}
      data-testid={`task-chip-${task.title}`}
      data-done={done ? 'true' : 'false'}
    >
      <CheckCircle
        done={done}
        disabled={!actionable}
        label={done ? `Mark “${task.title}” not done` : `Mark “${task.title}” done`}
        onToggle={onToggle}
      />
      <span className="truncate font-medium">
        <Emojis title={task.title} />
        {task.title}
        {progress ? <span className="font-normal tabular-nums opacity-90"> {progress.done}/{progress.of}</span> : null}
        {task.time != null ? <span className="font-normal opacity-90">, {shortClock(task.time)}</span> : null}
      </span>
    </div>
  )
}

/** Its emojis (chosen, or ones that fit the title), before it. Not struck through with a cancelled title. */
function Emojis({ title, chosen }: { title: string; chosen?: string }) {
  const emojis = emojisFor(title, chosen)
  if (!emojis) return null
  return (
    <span className="mr-1 inline-block no-underline" aria-hidden="true" data-testid="title-emojis">
      {emojis}
    </span>
  )
}

function CheckCircle({
  done,
  disabled = false,
  label,
  onToggle,
}: {
  done: boolean
  disabled?: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={done}
      disabled={disabled}
      title={disabled ? 'A future repeat: tick off the current one first' : undefined}
      className={`grid h-[15px] w-[15px] shrink-0 place-items-center rounded-full border-[1.5px] disabled:cursor-default disabled:opacity-60 ${
        'border-current'
      }`}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        if (!disabled) onToggle()
      }}
    >
      {done ? (
        <svg width="9" height="9" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="m2.5 6.5 2.3 2.3L9.5 3.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </button>
  )
}
