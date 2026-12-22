import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { handleComplete, handleModelStatus } from './handlers.ts'

const MAX_BODY_BYTES = 16_384

export function daylistedApi(): Plugin {
  return {
    name: 'daylisted-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void serveApi(req, res, next)
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void serveApi(req, res, next)
      })
    },
  }
}

async function serveApi(
  req: IncomingMessage,
  res: ServerResponse,
  next: (error?: unknown) => void,
): Promise<void> {
  const path = req.url?.split('?')[0]
  if (path !== '/api/model' && path !== '/api/complete') {
    next()
    return
  }

  try {
    const request = await toWebRequest(req)
    const response =
      path === '/api/model' ? await routeModel(request) : await routeComplete(request)
    await writeWebResponse(res, response)
  } catch {
    res.statusCode = 413
    res.setHeader('content-type', 'application/json')
    res.setHeader('cache-control', 'private, no-store')
    res.end(JSON.stringify({ error: 'Request is too large.' }))
  }
}

async function routeModel(request: Request): Promise<Response> {
  if (request.method !== 'GET') return methodNotAllowed('GET')
  return handleModelStatus(request)
}

async function routeComplete(request: Request): Promise<Response> {
  if (request.method !== 'POST') return methodNotAllowed('POST')
  return handleComplete(request)
}

function methodNotAllowed(allow: string): Response {
  return new Response(JSON.stringify({ error: 'Method not allowed.' }), {
    status: 405,
    headers: { allow, 'content-type': 'application/json', 'cache-control': 'private, no-store' },
  })
}

async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const host = req.headers.host ?? '127.0.0.1'
  const url = `http://${host}${req.url ?? '/'}`
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value)
    else if (Array.isArray(value)) headers.set(key, value.join(', '))
  }
  const method = req.method ?? 'GET'
  if (method === 'GET' || method === 'HEAD') {
    return new Request(url, { method, headers })
  }
  const body = new Uint8Array(await readBody(req))
  return new Request(url, { method, headers, body })
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) {
      throw new Error('Request is too large.')
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

async function writeWebResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status
  response.headers.forEach((value, key) => {
    res.setHeader(key, value)
  })
  const buffer = Buffer.from(await response.arrayBuffer())
  res.end(buffer)
}
