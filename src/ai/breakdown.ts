import { MAX_PLAN_LEVEL } from '../domain/types'
import type { BreakdownRequest, BreakdownStep } from './types'

const MAX_STEPS = 8

/** The prompt for the Plan tab's "Use AI": break one activity into smaller ones. */
export function buildBreakdownPrompt(request: BreakdownRequest): string {
  const levelsBelow = MAX_PLAN_LEVEL - request.level
  return [
    `Break this activity into the steps someone would actually do, in order: "${request.title}".`,
    request.parents.length ? `It is part of: ${request.parents.map((title) => `"${title}"`).join(' > ')}.` : '',
    request.existing.length ? `It already has these steps, so do not repeat them: ${request.existing.map((title) => `"${title}"`).join(', ')}.` : '',
    `Give 2 to ${MAX_STEPS} steps.`,
    levelsBelow >= 2
      ? 'A step that is itself several distinct actions can have 2 to 5 smaller steps of its own; most steps need none. Never go deeper than that.'
      : 'Steps must not have smaller steps of their own: give each one an empty steps list.',
    'Each title is a short action starting with a verb, such as "Draft the intro" or "Check the bins". No numbering, no emojis.',
    'minutes is a realistic length in multiples of 5, at least 5. Most small steps take 5 to 15 minutes. For a step with smaller steps, give the total of its smaller steps.',
    'Respond with JSON only: {"steps": [{"title": string, "minutes": number, "steps": [{"title": string, "minutes": number}]}]}',
  ]
    .filter(Boolean)
    .join('\n')
}

/** Read the model's steps, dropping anything malformed and keeping to the levels allowed. */
export function parseBreakdownReply(text: string, level: number): BreakdownStep[] {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('The AI reply was not understood.')
  const parsed: unknown = JSON.parse(text.slice(start, end + 1))
  const steps = readSteps(isRecord(parsed) ? parsed.steps : undefined, MAX_PLAN_LEVEL - level)
  if (steps.length === 0) throw new Error('The AI gave no steps.')
  return steps
}

function readSteps(value: unknown, levelsLeft: number): BreakdownStep[] {
  if (!Array.isArray(value) || levelsLeft < 1) return []
  return value
    .filter(isRecord)
    .map((item) => ({
      title: typeof item.title === 'string' ? item.title.trim().slice(0, 120) : '',
      minutes: toMinutes(item.minutes),
      steps: readSteps(item.steps, levelsLeft - 1),
    }))
    .filter((item) => item.title)
    .slice(0, MAX_STEPS)
}

function toMinutes(value: unknown): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : 15
  return Math.min(8 * 60, Math.max(5, Math.round(number / 5) * 5))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
