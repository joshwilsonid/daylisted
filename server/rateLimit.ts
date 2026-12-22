const WINDOW_MS = 60_000
const MAX_REQUESTS = 20

const hits = new Map<string, number[]>()

export function allowModelRequest(viewerId: string, now = Date.now()): boolean {
  const recent = (hits.get(viewerId) ?? []).filter((stamp) => now - stamp < WINDOW_MS)
  if (recent.length >= MAX_REQUESTS) {
    hits.set(viewerId, recent)
    return false
  }
  recent.push(now)
  hits.set(viewerId, recent)
  return true
}

export function resetModelRateLimit(): void {
  hits.clear()
}
