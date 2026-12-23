import type { HostedProviderId } from './modelStatus'
import type { CompletionMode, LlmClient } from './types'

export function createHttpLlmClient(provider: HostedProviderId): LlmClient {
  return {
    async complete(prompt: string, mode: CompletionMode = 'plain'): Promise<string> {
      const response = await fetch('/api/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ prompt, provider, mode }),
        signal: AbortSignal.timeout(50_000),
      })
      const body: unknown = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(isRecord(body) && typeof body.error === 'string' ? body.error : 'Model request failed')
      }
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
