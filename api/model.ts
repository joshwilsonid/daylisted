import { handleModelStatus } from '../server/handlers.ts'

export async function GET(request: Request): Promise<Response> {
  return handleModelStatus(request)
}
