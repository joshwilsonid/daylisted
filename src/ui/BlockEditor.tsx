import { useState } from 'react'
import { DURATION_PRESETS, STATUS_OPTIONS, type BlockStatus } from '../domain/types'
import { minutesToTimeInput, timeInputToMinutes } from '../domain/time'
import type { CalendarController } from '../state/useCalendar'
import { DateField } from './DateField'

interface BlockEditorProps {
  calendar: CalendarController
}

export function BlockEditor({ calendar }: BlockEditorProps) {
  const block = calendar.selected
  if (!block) {
    return (
      <div className="rounded-2xl border border-line bg-paper p-4 text-sm text-muted">
        Select an activity to edit its title, time, length or status.
      </div>
    )
  }

  return (
    <div
      className="rounded-2xl border border-line bg-raised p-4"
      data-testid="block-editor"
      // Enter saves and closes from any field (Shift+Enter is a new line in Notes); Esc closes too.
      // Changes are kept as you type, so closing is all that's left; leaving the field first applies
      // anything that waits for it, such as the length.
      onKeyDown={(event) => {
        const target = event.target as HTMLElement
        const enter = event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && target.tagName !== 'BUTTON'
        if (!enter && event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        target.blur()
        calendar.setSelectedId(null)
      }}
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Edit activity</h2>
        <button type="button" className="text-xs text-muted" onClick={() => calendar.setSelectedId(null)}>
          Close
        </button>
      </div>

      <label className="mb-2 block text-xs text-muted">
        Title
        <TitleInput key={block.id} title={block.title} onChange={(title) => calendar.patchBlock(block.id, { title })} />
      </label>

      <div className="mb-2">
        <label className="block text-xs text-muted">
          Status
          <select
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            value={block.status}
            onChange={(event) => calendar.setStatus(block.id, event.target.value as BlockStatus)}
            data-testid="editor-status"
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="mb-2 block text-xs text-muted">
        Day
        <DateField
          className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
          value={block.date}
          onChange={(day) => {
            calendar.moveBlock(block.id, { date: day })
            calendar.setDate(day)
          }}
          testId="editor-date"
        />
      </label>

      <div className="mb-2 grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          Start
          <input
            type="time"
            step={5 * 60}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            value={minutesToTimeInput(block.startMinutes)}
            onChange={(event) => {
              const minutes = timeInputToMinutes(event.target.value)
              if (minutes != null) calendar.moveBlock(block.id, { startMinutes: minutes })
            }}
          />
        </label>
        <label className="text-xs text-muted">
          Duration
          <input
            type="number"
            min={5}
            step={5}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            value={block.durationMinutes}
            onChange={(event) => {
              // Half-typed or too short: wait; the length is applied once it's a real one.
              const minutes = Number(event.target.value)
              if (Number.isFinite(minutes) && minutes >= 5 && minutes <= 24 * 60) calendar.patchBlock(block.id, { durationMinutes: minutes })
            }}
            onBlur={() => calendar.resizeBlock(block.id, Math.max(5, block.durationMinutes))}
            data-testid="editor-duration"
          />
        </label>
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {DURATION_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={`rounded-full px-2 py-1 text-xs ${
              block.durationMinutes === preset ? 'bg-ink text-surface' : 'border border-line bg-surface'
            }`}
            onClick={() => calendar.resizeBlock(block.id, preset)}
          >
            {preset}m
          </button>
        ))}
      </div>

      <label className="mb-3 block text-xs text-muted">
        Notes
        <textarea
          className="mt-1 h-16 w-full resize-none rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
          value={block.notes ?? ''}
          onChange={(event) => calendar.patchBlock(block.id, { notes: event.target.value })}
        />
      </label>

      <div className="flex flex-wrap gap-2">
        {block.track === 'planned' && block.status !== 'done' && block.status !== 'skipped' ? (
          <button
            type="button"
            className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-ink"
            onClick={() => calendar.notNow(block.id)}
            title="Do it later: it moves after the next thing, and what follows moves up (L)"
            data-testid="editor-not-now"
          >
            Not now
          </button>
        ) : null}
        {block.track === 'planned' && block.status !== 'done' && block.status !== 'skipped' ? (
          <button
            type="button"
            className="rounded-lg border border-line px-3 py-1.5 text-sm"
            onClick={() => calendar.unscheduleBlock(block.id)}
            title="Take it off the calendar and put it back in Unscheduled"
            data-testid="editor-unschedule"
          >
            Unschedule
          </button>
        ) : null}
        <button
          type="button"
          className="rounded-lg border border-line px-3 py-1.5 text-sm"
          onClick={() => calendar.deleteBlock(block.id)}
        >
          Delete
        </button>
      </div>
    </div>
  )
}

/**
 * The title as typed. It's saved as you go, but without spaces at the ends, so the box keeps its
 * own copy: otherwise a space typed between words would vanish before the next word.
 */
function TitleInput({ title, onChange }: { title: string; onChange: (title: string) => void }) {
  const [draft, setDraft] = useState(title)
  return (
    <input
      className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
      value={draft.trim() === title ? draft : title}
      onChange={(event) => {
        setDraft(event.target.value)
        onChange(event.target.value)
      }}
      onBlur={() => setDraft(title)}
      data-testid="editor-title"
    />
  )
}
