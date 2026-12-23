import { createBlock } from './blocks'
import type { TimeBlock } from './types'

interface SampleSpec {
  track: TimeBlock['track']
  title: string
  startMinutes: number
  durationMinutes: number
  status?: TimeBlock['status']
  notes?: string
  linkTitle?: string
}

const SAMPLE: SampleSpec[] = [
  {
    track: 'planned',
    title: 'Morning review',
    startMinutes: 8 * 60,
    durationMinutes: 30,
    status: 'done',
    notes: 'Scan calendar, pick the first real activity.',
  },
  {
    track: 'planned',
    title: 'Deep work: product spec',
    startMinutes: 8 * 60 + 30,
    durationMinutes: 90,
    status: 'done',
  },
  {
    track: 'planned',
    title: 'Inbox triage',
    startMinutes: 10 * 60 + 15,
    durationMinutes: 20,
    status: 'done',
  },
  {
    track: 'planned',
    title: 'Design review',
    startMinutes: 11 * 60,
    durationMinutes: 40,
    status: 'skipped',
    notes: 'Moved after lunch, then never restarted.',
  },
  {
    track: 'planned',
    title: 'Lunch',
    startMinutes: 12 * 60,
    durationMinutes: 45,
    status: 'done',
  },
  {
    track: 'planned',
    title: 'Implementation',
    startMinutes: 13 * 60,
    durationMinutes: 80,
    status: 'open',
  },
  {
    track: 'planned',
    title: 'Outline app features',
    startMinutes: 15 * 60,
    durationMinutes: 10,
    status: 'open',
    notes: 'The 10-minute starter that never began.',
  },
  {
    track: 'planned',
    title: 'Walk',
    startMinutes: 15 * 60 + 30,
    durationMinutes: 30,
    status: 'open',
  },
  {
    track: 'planned',
    title: 'Wrap-up notes',
    startMinutes: 16 * 60 + 30,
    durationMinutes: 30,
    status: 'open',
  },
  {
    track: 'actual',
    title: 'Morning review',
    startMinutes: 8 * 60 + 10,
    durationMinutes: 25,
    linkTitle: 'Morning review',
  },
  {
    track: 'actual',
    title: 'Deep work: product spec',
    startMinutes: 8 * 60 + 50,
    durationMinutes: 55,
    linkTitle: 'Deep work: product spec',
    notes: 'Started late, stopped before the spec was finished.',
  },
  {
    track: 'actual',
    title: 'Inbox triage',
    startMinutes: 10 * 60 + 20,
    durationMinutes: 25,
    linkTitle: 'Inbox triage',
  },
  {
    track: 'actual',
    title: 'Lunch',
    startMinutes: 12 * 60 + 5,
    durationMinutes: 50,
    linkTitle: 'Lunch',
  },
  {
    track: 'actual',
    title: 'Slack catch-up',
    startMinutes: 13 * 60 + 20,
    durationMinutes: 35,
    notes: 'Unplanned. Ate the start of implementation.',
  },
  {
    track: 'actual',
    title: 'Implementation',
    startMinutes: 14 * 60 + 10,
    durationMinutes: 40,
    linkTitle: 'Implementation',
  },
]

export function createSampleDay(date: string, now = new Date()): TimeBlock[] {
  const plannedByTitle = new Map<string, TimeBlock>()
  const blocks: TimeBlock[] = []

  for (const spec of SAMPLE.filter((item) => item.track === 'planned')) {
    const block = createBlock(
      {
        date,
        track: 'planned',
        title: spec.title,
        startMinutes: spec.startMinutes,
        durationMinutes: spec.durationMinutes,
        status: spec.status,
        notes: spec.notes,
        source: 'sample',
        exact: true,
      },
      now,
    )
    plannedByTitle.set(spec.title, block)
    blocks.push(block)
  }

  for (const spec of SAMPLE.filter((item) => item.track === 'actual')) {
    const linked = spec.linkTitle ? plannedByTitle.get(spec.linkTitle) : undefined
    const block = createBlock(
      {
        date,
        track: 'actual',
        title: spec.title,
        startMinutes: spec.startMinutes,
        durationMinutes: spec.durationMinutes,
        status: 'done',
        plannedBlockId: linked?.id,
        notes: spec.notes,
        source: 'sample',
        exact: true,
      },
      now,
    )
    blocks.push(block)
  }

  return blocks
}
