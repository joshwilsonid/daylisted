import { DAY_MINUTES, MIN_DURATION, type SnapMinutes } from './types'

export function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function todayISO(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
}

export function parseISODate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(year, (month ?? 1) - 1, day ?? 1)
}

export function addDaysISO(iso: string, days: number): string {
  const date = parseISODate(iso)
  date.setDate(date.getDate() + days)
  return todayISO(date)
}

export function formatLongDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

export function formatShortDate(iso: string): string {
  return parseISODate(iso).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

export function nowMinutes(now = new Date()): number {
  return now.getHours() * 60 + now.getMinutes()
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function snapTo(value: number, snap: number): number {
  return Math.round(value / snap) * snap
}

export function snapUp(value: number, snap: number): number {
  return Math.ceil(value / snap) * snap
}

export function clampStart(startMinutes: number, durationMinutes: number): number {
  return clamp(startMinutes, 0, Math.max(0, DAY_MINUTES - durationMinutes))
}

export function normalizeDuration(durationMinutes: number): number {
  const rounded = Math.max(MIN_DURATION, Math.round(durationMinutes))
  const kept = rounded % 5 === 0 ? rounded : snapTo(rounded, MIN_DURATION)
  return clamp(Math.max(MIN_DURATION, kept), MIN_DURATION, DAY_MINUTES)
}

export function normalizeStart(startMinutes: number, snap: SnapMinutes, durationMinutes: number): number {
  return clampStart(snapTo(startMinutes, snap), durationMinutes)
}

export function formatClock(totalMinutes: number): string {
  const clamped = clamp(Math.round(totalMinutes), 0, DAY_MINUTES)
  const hours24 = Math.floor(clamped / 60) % 24
  const minutes = clamped % 60
  const suffix = hours24 >= 12 ? 'PM' : 'AM'
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}:${pad2(minutes)} ${suffix}`
}

export function formatClockRange(startMinutes: number, durationMinutes: number): string {
  return `${formatClock(startMinutes)} – ${formatClock(startMinutes + durationMinutes)}`
}

/** "7:45am", "9am": the compact time used on calendar chips. */
export function shortClock(totalMinutes: number): string {
  const minutes = ((Math.round(totalMinutes) % 1440) + 1440) % 1440
  const hours24 = Math.floor(minutes / 60)
  const rest = minutes % 60
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12
  return `${hours12}${rest ? `:${String(rest).padStart(2, '0')}` : ''}${hours24 >= 12 ? 'pm' : 'am'}`
}

export function shortRange(start: number, duration: number): string {
  const end = start + duration
  const sameHalf = (start < 720) === (end < 720)
  const from = shortClock(start)
  return `${sameHalf ? from.replace(/am|pm/, '') : from} – ${shortClock(end)}`
}

export function formatHourLabel(hour: number): string {
  const suffix = hour >= 12 ? 'PM' : 'AM'
  const hours12 = hour % 12 === 0 ? 12 : hour % 12
  return `${hours12} ${suffix}`
}

export function minutesToTimeInput(totalMinutes: number): string {
  const clamped = clamp(totalMinutes, 0, DAY_MINUTES - 1)
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`
}

export function timeInputToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

export function rangesOverlap(
  aStart: number,
  aDuration: number,
  bStart: number,
  bDuration: number,
): boolean {
  return aStart < bStart + bDuration && bStart < aStart + aDuration
}

export function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/** Monday of the week a day falls in. */
export function weekStart(iso: string): string {
  const day = parseISODate(iso).getDay()
  return addDaysISO(iso, -((day + 6) % 7))
}

/** A length as 25m, 1h or 1h 30m. */
export function formatLength(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}
