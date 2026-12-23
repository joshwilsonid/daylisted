import { useState } from 'react'

/** A whole date with a believable year: what a date box holds once the year is fully typed. */
function isCompleteDate(value: string): boolean {
  const match = /^(\d{4})-\d{2}-\d{2}$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  return year >= 2000 && year <= 2100
}

/**
 * A date box you can type a year into. While the year is half-typed (2, 20, 202…) nothing
 * moves; the date is used once it's complete, and a half-typed one is dropped when you leave.
 */
export function DateField({
  value,
  onChange,
  className,
  testId,
}: {
  value: string
  onChange: (date: string) => void
  className?: string
  testId?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="date"
      aria-label="Day"
      min="2000-01-01"
      max="2100-12-31"
      className={className}
      value={draft ?? value}
      onChange={(event) => {
        const next = event.target.value
        if (isCompleteDate(next)) {
          setDraft(null)
          if (next !== value) onChange(next)
        } else {
          setDraft(next)
        }
      }}
      onBlur={() => setDraft(null)}
      data-testid={testId}
    />
  )
}
