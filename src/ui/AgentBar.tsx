import { useEffect, useRef, useState, type FormEvent } from 'react'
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

export function AgentBar({ calendar }: AgentBarProps) {
  const [listening, setListening] = useState(false)
  const [typing, setTyping] = useState(() => getSpeechRecognition() == null)
  const [draft, setDraft] = useState('')
  const [transcript, setTranscript] = useState('')
  const [reply, setReply] = useState('Tap the mic and tell me what to plan, log, or unstick.')
  const [busy, setBusy] = useState(false)
  const [voiceAvailable] = useState(() => getSpeechRecognition() != null)
  const [pendingCoach, setPendingCoach] = useState<CoachResult | null>(null)
  const [reflection, setReflection] = useState<ReflectionSession | null>(null)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const finalTranscriptRef = useRef('')
  const speakRepliesRef = useRef(true)

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort()
      stopSpeaking()
    }
  }, [])

  function say(text: string, fromVoice: boolean) {
    setReply(text)
    if (fromVoice && speakRepliesRef.current) speak(text)
  }

  async function handleUtterance(raw: string, fromVoice: boolean) {
    const text = raw.trim()
    if (!text || busy) return
    setBusy(true)
    setTranscript(text)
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

  function startListening() {
    const Recognition = getSpeechRecognition()
    if (!Recognition) {
      setTyping(true)
      say('Voice is not available in this browser. Type instead.', false)
      return
    }

    stopSpeaking()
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
      setTranscript((finalTranscriptRef.current || interim).trim())
    }
    recognition.onerror = (event) => {
      setListening(false)
      if (event.error === 'not-allowed') {
        setTyping(true)
        say('Microphone permission was blocked. You can type instead.', false)
        return
      }
      if (event.error !== 'aborted' && event.error !== 'no-speech') {
        say('I could not hear that. Try the mic again, or type.', false)
      }
    }
    recognition.onend = () => {
      setListening(false)
      const heard = finalTranscriptRef.current.trim()
      if (heard) void handleUtterance(heard, true)
    }
    recognitionRef.current = recognition
    setListening(true)
    setTranscript('')
    recognition.start()
  }

  function stopListening() {
    recognitionRef.current?.stop()
  }

  function onTypeSubmit(event: FormEvent) {
    event.preventDefault()
    void handleUtterance(draft, false)
  }

  return (
    <div className="border-t border-line bg-surface px-4 py-3" data-testid="agent-bar">
      <div className="mx-auto flex max-w-5xl flex-col gap-2">
        <div className="flex items-start gap-3">
          <button
            type="button"
            className={`grid h-14 w-14 shrink-0 place-items-center rounded-full text-sm font-semibold text-white shadow-sm ${
              listening ? 'bg-now' : 'bg-accent'
            }`}
            onClick={() => (listening ? stopListening() : startListening())}
            aria-label={listening ? 'Stop listening' : 'Talk to Daylisted'}
            data-testid="agent-mic"
          >
            {listening ? 'Stop' : 'Mic'}
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
              {listening ? 'Listening' : busy ? 'Working' : voiceAvailable ? 'Voice agent' : 'Agent'}
            </div>
            <p className="mt-0.5 text-sm leading-5" data-testid="agent-reply">
              {listening ? transcript || 'Listening…' : reply}
            </p>
            {pendingCoach ? (
              <div className="mt-2 flex gap-2">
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
          <button
            type="button"
            className="rounded-full border border-line px-3 py-2 text-xs text-muted"
            onClick={() => setTyping((open) => !open)}
            data-testid="agent-type-toggle"
          >
            {typing ? 'Hide typing' : 'Type'}
          </button>
        </div>

        {typing ? (
          <form onSubmit={onTypeSubmit} className="flex gap-2 pl-[68px]">
            <input
              id="nl-input"
              data-testid="nl-input"
              className="min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 py-2 text-sm outline-none placeholder:text-muted"
              placeholder='Type to the agent, like “plan 10m outline at 3pm” or “I’m stuck on the weekly update”'
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            <button
              type="submit"
              className="rounded-xl bg-ink px-4 py-2 text-sm text-surface disabled:opacity-50"
              disabled={busy || draft.trim() === ''}
              data-testid="nl-submit"
            >
              Send
            </button>
          </form>
        ) : null}
      </div>
    </div>
  )
}
