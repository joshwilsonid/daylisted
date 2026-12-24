import { useEffect } from 'react'
import { isFixed } from '../domain/blocks'
import { shortClock } from '../domain/time'
import type { CalendarController } from '../state/useCalendar'
import { PinIcon } from './PinIcon'

/** A fixed activity starts soon: stays over the header until dismissed, or 5 minutes after it starts. */
export function FixedReminder({ calendar }: { calendar: CalendarController }) {
  const { reminderId, dismissReminder, currentMinutes, today } = calendar
  const block = reminderId ? calendar.data.blocks.find((item) => item.id === reminderId) : undefined
  const away = block ? block.startMinutes - currentMinutes : 0
  const over = Boolean(reminderId) && (!block || !isFixed(block) || block.date !== today || away < -5)
  useEffect(() => {
    if (over) dismissReminder()
    // Only when it stops applying.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over])
  if (!block || over) return null
  return (
    <div
      className="fixed top-2 left-1/2 z-[75] flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-2xl border border-line-strong bg-raised py-2.5 pr-2.5 pl-4 text-sm shadow-2xl"
      role="alert"
      data-testid="fixed-reminder"
    >
      <PinIcon />
      <span>
        <span className="font-medium">“{block.title}”</span> {away > 0 ? `starts in ${away} min, at ${shortClock(block.startMinutes)}` : 'starts now'}
      </span>
      <button
        type="button"
        className="rounded-full bg-accent px-3 py-1 font-medium text-accent-ink hover:opacity-90"
        onClick={dismissReminder}
        data-testid="fixed-reminder-ok"
      >
        OK
      </button>
    </div>
  )
}
