import { LlmAiProvider } from './llmProvider'
import { LocalAiProvider } from './localProvider'
import type { AiProvider, LlmClient } from './types'

export interface CreateProviderOptions {
  llm?: LlmClient
  label?: string
}

export function createAiProvider(options: CreateProviderOptions = {}): AiProvider {
  if (options.llm) return new LlmAiProvider(options.llm, undefined, options.label)
  return new LocalAiProvider()
}

export function isLocalProvider(provider: AiProvider): provider is LocalAiProvider {
  return provider instanceof LocalAiProvider
}

export function syncProviderBlocks(provider: AiProvider, blocks: Parameters<LocalAiProvider['setBlocks']>[0]): void {
  if (provider instanceof LocalAiProvider || provider instanceof LlmAiProvider) {
    provider.setBlocks(blocks)
  }
}
