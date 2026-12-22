import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { classifyUtterance, findPlannedTitle } from '../ai/agent'
import type { CoachResult } from '../ai/types'
import { formatClock } from '../domain/time'
import { formatMinutes, formatRate } from '../domain/stats'
import type { CalendarController } from '../state/useCalendar'
import { getSpeechRecognition, speak, stopSpeaking, type SpeechRecognitionLike } from './speech'

interface AgentBarProps {
  calendar: CalendarController
}

interface ReflectionSession {
  questions: string[]
  answers: string[]
  index: number
}

interface ChatMessage {
  id: number
  role: 'user' | 'agent'
  text: string
}

export function AgentBar({ calendar }: AgentBarProps) {
  const [listening, setListening] = useState(false)
  const [dictating, setDictating] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingCoach, setPendingCoach] = useState<CoachResult | null>(null)
  const [reflection, setReflection] = useState<ReflectionSession | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [plusOpen, setPlusOpen] = useState(false)
  const [modelOpen, setModelOpen] = useState(false)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const finalTranscriptRef = useRef('')
  const speakRepliesRef = useRef(true)
  const threadRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLFormElement>(null)
  const nextId = useRef(1)

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort()
      stopSpeaking()
    }
  }, [])

  useEffect(() => {
    if (!plusOpen && !modelOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && composerRef.current?.contains(target)) {
        const element = target instanceof Element ? target : target.parentElement
        if (element?.closest('[data-menu-root]')) return
      }
      setPlusOpen(false)
      setModelOpen(false)
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPlusOpen(false)
        setModelOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [plusOpen, modelOpen])

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight })
  }, [messages, pendingCoach])

  function pushMessage(role: ChatMessage['role'], text: string) {
    setMessages((current) => [...current, { id: nextId.current++, role, text }])
  }

  function say(text: string, fromVoice: boolean) {
    pushMessage('agent', text)
    if (fromVoice && speakRepliesRef.current) speak(text)
  }

  async function handleUtterance(raw: string, fromVoice: boolean) {
    const text = raw.trim()
    if (!text || busy) return
    setBusy(true)
    setPlusOpen(false)
    setModelOpen(false)
    pushMessage('user', text)
    try {
      if (reflection) {
        await continueReflection(text, fromVoice)
        return
      }

      const intent = classifyUtterance(text)

      if (pendingCoach && intent.type === 'confirm') {
        calendar.addCoachStarter(pendingCoach)
        setPendingCoach(null)
        say(`Added a 10-minute starter: ${pendingCoach.starterTitle}`, fromVoice)
        return
      }

      if (intent.type === 'cancel') {
        setPendingCoach(null)
        setReflection(null)
        say('Okay. The calendar is unchanged.', fromVoice)
        return
      }

      if (intent.type === 'confirm' && !pendingCoach) {
        say('There is nothing waiting to confirm. Tell me what to plan or log.', fromVoice)
        return
      }

      if (intent.type === 'reflect') {
        await startReflection(fromVoice)
        return
      }

      if (intent.type === 'unstick') {
        if (!intent.task) {
          say('What are you stuck on? Name the task and I will make a 10-minute starter.', fromVoice)
          return
        }
        const result = await calendar.provider.coachUnstick(intent.task, {
          date: calendar.date,
          nowMinutes: calendar.currentMinutes,
          snapMinutes: calendar.data.settings.snapMinutes,
        })
        setPendingCoach(result)
        say(
          `Start with this for 10 minutes: ${result.starterTitle}. Say yes to add it around ${formatClock(result.startMinutes)}.`,
          fromVoice,
        )
        return
      }

      if (intent.type === 'log-planned') {
        const planned = calendar.dayBlocks.filter((block) => block.track === 'planned')
        const match = findPlannedTitle(
          planned.map((block) => block.title),
          intent.title,
        )
        const block = planned.find((item) => item.title === match)
        if (!block) {
          say(`I could not find a planned block called ${intent.title}.`, fromVoice)
          return
        }
        calendar.logPlannedAsActual(block.id)
        say(`Logged ${block.title} as actual.`, fromVoice)
        return
      }

      if (intent.type === 'empty') return

      const parsed = await calendar.provider.parseInput(text, {
        date: calendar.date,
        nowMinutes: calendar.currentMinutes,
        snapMinutes: calendar.data.settings.snapMinutes,
      })
      if (!parsed.ok || !parsed.draft) {
        say(parsed.error ?? 'I could not turn that into a calendar block.', fromVoice)
        return
      }
      calendar.applyParsedDraft(parsed.draft)
      const when = formatClock(parsed.draft.startMinutes)
      say(
        parsed.draft.track === 'actual'
          ? `Logged ${parsed.draft.durationMinutes} minutes of ${parsed.draft.title}, ending around ${formatClock(parsed.draft.startMinutes + parsed.draft.durationMinutes)}.`
          : `Planned ${parsed.draft.durationMinutes} minutes of ${parsed.draft.title} at ${when}.`,
        fromVoice,
      )
    } catch (caught) {
      say(caught instanceof Error ? caught.message : 'Something went wrong.', fromVoice)
    } finally {
      setBusy(false)
      setDraft('')
    }
  }

  async function startReflection(fromVoice: boolean) {
    const questions = await calendar.provider.reflectionQuestions(calendar.summary)
    setReflection({ questions, answers: [], index: 0 })
    const summary = calendar.summary
    say(
      `Today you planned ${formatMinutes(summary.plannedMinutes)} and logged ${formatMinutes(summary.actualMinutes)}, with ${formatRate(summary.completionRate)} completion. ${questions[0]}`,
      fromVoice,
    )
  }

  async function continueReflection(text: string, fromVoice: boolean) {
    if (!reflection) return
    if (classifyUtterance(text).type === 'cancel') {
      setReflection(null)
      say('Reflection cancelled.', fromVoice)
      return
    }
    const answers = [...reflection.answers, text]
    const nextIndex = reflection.index + 1
    if (nextIndex >= reflection.questions.length) {
      calendar.saveReflection(
        reflection.questions.map((question, index) => ({
          question,
          answer: answers[index] ?? '',
        })),
      )
      setReflection(null)
      say('Reflection saved for this date.', fromVoice)
      return
    }
    setReflection({ ...reflection, answers, index: nextIndex })
    say(reflection.questions[nextIndex] ?? 'Anything else?', fromVoice)
  }

  function startRecognition(mode: 'dictate' | 'voice') {
    const Recognition = getSpeechRecognition()
    if (!Recognition) {
      say('Voice is not available in this browser. Type instead.', false)
      return
    }

    stopSpeaking()
    recognitionRef.current?.abort()
    const recognition = new Recognition()
    recognition.continuous = false
    recognition.interimResults = true
    recognition.lang = 'en-US'
    finalTranscriptRef.current = ''
    recognition.onresult = (event) => {
      let interim = ''
      let finalText = ''
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        const piece = result?.[0]?.transcript ?? ''
        if (result?.isFinal) finalText += piece
        else interim += piece
      }
      if (finalText) finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalText}`.trim()
      const heard = (finalTranscriptRef.current || interim).trim()
      if (mode === 'dictate') setDraft(heard)
    }
    recognition.onerror = (event) => {
      setListening(false)
      setDictating(false)
      if (event.error === 'not-allowed') {
        say('Microphone permission was blocked. You can type instead.', false)
        return
      }
      if (event.error !== 'aborted' && event.error !== 'no-speech') {
        say('I could not hear that. Try again, or type.', false)
      }
    }
    recognition.onend = () => {
      setListening(false)
      setDictating(false)
      const heard = finalTranscriptRef.current.trim()
      if (mode === 'voice' && heard) void handleUtterance(heard, true)
      if (mode === 'dictate' && heard) setDraft(heard)
    }
    recognitionRef.current = recognition
    setListening(mode === 'voice')
    setDictating(mode === 'dictate')
    recognition.start()
  }

  function stopRecognition() {
    recognitionRef.current?.stop()
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    void handleUtterance(draft, false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void handleUtterance(draft, false)
    }
  }

  const latestAgent = [...messages].reverse().find((message) => message.role === 'agent')

  return (
    <div className="bg-paper px-4 pb-4 pt-2" data-testid="agent-bar">
      <div className="mx-auto flex max-w-3xl flex-col gap-2">
        {messages.length > 0 ? (
          <div
            ref={threadRef}
            className="flex max-h-40 flex-col gap-1.5 overflow-auto rounded-2xl border border-line bg-surface px-3 py-2"
            data-testid="agent-thread"
          >
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <p
                  className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-sm leading-5 ${
                    message.role === 'user' ? 'bg-ink text-surface' : 'bg-paper text-ink'
                  }`}
                  data-testid={message.role === 'agent' && message.id === latestAgent?.id ? 'agent-reply' : undefined}
                >
                  {message.text}
                </p>
              </div>
            ))}
            {pendingCoach ? (
              <div className="mt-1 flex gap-2">
                <button
                  type="button"
                  className="rounded-full bg-ink px-3 py-1 text-xs text-surface"
                  onClick={() => void handleUtterance('yes', false)}
                  data-testid="agent-confirm"
                >
                  Add starter
                </button>
                <button
                  type="button"
                  className="rounded-full border border-line px-3 py-1 text-xs"
                  onClick={() => void handleUtterance('cancel', false)}
                >
                  Not now
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        <form
          ref={composerRef}
          onSubmit={onSubmit}
          className="rounded-[28px] border border-[#e6e1d8] bg-white px-4 pb-3 pt-4 shadow-[0_8px_30px_rgba(28,25,21,0.06)]"
        >
          <textarea
            id="nl-input"
            data-testid="nl-input"
            rows={1}
            className="mb-3 max-h-24 min-h-7 w-full resize-none bg-transparent text-[17px] leading-6 text-ink outline-none placeholder:text-[#9a958c]"
            placeholder={
              listening || dictating
                ? 'Listening…'
                : busy
                  ? 'Working…'
                  : 'Ask Daylisted to plan, log, or unstick'
            }
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="flex items-center gap-2">
            <div className="relative" data-menu-root>
              <button
                type="button"
                className="grid h-9 w-9 place-items-center rounded-full bg-[#f1f0ec] text-[#5c584f]"
                aria-label="Quick actions"
                data-testid="agent-plus"
                onClick={() => {
                  setPlusOpen((open) => !open)
                  setModelOpen(false)
                }}
              >
                <PlusIcon />
              </button>
              {plusOpen ? (
                <div className="absolute bottom-11 left-0 z-30 w-52 rounded-2xl border border-line bg-white p-1 shadow-lg">
                  <MenuItem
                    label="Plan 10 minutes"
                    onClick={() => {
                      calendar.addQuickBlock('planned', 10)
                      setPlusOpen(false)
                    }}
                  />
                  <MenuItem
                    label="Log 10 minutes"
                    onClick={() => {
                      calendar.addQuickBlock('actual', 10)
                      setPlusOpen(false)
                    }}
                  />
                  <MenuItem
                    label="Unstick me"
                    onClick={() => {
                      setDraft("I'm stuck on ")
                      setPlusOpen(false)
                    }}
                  />
                  <MenuItem
                    label="Reflect on today"
                    onClick={() => {
                      setPlusOpen(false)
                      void handleUtterance('reflect on today', false)
                    }}
                  />
                </div>
              ) : null}
            </div>

            <div className="relative ml-auto" data-menu-root>
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-full px-2 py-1 text-sm text-[#3f3c36]"
                data-testid="agent-model"
                onClick={() => {
                  setModelOpen((open) => !open)
                  setPlusOpen(false)
                }}
              >
                <span className="h-2 w-2 rounded-full bg-[#3b82f6]" />
                {modelLabel(calendar)}
                <ChevronIcon />
              </button>
              {modelOpen ? (
                <div className="absolute bottom-11 right-0 z-30 w-56 rounded-2xl border border-line bg-white p-1 shadow-lg">
                  <button
                    type="button"
                    className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-paper"
                    data-testid="agent-model-local"
                    onClick={() => {
                      calendar.setModelChoice('local')
                      setModelOpen(false)
                    }}
                  >
                    <span className="text-sm">Local coach{calendar.modelChoice === 'local' ? ' · Selected' : ''}</span>
                    <span className="text-xs text-muted">On this device</span>
                  </button>
                  {calendar.hostedModels.map((model) => (
                    <button
                      key={model.id}
                      type="button"
                      className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-paper"
                      data-testid={`agent-model-${model.id}`}
                      onClick={() => {
                        calendar.setModelChoice(model.id)
                        setModelOpen(false)
                      }}
                    >
                      <span className="text-sm">
                        {model.label}
                        {calendar.modelChoice === model.id ? ' · Selected' : ''}
                      </span>
                      <span className="text-xs text-muted">{model.detail}</span>
                    </button>
                  ))}
                  {calendar.hostedModels.length === 0 ? (
                    <button
                      type="button"
                      disabled
                      className="flex w-full flex-col rounded-xl px-3 py-2 text-left disabled:opacity-50"
                      data-testid="agent-model-hosted"
                    >
                      <span className="text-sm">Smarter model</span>
                      <span className="text-xs text-muted">Add an OpenAI or Anthropic key</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <button
              type="button"
              className={`grid h-9 w-9 place-items-center rounded-full ${
                dictating ? 'bg-[#e7e4dc] text-now' : 'bg-[#f1f0ec] text-[#3f3c36]'
              }`}
              aria-label={dictating ? 'Stop dictation' : 'Dictate'}
              data-testid="agent-dictate"
              onClick={() => (dictating ? stopRecognition() : startRecognition('dictate'))}
            >
              <MicIcon />
            </button>
            <button
              type="button"
              className={`grid h-10 w-10 place-items-center rounded-full text-white ${
                listening ? 'bg-now' : 'bg-[#171717]'
              }`}
              aria-label={listening ? 'Stop voice mode' : 'Start voice mode'}
              data-testid="agent-mic"
              onClick={() => (listening ? stopRecognition() : startRecognition('voice'))}
            >
              <WaveIcon />
            </button>
            <button type="submit" className="sr-only" data-testid="nl-submit" disabled={busy || draft.trim() === ''}>
              Send
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function modelLabel(calendar: CalendarController): string {
  if (calendar.modelChoice === 'local') return 'Local coach'
  return calendar.hostedModels.find((model) => model.id === calendar.modelChoice)?.label ?? 'Local coach'
}

function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-paper" onClick={onClick}>
      {label}
    </button>
  )
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

function ChevronIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.5" y="2" width="5" height="7.5" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M3.5 8a4.5 4.5 0 0 0 9 0M8 12.5V14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  )
}

function WaveIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 6.5v3M5.5 4.5v7M8 3v10M10.5 5v6M13 6.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}
