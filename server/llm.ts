export type HostedProviderId = 'anthropic' | 'openai'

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

const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-6'
const DEFAULT_OPENAI_MODEL = 'gpt-6.2-sol'
const MAX_PROMPT_CHARS = 6000
const MAX_OUTPUT_TOKENS = 2048
const UPSTREAM_TIMEOUT_MS = 20_000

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

function present(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function listHostedModels(env: ModelEnv = readModelEnv()): HostedModel[] {
  const models: HostedModel[] = []
  if (present(env.ANTHROPIC_API_KEY)) {
    models.push({
      id: 'anthropic',
      label: 'Claude Sonnet 5.6',
      detail: 'Anthropic',
      model: present(env.ANTHROPIC_MODEL) || DEFAULT_ANTHROPIC_MODEL,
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

export function normalizePrompt(value: unknown): string {
  if (typeof value !== 'string') throw new ModelRequestError(400, 'Prompt must be text.')
  const prompt = value.trim()
  if (!prompt) throw new ModelRequestError(400, 'Prompt is empty.')
  if (prompt.length > MAX_PROMPT_CHARS) throw new ModelRequestError(400, 'Prompt is too long.')
  return prompt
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
): Promise<string> {
  if (provider.id === 'anthropic') {
    return completeAnthropic(prompt, provider.model, present(env.ANTHROPIC_API_KEY), fetchImpl)
  }
  return completeOpenAi(prompt, provider.model, present(env.OPENAI_API_KEY), fetchImpl)
}

async function completeAnthropic(
  prompt: string,
  model: string,
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  if (!apiKey) throw new ModelRequestError(503, 'No model key is configured.')
  const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
    },
    body: JSON.stringify({
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      system: SYSTEM_PROMPT,
      output_config: { effort: 'low' },
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new ModelRequestError(502, 'The model request failed.')
  }
  const payload: unknown = await response.json()
  const text = anthropicText(payload)
  if (!text) throw new ModelRequestError(502, 'The model returned an empty reply.')
  return text
}

async function completeOpenAi(
  prompt: string,
  model: string,
  apiKey: string,
  fetchImpl: typeof fetch,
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

function anthropicText(payload: unknown): string {
  if (!isRecord(payload) || !Array.isArray(payload.content)) return ''
  return payload.content
    .filter((block): block is { type: string; text: string } => {
      return isRecord(block) && block.type === 'text' && typeof block.text === 'string'
    })
    .map((block) => block.text)
    .join('\n')
    .trim()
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
