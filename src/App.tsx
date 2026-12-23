import { useState } from 'react'
import { useCalendar } from './state/useCalendar'
import { AgentBar } from './ui/AgentBar'
import { BlockEditor } from './ui/BlockEditor'
import { DayTimeline } from './ui/DayTimeline'
import { HeaderBar, type AppMode } from './ui/HeaderBar'
import { PlanPanel } from './ui/PlanPanel'
import { ReflectionPanel } from './ui/ReflectionPanel'
import { Sidebar } from './ui/Sidebar'
import { TasksPanel } from './ui/TasksPanel'
import { useClipboard } from './ui/useClipboard'
import { SHORTCUTS, useShortcuts } from './ui/useShortcuts'

export default function App() {
  const calendar = useCalendar()
  const [mode, setMode] = useState<AppMode>('plan')
  useClipboard(calendar, mode)
  const [helpOpen, setHelpOpen] = useState(false)
  useShortcuts(calendar, mode, setMode, () => setHelpOpen((open) => !open))
  const [sidebarOpen, setSidebarOpen] = useState(true)
  // In the Plan, the calendar beside it can be folded away for the full width; remembered between visits.
  const [planCalendarOpen, setPlanCalendarOpen] = useState(() => localStorage.getItem('daylisted.planCalendar') !== 'closed')
  function togglePlanCalendar(open: boolean) {
    setPlanCalendarOpen(open)
    localStorage.setItem('daylisted.planCalendar', open ? 'open' : 'closed')
  }

  function changeMode(next: AppMode) {
    setMode(next)
  }

  return (
    <div className="flex h-screen flex-col bg-paper text-ink">
      <HeaderBar calendar={calendar} mode={mode} onModeChange={changeMode} onToggleSidebar={() => setSidebarOpen((open) => !open)} />
      <div className="flex min-h-0 flex-1">
        {/* Plan already shows everything in its tiers, so it gets the whole width; the chat moves below. */}
        {sidebarOpen && mode !== 'plan' ? (
          <Sidebar
            calendar={calendar}
            onPickDate={(iso) => {
              calendar.setDate(iso)
              changeMode('day')
            }}
            footer={<AgentBar calendar={calendar} />}
          />
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <main className={`relative mr-3 mb-3 flex ${mode === 'plan' ? 'ml-3' : ''} min-h-0 flex-1 flex-col overflow-hidden rounded-[28px] bg-surface`}>
            {mode === 'day' ? (
              <>
                <DayTimeline calendar={calendar} onOpenTasks={() => changeMode('tasks')} />
                {calendar.selected ? (
                  <div className="absolute top-4 right-4 z-[60] max-h-[calc(100%-2rem)] w-[min(100%-2rem,22rem)] overflow-auto rounded-2xl shadow-2xl">
                    <BlockEditor calendar={calendar} />
                  </div>
                ) : null}
              </>
            ) : mode === 'plan' ? (
              // The calendar stays beside the Plan so its tiers can be dragged straight onto a time.
              <div className="flex min-h-0 flex-1">
                <PlanPanel calendar={calendar} />
                {planCalendarOpen ? (
                  <div
                    className="relative flex min-h-0 w-[min(42%,34rem)] shrink-0 flex-col border-l border-line"
                    data-testid="plan-calendar"
                  >
                    <button
                      type="button"
                      className="absolute top-3 left-3 z-[61] grid h-8 w-8 place-items-center rounded-full border border-line bg-surface text-muted hover:bg-raised hover:text-ink"
                      onClick={() => togglePlanCalendar(false)}
                      aria-label="Hide the calendar"
                      title="Hide the calendar for more room"
                      data-testid="plan-calendar-close"
                    >
                      ›
                    </button>
                    <DayTimeline calendar={calendar} onOpenTasks={() => changeMode('tasks')} compact />
                    {calendar.selected ? (
                      <div className="absolute top-4 right-4 z-[60] max-h-[calc(100%-2rem)] w-[min(100%-2rem,22rem)] overflow-auto rounded-2xl shadow-2xl">
                        <BlockEditor calendar={calendar} />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <button
                    type="button"
                    className="flex w-11 shrink-0 flex-col items-center gap-3 border-l border-line pt-4 text-muted hover:bg-raised hover:text-ink"
                    onClick={() => togglePlanCalendar(true)}
                    // Dragging a row over the folded calendar opens it, so it can be dropped on a time.
                    onDragEnter={() => togglePlanCalendar(true)}
                    aria-label="Show the calendar"
                    title="Show the calendar (or drag a row here)"
                    data-testid="plan-calendar-open"
                  >
                    <span aria-hidden>‹</span>
                    <span className="text-xs tracking-wide [writing-mode:vertical-rl]">Calendar</span>
                  </button>
                )}
              </div>
            ) : mode === 'tasks' ? (
              <TasksPanel calendar={calendar} />
            ) : (
              <ReflectionPanel calendar={calendar} />
            )}
          </main>
          {mode === 'plan' ? (
            <div className="mx-auto mb-3 w-full max-w-3xl shrink-0 px-3" data-testid="plan-chat">
              <AgentBar calendar={calendar} />
            </div>
          ) : null}
        </div>
      </div>
      {helpOpen ? (
        <div
          className="fixed inset-0 z-[95] grid place-items-center bg-black/50"
          onClick={() => setHelpOpen(false)}
          onKeyDown={(event) => event.key === 'Escape' && setHelpOpen(false)}
          data-testid="shortcuts"
        >
          <div className="max-h-[85vh] w-[min(92vw,40rem)] overflow-auto rounded-2xl bg-raised p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-baseline justify-between">
              <h2 className="text-lg font-medium">Keyboard shortcuts</h2>
              <button type="button" className="text-sm text-muted hover:text-ink" onClick={() => setHelpOpen(false)} autoFocus>
                Close
              </button>
            </div>
            {SHORTCUTS.map((section) => (
              <div key={section.group} className="mb-4 last:mb-0">
                <h3 className="mb-1.5 text-xs font-medium tracking-wide text-muted uppercase">{section.group}</h3>
                <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1 text-sm">
                  {section.keys.map(([keys, what]) => (
                    <div key={keys} className="contents">
                      <dt className="font-mono text-xs leading-5 text-accent">{keys}</dt>
                      <dd className="text-ink">{what}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {calendar.toast ? (
        <div
          className={`fixed ${mode === 'plan' ? 'bottom-32' : 'bottom-6'} left-1/2 z-[70] flex -translate-x-1/2 items-center rounded-lg bg-[#e3e3e3] px-4 py-3 text-sm text-[#1f1f1f] shadow-2xl`}
          data-testid="toast"
        >
          {calendar.toast.text}
          {calendar.toast.undo ? (
            <button
              type="button"
              className="ml-4 font-medium text-[#0b57d0] hover:underline"
              onClick={() => {
                calendar.toast?.undo?.()
              }}
              data-testid="toast-undo"
            >
              Undo
            </button>
          ) : null}
          {calendar.toast.action ? (
            <button
              type="button"
              className="ml-4 font-medium text-[#0b57d0] hover:underline"
              onClick={() => calendar.toast?.action?.run()}
              data-testid="toast-action"
            >
              {calendar.toast.action.label}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
