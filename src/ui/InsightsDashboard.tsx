import { useMemo, useState } from 'react'
import { planVsReality, rangeInsights, type ActivityInsight, type DayInsight, type PlanReality } from '../domain/insights'
import { formatMinutes, formatRate } from '../domain/stats'
import { formatShortDate, parseISODate } from '../domain/time'
import type { PlanItem, TimeBlock } from '../domain/types'

/* Validated with the dataviz palette checker on the card surface (#131314): a slightly deeper red and green
   than the calendar's bright fills, because the brightest green is too light for chart marks. No check fails;
   the pair is close for deuteranopia (ΔE 7.0), so it is told apart by the striped not-done fill, the legend,
   the 2px gap and the table view, never colour alone. */
const DONE_COLOR = '#e0483a'
const OPEN_COLOR = '#4fb848'
/** Not-done fill is striped, so it never depends on telling red from green. */
const OPEN_FILL = `repeating-linear-gradient(135deg, ${OPEN_COLOR} 0 4px, #2f7a2b 4px 7px)`

const RANGES = [
  { days: 1, label: 'Day' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
] as const

interface InsightsDashboardProps {
  blocks: TimeBlock[]
  plan: PlanItem[]
  /** Last day of the range: the day being viewed. */
  end: string
  today: string
  nowMinutes: number
}

export function InsightsDashboard({ blocks, plan, end, today, nowMinutes }: InsightsDashboardProps) {
  const [days, setDays] = useState<number>(7)
  const insights = useMemo(() => rangeInsights(blocks, end, days, today), [blocks, end, days, today])
  const reality = useMemo(() => planVsReality(blocks, plan, insights.start, end, today, nowMinutes), [blocks, plan, insights.start, end, today, nowMinutes])
  const rangeLabel = days === 1 ? formatShortDate(end) : `${formatShortDate(insights.start)} – ${formatShortDate(end)}`

  return (
    <div data-testid="insights">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted" data-testid="insights-range">
          {rangeLabel}
        </div>
        <div className="flex rounded-full border border-line p-0.5" role="tablist" aria-label="Time range">
          {RANGES.map((range) => (
            <button
              key={range.days}
              type="button"
              role="tab"
              aria-selected={days === range.days}
              className={`rounded-full px-3.5 py-1 text-sm ${
                days === range.days ? 'bg-accent font-medium text-accent-ink' : 'text-ink hover:bg-raised'
              }`}
              onClick={() => setDays(range.days)}
              data-testid={`insights-range-${range.days}`}
            >
              {range.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatTile
          label="Completion"
          value={insights.completionRate === null ? '—' : formatRate(insights.completionRate)}
          note={insights.activeCount === 0 ? 'Nothing planned' : `${insights.doneCount} of ${insights.activeCount} planned`}
          testId="kpi-completion"
        />
        <StatTile label="Time done" value={formatMinutes(insights.doneMinutes)} note={days === 1 ? 'Today’s total' : `${formatMinutes(Math.round(insights.doneMinutes / days))} a day`} testId="kpi-time" />
        <StatTile label="Still planned" value={formatMinutes(insights.openMinutes)} note="Not done yet" testId="kpi-open" />
        <StatTile label="Cancelled" value={String(insights.cancelledCount)} note={insights.cancelledCount === 1 ? 'activity' : 'activities'} testId="kpi-cancelled" />
        <StatTile label="Streak" value={`${insights.streak} ${insights.streak === 1 ? 'day' : 'days'}`} note="in a row with something done" testId="kpi-streak" />
      </div>

      {days > 1 ? <DailyChart days={insights.days} /> : null}

      <PlanAgainstReality reality={reality} />

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Card title="Where your time went" subtitle="Time done, by activity">
          {insights.topActivities.length > 0 ? (
            <RankedBars items={insights.topActivities} testId="top-activities" />
          ) : (
            <p className="py-6 text-center text-sm text-muted">Nothing done yet in this range.</p>
          )}
        </Card>
        <Card title="When you get things done" subtitle="Time done, by start time">
          {insights.doneMinutes > 0 ? (
            <RankedBars items={insights.partsOfDay} testId="parts-of-day" />
          ) : (
            <p className="py-6 text-center text-sm text-muted">Nothing done yet in this range.</p>
          )}
        </Card>
      </div>
    </div>
  )
}

function StatTile({ label, value, note, testId }: { label: string; value: string; note: string; testId: string }) {
  return (
    <div className="rounded-2xl border border-line bg-paper p-4" data-testid={testId}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      <div className="mt-0.5 text-xs text-muted">{note}</div>
    </div>
  )
}

function Card({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-paper p-4">
      <h3 className="text-sm font-medium">{title}</h3>
      <p className="text-xs text-muted">{subtitle}</p>
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** Ranked horizontal bars in one hue, value at the tip. */
/** Each goal's planned time with the part done, and how the plan held up. */
function PlanAgainstReality({ reality }: { reality: PlanReality }) {
  const max = Math.max(1, ...reality.goals.map((goal) => goal.plannedMinutes))
  return (
    <div className="mt-3 grid gap-3 md:grid-cols-[3fr_2fr]" data-testid="plan-vs-reality">
      <Card title="Plan against reality" subtitle="Planned time for each goal, with the part done">
        {reality.goals.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Nothing planned in this range.</p>
        ) : (
          <>
            <ul className="space-y-2" data-testid="goal-progress">
              {reality.goals.map((goal) => {
                const share = goal.plannedMinutes ? goal.doneMinutes / goal.plannedMinutes : 0
                return (
                  <li key={goal.id ?? 'one-offs'} className="grid grid-cols-[minmax(0,8rem)_1fr] items-center gap-3 text-sm">
                    <span className="truncate text-ink" title={goal.title}>
                      {goal.title}
                    </span>
                    <span
                      className="flex items-center gap-2"
                      title={`${goal.title}: ${formatMinutes(goal.doneMinutes)} done of ${formatMinutes(goal.plannedMinutes)} planned`}
                    >
                      <span className="flex h-3.5 gap-[2px]" style={{ width: `${(goal.plannedMinutes / max) * 70}%`, minWidth: 4 }}>
                        {goal.doneMinutes > 0 ? <span className="h-full rounded-l-[4px]" style={{ flex: goal.doneMinutes, background: DONE_COLOR }} /> : null}
                        {goal.plannedMinutes > goal.doneMinutes ? (
                          <span className="h-full rounded-r-[4px]" style={{ flex: goal.plannedMinutes - goal.doneMinutes, background: OPEN_FILL }} />
                        ) : null}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-muted">
                        {formatMinutes(goal.doneMinutes)} / {formatMinutes(goal.plannedMinutes)} · {formatRate(share)}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
            <div className="mt-3 flex gap-4 text-xs text-muted">
              <LegendKey color={DONE_COLOR} label="Done" />
              <LegendKey color={OPEN_COLOR} label="Planned, not done" />
            </div>
          </>
        )}
      </Card>
      <Card title="How the plan held up" subtitle="In this range">
        <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm" data-testid="plan-held-up">
          {reality.bands.map((band) => (
            <div key={band.label} className="contents">
              <dt className="text-muted">{band.label} done</dt>
              <dd className="text-right tabular-nums">{band.planned ? `${formatRate(band.done / band.planned)} of ${formatMinutes(band.planned)}` : '—'}</dd>
            </div>
          ))}
          <dt className="text-muted">Ran over</dt>
          <dd className="text-right tabular-nums">
            {reality.overrunCount ? `${reality.overrunCount}× · +${formatMinutes(reality.overrunMinutes)}` : 'Never'}
          </dd>
          <dt className="text-muted">Moved for you</dt>
          <dd className="text-right tabular-nums">{reality.movedCount ? `${reality.movedCount}×` : 'Never'}</dd>
          <dt className="text-muted">Missed, still waiting</dt>
          <dd className="text-right tabular-nums">{reality.missedCount || 'None'}</dd>
        </dl>
      </Card>
    </div>
  )
}

function RankedBars({ items, testId }: { items: ActivityInsight[]; testId: string }) {
  const max = Math.max(1, ...items.map((item) => item.minutes))
  return (
    <ul className="space-y-2" data-testid={testId}>
      {items.map((item) => (
        <li key={item.title} className="grid grid-cols-[minmax(0,7.5rem)_1fr] items-center gap-3 text-sm">
          <span className="truncate text-ink" title={item.title}>
            {item.title}
          </span>
          <span className="flex items-center gap-2" title={`${item.title}: ${formatMinutes(item.minutes)} across ${item.count} ${item.count === 1 ? 'activity' : 'activities'}`}>
            {item.minutes > 0 ? (
              <span
                className="h-3.5 rounded-r-[4px]"
                style={{ width: `${(item.minutes / max) * 80}%`, minWidth: 3, background: DONE_COLOR }}
              />
            ) : null}
            <span className="shrink-0 text-xs tabular-nums text-muted">{formatMinutes(item.minutes)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

const PLOT_HEIGHT = 160

/** Stacked columns per day: done (blue) under still planned (grey), with hover and a table view. */
function DailyChart({ days }: { days: DayInsight[] }) {
  const [hovered, setHovered] = useState<number | null>(null)
  const top = niceMax(Math.max(...days.map((day) => day.doneMinutes + day.openMinutes)))
  const ticks = [top, top / 2, 0]
  const dense = days.length > 10
  const active = hovered === null ? null : days[hovered]

  return (
    <section className="mt-3 rounded-2xl border border-line bg-paper p-4" data-testid="daily-chart">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium">Done each day</h3>
          <p className="text-xs text-muted">Hours done, with what was planned but not done stacked above</p>
        </div>
        <div className="flex items-center gap-4 text-xs text-muted">
          <LegendKey color={DONE_COLOR} label="Done" />
          <LegendKey color={OPEN_FILL} label="Planned, not done" />
        </div>
      </div>

      <div className="relative mt-4 flex gap-2">
        <div className="relative w-10 shrink-0 text-right text-[11px] tabular-nums text-muted" style={{ height: PLOT_HEIGHT }}>
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: PLOT_HEIGHT - (tick / top) * PLOT_HEIGHT }}>
              {formatMinutes(tick)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="relative" style={{ height: PLOT_HEIGHT }} onPointerLeave={() => setHovered(null)}>
            {ticks.map((tick) => (
              <div key={tick} className="absolute inset-x-0 h-px bg-line" style={{ top: PLOT_HEIGHT - (tick / top) * PLOT_HEIGHT }} />
            ))}
            <div className="absolute inset-0 flex">
              {days.map((day, index) => {
                const doneHeight = (day.doneMinutes / top) * PLOT_HEIGHT
                const openHeight = (day.openMinutes / top) * PLOT_HEIGHT
                const label = `${formatShortDate(day.date)}: ${formatMinutes(day.doneMinutes)} done, ${formatMinutes(day.openMinutes)} planned but not done`
                return (
                  <button
                    key={day.date}
                    type="button"
                    className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end rounded-sm outline-none ${hovered === index ? 'bg-white/5' : ''}`}
                    onPointerEnter={() => setHovered(index)}
                    onFocus={() => setHovered(index)}
                    onBlur={() => setHovered(null)}
                    aria-label={label}
                    data-testid={`day-column-${day.date}`}
                  >
                    {openHeight > 0 ? (
                      <span
                        className={`block w-full max-w-6 rounded-t-[4px] ${doneHeight > 0 ? 'mb-0.5' : ''}`}
                        style={{ height: Math.max(openHeight - (doneHeight > 0 ? 2 : 0), 2), background: OPEN_FILL }}
                      />
                    ) : null}
                    {doneHeight > 0 ? (
                      <span
                        className={`block w-full max-w-6 ${openHeight > 0 ? '' : 'rounded-t-[4px]'}`}
                        style={{ height: Math.max(doneHeight, 2), background: DONE_COLOR }}
                      />
                    ) : null}
                  </button>
                )
              })}
            </div>
            {active && hovered !== null ? (
              <div
                className={`pointer-events-none absolute top-1 z-10 rounded-lg border border-line bg-raised px-3 py-2 text-xs shadow-xl ${tooltipShift(hovered, days.length)}`}
                style={{ left: `${((hovered + 0.5) / days.length) * 100}%` }}
                role="status"
                data-testid="chart-tooltip"
              >
                <div className="mb-1 whitespace-nowrap text-muted">{formatShortDate(active.date)}</div>
                <TooltipRow color={DONE_COLOR} value={formatMinutes(active.doneMinutes)} label="done" />
                <TooltipRow color={OPEN_COLOR} value={formatMinutes(active.openMinutes)} label="planned, not done" />
              </div>
            ) : null}
          </div>
          <div className="mt-1.5 flex text-[11px] text-muted">
            {days.map((day, index) => (
              <span key={day.date} className="min-w-0 flex-1 text-center">
                {!dense || index % 5 === 0 || index === days.length - 1 ? axisLabel(day.date, dense) : ''}
              </span>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-3 text-xs text-muted">
        <summary className="cursor-pointer select-none hover:text-ink">Show as table</summary>
        <table className="mt-2 w-full text-left tabular-nums" data-testid="daily-table">
          <thead>
            <tr className="border-b border-line">
              <th className="py-1 font-medium">Day</th>
              <th className="py-1 text-right font-medium">Done</th>
              <th className="py-1 text-right font-medium">Planned, not done</th>
              <th className="py-1 text-right font-medium">Activities done</th>
            </tr>
          </thead>
          <tbody className="text-ink">
            {days.map((day) => (
              <tr key={day.date} className="border-b border-line/60">
                <td className="py-1">{formatShortDate(day.date)}</td>
                <td className="py-1 text-right">{formatMinutes(day.doneMinutes)}</td>
                <td className="py-1 text-right">{formatMinutes(day.openMinutes)}</td>
                <td className="py-1 text-right">
                  {day.doneCount} of {day.activeCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}

function LegendKey({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: color }} />
      {label}
    </span>
  )
}

function TooltipRow({ color, value, label }: { color: string; value: string; label: string }) {
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className="h-0.5 w-3 rounded-full" style={{ background: color }} />
      <span className="font-semibold text-ink tabular-nums">{value}</span>
      <span className="text-muted">{label}</span>
    </div>
  )
}

/** Keep the tooltip inside the card: centred on its column, but pinned inward near either end. */
function tooltipShift(index: number, count: number): string {
  const position = (index + 0.5) / count
  if (position > 0.75) return '-translate-x-[calc(100%+12px)]'
  if (position < 0.25) return 'translate-x-3'
  return '-translate-x-1/2'
}

/** Round the axis top up to a clean number of hours (at least one). */
function niceMax(minutes: number): number {
  const hours = Math.max(1, Math.ceil(minutes / 60))
  const step = hours <= 4 ? 1 : hours <= 10 ? 2 : 4
  return Math.ceil(hours / step) * step * 60
}

function axisLabel(iso: string, dense: boolean): string {
  const date = parseISODate(iso)
  return dense ? String(date.getDate()) : date.toLocaleDateString(undefined, { weekday: 'short' })
}
