import { emojisFor } from '../domain/emoji'
import { IMPROVE_QUESTION } from '../domain/improve'
import { formatShortDate, shortClock } from '../domain/time'
import type { Improvements } from '../state/useImprovements'

/** How to improve each activity, summed up from the answers in the notes of each time it was done. */
export function InsightsPanel({ improvements }: { improvements: Improvements }) {
  const { entries, error, retry } = improvements
  return (
    <section className="timeline-scroll min-h-0 flex-1 select-text overflow-auto p-6" data-testid="insights-view">
      <div className="mx-auto max-w-3xl">
        <h2 className="text-2xl font-semibold tracking-tight">Insights</h2>
        <p className="mt-1 text-sm text-muted">How to improve each activity, from what you write in its notes.</p>

        {error ? (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-line bg-raised px-4 py-3 text-sm" role="status" data-testid="insights-error">
            <span>{error} Showing simpler summaries for now.</span>
            <button type="button" className="shrink-0 rounded-full border border-line px-3 py-1 text-sm hover:bg-raised-hover" onClick={retry}>
              Try again
            </button>
          </div>
        ) : null}

        {entries.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-line p-8 text-center" data-testid="insights-empty">
            <div className="font-medium">No answers yet</div>
            <p className="mx-auto mt-1 max-w-md text-sm text-muted">
              Click an activity on the calendar and answer “{IMPROVE_QUESTION}” in its notes. A summary for that activity appears here.
            </p>
          </div>
        ) : null}

        <ul className="mt-5 space-y-3">
          {entries.map(({ activity, summary, tips, writing }) => (
            <li key={activity.key} className="rounded-2xl border border-line p-5" data-testid={`insight-${activity.title}`}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="min-w-0 truncate font-medium">
                  <span aria-hidden className="mr-1.5">
                    {emojisFor(activity.title, activity.emoji)}
                  </span>
                  {activity.title}
                </h3>
                {activity.facts.length ? <span className="shrink-0 text-xs text-muted">{activity.facts.join(' · ')}</span> : null}
              </div>
              {writing ? (
                <p className="mt-2 text-sm text-muted" role="status">
                  Summarising your answers…
                </p>
              ) : (
                <>
                  <p className="mt-2 text-sm">{summary}</p>
                  {tips.length ? (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                      {tips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              )}
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-xs text-muted hover:text-ink">
                  {activity.answers.length === 1 ? 'Your answer' : `Your ${activity.answers.length} answers`}
                </summary>
                <ul className="mt-2 space-y-2">
                  {activity.answers.map((answer) => (
                    <li key={answer.blockId}>
                      <div className="text-xs text-muted">
                        {formatShortDate(answer.date)}, {shortClock(answer.startMinutes)}
                      </div>
                      <div className="whitespace-pre-wrap">{answer.text}</div>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
