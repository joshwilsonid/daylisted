import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  anthropicLabel,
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
    expect(models[0]?.model).toBe('claude-opus-5-6')
    expect(models[0]?.label).toBe('Claude Opus 5.6')
    expect(models[1]?.model).toBe('gpt-6.2-sol')
  })

  it('names the Claude model that ANTHROPIC_MODEL picks', () => {
    const [model] = listHostedModels({ ANTHROPIC_API_KEY: 'key', ANTHROPIC_MODEL: 'claude-fable-5-2' })
    expect(model?.model).toBe('claude-fable-5-2')
    expect(model?.label).toBe('Claude Fable 5.2')
    expect(anthropicLabel('claude-sonnet-5')).toBe('Claude Sonnet 5')
    expect(anthropicLabel('my-custom-model')).toBe('my-custom-model')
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
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-6',
          stop_reason: 'end_turn',
          content: [
            { type: 'thinking', thinking: '' },
            { type: 'text', text: '{"title":"Outline"}' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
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
    expect(body.max_tokens).toBe(8000)
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer anthropic-key')
    expect(body.fallbacks).toBe('default')
    expect(body.output_config).toEqual({ effort: 'low' })
  })

  it('asks Claude for the assistant JSON shape and rejects an unfinished reply', async () => {
    const replies = ['end_turn', 'max_tokens', 'refusal']
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
      const stop = replies.shift()
      return new Response(
        JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'm', stop_reason: stop, content: [{ type: 'text', text: '{"reply":"ok","actions":[]}' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })
    const provider = { id: 'anthropic' as const, label: 'Claude', detail: 'Anthropic', model: 'claude-opus-5-6' }
    const env = { ANTHROPIC_API_KEY: 'anthropic-key' }
    const call = () => completeWithHostedModel('Plan', provider, env, fetchImpl as unknown as typeof fetch, 'assistant')

    await expect(call()).resolves.toBe('{"reply":"ok","actions":[]}')
    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body)) as { output_config: { format: { type: string } } }
    expect(body.output_config.format.type).toBe('json_schema')
    await expect(call()).rejects.toThrow('incomplete')
    await expect(call()).rejects.toThrow('declined')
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
