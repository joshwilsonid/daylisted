import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleComplete, handleModelStatus } from './handlers'
import { resetModelRateLimit } from './rateLimit'

afterEach(() => {
  resetModelRateLimit()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('model routes', () => {
  it('reports no hosted models when keys are unset', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    vi.stubEnv('OPENAI_API_KEY', '')
    const response = await handleModelStatus(new Request('http://127.0.0.1/api/model'))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    await expect(response.json()).resolves.toEqual({ models: [] })
  })

  it('returns model text from the configured provider', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'openai-key')
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"title":"Write"}' } }] }), {
          status: 200,
        })
      }),
    )

    const status = await handleModelStatus(new Request('http://127.0.0.1/api/model'))
    await expect(status.json()).resolves.toEqual({
      models: [{ id: 'openai', label: 'GPT-6.2 Sol', detail: 'OpenAI' }],
    })

    const response = await handleComplete(
      new Request('http://127.0.0.1/api/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: 'Plan writing', provider: 'openai' }),
      }),
    )
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ text: '{"title":"Write"}', provider: 'openai' })
  })
})
