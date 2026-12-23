import { useEffect, useRef } from 'react'
import { clipFromText, clipText, copyPlan, type Clip } from '../domain/clipboard'
import { createId } from '../domain/time'
import type { PlanItem } from '../domain/types'
import type { CalendarController } from '../state/useCalendar'
import type { AppMode } from './HeaderBar'

function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return Boolean(element && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName)))
}

/**
 * Cmd+C, Cmd+X, Cmd+V and Cmd+D, everywhere: on picked Plan rows, or the selected calendar activity.
 * Copies also go on the system clipboard as an indented list, and a list pasted from another app
 * becomes activities (indents make steps).
 */
export function useClipboard(calendar: CalendarController, mode: AppMode) {
  const held = useRef<{ clip: Clip; text: string } | null>(null)
  const latest = useRef({ calendar, mode })
  useEffect(() => {
    latest.current = { calendar, mode }
  })

  useEffect(() => {
    const selection = () => {
      const { calendar, mode } = latest.current
      const plan = calendar.plan
      // Rows picked in the Plan count only while the Plan is open.
      const picked = mode === 'plan' ? calendar.planPicked : new Set<string>()
      // Reading order, so "after the last one" means the lowest picked row.
      const order: string[] = []
      const walk = (parentId: string | null) => {
        for (const item of plan.filter((entry) => entry.parentId === parentId).sort((a, b) => a.order - b.order)) {
          order.push(item.id)
          walk(item.id)
        }
      }
      walk(null)
      const planIds = order.filter((id) => picked.has(id))
      const block = calendar.selectedId ? calendar.data.blocks.find((entry) => entry.id === calendar.selectedId) : undefined
      return { planIds, block }
    }

    const take = (): Clip | null => {
      const { calendar } = latest.current
      const { planIds, block } = selection()
      if (planIds.length) return copyPlan(calendar.plan, planIds)
      if (block) return { kind: 'blocks', blocks: [block] }
      return null
    }

    const onCopyOrCut = (event: ClipboardEvent) => {
      if (isTyping(event.target)) return
      const clip = take()
      if (!clip) return
      const { calendar } = latest.current
      const text = clipText(clip)
      event.preventDefault()
      event.clipboardData?.setData('text/plain', text)
      held.current = { clip, text }
      const what = clip.kind === 'plan' ? (clip.roots.length === 1 ? `“${clip.items.find((item) => item.id === clip.roots[0])?.title}”` : `${clip.roots.length} activities`) : `“${clip.blocks[0].title}”`
      if (event.type === 'cut') {
        if (clip.kind === 'plan') calendar.deletePlanItems(clip.roots)
        else calendar.deleteBlock(clip.blocks[0].id)
      } else {
        calendar.showToast(`Copied ${what}. Select where it goes and press ⌘V.`)
      }
    }

    const onPaste = (event: ClipboardEvent) => {
      if (isTyping(event.target)) return
      const text = event.clipboardData?.getData('text/plain') ?? ''
      const clip = held.current && (text === '' || text === held.current.text) ? held.current.clip : clipFromText(text)
      if (!clip) return
      event.preventDefault()
      const { calendar, mode } = latest.current
      const { planIds, block } = selection()
      const toPlan = planIds.length > 0 || (!block && mode === 'plan')
      if (toPlan) {
        calendar.pastePlanClip(clip.kind === 'plan' ? clip : blocksAsPlan(clip.blocks), planIds.at(-1) ?? null)
      } else if (clip.kind === 'blocks') {
        calendar.pasteBlockClip(clip.blocks, block?.id ?? null)
      } else {
        // Plan activities pasted on the calendar wait in Unscheduled, ready to drag to a time.
        calendar.pastePlanClip(clip, null, 'Added to Unscheduled:')
      }
    }

    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'd' || event.shiftKey || event.altKey) return
      if (isTyping(event.target)) return
      const clip = take()
      if (!clip) return
      event.preventDefault() // not the browser's bookmark
      const { calendar } = latest.current
      if (clip.kind === 'plan') calendar.pastePlanClip(clip, selection().planIds.at(-1) ?? null, 'Duplicated')
      else calendar.pasteBlockClip(clip.blocks, clip.blocks[0].id, 'Duplicated')
    }

    document.addEventListener('copy', onCopyOrCut)
    document.addEventListener('cut', onCopyOrCut)
    document.addEventListener('paste', onPaste)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('copy', onCopyOrCut)
      document.removeEventListener('cut', onCopyOrCut)
      document.removeEventListener('paste', onPaste)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}

/** Calendar activities pasted into the Plan: one goal or step each, with their length. */
function blocksAsPlan(blocks: Extract<Clip, { kind: 'blocks' }>['blocks']): Extract<Clip, { kind: 'plan' }> {
  const now = new Date().toISOString()
  const items: PlanItem[] = blocks.map((block, index) => ({
    id: createId(),
    title: block.title,
    parentId: null,
    order: index,
    durationMinutes: block.durationMinutes,
    done: false,
    createdAt: now,
    origin: 'plan',
  }))
  return { kind: 'plan', roots: items.map((item) => item.id), items }
}
