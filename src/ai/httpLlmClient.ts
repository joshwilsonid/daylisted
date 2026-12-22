import type { HostedProviderId } from './modelStatus'
import type { LlmClient } from './types'

export function createHttpLlmClient(provider: HostedProviderId): LlmClient {
  return {
    async complete(prompt: string): Promise<string> {
      const response = await fetch('/api/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ prompt, provider }),
        signal: AbortSignal.timeout(25_000),
      })
      if (!response.ok) throw new Error('Model request failed')
      const body: unknown = await response.json()
      if (!isRecord(body) || typeof body.text !== 'string' || body.text.trim() === '') {
        throw new Error('Empty model response')
      }
      return body.text
    },
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
