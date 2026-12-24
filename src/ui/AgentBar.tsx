import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { classifyUtterance, findPlannedTitle } from '../ai/agent'
import type { CoachResult } from '../ai/types'
import type { AssistantUndo } from '../domain/assistantActions'
import { formatClock, formatLongDate } from '../domain/time'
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
  /** Set when this reply changed the calendar and can still be undone. */
  undo?: AssistantUndo
  undone?: boolean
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

  function pushMessage(role: ChatMessage['role'], text: string, undo?: AssistantUndo) {
    setMessages((current) => [...current, { id: nextId.current++, role, text, ...(undo ? { undo } : {}) }])
  }

  function say(text: string, fromVoice: boolean, undo?: AssistantUndo) {
    pushMessage('agent', text, undo)
    if (fromVoice && speakRepliesRef.current) speak(text)
  }

  function undoMessage(message: ChatMessage) {
    if (!message.undo || message.undone) return
    calendar.undoAssistant(message.undo)
    setMessages((current) => current.map((item) => (item.id === message.id ? { ...item, undone: true } : item)))
  }

  /** Hosted model: the assistant reads the calendar and the chat, then makes the changes. */
  async function runAssistant(text: string, fromVoice: boolean) {
    const assist = calendar.provider.assist?.bind(calendar.provider)
    if (!assist) return
    const history = messages.map((message) => ({
      role: message.role === 'user' ? ('user' as const) : ('assistant' as const),
      text: message.undone ? `${message.text} (the user undid this)` : message.text,
    }))
    let result
    try {
      result = await assist({
        today: calendar.today,
        viewing: calendar.date,
        nowMinutes: calendar.currentMinutes,
        blocks: calendar.data.blocks,
        plan: calendar.data.plan ?? [],
        history,
        message: text,
      })
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : 'The request failed.'
      say(`I couldn't reach the assistant, so nothing changed. ${reason}`, fromVoice)
      return
    }
    const undo = calendar.applyAssistant(result.actions) ?? undefined
    let reply = result.reply || (undo ? 'Done.' : 'I didn’t change anything.')
    if (result.rejected > 0) {
      reply += ` (${result.rejected === 1 ? 'One change' : `${result.rejected} changes`} couldn’t be made.)`
    }
    say(reply, fromVoice, undo)
  }

  async function reflectFromMenu() {
    if (busy) return
    setBusy(true)
    pushMessage('user', 'Reflect on today')
    try {
      await startReflection(false)
    } finally {
      setBusy(false)
    }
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

      if (calendar.provider.assist) {
        await runAssistant(text, fromVoice)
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
          say(`I could not find an activity called ${intent.title}.`, fromVoice)
          return
        }
        calendar.setStatus(block.id, 'done')
        say(`Marked ${block.title} done.`, fromVoice)
        return
      }

      if (intent.type === 'empty') return

      const parsed = await calendar.provider.parseInput(text, {
        date: calendar.date,
        today: calendar.today,
        nowMinutes: calendar.currentMinutes,
        snapMinutes: calendar.data.settings.snapMinutes,
      })
      if (!parsed.ok || !parsed.draft) {
        say(parsed.error ?? 'I could not turn that into an activity.', fromVoice)
        return
      }
      const onDay = parsed.draft.date && parsed.draft.date !== calendar.date ? ` on ${formatLongDate(parsed.draft.date)}` : ''
      calendar.applyParsedDraft(parsed.draft)
      const when = `${formatClock(parsed.draft.startMinutes)}${onDay}`
      say(
        parsed.draft.track === 'actual'
          ? `Logged ${parsed.draft.durationMinutes} minutes of ${parsed.draft.title}, ending around ${formatClock(parsed.draft.startMinutes + parsed.draft.durationMinutes)}${onDay}.`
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
    <div className="pt-3" data-testid="agent-bar">
      <div className="flex flex-col gap-2">
        {/* The conversation shows above the composer once there is one; nothing until then. */}
        <div
          ref={threadRef}
          className={`timeline-scroll ${messages.length ? 'flex' : 'hidden'} max-h-60 min-h-12 flex-col gap-1.5 overflow-auto rounded-2xl border border-line bg-surface px-3 py-2`}
          data-testid="agent-thread"
        >
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <p
                  className={`max-w-[85%] cursor-text select-text rounded-2xl px-3 py-1.5 text-sm leading-5 ${
                    message.role === 'user' ? 'bg-ink text-surface' : 'bg-paper text-ink'
                  }`}
                  data-testid={message.role === 'agent' && message.id === latestAgent?.id ? 'agent-reply' : undefined}
                >
                  {message.text}
                </p>
                {message.undo ? (
                  <button
                    type="button"
                    className="ml-1.5 self-end rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:bg-raised hover:text-ink disabled:opacity-50 disabled:hover:bg-transparent"
                    onClick={() => undoMessage(message)}
                    disabled={message.undone}
                    data-testid="agent-undo"
                  >
                    {message.undone ? 'Undone' : 'Undo'}
                  </button>
                ) : null}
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

        <form
          ref={composerRef}
          onSubmit={onSubmit}
          className="rounded-3xl border border-line bg-raised px-3 pb-2.5 pt-3 shadow-[0_8px_30px_rgba(0,0,0,0.35)]"
        >
          <textarea
            id="nl-input"
            data-testid="nl-input"
            rows={1}
            className="mb-3 max-h-24 min-h-7 w-full resize-none bg-transparent text-[15px] leading-6 text-ink outline-none placeholder:text-muted"
            placeholder={
              listening || dictating
                ? 'Listening…'
                : busy
                  ? 'Working…'
                  : 'Plan, log, or get unstuck'
            }
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="flex items-center gap-1">
            <div className="relative shrink-0" data-menu-root>
              <button
                type="button"
                className="grid h-8 w-8 place-items-center rounded-full bg-surface text-ink"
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
                <div className="absolute bottom-10 left-0 z-30 w-52 rounded-2xl border border-line bg-raised p-1 shadow-2xl">
                  <MenuItem
                    label="Plan 5 minutes"
                    onClick={() => {
                      calendar.addQuickBlock('planned', 5)
                      setPlusOpen(false)
                    }}
                  />
                  <MenuItem
                    label="Log 5 minutes"
                    onClick={() => {
                      calendar.addQuickBlock('actual', 5)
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
                      void reflectFromMenu()
                    }}
                  />
                </div>
              ) : null}
            </div>

            <div className="relative ml-auto min-w-0" data-menu-root>
              <button
                type="button"
                className="flex max-w-full items-center gap-1 rounded-full px-1 py-1 text-[13px] text-ink"
                title={modelLabel(calendar)}
                data-testid="agent-model"
                onClick={() => {
                  setModelOpen((open) => !open)
                  setPlusOpen(false)
                }}
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-accent" />
                <span className="truncate">{modelLabel(calendar)}</span>
                <ChevronIcon />
              </button>
              {modelOpen ? (
                <div className="absolute bottom-10 right-0 z-30 w-56 rounded-2xl border border-line bg-raised p-1 shadow-2xl">
                  <button
                    type="button"
                    className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-surface"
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
                      className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-surface"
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
              className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${
                dictating ? 'bg-surface text-now' : 'bg-surface text-ink'
              }`}
              aria-label={dictating ? 'Stop dictation' : 'Dictate'}
              data-testid="agent-dictate"
              onClick={() => (dictating ? stopRecognition() : startRecognition('dictate'))}
            >
              <MicIcon />
            </button>
            <button
              type="button"
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                listening ? 'bg-now text-white' : 'bg-accent text-accent-ink'
              }`}
              aria-label={listening ? 'Stop voice mode' : 'Start voice mode'}
              data-testid="agent-mic"
              onClick={() => (listening ? stopRecognition() : startRecognition('voice'))}
            >
              <WaveIcon />
            </button>
            <button
              type="submit"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-surface disabled:bg-surface disabled:text-muted"
              aria-label="Send"
              title="Send (Enter)"
              data-testid="nl-submit"
              disabled={busy || draft.trim() === ''}
            >
              <SendIcon />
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
    <button type="button" className="block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-surface" onClick={onClick}>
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
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" className="shrink-0">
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

function SendIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
