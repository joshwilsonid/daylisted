import type { PointerEvent } from 'react'
import { formatClockRange } from '../domain/time'
import type { TimeBlock } from '../domain/types'

interface BlockCardProps {
  block: TimeBlock
  top: number
  height: number
  leftPct: number
  widthPct: number
  selected: boolean
  onSelect: () => void
  onMoveStart: (event: PointerEvent<HTMLDivElement>) => void
  onResizeStart: (event: PointerEvent<HTMLButtonElement>) => void
  onLogActual?: () => void
  onDone?: () => void
  onSkip?: () => void
  onDelete: () => void
}

export function BlockCard({
  block,
  top,
  height,
  leftPct,
  widthPct,
  selected,
  onSelect,
  onMoveStart,
  onResizeStart,
  onLogActual,
  onDone,
  onSkip,
  onDelete,
}: BlockCardProps) {
  const planned = block.track === 'planned'
  const lockedHeight = Math.max(height, 18)
  const compact = lockedHeight < 40

  return (
    <div
      className={`block-card absolute box-border overflow-hidden rounded-lg border px-2 text-left ${
        compact ? 'py-0.5' : 'py-1'
      } ${
        planned
          ? 'border-[#b7c2d6] bg-planned-soft text-planned'
          : 'border-[#9dccbb] bg-actual-soft text-actual'
      } ${selected ? 'ring-2 ring-accent' : ''} ${block.status === 'skipped' ? 'opacity-60' : ''}`}
      style={{
        top,
        height: lockedHeight,
        maxHeight: lockedHeight,
        left: `calc(${leftPct}% + 4px)`,
        width: `calc(${widthPct}% - 8px)`,
      }}
      data-testid={`block-${block.track}-${block.title}`}
      onPointerDown={onMoveStart}
      onClick={(event) => {
        event.stopPropagation()
        onSelect()
      }}
    >
      <div className={`truncate text-xs font-semibold ${block.status === 'skipped' ? 'line-through' : ''}`}>
        {block.title}
      </div>
      {!compact ? (
        <div className="truncate font-mono text-[10px] opacity-80">
          {formatClockRange(block.startMinutes, block.durationMinutes)}
          {block.status === 'done' ? ' · done' : ''}
          {block.track === 'actual' && !block.plannedBlockId ? ' · unplanned' : ''}
        </div>
      ) : null}
      {!compact && lockedHeight >= 88 ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {planned && onLogActual ? (
            <button
              type="button"
              className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-medium"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                onLogActual()
              }}
            >
              Log actual
            </button>
          ) : null}
          {planned && block.status !== 'done' && onDone ? (
            <button
              type="button"
              className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-medium"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                onDone()
              }}
            >
              Done
            </button>
          ) : null}
          {planned && block.status !== 'skipped' && onSkip ? (
            <button
              type="button"
              className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-medium"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                onSkip()
              }}
            >
              Skip
            </button>
          ) : null}
          <button
            type="button"
            className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-medium"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              onDelete()
            }}
          >
            Delete
          </button>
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
