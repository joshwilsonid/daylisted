import { LlmAiProvider } from './llmProvider'
import { LocalAiProvider } from './localProvider'
import type { AiProvider, LlmClient } from './types'

export interface CreateProviderOptions {
  llm?: LlmClient
}

export function createAiProvider(options: CreateProviderOptions = {}): AiProvider {
  if (options.llm) return new LlmAiProvider(options.llm)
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
