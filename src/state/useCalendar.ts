import { useCallback, useEffect, useMemo, useState } from 'react'
import { createAiProvider, syncProviderBlocks } from '../ai/createProvider'
import { createHttpLlmClient } from '../ai/httpLlmClient'
import {
  fetchModelStatus,
  readSavedModelChoice,
  resolveModelChoice,
  saveModelChoice,
  type HostedModelOption,
  type ModelChoice,
} from '../ai/modelStatus'
import type { CoachResult, ParsedBlockDraft } from '../ai/types'
import {
  actualForPlanned,
  blocksForDate,
  createBlock,
  findNextFreeSlot,
  touchBlock,
} from '../domain/blocks'
import { createSampleDay } from '../domain/seed'
import { summarizeDay } from '../domain/stats'
import { addDaysISO, nowMinutes, todayISO } from '../domain/time'
import type {
  AppData,
  BlockStatus,
  DayReflection,
  SnapMinutes,
  TimeBlock,
  Track,
  ZoomLevel,
} from '../domain/types'
import { clearSampleDay, loadOrSeed, saveData } from '../storage/localStorageAdapter'

export interface ToastMessage {
  id: number
  text: string
}

export function useCalendar() {
  const [data, setData] = useState<AppData>(() => loadOrSeed())
  const [date, setDate] = useState(() => todayISO())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [hostedModels, setHostedModels] = useState<HostedModelOption[]>([])
  const [modelChoice, setModelChoiceState] = useState<ModelChoice>('local')
  const selectedHosted = hostedModels.find((model) => model.id === modelChoice) ?? null
  const provider = useMemo(() => {
    if (!selectedHosted) return createAiProvider()
    return createAiProvider({
      llm: createHttpLlmClient(selectedHosted.id),
      label: selectedHosted.label,
    })
  }, [selectedHosted])

  useEffect(() => {
    let cancelled = false
    void fetchModelStatus().then((status) => {
      if (cancelled) return
      setHostedModels(status.models)
      setModelChoiceState(resolveModelChoice(readSavedModelChoice(), status.models))
    })
    return () => {
      cancelled = true
    }
  }, [])

  const setModelChoice = useCallback((choice: ModelChoice) => {
    setModelChoiceState(choice)
    saveModelChoice(choice)
  }, [])

  useEffect(() => {
    saveData(data)
  }, [data])

  useEffect(() => {
    syncProviderBlocks(provider, data.blocks)
  }, [provider, data.blocks])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const showToast = useCallback((text: string) => {
    setToast({ id: Date.now(), text })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  const dayBlocks = useMemo(() => blocksForDate(data.blocks, date), [data.blocks, date])
  const summary = useMemo(() => summarizeDay(data.blocks, date), [data.blocks, date])
  const selected = data.blocks.find((block) => block.id === selectedId) ?? null
  const reflection = data.reflections[date] ?? null
  const today = todayISO(now)
  const currentMinutes = nowMinutes(now)

  const update = useCallback((recipe: (current: AppData) => AppData) => {
    setData((current) => recipe(current))
  }, [])

  const addBlock = useCallback(
    (input: {
      track: Track
      title: string
      startMinutes: number
      durationMinutes: number
      source?: TimeBlock['source']
      plannedBlockId?: string
      notes?: string
      status?: BlockStatus
      exact?: boolean
      select?: boolean
    }) => {
      const { select = true, ...blockInput } = input
      const block = createBlock({
        date,
        snapMinutes: data.settings.snapMinutes,
        ...blockInput,
      })
      update((current) => ({ ...current, blocks: [...current.blocks, block] }))
      if (select) setSelectedId(block.id)
      return block
    },
    [date, data.settings.snapMinutes, update],
  )

  const addQuickBlock = useCallback(
    (track: Track, durationMinutes = 10) => {
      const start = findNextFreeSlot(
        data.blocks,
        date,
        track,
        date === today ? currentMinutes : 9 * 60,
        durationMinutes,
        data.settings.snapMinutes,
      )
      const block = addBlock({
        track,
        title: track === 'actual' ? 'Logged activity' : 'New 10-minute block',
        startMinutes: start,
        durationMinutes,
        source: 'manual',
      })
      showToast(
        track === 'actual'
          ? `Logged a ${durationMinutes}-minute actual block.`
          : `Added a ${durationMinutes}-minute planned block.`,
      )
      return block
    },
    [addBlock, currentMinutes, data.blocks, data.settings.snapMinutes, date, showToast, today],
  )

  const patchBlock = useCallback(
    (id: string, patch: Partial<TimeBlock>) => {
      update((current) => ({
        ...current,
        blocks: current.blocks.map((block) => (block.id === id ? touchBlock(block, patch) : block)),
      }))
    },
    [update],
  )

  const deleteBlock = useCallback(
    (id: string) => {
      update((current) => ({
        ...current,
        blocks: current.blocks
          .filter((block) => block.id !== id)
          .map((block) => (block.plannedBlockId === id ? { ...block, plannedBlockId: undefined } : block)),
      }))
      setSelectedId((current) => (current === id ? null : current))
      showToast('Block deleted.')
    },
    [showToast, update],
  )

  const setStatus = useCallback(
    (id: string, status: BlockStatus) => {
      patchBlock(id, { status })
    },
    [patchBlock],
  )

  const logPlannedAsActual = useCallback(
    (plannedId: string) => {
      const planned = data.blocks.find((block) => block.id === plannedId)
      if (!planned || planned.track !== 'planned') return
      const existing = actualForPlanned(data.blocks, plannedId)
      update((current) => {
        const blocks = current.blocks.map((block) =>
          block.id === plannedId ? touchBlock(block, { status: 'done' }) : block,
        )
        if (existing) return { ...current, blocks }
        const actual = createBlock({
          date: planned.date,
          track: 'actual',
          title: planned.title,
          startMinutes: planned.startMinutes,
          durationMinutes: planned.durationMinutes,
          status: 'done',
          plannedBlockId: planned.id,
          source: 'log',
          exact: true,
        })
        return { ...current, blocks: [...blocks, actual] }
      })
      showToast(`Logged “${planned.title}” as actual.`)
    },
    [data.blocks, showToast, update],
  )

  const applyParsedDraft = useCallback(
    (draft: ParsedBlockDraft) => {
      const block = addBlock({
        track: draft.track,
        title: draft.title,
        startMinutes: draft.startMinutes,
        durationMinutes: draft.durationMinutes,
        source: 'parser',
        status: draft.track === 'actual' ? 'done' : 'open',
        exact: true,
        select: false,
      })
      showToast(draft.explanation)
      return block
    },
    [addBlock, showToast],
  )

  const addCoachStarter = useCallback(
    (result: CoachResult) => {
      const start = findNextFreeSlot(
        data.blocks,
        date,
        'planned',
        result.startMinutes,
        result.starterMinutes,
        data.settings.snapMinutes,
      )
      const block = addBlock({
        track: 'planned',
        title: result.starterTitle,
        startMinutes: start,
        durationMinutes: result.starterMinutes,
        source: 'coach',
        notes: `Unstick: ${result.task}`,
        select: false,
      })
      showToast('Added a 10-minute starter to the planned track.')
      return block
    },
    [addBlock, data.blocks, data.settings.snapMinutes, date, showToast],
  )

  const saveReflection = useCallback(
    (answers: DayReflection['answers']) => {
      const saved: DayReflection = {
        date,
        answers,
        plannedMinutes: summary.plannedMinutes,
        actualMinutes: summary.actualMinutes,
        completionRate: summary.completionRate,
        savedAt: new Date().toISOString(),
      }
      update((current) => ({
        ...current,
        reflections: { ...current.reflections, [date]: saved },
      }))
      showToast('Reflection saved for this date.')
    },
    [date, showToast, summary, update],
  )

  const setZoom = useCallback(
    (zoom: ZoomLevel) => {
      update((current) => ({ ...current, settings: { ...current.settings, zoom } }))
    },
    [update],
  )

  const setSnap = useCallback(
    (snapMinutes: SnapMinutes) => {
      update((current) => ({ ...current, settings: { ...current.settings, snapMinutes } }))
    },
    [update],
  )

  const clearSample = useCallback(() => {
    update((current) => clearSampleDay(current, todayISO()))
    showToast('Sample day cleared.')
  }, [showToast, update])

  const restoreSample = useCallback(() => {
    const todayDate = todayISO()
    update((current) => ({
      ...current,
      blocks: [...current.blocks.filter((block) => block.source !== 'sample'), ...createSampleDay(todayDate)],
      sampleSeeded: true,
      sampleCleared: false,
    }))
    setDate(todayDate)
    showToast('Sample day restored.')
  }, [showToast, update])

  return {
    data,
    date,
    setDate,
    goToday: () => setDate(todayISO()),
    goPrev: () => setDate((current) => addDaysISO(current, -1)),
    goNext: () => setDate((current) => addDaysISO(current, 1)),
    dayBlocks,
    summary,
    selected,
    selectedId,
    setSelectedId,
    reflection,
    today,
    currentMinutes,
    toast,
    provider,
    hostedModels,
    modelChoice,
    setModelChoice,
    addBlock,
    addQuickBlock,
    patchBlock,
    deleteBlock,
    setStatus,
    logPlannedAsActual,
    applyParsedDraft,
    addCoachStarter,
    saveReflection,
    setZoom,
    setSnap,
    clearSample,
    restoreSample,
    showToast,
    hasSample: data.blocks.some((block) => block.source === 'sample'),
  }
}

export type CalendarController = ReturnType<typeof useCalendar>
