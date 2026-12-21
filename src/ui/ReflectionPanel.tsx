import { useEffect, useState } from 'react'
import { formatMinutes, formatRate } from '../domain/stats'
import type { CalendarController } from '../state/useCalendar'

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
    <section className="min-h-0 flex-1 overflow-auto bg-paper p-6" data-testid="reflection-view">
      <div className="mx-auto max-w-3xl">
        <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">Daily reflection</div>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">Planned vs actual</h2>
        <p className="mt-2 text-sm text-muted">
          Compare what you meant to do with what happened, then leave a short note for this date.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <Stat label="Planned" value={formatMinutes(calendar.summary.plannedMinutes)} />
          <Stat label="Actual" value={formatMinutes(calendar.summary.actualMinutes)} />
          <Stat label="Completion" value={formatRate(calendar.summary.completionRate)} />
          <Stat label="Gaps" value={formatMinutes(calendar.summary.gapMinutes)} />
        </div>

        <div className="mt-6 space-y-4">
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <div className="text-xs uppercase tracking-[0.12em] text-muted">{label}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
    </div>
  )
}
