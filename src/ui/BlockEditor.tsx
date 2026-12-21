import { DURATION_PRESETS, type BlockStatus, type Track } from '../domain/types'
import { minutesToTimeInput, timeInputToMinutes } from '../domain/time'
import type { CalendarController } from '../state/useCalendar'

interface BlockEditorProps {
  calendar: CalendarController
}

export function BlockEditor({ calendar }: BlockEditorProps) {
  const block = calendar.selected
  if (!block) {
    return (
      <div className="rounded-2xl border border-line bg-paper p-4 text-sm text-muted">
        Select a block to edit its title, time, duration, or status.
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-line bg-paper p-4" data-testid="block-editor">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Edit block</h2>
        <button type="button" className="text-xs text-muted" onClick={() => calendar.setSelectedId(null)}>
          Close
        </button>
      </div>

      <label className="mb-2 block text-xs text-muted">
        Title
        <input
          className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
          value={block.title}
          onChange={(event) => calendar.patchBlock(block.id, { title: event.target.value })}
          data-testid="editor-title"
        />
      </label>

      <div className="mb-2 grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          Track
          <select
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            value={block.track}
            onChange={(event) => calendar.patchBlock(block.id, { track: event.target.value as Track })}
          >
            <option value="planned">Planned</option>
            <option value="actual">Actual</option>
          </select>
        </label>
        <label className="text-xs text-muted">
          Status
          <select
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            value={block.status}
            onChange={(event) => calendar.patchBlock(block.id, { status: event.target.value as BlockStatus })}
          >
            <option value="open">Open</option>
            <option value="done">Done</option>
            <option value="skipped">Skipped</option>
          </select>
        </label>
      </div>

      <div className="mb-2 grid grid-cols-2 gap-2">
        <label className="text-xs text-muted">
          Start
          <input
            type="time"
            step={calendar.data.settings.snapMinutes * 60}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            value={minutesToTimeInput(block.startMinutes)}
            onChange={(event) => {
              const minutes = timeInputToMinutes(event.target.value)
              if (minutes != null) calendar.patchBlock(block.id, { startMinutes: minutes })
            }}
          />
        </label>
        <label className="text-xs text-muted">
          Duration
          <input
            type="number"
            min={10}
            step={5}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm text-ink"
            value={block.durationMinutes}
            onChange={(event) => calendar.patchBlock(block.id, { durationMinutes: Number(event.target.value) })}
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
            onClick={() => calendar.patchBlock(block.id, { durationMinutes: preset })}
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
        {block.track === 'planned' ? (
          <button
            type="button"
            className="rounded-lg bg-actual px-3 py-1.5 text-sm text-white"
            onClick={() => calendar.logPlannedAsActual(block.id)}
            data-testid="log-actual"
          >
            Log as actual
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
