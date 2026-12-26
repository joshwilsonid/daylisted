import type { DaySummary, SnapMinutes, Track } from '../domain/types'
import type { ImproveActivity, Improvement } from '../domain/improve'
import type { AssistantRequest, AssistantResult } from './assistant'

export interface ParseContext {
  /** The day the user is looking at. */
  date: string
  /** The real date today, for words like "tomorrow" or "the 23rd". */
  today: string
  nowMinutes: number
  snapMinutes: SnapMinutes
}

export interface ParsedBlockDraft {
  track: Track
  /** The day the block belongs on, when the user named one. */
  date?: string
  title: string
  startMinutes: number
  durationMinutes: number
  confidence: number
  explanation: string
}

export interface ParseResult {
  ok: boolean
  draft?: ParsedBlockDraft
  error?: string
}

export interface CoachContext {
  date: string
  nowMinutes: number
  snapMinutes: SnapMinutes
}

export interface CoachResult {
  task: string
  starterTitle: string
  starterMinutes: number
  rationale: string
  breakdown: string[]
  startMinutes: number
}

export interface AiProvider {
  readonly id: string
  readonly label: string
  parseInput(text: string, context: ParseContext): Promise<ParseResult>
  coachUnstick(task: string, context: CoachContext): Promise<CoachResult>
  reflectionQuestions(summary: DaySummary): Promise<string[]>
  /** Turn a chat message into calendar changes. Only hosted models offer this. */
  assist?(request: AssistantRequest): Promise<AssistantResult>
  /** Break an activity into subtasks for the Plan tab. Only hosted models offer this. */
  breakDown?(request: BreakdownRequest): Promise<BreakdownStep[]>
  /** Sum up how to improve each activity, by its key. Only hosted models offer this. */
  improve?(activities: ImproveActivity[]): Promise<Map<string, Improvement>>
}

export type CompletionMode = 'plain' | 'assistant' | 'breakdown' | 'improve'

export interface LlmClient {
  complete(prompt: string, mode?: CompletionMode): Promise<string>
}

export interface BreakdownRequest {
  title: string
  /** 1, 2 or 3: the level of the activity being broken down. Steps go at most to level 3. */
  level: number
  /** Titles above it, top first, for context. */
  parents: string[]
  /** Subtasks it already has, so new ones don't repeat them. */
  existing: string[]
}

export interface BreakdownStep {
  title: string
  minutes: number
  steps: BreakdownStep[]
}
