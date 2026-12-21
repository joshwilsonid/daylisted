import { useState, type FormEvent } from 'react'
import type { CoachResult } from '../ai/types'
import { formatClock } from '../domain/time'
import type { CalendarController } from '../state/useCalendar'
import { BlockEditor } from './BlockEditor'

interface CoachPanelProps {
  calendar: CalendarController
}

export function CoachPanel({ calendar }: CoachPanelProps) {
  const [task, setTask] = useState('')
  const [result, setResult] = useState<CoachResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onUnstick(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const next = await calendar.provider.coachUnstick(task, {
        date: calendar.date,
        nowMinutes: calendar.currentMinutes,
        snapMinutes: calendar.data.settings.snapMinutes,
      })
      setResult(next)
    } catch (caught) {
      setResult(null)
      setError(caught instanceof Error ? caught.message : 'Could not coach that task.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside className="flex w-full flex-col gap-3 overflow-auto border-l border-line bg-surface p-4 lg:w-[360px]">
      <div>
        <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Coach</div>
        <h2 className="text-lg font-semibold tracking-tight">Unstick me</h2>
        <p className="mt-1 text-sm text-muted">
          Name the task you are avoiding. Daylisted turns it into a 10-minute starter you can drop on the timeline.
        </p>
      </div>

      <form onSubmit={onUnstick} className="rounded-2xl border border-line bg-paper p-3">
        <label className="text-xs text-muted" htmlFor="unstick-input">
          Stuck on
        </label>
        <input
          id="unstick-input"
          data-testid="unstick-input"
          className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm"
          placeholder="e.g. outline the app features"
          value={task}
          onChange={(event) => setTask(event.target.value)}
        />
        <button
          type="submit"
          className="mt-2 w-full rounded-lg bg-ink px-3 py-2 text-sm text-surface disabled:opacity-50"
          disabled={busy || task.trim() === ''}
          data-testid="unstick-submit"
        >
          Break it down
        </button>
        {error ? <p className="mt-2 text-sm text-now">{error}</p> : null}
      </form>

      {result ? (
        <div className="rounded-2xl border border-line bg-paper p-3" data-testid="unstick-result">
          <div className="text-xs uppercase tracking-[0.12em] text-muted">10-minute starter</div>
          <p className="mt-1 text-sm font-medium">{result.starterTitle}</p>
          <p className="mt-2 text-sm text-muted">{result.rationale}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-4 text-sm">
            {result.breakdown.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="mt-2 font-mono text-xs text-muted">Starts around {formatClock(result.startMinutes)}</p>
          <button
            type="button"
            className="mt-3 w-full rounded-lg bg-accent px-3 py-2 text-sm text-white"
            onClick={() => calendar.addCoachStarter(result)}
            data-testid="add-starter"
          >
            Add starter to timeline
          </button>
        </div>
      ) : null}

      <BlockEditor calendar={calendar} />

      <div className="rounded-2xl border border-line bg-paper p-3 text-xs text-muted">
        Local coach is on. No API key required. Swap in an LLM later through <span className="font-mono">createAiProvider</span>.
      </div>
    </aside>
  )
}
