import { useEffect, useRef } from 'react'
import type { CalendarController } from '../state/useCalendar'
import { PlanDetails } from './PlanDetails'

/**
 * The one card with everything about an activity, over the calendar: opened from the calendar (that
 * slot) or from the sidebar (the activity). Only one is ever open. Done, Enter (outside a field) or Escape closes it.
 */
export function DetailsCard({ calendar }: { calendar: CalendarController }) {
  const { detailsId, setDetailsId, selected, setSelectedId, plan } = calendar
  const block = selected ?? undefined
  const itemId = block ? (block.planItemId ?? null) : detailsId
  const shown = Boolean(block) || plan.some((item) => item.id === detailsId)
  // Focus moves into the card when it opens (or shows another activity), so Enter means Done
  // rather than pressing whatever was clicked to open it.
  const dialog = useRef<HTMLDivElement>(null)
  const showing = block?.id ?? itemId
  useEffect(() => {
    if (showing) dialog.current?.focus({ preventScroll: true })
  }, [showing])
  const close = () => {
    setSelectedId(null)
    setDetailsId(null)
  }

  // Picking something on the calendar replaces a card opened from the list.
  useEffect(() => {
    if (block && detailsId) setDetailsId(null)
  }, [block, detailsId, setDetailsId])

  // Deleted from inside the card: nothing left to show.
  useEffect(() => {
    if (!block && detailsId && !plan.some((item) => item.id === detailsId)) setDetailsId(null)
  }, [block, detailsId, plan, setDetailsId])

  useEffect(() => {
    if (!shown) return
    const onKey = (event: KeyboardEvent) => {
      // Enter (outside a field) or Escape closes it: Done.
      if (event.key !== 'Escape' && event.key !== 'Enter') return
      if (event.isComposing) return
      // First the time card closes or the field is left; only then the card itself.
      if (document.querySelector('[data-testid="time-editor"]')) return
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      // Enter on a focused button presses that button instead.
      if (event.key === 'Enter' && target?.closest('button, a, [role="button"]')) return
      event.preventDefault()
      setSelectedId(null)
      setDetailsId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setDetailsId, setSelectedId, shown])

  if (!shown) return null
  return (
    <div className="absolute inset-0 z-[65] grid place-items-center bg-black/40 p-6" data-testid="details-card-backdrop">
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Details"
        className="relative flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-line bg-paper shadow-2xl outline-none"
        data-testid="details-card"
      >
        <button
          type="button"
          className="absolute top-5 right-5 z-10 rounded-full bg-accent px-4 py-1.5 text-sm font-medium text-accent-ink hover:opacity-90"
          onClick={close}
          title="Done (Enter or Esc)"
          data-testid="details-card-close"
        >
          Done
        </button>
        <PlanDetails
          calendar={calendar}
          itemId={itemId}
          block={block}
          onPick={(id) => {
            setSelectedId(null)
            setDetailsId(id)
          }}
          large
        />
      </div>
    </div>
  )
}
