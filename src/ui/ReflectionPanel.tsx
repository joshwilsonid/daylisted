import { useEffect, useRef, useState } from 'react'
import { formatLongDate } from '../domain/time'
import type { CalendarController } from '../state/useCalendar'
import { InsightsDashboard } from './InsightsDashboard'

interface ReflectionPanelProps {
  calendar: CalendarController
}

export function ReflectionPanel({ calendar }: ReflectionPanelProps) {
  const { provider, date, reflection } = calendar
  const [asked, setAsked] = useState<{ date: string; questions: string[] }>({ date: '', questions: [] })
  /** What's being typed, by box, until it is saved. */
  const [draft, setDraft] = useState<Record<string, string>>({})
  const summary = useRef(calendar.summary)
  useEffect(() => {
    summary.current = calendar.summary
  }, [calendar.summary])

  // Once answered, a day keeps its questions.
  const saved = reflection?.answers ?? []
  const answered = saved.length > 0
  useEffect(() => {
    if (answered) return
    let cancelled = false
    void provider.reflectionQuestions(summary.current).then((questions) => {
      if (!cancelled) setAsked({ date, questions })
    })
    return () => {
      cancelled = true
    }
  }, [answered, date, provider])

  const questions = answered ? saved.map((item) => item.question) : asked.date === date ? asked.questions : []
  const keyOf = (index: number) => `${date}:${index}`
  const answerAt = (index: number) => draft[keyOf(index)] ?? saved[index]?.answer ?? ''

  const save = () => {
    const now = questions.map((question, index) => ({ question, answer: answerAt(index) }))
    if (now.some(({ answer }, index) => answer !== (saved[index]?.answer ?? ''))) calendar.saveReflection(now)
    setDraft({})
  }

  return (
    <section className="timeline-scroll min-h-0 flex-1 select-text overflow-auto p-6" data-testid="reflection-view">
      <div className="mx-auto max-w-5xl">
        <h2 className="text-2xl font-semibold tracking-tight">Reflect</h2>
        <p className="mt-1 text-sm text-muted">What you got done, and where your time went.</p>

        <div className="mt-5">
          <InsightsDashboard
            blocks={calendar.data.blocks}
            plan={calendar.data.plan ?? []}
            end={calendar.date}
            today={calendar.today}
            nowMinutes={calendar.currentMinutes}
          />
        </div>

        <h3 className="mt-8 text-lg font-semibold tracking-tight">Notes on {formatLongDate(calendar.date)}</h3>
        <div className="mt-3 space-y-4">
          {questions.map((question, index) => (
            <label key={question} className="block rounded-2xl border border-line bg-surface p-4">
              <div className="text-sm font-medium">{question}</div>
              <textarea
                className="mt-2 h-20 w-full resize-none rounded-lg border border-line bg-paper px-3 py-2 text-sm"
                value={answerAt(index)}
                onChange={(event) => {
                  const { value } = event.target
                  setDraft((current) => ({ ...current, [keyOf(index)]: value }))
                }}
                // Saved as you leave each box, if you changed it.
                onBlur={save}
                data-testid={`reflection-answer-${index}`}
              />
            </label>
          ))}
        </div>


        {calendar.reflection ? (
          <p className="mt-3 text-sm text-muted" data-testid="reflection-saved">
            Saved {new Date(calendar.reflection.savedAt).toLocaleString()}
          </p>
        ) : null}
      </div>
    </section>
  )
}
