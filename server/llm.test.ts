import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  completeWithHostedModel,
  listHostedModels,
  normalizePrompt,
  publicModelStatus,
  resolveProvider,
} from './llm'
import { allowModelRequest, resetModelRateLimit } from './rateLimit'

afterEach(() => {
  resetModelRateLimit()
  vi.unstubAllGlobals()
})

describe('hosted model config', () => {
  it('lists Anthropic before OpenAI when both keys are set', () => {
    const models = listHostedModels({
      ANTHROPIC_API_KEY: 'anthropic-key',
      OPENAI_API_KEY: 'openai-key',
    })
    expect(models.map((model) => model.id)).toEqual(['anthropic', 'openai'])
    expect(models[0]?.model).toBe('claude-sonnet-5-6')
    expect(models[1]?.model).toBe('gpt-6.2-sol')
  })

  it('hides key material from the public status', () => {
    const status = publicModelStatus({
      ANTHROPIC_API_KEY: 'secret-anthropic',
      OPENAI_API_KEY: 'secret-openai',
    })
    expect(JSON.stringify(status)).not.toContain('secret')
    expect(status.models).toHaveLength(2)
  })

  it('rejects an unknown or unconfigured provider', () => {
    expect(() => resolveProvider('openai', { ANTHROPIC_API_KEY: 'key' })).toThrow('not configured')
    expect(() => resolveProvider('local', { OPENAI_API_KEY: 'key' })).toThrow('Unknown model')
    expect(() => resolveProvider(undefined, {})).toThrow('No model key')
  })

  it('caps prompt length', () => {
    expect(() => normalizePrompt('x'.repeat(6001))).toThrow('too long')
    expect(normalizePrompt('  plan a block  ')).toBe('plan a block')
  })
})

describe('hosted model calls', () => {
  it('sends an Anthropic request without sampling parameters and reads text blocks', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          content: [
            { type: 'thinking', thinking: 'hidden' },
            { type: 'text', text: '{"title":"Outline"}' },
          ],
        }),
        { status: 200 },
      )
    })

    const text = await completeWithHostedModel(
      'Parse this',
      {
        id: 'anthropic',
        label: 'Claude Sonnet 5.6',
        detail: 'Anthropic',
        model: 'claude-sonnet-5-6',
      },
      { ANTHROPIC_API_KEY: 'anthropic-key' },
      fetchImpl as unknown as typeof fetch,
    )

    expect(text).toBe('{"title":"Outline"}')
    const init = fetchImpl.mock.calls[0]?.[1]
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    expect(body.temperature).toBeUndefined()
    expect(body.model).toBe('claude-sonnet-5-6')
    expect(JSON.stringify(init?.headers)).toContain('anthropic-key')
  })

  it('reads an OpenAI chat completion', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"questions":["What moved?"]}' } }],
        }),
        { status: 200 },
      )
    })

    const text = await completeWithHostedModel(
      'Reflect',
      {
        id: 'openai',
        label: 'GPT-6.2 Sol',
        detail: 'OpenAI',
        model: 'gpt-6.2-sol',
      },
      { OPENAI_API_KEY: 'openai-key' },
      fetchImpl as unknown as typeof fetch,
    )

    expect(text).toContain('What moved?')
    const init = fetchImpl.mock.calls[0]?.[1]
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>
    expect(body.max_completion_tokens).toBe(2048)
    expect(body.temperature).toBeUndefined()
  })
})

describe('model rate limit', () => {
  it('allows a burst and then blocks the same viewer', () => {
    const now = 1_000_000
    for (let index = 0; index < 20; index += 1) {
      expect(allowModelRequest('user:dev', now + index)).toBe(true)
    }
    expect(allowModelRequest('user:dev', now + 20)).toBe(false)
    expect(allowModelRequest('user:other', now + 20)).toBe(true)
  })
})
