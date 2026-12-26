import { useEffect, useState } from 'react'
import type { Notice } from '../state/useCalendar'

/** How long a message about something done for you stays up; resting the pointer on it keeps it there. */
const STAY_MS = 10_000

/** What the app just did (by itself or because the assistant was asked) and what the assistant says, newest at the bottom. Changes have an Undo. */
export function Notices({ notices, onDismiss, raised }: { notices: Notice[]; onDismiss: (key: string) => void; raised: boolean }) {
  return (
    <div
      className={`pointer-events-none fixed right-6 ${raised ? 'bottom-32' : 'bottom-6'} z-[90] flex w-80 max-w-[calc(100vw-3rem)] flex-col gap-2 max-md:top-20 max-md:bottom-auto`}
      role="status"
      aria-live="polite"
      data-testid="notices"
    >
      {notices.map((notice) => (
        <NoticeCard key={`${notice.key}-${notice.id}`} notice={notice} onDismiss={() => onDismiss(notice.key)} />
      ))}
    </div>
  )
}

function NoticeCard({ notice, onDismiss }: { notice: Notice; onDismiss: () => void }) {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (held || notice.stays) return
    const timer = window.setTimeout(onDismiss, STAY_MS)
    return () => window.clearTimeout(timer)
    // The timer restarts only when the pointer leaves, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held])
  return (
    <div
      className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-line-strong bg-raised py-2.5 pr-2 pl-3.5 text-sm text-ink shadow-2xl"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      data-testid="notice"
    >
      <span className="timeline-scroll max-h-60 min-w-0 flex-1 cursor-text overflow-auto break-words whitespace-pre-line select-text">
        {notice.undo ? <span aria-hidden className="mr-1.5 text-status-todo">✓</span> : null}
        {notice.text}
      </span>
      {notice.undo ? <button
        type="button"
        className="shrink-0 rounded-full bg-accent px-3 py-1 font-medium text-accent-ink hover:opacity-90"
        onClick={() => {
          onDismiss()
          notice.undo?.()
        }}
        data-testid="notice-undo"
      >
        Undo
      </button> : null}
      <button
        type="button"
        className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:text-ink"
        onClick={() => {
          onDismiss()
          notice.onClose?.()
        }}
        aria-label="Dismiss"
        data-testid="notice-dismiss"
      >
        ×
      </button>
      {notice.choices ? (
        <div className="flex w-full gap-2">
          {notice.choices.map((choice, index) => (
            <button
              key={choice.label}
              type="button"
              className={`rounded-full px-3 py-1 ${index === 0 ? 'bg-accent font-medium text-accent-ink hover:opacity-90' : 'border border-line hover:bg-raised-hover'}`}
              onClick={choice.run}
              data-testid="notice-choice"
            >
              {choice.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
