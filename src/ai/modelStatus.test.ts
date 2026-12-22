import { describe, expect, it } from 'vitest'
import { resolveModelChoice } from './modelStatus'

const models = [
  { id: 'anthropic' as const, label: 'Claude Sonnet 5.6', detail: 'Anthropic' },
  { id: 'openai' as const, label: 'GPT-6.2 Sol', detail: 'OpenAI' },
]

describe('resolveModelChoice', () => {
  it('defaults to the first hosted model when one is available', () => {
    expect(resolveModelChoice(null, models)).toBe('anthropic')
  })

  it('keeps the local coach when the user chose it', () => {
    expect(resolveModelChoice('local', models)).toBe('local')
  })

  it('falls back to local when no hosted model is configured', () => {
    expect(resolveModelChoice('openai', [])).toBe('local')
  })
})
