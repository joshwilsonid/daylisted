import Anthropic from '@anthropic-ai/sdk'
import { ASSISTANT_SCHEMA, BREAKDOWN_SCHEMA, IMPROVE_SCHEMA } from './assistantSchema.ts'

export type HostedProviderId = 'anthropic' | 'openai'

/**
 * plain: free text. assistant: a JSON reply in ASSISTANT_SCHEMA for the calendar assistant.
 * breakdown: subtasks in BREAKDOWN_SCHEMA for the Plan tab. improve: summaries in IMPROVE_SCHEMA for Insights.
 */
export type CompletionMode = 'plain' | 'assistant' | 'breakdown' | 'improve'

export interface HostedModel {
  id: HostedProviderId
  label: string
  detail: string
  model: string
}

export interface ModelEnv {
  ANTHROPIC_API_KEY?: string
  OPENAI_API_KEY?: string
  ANTHROPIC_MODEL?: string
  OPENAI_MODEL?: string
}

const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-6'
const DEFAULT_OPENAI_MODEL = 'gpt-6.2-sol'
const MAX_PROMPT_CHARS = 6000
// The assistant prompt carries the week's events and the recent conversation; Insights, many journal answers.
const MAX_LONG_PROMPT_CHARS = 40_000
const MAX_OUTPUT_TOKENS = 2048
// Claude always thinks before replying, and thinking counts against max_tokens.
const ANTHROPIC_MAX_OUTPUT_TOKENS = 8000
const UPSTREAM_TIMEOUT_MS = 40_000
const ASSISTANT_EFFORT = 'low' as const

const SYSTEM_PROMPT =
  'You are the Daylisted calendar coach. Follow the user instructions exactly and reply with the requested format only.'

export function readModelEnv(env: NodeJS.ProcessEnv = process.env): ModelEnv {
  return {
    ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
    OPENAI_API_KEY: env.OPENAI_API_KEY,
    ANTHROPIC_MODEL: env.ANTHROPIC_MODEL,
    OPENAI_MODEL: env.OPENAI_MODEL,
  }
}

/** "claude-opus-5-6" → "Claude Opus 5.6"; any other id is shown as written. */
export function anthropicLabel(model: string): string {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(model)
  if (!match) return model
  const [, family = '', major, minor] = match
  return `Claude ${family.charAt(0).toUpperCase()}${family.slice(1)} ${minor ? `${major}.${minor}` : major}`
}

function present(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function listHostedModels(env: ModelEnv = readModelEnv()): HostedModel[] {
  const models: HostedModel[] = []
  if (present(env.ANTHROPIC_API_KEY)) {
    const model = present(env.ANTHROPIC_MODEL) || DEFAULT_ANTHROPIC_MODEL
    models.push({
      id: 'anthropic',
      label: anthropicLabel(model),
      detail: 'Anthropic',
      model,
    })
  }
  if (present(env.OPENAI_API_KEY)) {
    models.push({
      id: 'openai',
      label: 'GPT-6.2 Sol',
      detail: 'OpenAI',
      model: present(env.OPENAI_MODEL) || DEFAULT_OPENAI_MODEL,
    })
  }
  return models
}

export function publicModelStatus(env: ModelEnv = readModelEnv()): {
  models: Array<Pick<HostedModel, 'id' | 'label' | 'detail'>>
} {
  return {
    models: listHostedModels(env).map(({ id, label, detail }) => ({ id, label, detail })),
  }
}

export function normalizePrompt(value: unknown, mode: CompletionMode = 'plain'): string {
  if (typeof value !== 'string') throw new ModelRequestError(400, 'Prompt must be text.')
  const prompt = value.trim()
  if (!prompt) throw new ModelRequestError(400, 'Prompt is empty.')
  const limit = mode === 'assistant' || mode === 'improve' ? MAX_LONG_PROMPT_CHARS : MAX_PROMPT_CHARS
  if (prompt.length > limit) throw new ModelRequestError(400, 'Prompt is too long.')
  return prompt
}

export function normalizeMode(value: unknown): CompletionMode {
  if (value === undefined || value === null || value === 'plain') return 'plain'
  if (value === 'assistant') return 'assistant'
  if (value === 'breakdown') return 'breakdown'
  if (value === 'improve') return 'improve'
  throw new ModelRequestError(400, 'Unknown completion mode.')
}

export function resolveProvider(requested: unknown, env: ModelEnv = readModelEnv()): HostedModel {
  const models = listHostedModels(env)
  if (models.length === 0) throw new ModelRequestError(503, 'No model key is configured.')
  if (requested === undefined || requested === null || requested === '') return models[0]!
  if (requested !== 'anthropic' && requested !== 'openai') {
    throw new ModelRequestError(400, 'Unknown model provider.')
  }
  const match = models.find((model) => model.id === requested)
  if (!match) throw new ModelRequestError(503, 'That model is not configured.')
  return match
}

export class ModelRequestError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ModelRequestError'
    this.status = status
  }
}

export async function completeWithHostedModel(
  prompt: string,
  provider: HostedModel,
  env: ModelEnv = readModelEnv(),
  fetchImpl: typeof fetch = fetch,
  mode: CompletionMode = 'plain',
): Promise<string> {
  if (provider.id === 'anthropic') {
    return completeAnthropic(prompt, provider.model, present(env.ANTHROPIC_API_KEY), fetchImpl, mode)
  }
  return completeOpenAi(prompt, provider.model, present(env.OPENAI_API_KEY), fetchImpl, mode)
}

async function completeAnthropic(
  prompt: string,
  model: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  mode: CompletionMode,
): Promise<string> {
  if (!apiKey) throw new ModelRequestError(503, 'No model key is configured.')
  const client = new Anthropic({ apiKey, fetch: fetchImpl, timeout: UPSTREAM_TIMEOUT_MS, maxRetries: 1 })
  let message: Anthropic.Beta.BetaMessage
  try {
    message = await client.beta.messages.create({
      model,
      max_tokens: ANTHROPIC_MAX_OUTPUT_TOKENS,
      system: SYSTEM_PROMPT,
      // If a safety check declines the request, Anthropic retries it on its recommended model.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config:
        mode === 'assistant'
          ? { effort: ASSISTANT_EFFORT, format: { type: 'json_schema', schema: ASSISTANT_SCHEMA } }
          : mode === 'breakdown'
            ? { effort: 'low', format: { type: 'json_schema', schema: BREAKDOWN_SCHEMA } }
            : mode === 'improve'
              ? { effort: 'low', format: { type: 'json_schema', schema: IMPROVE_SCHEMA } }
              : { effort: 'low' },
      messages: [{ role: 'user', content: prompt }],
    })
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) throw new ModelRequestError(502, 'The Anthropic key was rejected.')
    if (error instanceof Anthropic.RateLimitError) throw new ModelRequestError(429, 'Anthropic is rate limiting requests. Try again shortly.')
    throw new ModelRequestError(502, 'The model request failed.')
  }
  if (message.stop_reason === 'refusal') throw new ModelRequestError(502, 'The model declined that request.')
  if (message.stop_reason !== 'end_turn') {
    // max_tokens, schema_enforcement_failed and other early stops leave output that must not be used.
    throw new ModelRequestError(502, 'The model reply was incomplete.')
  }
  const text = message.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim()
  if (!text) throw new ModelRequestError(502, 'The model returned an empty reply.')
  return text
}

async function completeOpenAi(
  prompt: string,
  model: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  mode: CompletionMode,
): Promise<string> {
  if (!apiKey) throw new ModelRequestError(503, 'No model key is configured.')
  const response = await fetchImpl('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_completion_tokens: MAX_OUTPUT_TOKENS,
      reasoning_effort: 'low',
      ...(mode !== 'plain' ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'developer', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new ModelRequestError(502, 'The model request failed.')
  }
  const payload: unknown = await response.json()
  const text = openAiText(payload)
  if (!text) throw new ModelRequestError(502, 'The model returned an empty reply.')
  return text
}

function openAiText(payload: unknown): string {
  if (!isRecord(payload) || !Array.isArray(payload.choices)) return ''
  const first = payload.choices[0]
  if (!isRecord(first) || !isRecord(first.message)) return ''
  const content = first.message.content
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
