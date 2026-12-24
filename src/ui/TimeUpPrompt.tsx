import type { CalendarController } from '../state/useCalendar'

/**
 * When an activity's time runs out: add more time, or tick it done. It stays until answered (or
 * dismissed); meanwhile the activity keeps going 5 minutes at a time.
 */
export function TimeUpPrompt({ calendar, raised }: { calendar: CalendarController; raised: boolean }) {
  const block = calendar.timeUpId ? calendar.data.blocks.find((item) => item.id === calendar.timeUpId) : undefined
  if (!block || (block.status !== 'open' && block.status !== 'in_progress')) return null
  const pill = 'rounded-full border border-line px-3 py-1 text-sm hover:bg-raised-hover'
  return (
    <div
      className={`fixed ${raised ? 'bottom-48' : 'bottom-24'} left-1/2 z-[75] flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-status-doing bg-raised py-2.5 pr-2.5 pl-4 shadow-2xl`}
      role="alertdialog"
      aria-label={`Time’s up for ${block.title}`}
      data-testid="time-up"
    >
      <span className="mr-2 text-sm">
        Time’s up for <span className="font-medium">“{block.title}”</span>
      </span>
      <button
        type="button"
        className="rounded-full bg-accent px-3 py-1 text-sm font-medium text-accent-ink hover:opacity-90"
        onClick={() => {
          calendar.toggleBlockDone(block.id)
          calendar.dismissTimeUp()
        }}
        data-testid="time-up-done"
      >
        Done
      </button>
      {[5, 15, 30].map((minutes) => (
        <button key={minutes} type="button" className={pill} onClick={() => calendar.addTime(block.id, minutes)} data-testid={`time-up-${minutes}`}>
          +{minutes} min
        </button>
      ))}
      <button
        type="button"
        className="grid h-8 w-8 place-items-center rounded-full text-muted hover:text-ink"
        onClick={calendar.dismissTimeUp}
        aria-label="Dismiss: it keeps going until ticked"
        title="Dismiss (it keeps going until you tick it)"
        data-testid="time-up-dismiss"
      >
        ×
      </button>
    </div>
  )
}
