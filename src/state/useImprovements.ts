import { useEffect, useMemo, useRef, useState } from 'react'
import { IMPROVE_BATCH } from '../ai/improve'
import { activitiesToImprove, localImprovement, type ImproveActivity, type Improvement } from '../domain/improve'
import { loadImprovements, saveImprovements } from '../storage/improvements'
import type { CalendarController } from './useCalendar'

export interface ActivityImprovement extends Improvement {
  activity: ImproveActivity
  /** Being written by the model; until then this is the built-in summary. */
  writing: boolean
  byModel: boolean
}

export interface Improvements {
  entries: ActivityImprovement[]
  error: string | null
  retry: () => void
}

/**
 * A summary of how to improve each activity. With a hosted model they are written when Insights is
 * open, a few activities at a time, and only again once that activity's answers change.
 */
export function useImprovements(calendar: CalendarController, open: boolean): Improvements {
  const { provider } = calendar
  const { blocks, plan } = calendar.data
  const activities = useMemo(() => (open ? activitiesToImprove(blocks, plan ?? []) : []), [blocks, open, plan])
  const [saved, setSaved] = useState(loadImprovements)
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  /** Answers the model failed on: not asked again until Try again, or until they change. */
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const waiting = useMemo(
    () => (provider.improve ? activities.filter((entry) => saved[entry.key]?.from !== entry.signature && !failed.has(entry.signature)) : []),
    [activities, failed, provider, saved],
  )

  useEffect(() => {
    if (!provider.improve || running.current || waiting.length === 0) return
    const batch = waiting.slice(0, IMPROVE_BATCH)
    running.current = true
    // oxlint-disable-next-line react/set-state-in-effect
    setBusy(true)
    const giveUp = (missed: ImproveActivity[]) => setFailed((current) => new Set([...current, ...missed.map((entry) => entry.signature)]))
    provider
      .improve(batch)
      .then((found) => {
        setSaved((current) => {
          // Summaries of activities whose answers are gone go too.
          const keys = new Set(activities.map((entry) => entry.key))
          const next = Object.fromEntries(Object.entries(current).filter(([key]) => keys.has(key)))
          for (const entry of batch) {
            const made = found.get(entry.key)
            if (made) next[entry.key] = { ...made, from: entry.signature }
          }
          return next
        })
        giveUp(batch.filter((entry) => !found.has(entry.key)))
        setError(null)
      })
      .catch((reason: unknown) => {
        // One failure stops the rest: the next batch would most likely fail as well.
        giveUp(waiting)
        setError(reason instanceof Error ? reason.message : 'The AI couldn’t write the summaries.')
      })
      .finally(() => {
        running.current = false
        setBusy(false)
      })
  }, [activities, busy, provider, waiting])

  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else saveImprovements(saved)
  }, [saved])

  // Everything cleared (Start fresh): what was summed up from it goes too.
  const empty = blocks.length === 0
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (empty) setSaved((current) => (Object.keys(current).length ? {} : current))
  }, [empty])

  const entries = useMemo(
    () =>
      activities.map((activity) => {
        const made = saved[activity.key]
        const current = made?.from === activity.signature
        return {
          activity,
          ...(current ? { summary: made.summary, tips: made.tips } : localImprovement(activity)),
          byModel: current,
          writing: waiting.includes(activity),
        }
      }),
    [activities, saved, waiting],
  )

  return {
    entries,
    error,
    retry: () => {
      setError(null)
      setFailed(new Set())
    },
  }
}
