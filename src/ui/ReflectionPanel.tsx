import { useEffect, useState } from 'react'
import { formatLongDate } from '../domain/time'
import type { CalendarController } from '../state/useCalendar'
import { InsightsDashboard } from './InsightsDashboard'

interface ReflectionPanelProps {
  calendar: CalendarController
}

export function ReflectionPanel({ calendar }: ReflectionPanelProps) {
  const [questions, setQuestions] = useState<string[]>([])
  const [answers, setAnswers] = useState<string[]>(['', '', ''])

  useEffect(() => {
    let cancelled = false
    void calendar.provider.reflectionQuestions(calendar.summary).then((next) => {
      if (cancelled) return
      setQuestions(next)
      const saved = calendar.reflection
      setAnswers(next.map((question, index) => saved?.answers.find((item) => item.question === question)?.answer ?? saved?.answers[index]?.answer ?? ''))
    })
    return () => {
      cancelled = true
    }
  }, [calendar.provider, calendar.reflection, calendar.summary])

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
                value={answers[index] ?? ''}
                onChange={(event) => {
                  const next = [...answers]
                  next[index] = event.target.value
                  setAnswers(next)
                }}
                data-testid={`reflection-answer-${index}`}
              />
            </label>
          ))}
        </div>

        <button
          type="button"
          className="mt-5 rounded-xl bg-ink px-4 py-2 text-sm text-surface"
          onClick={() =>
            calendar.saveReflection(
              questions.map((question, index) => ({
                question,
                answer: answers[index] ?? '',
              })),
            )
          }
          data-testid="save-reflection"
        >
          Save reflection
        </button>

        {calendar.reflection ? (
          <p className="mt-3 text-sm text-muted" data-testid="reflection-saved">
            Saved {new Date(calendar.reflection.savedAt).toLocaleString()}
          </p>
        ) : null}
      </div>
    </section>
  )
}
