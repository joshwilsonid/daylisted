import { coachUnstickLocal, reflectionQuestionsLocal } from './localCoach'
import { parseNaturalLanguage } from './localParser'
import type { AiProvider, CoachContext, CoachResult, ParseContext, ParseResult } from './types'
import type { DaySummary } from '../domain/types'
import type { TimeBlock } from '../domain/types'

export class LocalAiProvider implements AiProvider {
  readonly id = 'local'
  readonly label = 'Built-in local coach'
  private blocks: TimeBlock[] = []

  setBlocks(blocks: TimeBlock[]): void {
    this.blocks = blocks
  }

  async parseInput(text: string, context: ParseContext): Promise<ParseResult> {
    return parseNaturalLanguage(text, context)
  }

  async coachUnstick(task: string, context: CoachContext): Promise<CoachResult> {
    return coachUnstickLocal(task, context, this.blocks)
  }

  async reflectionQuestions(summary: DaySummary): Promise<string[]> {
    return reflectionQuestionsLocal(summary)
  }
}
