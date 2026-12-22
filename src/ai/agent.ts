export type AgentIntent =
  | { type: 'confirm' }
  | { type: 'cancel' }
  | { type: 'reflect' }
  | { type: 'unstick'; task: string }
  | { type: 'log-planned'; title: string }
  | { type: 'calendar'; text: string }
  | { type: 'empty' }

const CONFIRM = /^(yes|yeah|yep|sure|ok|okay|add it|do it|please add|confirm)\b/i
const CANCEL = /^(no|nope|cancel|never mind|nevermind|stop|don't|do not)\b/i
const REFLECT = /\b(reflect|reflection|how did (today|the day) go|review (my |the )?day|end of day)\b/i
const UNSTICK =
  /\b(stuck|unstick|procrastinat\w*|can'?t start|cannot start|avoiding|help me start|i am avoiding|i'm avoiding)\b/i
const LOG_PLANNED = /^(?:please\s+)?(?:log|mark|finish|complete)\s+(.+?)(?:\s+as\s+(?:done|actual))?$/i

export function classifyUtterance(raw: string): AgentIntent {
  const text = raw.trim()
  if (!text) return { type: 'empty' }
  if (CONFIRM.test(text)) return { type: 'confirm' }
  if (CANCEL.test(text)) return { type: 'cancel' }
  if (REFLECT.test(text)) return { type: 'reflect' }

  if (UNSTICK.test(text)) {
    const task = extractStuckTask(text)
    return { type: 'unstick', task }
  }

  const planned = LOG_PLANNED.exec(text)
  if (planned?.[1] && !/\b(\d+\s*(m|min|mins|minutes|h|hr|hour|hours)|at\s+\d|just now)\b/i.test(text)) {
    return { type: 'log-planned', title: planned[1].trim() }
  }

  return { type: 'calendar', text }
}

export function extractStuckTask(text: string): string {
  const patterns = [
    /(?:stuck on|avoiding|procrastinating on|help me start|can'?t start|cannot start)\s+(.+)/i,
    /unstick(?:\s+me)?(?:\s+on)?\s+(.+)/i,
    /(?:i(?:'m| am)\s+)?(?:stuck|procrastinating)\s+(?:on\s+)?(.+)/i,
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    const task = match?.[1]?.replace(/[.?!]+$/, '').trim()
    if (task && !/^(me|please)$/i.test(task)) return task
  }
  return ''
}

export function findPlannedTitle(titles: string[], spoken: string): string | null {
  const needle = spoken.trim().toLowerCase()
  if (!needle) return null
  const exact = titles.find((title) => title.toLowerCase() === needle)
  if (exact) return exact
  const partial = titles.find((title) => title.toLowerCase().includes(needle) || needle.includes(title.toLowerCase()))
  return partial ?? null
}
