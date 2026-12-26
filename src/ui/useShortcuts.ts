import { useEffect, useRef } from 'react'
import { addDaysISO } from '../domain/time'
import type { CalendarController } from '../state/useCalendar'
import type { AppMode } from './HeaderBar'

function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return Boolean(element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)))
}

/**
 * Keys that work anywhere (not while typing): 1 2 3 4 switch Reflect / Do / Plan / Insights, T jumps to
 * today, ← → change the day, N starts something new, / goes to the chat (search in Plan),
 * ? shows every shortcut.
 */
export function useShortcuts(
  calendar: CalendarController,
  mode: AppMode,
  setMode: (mode: AppMode) => void,
  toggleHelp: () => void,
  week = false,
  toggleWeek: () => void = () => {},
) {
  const latest = useRef({ calendar, mode, setMode, toggleHelp, week, toggleWeek })
  useEffect(() => {
    latest.current = { calendar, mode, setMode, toggleHelp, week, toggleWeek }
  })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // ⌘Z undoes the last change, ⌘⇧Z (or ⌘Y) redoes it; in a text box they undo typing instead.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !isTyping(event.target)) {
        const key = event.key.toLowerCase()
        if (key === 'z' || key === 'y') {
          event.preventDefault()
          if (key === 'z' && !event.shiftKey) latest.current.calendar.undo()
          else latest.current.calendar.redo()
          return
        }
      }
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return
      const { calendar, mode, setMode, toggleHelp, week, toggleWeek } = latest.current
      // Rows picked in the Plan, or a selected activity, have their own arrow keys.
      const busy = (mode === 'plan' && calendar.planPicked.size > 0) || calendar.selectedId !== null
      const chat = () => document.querySelector<HTMLTextAreaElement>('[data-testid="nl-input"]')
      switch (event.key) {
        case '1':
          setMode('reflect')
          break
        case '2':
          setMode('day')
          break
        case '3':
          setMode('plan')
          break
        case '4':
          setMode('insights')
          break
        case 't':
        case 'T':
          calendar.goToday()
          break
        case '-':
        case '_':
          calendar.zoomBy(-1)
          break
        case '=':
        case '+':
          calendar.zoomBy(1)
          break
        case 'ArrowLeft':
        case 'ArrowRight':
          if (busy) return
          calendar.setDate(addDaysISO(calendar.date, (event.key === 'ArrowRight' ? 1 : -1) * (week && mode === 'day' ? 7 : 1)))
          break
        case 'w':
        case 'W':
          if (mode !== 'day') return
          toggleWeek()
          break
        case 'p':
        case 'P':
          if (mode !== 'day') return
          calendar.planMyDay()
          break
        case 'n':
        case 'N': {
          // New: a goal in the Plan; elsewhere, tell the assistant what to plan or log.
          const field = mode === 'plan' ? document.querySelector<HTMLInputElement>('input[placeholder^="Add a goal"]') : chat()
          if (!field) return
          field.focus()
          break
        }
        case '/':
          if (mode === 'plan') return // the Plan's own search box
          if (!chat()) return
          chat()?.focus()
          break
        case '?':
          toggleHelp()
          break
        default:
          return
      }
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}

export const SHORTCUTS: { group: string; keys: [string, string][] }[] = [
  {
    group: 'Anywhere',
    keys: [
      ['1 · 2 · 3 · 4', 'Reflect · Do · Plan · Insights'],
      ['T', 'Now: today, at the current time'],
      ['← →', 'Previous / next day (week in the week view)'],
      ['W', 'Day / week view'],
      ['− · =', 'Zoom out / in (or pinch the calendar)'],
      ['N', 'Add something new'],
      ['P', 'Plan my day'],
      ['/', 'Chat (search in Plan)'],
      ['⌘Z · ⌘⇧Z', 'Undo / redo'],
      ['⌘C ⌘X ⌘V ⌘D', 'Copy, cut, paste, duplicate'],
      ['?', 'This list'],
    ],
  },
  {
    group: 'Calendar (click an activity)',
    keys: [
      ['⌘-click', 'Select several (or drag down the hours)'],
      ['↑ ↓', 'Move it 5 minutes'],
      ['Shift ↑ ↓', 'Shorter / longer by 5 minutes'],
      ['Space', 'Tick done / not done'],
      ['L', 'Not now: do it later'],
      ['Tab · Shift Tab', 'Next / previous activity'],
      ['⌫', 'Delete'],
      ['Esc', 'Let go'],
    ],
  },
  {
    group: 'Plan (click a row)',
    keys: [
      ['↑ ↓', 'Move through rows (Shift adds to the selection)'],
      ['← →', 'Fold / unfold, or go to the parent'],
      ['Space', 'Tick done / not done'],
      ['Enter', 'Rename'],
      ['Tab · Shift Tab', 'Make it a step of the row above / move it out a level'],
      ['Alt ↑ ↓', 'Reorder'],
      ['⌫', 'Delete (with Undo)'],
      ['Esc', 'Let go'],
    ],
  },
]
