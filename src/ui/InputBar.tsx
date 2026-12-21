import { useState, type FormEvent } from 'react'
import type { CalendarController } from '../state/useCalendar'

interface InputBarProps {
  calendar: CalendarController
}

export function InputBar({ calendar }: InputBarProps) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await calendar.provider.parseInput(text, {
        date: calendar.date,
        nowMinutes: calendar.currentMinutes,
        snapMinutes: calendar.data.settings.snapMinutes,
      })
      if (!result.ok || !result.draft) {
        setError(result.error ?? 'Could not parse that.')
        return
      }
      calendar.applyParsedDraft(result.draft)
      setText('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="border-b border-line bg-surface px-4 py-3">
      <label className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-muted" htmlFor="nl-input">
        Natural language
      </label>
      <div className="flex gap-2">
        <input
          id="nl-input"
          data-testid="nl-input"
          className="min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 py-2.5 text-sm outline-none placeholder:text-muted"
          placeholder='Try “plan 10m outline app features at 3pm” or “did 20m gym warm up just now”'
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button
          type="submit"
          className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={busy || text.trim() === ''}
          data-testid="nl-submit"
        >
          Add
        </button>
      </div>
      {error ? <p className="mt-2 text-sm text-now">{error}</p> : null}
    </form>
  )
}
