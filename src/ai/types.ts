import type { DaySummary, SnapMinutes, Track } from '../domain/types'

export interface ParseContext {
  date: string
  nowMinutes: number
  snapMinutes: SnapMinutes
}

export interface ParsedBlockDraft {
  track: Track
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
}

export interface LlmClient {
  complete(prompt: string): Promise<string>
}
