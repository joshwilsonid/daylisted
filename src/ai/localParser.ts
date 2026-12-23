import { clampStart, normalizeDuration, snapTo } from '../domain/time'
import type { Track } from '../domain/types'
import type { ParseContext, ParseResult, ParsedBlockDraft } from './types'

const ACTUAL_CUE = /\b(did|done|logged|log|finished|completed|just did|i just)\b/i
const PLAN_CUE = /\b(plan|planned|planning|schedule|scheduled|block)\b/i
const NOW_CUE = /\b(just now|right now|now)\b/i

interface ClockMatch {
  startMinutes: number
  raw: string
}

function parseHour(hour: number, minute: number, meridiem: string | undefined, fallbackPm: boolean): number | null {
  if (minute > 59) return null
  let hours = hour
  const marker = meridiem?.toLowerCase()
  if (marker === 'am' || marker === 'pm') {
    if (hours < 1 || hours > 12) return null
    if (marker === 'am') hours = hours === 12 ? 0 : hours
    if (marker === 'pm') hours = hours === 12 ? 12 : hours + 12
  } else if (hours <= 23 && hour > 12) {
    hours = hour
  } else if (hours >= 0 && hours <= 23 && !fallbackPm) {
    hours = hour
  } else if (fallbackPm && hours >= 1 && hours <= 7) {
    hours = hours + 12
  } else if (hours >= 0 && hours <= 23) {
    hours = hour === 24 ? 0 : hour
  } else {
    return null
  }
  if (hours > 23) return null
  return hours * 60 + minute
}

function extractClock(text: string): ClockMatch | null {
  const atMatch = /\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(text)
  if (atMatch) {
    const hour = Number(atMatch[1])
    const minute = atMatch[2] ? Number(atMatch[2]) : 0
    const meridiem = atMatch[3]
    const start = parseHour(hour, minute, meridiem, !meridiem && !atMatch[2] && hour <= 12)
    if (start != null) return { startMinutes: start, raw: atMatch[0] }
  }

  const clockMatch = /\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/i.exec(text)
  if (clockMatch) {
    const start = parseHour(Number(clockMatch[1]), Number(clockMatch[2]), clockMatch[3], false)
    if (start != null) return { startMinutes: start, raw: clockMatch[0] }
  }

  const ampmMatch = /\b(\d{1,2})\s*(am|pm)\b/i.exec(text)
  if (ampmMatch) {
    const start = parseHour(Number(ampmMatch[1]), 0, ampmMatch[2], false)
    if (start != null) return { startMinutes: start, raw: ampmMatch[0] }
  }

  return null
}

function extractDuration(text: string): { durationMinutes: number; raw: string } | null {
  const hourMatch = /(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i.exec(text)
  if (hourMatch) {
    return { durationMinutes: Math.round(Number(hourMatch[1]) * 60), raw: hourMatch[0] }
  }
  const minMatch = /(\d+)\s*(?:m|min|mins|minute|minutes)\b/i.exec(text)
  if (minMatch) {
    return { durationMinutes: Number(minMatch[1]), raw: minMatch[0] }
  }
  return null
}

function cleanTitle(text: string, removals: string[]): string {
  let title = text
  for (const raw of removals) {
    if (!raw) continue
    title = title.replace(new RegExp(raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' ')
  }
  title = title
    .replace(/\b(please|can you|could you)\b/gi, ' ')
    .replace(/^\s*(plan|planned|planning|schedule|scheduled|add|block|did|done|logged|log|finished|completed)\b/i, ' ')
    .replace(/\b(just now|right now|for me)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
  return title
}

export function parseNaturalLanguage(text: string, context: ParseContext): ParseResult {
  const trimmed = text.trim()
  if (!trimmed) {
    return { ok: false, error: 'Type a plan or a log, like “plan 10m outline at 3pm”.' }
  }

  const actualCue = ACTUAL_CUE.test(trimmed) || NOW_CUE.test(trimmed)
  const planCue = PLAN_CUE.test(trimmed)
  const track: Track = planCue && !ACTUAL_CUE.test(trimmed) ? 'planned' : actualCue ? 'actual' : 'planned'

  const durationHit = extractDuration(trimmed)
  const durationMinutes = normalizeDuration(durationHit?.durationMinutes ?? (track === 'actual' ? 10 : 30))

  const clock = extractClock(trimmed)
  const wantsNow = NOW_CUE.test(trimmed) || (track === 'actual' && !clock)
  let startMinutes = clock?.startMinutes ?? context.nowMinutes
  if (track === 'actual' && wantsNow && !clock) {
    // A just-finished log should end at now, not start at now and run into the future.
    startMinutes = Math.max(0, context.nowMinutes - durationMinutes)
  } else {
    startMinutes = snapTo(startMinutes, context.snapMinutes)
  }
  startMinutes = clampStart(startMinutes, durationMinutes)

  const title = cleanTitle(trimmed, [durationHit?.raw ?? '', clock?.raw ?? ''])
  if (!title) {
    return { ok: false, error: 'I found a time, but not what the activity is for. Add a short title.' }
  }

  const draft: ParsedBlockDraft = {
    track,
    title,
    startMinutes,
    durationMinutes,
    confidence: durationHit && (clock || wantsNow) ? 0.92 : 0.74,
    explanation:
      track === 'actual'
        ? `Logged ${durationMinutes}m of “${title}”.`
        : `Planned ${durationMinutes}m of “${title}”.`,
  }

  return { ok: true, draft }
}
