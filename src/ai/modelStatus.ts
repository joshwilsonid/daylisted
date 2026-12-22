export type HostedProviderId = 'anthropic' | 'openai'
export type ModelChoice = 'local' | HostedProviderId

export interface HostedModelOption {
  id: HostedProviderId
  label: string
  detail: string
}

export interface ModelStatus {
  models: HostedModelOption[]
}

const STORAGE_KEY = 'daylisted.model'

export async function fetchModelStatus(): Promise<ModelStatus> {
  try {
    const response = await fetch('/api/model', { headers: { accept: 'application/json' } })
    if (!response.ok) return { models: [] }
    const body: unknown = await response.json()
    if (!isRecord(body) || !Array.isArray(body.models)) return { models: [] }
    const models: HostedModelOption[] = []
    for (const item of body.models) {
      if (!isRecord(item)) continue
      if (item.id !== 'anthropic' && item.id !== 'openai') continue
      if (typeof item.label !== 'string' || typeof item.detail !== 'string') continue
      models.push({ id: item.id, label: item.label, detail: item.detail })
    }
    return { models }
  } catch {
    return { models: [] }
  }
}

export function readSavedModelChoice(): ModelChoice | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    if (value === 'local' || value === 'anthropic' || value === 'openai') return value
    return null
  } catch {
    return null
  }
}

export function saveModelChoice(choice: ModelChoice): void {
  try {
    localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // Ignore storage failures; the in-memory choice still applies for this session.
  }
}

export function resolveModelChoice(saved: ModelChoice | null, models: HostedModelOption[]): ModelChoice {
  if (saved === 'local') return 'local'
  if (saved && models.some((model) => model.id === saved)) return saved
  return models[0]?.id ?? 'local'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
