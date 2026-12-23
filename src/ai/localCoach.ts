import { findNextFreeSlot } from '../domain/blocks'
import type { TimeBlock } from '../domain/types'
import type { CoachContext, CoachResult } from './types'
import type { DaySummary } from '../domain/types'

interface StarterRule {
  match: RegExp
  starter: (task: string) => string
  breakdown: (task: string) => string[]
}

function shortTask(task: string): string {
  return task.trim().replace(/\s+/g, ' ')
}

const RULES: StarterRule[] = [
  {
    match: /e-?mail|inbox|reply|message/i,
    starter: () => 'Open the thread and write the first sentence of the reply',
    breakdown: (task) => [
      'Open the thread and read only the last message.',
      'Write one imperfect first sentence.',
      `Stop or continue after 10 minutes on: ${shortTask(task)}`,
    ],
  },
  {
    match: /write|draft|essay|doc|spec|outlin|blog/i,
    starter: (task) => `Open a blank page and write three messy bullets for: ${shortTask(task)}`,
    breakdown: (task) => [
      'Open the document and put the title at the top.',
      'Write three bullets with no editing.',
      `Keep going only if the next 10 minutes still feel small: ${shortTask(task)}`,
    ],
  },
  {
    match: /code|implement|bug|pull request|\bpr\b|feature|refactor/i,
    starter: (task) => `Open the project and make the smallest visible change toward: ${shortTask(task)}`,
    breakdown: (task) => [
      'Open the repo and find the file you would touch first.',
      'Make one tiny change that compiles or renders.',
      `Leave a note for the next 10-minute slice of: ${shortTask(task)}`,
    ],
  },
  {
    match: /clean|tidy|room|desk|laundry|dishes/i,
    starter: () => 'Set a 10-minute timer and clear only the surface in front of you',
    breakdown: () => [
      'Pick one surface, not the whole room.',
      'Put away only what is on that surface.',
      'Stop when the timer ends, even if the rest is messy.',
    ],
  },
  {
    match: /gym|workout|run|exercise|walk|stretch/i,
    starter: () => 'Put on shoes and do a 10-minute warm-up — stopping is allowed after',
    breakdown: (task) => [
      'Put on the clothes or shoes the activity needs.',
      'Do a 10-minute warm-up with permission to stop.',
      `Decide after that whether to continue: ${shortTask(task)}`,
    ],
  },
  {
    match: /call|phone|zoom|meeting/i,
    starter: () => 'Open the contact and write the one sentence you need to say',
    breakdown: () => [
      'Find the number or meeting link.',
      'Write the one sentence the conversation is for.',
      'Place the call or join, even if the sentence is rough.',
    ],
  },
  {
    match: /study|read|learn|course|chapter/i,
    starter: (task) => `Open the material and read for 10 minutes: ${shortTask(task)}`,
    breakdown: (task) => [
      'Open the book, notes, or lesson.',
      'Read or skim for 10 minutes without switching tabs.',
      `Write one sentence about what you just covered: ${shortTask(task)}`,
    ],
  },
  {
    match: /design|figma|ui|sketch|mock/i,
    starter: (task) => `Sketch one rough frame for: ${shortTask(task)}`,
    breakdown: (task) => [
      'Open a blank frame or sheet of paper.',
      'Draw one rough layout with labels, not polish.',
      `Circle the one part to refine next: ${shortTask(task)}`,
    ],
  },
]

export function coachUnstickLocal(task: string, context: CoachContext, blocks: TimeBlock[] = []): CoachResult {
  const cleaned = shortTask(task)
  if (!cleaned) {
    throw new Error('Name the task you are avoiding.')
  }

  const rule = RULES.find((item) => item.match.test(cleaned))
  const starterTitle = rule ? rule.starter(cleaned) : `Do the smallest first step of “${cleaned}” for 10 minutes`
  const breakdown = rule
    ? rule.breakdown(cleaned)
    : [
        `Name the first physical action inside “${cleaned}”.`,
        'Do only that action for 10 minutes.',
        'Stop or schedule the next 10-minute slice.',
      ]

  const startMinutes = findNextFreeSlot(blocks, context.date, 'planned', context.nowMinutes, 10, context.snapMinutes)

  return {
    task: cleaned,
    starterTitle,
    starterMinutes: 10,
    rationale: 'Starting beats planning. A 10-minute activity is small enough to begin and specific enough to finish.',
    breakdown,
    startMinutes,
  }
}

export function reflectionQuestionsLocal(summary: DaySummary): string[] {
  if (summary.plannedCount === 0 && summary.actualMinutes === 0) {
    return [
      'What is one 10-minute activity worth protecting tomorrow?',
      'What usually gets in the way before you start?',
      'When did you have the most usable energy today?',
    ]
  }

  if (summary.completionRate >= 0.75) {
    return [
      'What made the plan hold today?',
      'Where did actual time still drift from the plan?',
      'What is one 10-minute starter worth protecting tomorrow?',
    ]
  }

  if (summary.gapMinutes >= 30 || summary.openCount > 0) {
    return [
      'Where did the day drift furthest from the plan?',
      'What kept a planned activity from starting?',
      'What is the smallest restart you can schedule tomorrow?',
    ]
  }

  return [
    'Where did planned and actual time diverge most?',
    'What helped you start, or what kept you stuck?',
    'What is one 10-minute activity to protect tomorrow?',
  ]
}
