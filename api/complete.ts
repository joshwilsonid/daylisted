import { handleComplete } from '../server/handlers.ts'

export async function POST(request: Request): Promise<Response> {
  return handleComplete(request)
}
