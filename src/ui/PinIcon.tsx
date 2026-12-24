/** Marks a fixed activity: pinned to its time. */
export function PinIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="currentColor" aria-hidden data-testid="fixed-pin">
      <path d="M15 3 21 9l-2 1-1 0-3.5 3.5.5 4L13.5 19 9.5 15 4.5 20 4 19.5 9 14.5 5 10.5 6.5 9l4 .5L14 6V5z" />
    </svg>
  )
}
