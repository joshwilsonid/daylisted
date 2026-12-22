import { useState } from 'react'
import { useCalendar } from './state/useCalendar'
import { AgentBar } from './ui/AgentBar'
import { BlockEditor } from './ui/BlockEditor'
import { DayTimeline } from './ui/DayTimeline'
import { HeaderBar } from './ui/HeaderBar'
import { ReflectionPanel } from './ui/ReflectionPanel'

export default function App() {
  const calendar = useCalendar()
  const [mode, setMode] = useState<'day' | 'reflect'>('day')

  return (
    <div className="flex h-screen flex-col bg-paper text-ink">
      <HeaderBar calendar={calendar} mode={mode} onModeChange={setMode} />
      {mode === 'day' ? (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <DayTimeline calendar={calendar} />
          {calendar.selected ? (
            <div className="absolute top-14 right-3 z-20 max-h-[calc(100%-4.5rem)] w-[min(100%-1.5rem,22rem)] overflow-auto shadow-lg">
              <BlockEditor calendar={calendar} />
            </div>
          ) : null}
        </div>
      ) : (
        <ReflectionPanel calendar={calendar} />
      )}
      <AgentBar calendar={calendar} />
      {calendar.toast ? (
        <div
          className="fixed bottom-28 left-1/2 z-30 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-surface shadow-lg"
          data-testid="toast"
        >
          {calendar.toast.text}
        </div>
      ) : null}
    </div>
  )
}
