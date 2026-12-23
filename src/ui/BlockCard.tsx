import type { CSSProperties, PointerEvent } from 'react'
import { titleEmojis } from '../domain/emoji'
import type { TaskOnDate } from '../domain/tasks'
import { shortClock, shortRange } from '../domain/time'
import type { TimeBlock } from '../domain/types'

interface BlockCardProps {
  block: TimeBlock
  /** "Goal › Milestone" for a step in the Plan, shown in the card. */
  parents?: string
  top: number
  height: number
  left: string
  width: string
  zIndex: number
  selected: boolean
  /** The current time falls inside this event: an unfinished one shows amber, as if in progress. */
  happeningNow?: boolean
  onSelect: () => void
  onMoveStart: (event: PointerEvent<HTMLDivElement>) => void
  onResizeStart: (event: PointerEvent<HTMLButtonElement>) => void
  onToggleDone?: () => void
}

export function BlockCard({
  block,
  parents = '',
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
  onToggleDone,
}: BlockCardProps) {
  const planned = block.track === 'planned'
  const done = block.status === 'done'
  const skipped = block.status === 'skipped'
  const inProgress = block.status === 'in_progress' || (happeningNow && block.status === 'open')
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
  const boxHeight = Math.max(height, 20)
  const oneLine = boxHeight < 44
  // Tall enough for its goal and milestone on a line of their own, above the title.
  const parentsLine = Boolean(parents) && boxHeight >= 60

  // Status lights: green (go) until it is done, amber while in progress, red (stop) once done.
  // Cancelled is faint and dashed.
  const tone = done
    ? 'border-surface bg-status-done text-on-light'
    : skipped
      ? 'border-dashed border-line-strong bg-surface text-muted'
      : inProgress
        ? 'border-surface bg-status-doing text-on-light'
        : 'border-surface bg-status-todo text-on-light'

  return (
    <div
      className={`block-card absolute box-border cursor-pointer overflow-hidden rounded-md px-2 text-left ${
        skipped ? 'border-[1.5px]' : 'border'
      } ${oneLine ? 'flex items-center py-0' : 'py-1'} ${tone} ${skipped ? 'opacity-70' : ''} ${
        selected ? 'outline-2 outline-accent' : ''
      }`}
      data-status={block.status}
      style={{ top, height: boxHeight, left, width, zIndex }}
      data-testid={`block-${block.track}-${block.title}`}
      title={parents ? `${parents} › ${block.title}` : block.title}
      data-done={done ? 'true' : 'false'}
      // Reachable with the keyboard: Tab to it, Enter to select (then the calendar keys apply).
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${parents ? `${parents} › ` : ''}${block.title}, ${shortRange(block.startMinutes, block.durationMinutes)}, ${
        done ? 'done' : skipped ? 'cancelled' : inProgress ? 'happening now' : 'not done'
      }`}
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
        onSelect()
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
          <Emojis title={block.title} />
          {block.title}
          {oneLine ? (
            <span className={`font-normal ${skipped ? '' : 'opacity-90'}`}>
              , {shortClock(block.startMinutes)}
              {statusNote ? ` · ${statusNote}` : ''}
              {parents ? ` · ${parents}` : ''}
            </span>
          ) : null}
        </div>
      </div>
      {!oneLine ? (
        <div className={`truncate text-xs leading-4 ${skipped ? 'line-through' : 'opacity-90'}`}>
          {shortRange(block.startMinutes, block.durationMinutes)}
          {statusNote ? ` · ${statusNote}` : ''}
          {block.track === 'actual' && !block.plannedBlockId ? ' · unplanned' : ''}
          {parents && !parentsLine ? ` · ${parents}` : ''}
        </div>
      ) : null}
      <button
        type="button"
        aria-label={`Resize ${block.title}`}
        className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
        onPointerDown={onResizeStart}
      />
    </div>
  )
}

interface TaskChipProps {
  entry: TaskOnDate
  style?: CSSProperties
  className?: string
  onToggle: () => void
  onOpen: () => void
}

/** A task on the calendar: green with a round checkbox until done, then red. */
export function TaskChip({ entry, style, className = '', onToggle, onOpen }: TaskChipProps) {
  const { task, done, actionable } = entry
  return (
    <div
      className={`flex items-center gap-1.5 overflow-hidden rounded-md border px-2 text-[13px] leading-5 ${
        done ? 'border-surface bg-status-done text-on-light' : 'border-surface bg-status-todo text-on-light'
      } ${className}`}
      style={style}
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
        {task.time != null ? <span className="font-normal opacity-90">, {shortClock(task.time)}</span> : null}
      </span>
    </div>
  )
}

/** Two emojis that fit the title, before it. Not struck through with a cancelled title. */
function Emojis({ title }: { title: string }) {
  const emojis = titleEmojis(title)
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
        done ? 'border-on-light bg-on-light text-status-done' : 'border-current'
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
