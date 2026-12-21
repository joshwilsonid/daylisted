export type Track = 'planned' | 'actual'

export type BlockStatus = 'open' | 'done' | 'skipped'

export type SnapMinutes = 10 | 15 | 30 | 60

export type ZoomLevel = 0 | 1 | 2 | 3

export type BlockSource = 'manual' | 'parser' | 'coach' | 'sample' | 'log'

export interface TimeBlock {
  id: string
  date: string
  track: Track
  title: string
  startMinutes: number
  durationMinutes: number
  status: BlockStatus
  plannedBlockId?: string
  notes?: string
  source: BlockSource
  createdAt: string
  updatedAt: string
}

export interface ReflectionAnswer {
  question: string
  answer: string
}

export interface DayReflection {
  date: string
  answers: ReflectionAnswer[]
  plannedMinutes: number
  actualMinutes: number
  completionRate: number
  savedAt: string
}

export interface AppSettings {
  zoom: ZoomLevel
  snapMinutes: SnapMinutes
}

export interface AppData {
  version: 1
  blocks: TimeBlock[]
  reflections: Record<string, DayReflection>
  settings: AppSettings
  sampleSeeded: boolean
  sampleCleared: boolean
}

export interface DaySummary {
  date: string
  plannedMinutes: number
  actualMinutes: number
  plannedCount: number
  doneCount: number
  skippedCount: number
  openCount: number
  completionRate: number
  unplannedActualMinutes: number
  gapMinutes: number
}

export const SNAP_OPTIONS: SnapMinutes[] = [10, 15, 30, 60]

export const DURATION_PRESETS = [10, 15, 30, 60] as const

export const ZOOM_PX_PER_MINUTE = [1.5, 2.3, 3.4, 4.8] as const

export const DAY_MINUTES = 24 * 60

export const MIN_DURATION = 10
