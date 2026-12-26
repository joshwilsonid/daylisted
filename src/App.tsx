import { Notices } from './ui/Notices'
import { FixedReminder } from './ui/FixedReminder'
import { TimeUpPrompt } from './ui/TimeUpPrompt'
import { useEffect, useState } from 'react'
import { useImprovements } from './state/useImprovements'
import { useCalendar } from './state/useCalendar'
import type { TimeBlock } from './domain/types'
import { AgentBar } from './ui/AgentBar'
import { DayTimeline } from './ui/DayTimeline'
import { DetailsCard } from './ui/DetailsCard'
import { PlanDetails } from './ui/PlanDetails'
import { HeaderBar, type AppMode } from './ui/HeaderBar'
import { PlanPanel } from './ui/PlanPanel'
import { InsightsPanel } from './ui/InsightsPanel'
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
  // Opens on Do: today's calendar is where the day happens.
  const [mode, setMode] = useState<AppMode>('day')
  useClipboard(calendar, mode)
  const improvements = useImprovements(calendar, mode === 'insights')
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
  useShortcuts(calendar, mode, changeMode, () => setHelpOpen((open) => !open), week, () => setWeek(!week))
  // Open on a wide screen; on a phone-sized one it's a drawer, closed until the menu button opens it.
  // Only Do has the sidebar; Plan and Reflect use the full width, with the assistant below.
  const noSidebar = mode !== 'day'
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches)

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
    // Do is about today, whatever day was being looked at before.
    if (next === 'day') calendar.goToday()
    setMode(next)
  }
  /** Open one time an activity was done: its card, on its day in Do. */
  function openTime(block: TimeBlock) {
    setWeek(false)
    calendar.setDate(block.date)
    calendar.setDetailsId(null)
    calendar.setSelectedId(block.id)
    setMode('day')
  }
  /** Repeating is set in Plan: open it there. */
  function repeatInPlan(id: string) {
    calendar.setPlanPicked(new Set([id]))
    choosePlanTab(calendar.plan.some((item) => item.id === id && item.repeat) ? 'repeating' : 'goals')
    setMode('plan')
  }
  const dueRepeating = calendar.tasks.filter((task) => task.nextDue <= calendar.today).length

  return (
    <div className="flex h-screen flex-col bg-paper text-ink">
      <HeaderBar calendar={calendar} mode={mode} onModeChange={changeMode} onToggleSidebar={() => setSidebarOpen((open) => !open)} onHelp={() => setHelpOpen((open) => !open)} week={week} onWeekChange={setWeek} />
      <div className="flex min-h-0 flex-1">
        {/* Plan already shows everything in its tiers, so it gets the whole width; the chat moves below. */}
        {sidebarOpen && !noSidebar ? (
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
              onPickDate={calendar.setDate}
              footer={<AgentBar calendar={calendar} />}
            />
          </>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <main className={`relative mr-3 mb-3 flex ${noSidebar ? 'ml-3' : ''} min-h-0 flex-1 flex-col overflow-hidden rounded-[28px] bg-surface`}>
            {mode === 'day' && week ? (
              <>
                <WeekView
                  calendar={calendar}
                  onOpenDay={(iso) => {
                    calendar.setDate(iso)
                    setWeek(false)
                  }}
                />
                <DetailsCard calendar={calendar} onRepeatInPlan={repeatInPlan} onOpenTime={openTime} />
              </>
            ) : mode === 'day' ? (
              <>
                <DayTimeline calendar={calendar} onOpenTasks={() => changeMode('tasks')} />
                <DetailsCard calendar={calendar} onRepeatInPlan={repeatInPlan} onOpenTime={openTime} />
              </>
            ) : mode === 'plan' ? (
              // The Plan, with the details of the picked activity beside it.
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
                {/* Beside the Plan: the details of the activity you clicked. */}
                <aside
                  className="hidden min-h-0 w-[min(38%,26rem)] shrink-0 flex-col border-l border-line md:flex"
                  aria-label="Details"
                  data-testid="plan-details-panel"
                >
                  <PlanDetails
                    calendar={calendar}
                    itemId={calendar.plan.filter((item) => calendar.planPicked.has(item.id)).at(-1)?.id ?? null}
                    onPick={(id) => calendar.setPlanPicked(new Set([id]))}
                    onOpenTime={openTime}
                  />
                </aside>
              </div>
            ) : mode === 'tasks' ? (
              <TasksPanel calendar={calendar} />
            ) : mode === 'insights' ? (
              <InsightsPanel improvements={improvements} />
            ) : (
              <ReflectionPanel calendar={calendar} />
            )}
          </main>
          {noSidebar ? (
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
              <li>Drag on empty calendar time before now to log what you did, after now to plan. Drag an activity to move it, its top edge to change when it starts, or its bottom edge to change when it ends. Edges stop at the next activity.</li>
              <li>
                Running late? Whatever you’re on stretches to the current time until you press Done, which ends it there. Missed ones move to later today on their own, and{' '}
                <b>Not now</b> (L) puts the current one off.
              </li>
              <li>
                <b>Do</b> is about today. Set up anything that repeats in <b>Plan</b>: give a step a repeat, or use the <b>Repeating</b> tab.
              </li>
              <li>
                <b>Fixed</b> activities (appointments, meetings) never move and remind you 10 minutes before. Everything else is{' '}
                <b>provisional</b> and moves around them. Set it in an activity’s details.
              </li>
              <li>
                Goals and milestones can be <b>done in order</b>: each step waits for the one before, and moves back when that one does.
              </li>
              <li>
                <b>Done for you:</b> a new day gets planned (unfinished things first), activities are filed with their namesake in the
                Plan, habits start repeating and goals get colours. Each says so with an <b>Undo</b>, and stays undone. Turn it off in ⚙.
              </li>
              <li>
                <b>Undo a whole group:</b> drag down the hours (or ⌘-click) to select activities, then <b>Unschedule</b> or Backspace.
              </li>
              <li>
                <b>Insights</b> sums up how to improve each activity, from your answers to “How can the experience be improved?” in its notes.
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
      <FixedReminder calendar={calendar} />
      <Notices notices={calendar.notices} onDismiss={calendar.dismissNotice} raised={noSidebar} />
      <TimeUpPrompt calendar={calendar} raised={noSidebar} />
      {calendar.toast ? (
        <div
          className={`fixed ${noSidebar ? 'bottom-32' : 'bottom-6'} left-1/2 z-[70] flex -translate-x-1/2 items-center rounded-lg bg-ink px-4 py-3 text-sm text-on-light shadow-2xl`}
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
