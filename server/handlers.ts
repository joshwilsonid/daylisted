import { requireIdentity } from '../cursor/identity.ts'
import {
  ModelRequestError,
  completeWithHostedModel,
  normalizeMode,
  normalizePrompt,
  publicModelStatus,
  resolveProvider,
} from './llm.ts'
import { allowModelRequest } from './rateLimit.ts'

const PRIVATE_HEADERS = {
  'cache-control': 'private, no-store',
  'content-type': 'application/json',
}

const MAX_BODY_BYTES = 65_536

export async function handleModelStatus(request: Request): Promise<Response> {
  const identity = await requireIdentity(request)
  if (identity instanceof Response) return withPrivateCache(identity)
  return json(publicModelStatus())
}

export async function handleComplete(request: Request): Promise<Response> {
  const identity = await requireIdentity(request)
  if (identity instanceof Response) return withPrivateCache(identity)
  if (!allowModelRequest(identity.sub)) {
    return json({ error: 'Too many model requests. Try again in a minute.' }, 429)
  }

  try {
    const body = await readJsonBody(request)
    const mode = normalizeMode(isRecord(body) ? body.mode : undefined)
    const prompt = normalizePrompt(isRecord(body) ? body.prompt : undefined, mode)
    const provider = resolveProvider(isRecord(body) ? body.provider : undefined)
    const text = await completeWithHostedModel(prompt, provider, undefined, undefined, mode)
    return json({ text, provider: provider.id })
  } catch (error) {
    if (error instanceof ModelRequestError) {
      return json({ error: error.message }, error.status)
    }
    return json({ error: 'The model request failed.' }, 502)
  }
}

async function readJsonBody(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new ModelRequestError(413, 'Request is too large.')
  }
  const raw = await request.text()
  if (raw.length > MAX_BODY_BYTES) throw new ModelRequestError(413, 'Request is too large.')
  if (!raw.trim()) throw new ModelRequestError(400, 'Request body is empty.')
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw new ModelRequestError(400, 'Request body must be JSON.')
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: PRIVATE_HEADERS })
}

function withPrivateCache(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('cache-control', 'private, no-store')
  return new Response(response.body, { status: response.status, headers })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
