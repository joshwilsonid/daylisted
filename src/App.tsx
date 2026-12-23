import { useEffect, useState } from 'react'
import { useCalendar } from './state/useCalendar'
import { AgentBar } from './ui/AgentBar'
import { BlockEditor } from './ui/BlockEditor'
import { DayTimeline } from './ui/DayTimeline'
import { HeaderBar, type AppMode } from './ui/HeaderBar'
import { PlanPanel } from './ui/PlanPanel'
import { ReflectionPanel } from './ui/ReflectionPanel'
import { Sidebar } from './ui/Sidebar'
import { WeekView } from './ui/WeekView'
import { TasksPanel } from './ui/TasksPanel'
import { useClipboard } from './ui/useClipboard'
import { SHORTCUTS, useShortcuts } from './ui/useShortcuts'


const SEEN_HELP_KEY = 'daylisted.seenHelp'
const PLAN_TAB_KEY = 'daylisted.planTab'
const WEEK_KEY = 'daylisted.view'
export default function App() {
  const calendar = useCalendar()
  const [mode, setMode] = useState<AppMode>('plan')
  useClipboard(calendar, mode)
  // Shown once on a first visit; after that from ? or the ? button.
  const [helpOpen, setHelpOpen] = useState(() => localStorage.getItem(SEEN_HELP_KEY) === null)
  useEffect(() => {
    if (helpOpen) localStorage.setItem(SEEN_HELP_KEY, '1')
  }, [helpOpen])
  // Day or week calendar in Do; remembered between visits.
  const [week, setWeekState] = useState(() => localStorage.getItem(WEEK_KEY) === 'week')
  function setWeek(next: boolean) {
    setWeekState(next)
    localStorage.setItem(WEEK_KEY, next ? 'week' : 'day')
  }
  useShortcuts(calendar, mode, setMode, () => setHelpOpen((open) => !open), week, () => setWeek(!week))
  // Open on a wide screen; on a phone-sized one it's a drawer, closed until the menu button opens it.
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  // In the Plan, the calendar beside it can be folded away for the full width; remembered between visits.
  const [planCalendarOpen, setPlanCalendarOpen] = useState(() => localStorage.getItem('daylisted.planCalendar') !== 'closed')
  function togglePlanCalendar(open: boolean) {
    setPlanCalendarOpen(open)
    localStorage.setItem('daylisted.planCalendar', open ? 'open' : 'closed')
  }

  // Plan holds goals and, on its own tab, repeating tasks (a task on the calendar opens that tab).
  const [planTab, setPlanTab] = useState<'goals' | 'repeating'>(() =>
    localStorage.getItem(PLAN_TAB_KEY) === 'repeating' ? 'repeating' : 'goals',
  )
  function choosePlanTab(tab: 'goals' | 'repeating') {
    setPlanTab(tab)
    localStorage.setItem(PLAN_TAB_KEY, tab)
  }
  function changeMode(next: AppMode) {
    if (next === 'tasks') {
      choosePlanTab('repeating')
      setMode('plan')
      return
    }
    setMode(next)
  }
  const dueRepeating = calendar.tasks.filter((task) => task.nextDue <= calendar.today).length

  return (
    <div className="flex h-screen flex-col bg-paper text-ink">
      <HeaderBar calendar={calendar} mode={mode} onModeChange={changeMode} onToggleSidebar={() => setSidebarOpen((open) => !open)} onHelp={() => setHelpOpen((open) => !open)} week={week} onWeekChange={setWeek} />
      <div className="flex min-h-0 flex-1">
        {/* Plan already shows everything in its tiers, so it gets the whole width; the chat moves below. */}
        {sidebarOpen && mode !== 'plan' ? (
          <>
            {/* Behind the drawer on a narrow screen: a tap outside closes it. */}
            <button
              type="button"
              className="fixed inset-0 z-[84] bg-black/40 md:hidden"
              aria-label="Close the sidebar"
              onClick={() => setSidebarOpen(false)}
            />
            <Sidebar
              calendar={calendar}
              onPickDate={(iso) => {
                calendar.setDate(iso)
                changeMode('day')
              }}
              footer={<AgentBar calendar={calendar} />}
            />
          </>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <main className={`relative mr-3 mb-3 flex ${mode === 'plan' ? 'ml-3' : ''} min-h-0 flex-1 flex-col overflow-hidden rounded-[28px] bg-surface`}>
            {mode === 'day' && week ? (
              <WeekView
                calendar={calendar}
                onOpenDay={(iso) => {
                  calendar.setDate(iso)
                  setWeek(false)
                }}
              />
            ) : mode === 'day' ? (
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
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <div className="flex gap-1 border-b border-line bg-surface px-6 pt-3 pb-2" role="tablist" aria-label="Plan">
                    {(
                      [
                        ['goals', 'Goals', 0],
                        ['repeating', 'Repeating', dueRepeating],
                      ] as const
                    ).map(([id, label, count]) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={planTab === id}
                        className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm ${
                          planTab === id ? 'bg-accent font-medium text-accent-ink' : 'text-muted hover:bg-raised hover:text-ink'
                        }`}
                        onClick={() => choosePlanTab(id)}
                        data-testid={`plan-tab-${id}`}
                      >
                        {label}
                        {count > 0 ? <span className="text-xs tabular-nums opacity-80" title="Due today or overdue">{count}</span> : null}
                      </button>
                    ))}
                  </div>
                  {planTab === 'goals' ? (
                    <PlanPanel calendar={calendar} />
                  ) : (
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      <TasksPanel calendar={calendar} />
                    </div>
                  )}
                </div>
                {planCalendarOpen ? (
                  <div
                    className="relative hidden min-h-0 w-[min(42%,34rem)] shrink-0 flex-col border-l border-line md:flex"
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
              <h2 className="text-lg font-medium">Tips and shortcuts</h2>
              <button type="button" className="text-sm text-muted hover:text-ink" onClick={() => setHelpOpen(false)} autoFocus>
                Close
              </button>
            </div>
            <ul className="mb-5 list-disc space-y-1 pl-5 text-sm text-ink" data-testid="tips">
              <li>
                <b>Plan</b> your goals, break them into milestones and steps, then press <b>Plan my day</b> (or P) in Do to fill your free time
                by priority.
              </li>
              <li>Drag on empty calendar time before now to log what you did, after now to plan. Drag an activity to move it, its edge to resize.</li>
              <li>
                Running late? Activities stretch 5 minutes at a time until you tick them. Missed ones move to later today on their own, and{' '}
                <b>Not now</b> (L) puts the current one off.
              </li>
              <li>Tell the assistant anything: “schedule my Launch steps this afternoon”, “I had a call from 2 to 2:30”.</li>
              <li>Right-click a Plan row for more. ⌘Z undoes anything. ⚙ has backups and reminders.</li>
            </ul>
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
          className={`fixed ${mode === 'plan' ? 'bottom-32' : 'bottom-6'} left-1/2 z-[70] flex -translate-x-1/2 items-center rounded-lg bg-ink px-4 py-3 text-sm text-on-light shadow-2xl`}
          data-testid="toast"
        >
          {calendar.toast.text}
          {calendar.toast.undo ? (
            <button
              type="button"
              className="ml-4 font-medium text-on-light underline decoration-on-light/40 underline-offset-2 hover:decoration-on-light"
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
              className="ml-4 font-medium text-on-light underline decoration-on-light/40 underline-offset-2 hover:decoration-on-light"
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
