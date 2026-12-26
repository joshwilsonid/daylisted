import { useState } from 'react'
import { minutesSpent } from '../domain/history'
import { formatLength, formatShortDate, shortClock } from '../domain/time'
import type { TimeBlock } from '../domain/types'

const SHOWN = 5

/** Every time an activity was done: how long, what was noted and what to do better. Click one to open it. */
export function History({ times, titled, today, onOpen }: { times: TimeBlock[]; titled: boolean; today: string; onOpen: (block: TimeBlock) => void }) {
  const [all, setAll] = useState(false)
  const total = minutesSpent(times)
  return (
    <div data-testid="history">
      <p className="text-sm tabular-nums" data-testid="history-total">
        {formatLength(total)} spent
        {times.length > 1 ? ` · ${times.length} times · ${formatLength(Math.max(1, Math.round(total / times.length)))} on average` : ''}
      </p>
      <ul className="mt-2 space-y-1">
        {(all ? times : times.slice(0, SHOWN)).map((block) => (
          <li key={block.id}>
            <button type="button" className="block w-full rounded-lg bg-raised px-3 py-2 text-left text-sm hover:bg-raised-hover" onClick={() => onOpen(block)} title="Open it on the calendar">
              <span className="flex justify-between gap-3 text-xs text-muted tabular-nums">
                <span className="truncate">
                  {block.date === today ? 'Today' : formatShortDate(block.date)}, {shortClock(block.startMinutes)}
                  {titled ? ` · ${block.title}` : ''}
                </span>
                <span className="shrink-0 text-ink">{formatLength(block.durationMinutes)}</span>
              </span>
              {block.notes?.trim() ? <span className="mt-1 line-clamp-2 block whitespace-pre-wrap">{block.notes.trim()}</span> : null}
              {block.improve?.trim() ? (
                <span className="mt-1 line-clamp-2 block whitespace-pre-wrap">
                  <span className="text-muted">Next time: </span>
                  {block.improve.trim()}
                </span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
      {times.length > SHOWN ? (
        <button type="button" className="mt-2 text-xs text-muted hover:text-ink" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${times.length}`}
        </button>
      ) : null}
    </div>
  )
}
