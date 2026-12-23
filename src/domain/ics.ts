import type { TimeBlock } from './types'

const pad = (value: number) => String(value).padStart(2, '0')

/** 20261223T143000: a local ("floating") time, so it shows at the same clock time wherever it's opened. */
function stamp(date: string, minutes: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const at = new Date(year, month - 1, day, 0, minutes)
  return `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}T${pad(at.getHours())}${pad(at.getMinutes())}00`
}

/** Commas, semicolons and line breaks are escaped; long lines are folded at 74 characters. */
function text(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

function fold(line: string): string {
  const parts: string[] = []
  for (let index = 0; index < line.length; index += 74) parts.push((index ? ' ' : '') + line.slice(index, index + 74))
  return parts.join('\r\n')
}

/**
 * The calendar as an .ics file that Google Calendar, Apple Calendar or Outlook can import: every
 * activity that isn't cancelled, from `from` on. Done activities are marked as such in the title.
 */
export function toICS(blocks: TimeBlock[], from: string, now = new Date()): string {
  const created = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const events = blocks
    .filter((block) => block.status !== 'skipped' && block.date >= from)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)
    .flatMap((block) => [
      'BEGIN:VEVENT',
      `UID:${block.id}@daylisted`,
      `DTSTAMP:${created}`,
      `DTSTART:${stamp(block.date, block.startMinutes)}`,
      `DTEND:${stamp(block.date, block.startMinutes + block.durationMinutes)}`,
      fold(`SUMMARY:${text(block.status === 'done' ? `✓ ${block.title}` : block.title)}`),
      ...(block.notes ? [fold(`DESCRIPTION:${text(block.notes)}`)] : []),
      'END:VEVENT',
    ])
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Daylisted//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR', ''].join('\r\n')
}
