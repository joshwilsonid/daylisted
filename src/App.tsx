import { useState } from 'react'
import { useCalendar } from './state/useCalendar'
import { CoachPanel } from './ui/CoachPanel'
import { DayTimeline } from './ui/DayTimeline'
import { HeaderBar } from './ui/HeaderBar'
import { InputBar } from './ui/InputBar'
import { ReflectionPanel } from './ui/ReflectionPanel'

export default function App() {
  const calendar = useCalendar()
  const [mode, setMode] = useState<'day' | 'reflect'>('day')

  return (
    <div className="flex h-screen flex-col bg-paper text-ink">
      <HeaderBar calendar={calendar} mode={mode} onModeChange={setMode} />
      {mode === 'day' ? (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <InputBar calendar={calendar} />
            <DayTimeline calendar={calendar} />
          </div>
          <CoachPanel calendar={calendar} />
        </div>
      ) : (
        <ReflectionPanel calendar={calendar} />
      )}
      {calendar.toast ? (
        <div
          className="fixed bottom-4 left-1/2 z-20 -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-surface shadow-lg"
          data-testid="toast"
        >
          {calendar.toast.text}
        </div>
      ) : null}
    </div>
  )
}
