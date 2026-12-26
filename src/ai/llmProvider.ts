import { buildBreakdownPrompt, parseBreakdownReply } from './breakdown'
import { buildAssistantPrompt, parseAssistantReply, type AssistantRequest, type AssistantResult } from './assistant'
import { buildImprovePrompt, parseImproveReply } from './improve'
import { LocalAiProvider } from './localProvider'
import type {
  AiProvider,
  BreakdownRequest,
  BreakdownStep,
  CoachContext,
  CoachResult,
  LlmClient,
  ParseContext,
  ParseResult,
  ParsedBlockDraft,
} from './types'
import type { ImproveActivity, Improvement } from '../domain/improve'
import type { DaySummary, Track } from '../domain/types'
import { normalizeDuration, clampStart, formatClock, parseISODate, todayISO } from '../domain/time'

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const raw = fenced?.[1] ?? text
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error('No JSON object in LLM response')
  return JSON.parse(raw.slice(start, end + 1)) as unknown
}

/** A real calendar date written as YYYY-MM-DD, or null. */
function asISODate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  return todayISO(parseISODate(value)) === value ? value : null
}

function describeDay(iso: string): string {
  const weekday = parseISODate(iso).toLocaleDateString('en-US', { weekday: 'long' })
  return `${weekday} ${iso}`
}

function asTrack(value: unknown): Track | null {
  return value === 'planned' || value === 'actual' ? value : null
}

export class LlmAiProvider implements AiProvider {
  readonly id = 'llm'
  readonly label: string
  private readonly fallback: LocalAiProvider
  private readonly llm: LlmClient

  constructor(llm: LlmClient, fallback = new LocalAiProvider(), label = 'Hosted model with local fallback') {
    this.llm = llm
    this.fallback = fallback
    this.label = label
  }

  setBlocks(blocks: Parameters<LocalAiProvider['setBlocks']>[0]): void {
    this.fallback.setBlocks(blocks)
  }

  /** No local fallback: a failed request makes no changes rather than guessing. */
  async assist(request: AssistantRequest): Promise<AssistantResult> {
    const { prompt, refs } = buildAssistantPrompt(request)
    const text = await this.llm.complete(prompt, 'assistant')
    return parseAssistantReply(text, refs, request.viewing)
  }

  async breakDown(request: BreakdownRequest): Promise<BreakdownStep[]> {
    const text = await this.llm.complete(buildBreakdownPrompt(request), 'breakdown')
    return parseBreakdownReply(text, request.level)
  }

  async improve(activities: ImproveActivity[]): Promise<Map<string, Improvement>> {
    return parseImproveReply(await this.llm.complete(buildImprovePrompt(activities), 'improve'), activities)
  }

  async parseInput(text: string, context: ParseContext): Promise<ParseResult> {
    try {
      const response = await this.llm.complete(
        [
          'Parse the user text into one calendar block. Reply with JSON only.',
          'Schema: {"track":"planned"|"actual","date":"YYYY-MM-DD","title":string,"startMinutes":number,"durationMinutes":number}',
          'track is "actual" for something the user already did and "planned" for something they intend to do.',
          'date is the day the user names, such as "tomorrow", "Friday" or "the 23rd", worked out from today. If they name no day, use the day they are viewing.',
          'startMinutes counts minutes from midnight on that date.',
          `Today: ${describeDay(context.today)}. Viewing: ${describeDay(context.date)}. Time now: ${formatClock(context.nowMinutes)} (${context.nowMinutes} minutes from midnight). Snap: ${context.snapMinutes} minutes.`,
          `Text: ${text}`,
        ].join('\n'),
      )
      const parsed = extractJson(response) as Record<string, unknown>
      const track = asTrack(parsed.track)
      const title = typeof parsed.title === 'string' ? parsed.title.trim() : ''
      if (!track || !title) throw new Error('Incomplete parse')
      const durationMinutes = normalizeDuration(Number(parsed.durationMinutes) || 10)
      const startMinutes = clampStart(Number(parsed.startMinutes) || context.nowMinutes, durationMinutes)
      const draft: ParsedBlockDraft = {
        track,
        date: asISODate(parsed.date) ?? context.date,
        title,
        startMinutes,
        durationMinutes,
        confidence: 0.8,
        explanation: `Parsed “${title}” with the LLM provider.`,
      }
      return { ok: true, draft }
    } catch {
      return this.fallback.parseInput(text, context)
    }
  }

  async coachUnstick(task: string, context: CoachContext): Promise<CoachResult> {
    try {
      const response = await this.llm.complete(
        [
          'Break a stuck task into a 10-minute starter. Reply with JSON only.',
          'Schema: {"starterTitle":string,"rationale":string,"breakdown":string[]}',
          `Task: ${task}`,
        ].join('\n'),
      )
      const parsed = extractJson(response) as Record<string, unknown>
      const fallback = await this.fallback.coachUnstick(task, context)
      const starterTitle = typeof parsed.starterTitle === 'string' ? parsed.starterTitle.trim() : ''
      if (!starterTitle) return fallback
      const breakdown = Array.isArray(parsed.breakdown)
        ? parsed.breakdown.filter((item): item is string => typeof item === 'string').slice(0, 4)
        : fallback.breakdown
      return {
        ...fallback,
        starterTitle,
        rationale: typeof parsed.rationale === 'string' ? parsed.rationale : fallback.rationale,
        breakdown: breakdown.length > 0 ? breakdown : fallback.breakdown,
      }
    } catch {
      return this.fallback.coachUnstick(task, context)
    }
  }

  async reflectionQuestions(summary: DaySummary): Promise<string[]> {
    try {
      const response = await this.llm.complete(
        [
          'Write 3 brief daily reflection questions. Reply with JSON only.',
          'Schema: {"questions":[string,string,string]}',
          JSON.stringify(summary),
        ].join('\n'),
      )
      const parsed = extractJson(response) as { questions?: unknown }
      if (!Array.isArray(parsed.questions)) throw new Error('No questions')
      const questions = parsed.questions.filter((item): item is string => typeof item === 'string').slice(0, 3)
      if (questions.length < 2) throw new Error('Too few questions')
      return questions
    } catch {
      return this.fallback.reflectionQuestions(summary)
    }
  }
}
