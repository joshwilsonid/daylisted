import { describe, expect, it } from 'vitest'
import { LlmAiProvider } from './llmProvider'
import type { LlmClient, ParseContext } from './types'

const context: ParseContext = {
  date: '2026-12-22',
  today: '2026-12-22',
  nowMinutes: 16 * 60,
  snapMinutes: 10,
}

function fakeLlm(reply: object): LlmClient & { prompts: string[] } {
  const prompts: string[] = []
  return {
    prompts,
    async complete(prompt: string) {
      prompts.push(prompt)
      return JSON.stringify(reply)
    },
  }
}

describe('LlmAiProvider.parseInput', () => {
  it('puts the block on the day the model names', async () => {
    const llm = fakeLlm({ track: 'planned', date: '2026-12-23', title: 'Yoga', startMinutes: 600, durationMinutes: 60 })
    const result = await new LlmAiProvider(llm).parseInput('I want to do yoga on the 23rd at 10:00 am', context)
    expect(result.draft?.date).toBe('2026-12-23')
    expect(result.draft?.startMinutes).toBe(600)
    expect(llm.prompts[0]).toContain('Today: Tuesday 2026-12-22')
  })

  it('falls back to the viewed day when the date is missing or not real', async () => {
    for (const date of [undefined, '2026-02-30', 'tomorrow']) {
      const llm = fakeLlm({ track: 'planned', date, title: 'Yoga', startMinutes: 600, durationMinutes: 60 })
      const result = await new LlmAiProvider(llm).parseInput('yoga at 10', { ...context, date: '2026-12-24' })
      expect(result.draft?.date).toBe('2026-12-24')
    }
  })
})
