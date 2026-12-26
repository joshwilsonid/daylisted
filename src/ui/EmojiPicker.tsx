import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { emojisFor, loadEmojis, MAX_EMOJIS, searchEmojis, splitEmojis, type EmojiChoice } from '../domain/emoji'

const WIDTH = 304

/** The emojis before a title: click them to choose others. Without `onChange` they are only shown. */
export function EmojiButton({ title, chosen, onChange }: { title: string; chosen?: string; onChange?: (emoji: string | null) => void }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const shown = emojisFor(title, chosen)
  if (!onChange) return <span aria-hidden className="py-1 text-xl">{shown}</span>
  const open = () => {
    const box = button.current!.getBoundingClientRect()
    setAt({ left: Math.max(8, Math.min(box.left, window.innerWidth - WIDTH - 8)), top: Math.max(8, Math.min(box.bottom + 4, window.innerHeight - 340)) })
  }
  const close = () => {
    setAt(null)
    button.current?.focus()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="shrink-0 rounded-lg px-1 py-1 text-xl hover:bg-raised-hover"
        onClick={() => (at ? close() : open())}
        aria-label="Change emojis"
        aria-expanded={Boolean(at)}
        title="Change emojis"
        data-testid="edit-emojis"
      >
        {shown || <span className="text-muted">☺︎</span>}
      </button>
      {at ? <Picker at={at} button={button} emojis={splitEmojis(shown)} automatic={chosen === undefined} onChange={onChange} onClose={close} onLeave={() => setAt(null)} /> : null}
    </>
  )
}

function Picker({
  at,
  button,
  emojis,
  automatic,
  onChange,
  onClose,
  onLeave,
}: {
  at: { left: number; top: number }
  button: RefObject<HTMLButtonElement | null>
  emojis: string[]
  automatic: boolean
  onChange: (emoji: string | null) => void
  onClose: () => void
  /** Pressed somewhere else: closes without taking the focus back. */
  onLeave: () => void
}) {
  const [slot, setSlot] = useState(0)
  const [search, setSearch] = useState('')
  // The familiar ones until the full set is in.
  const [all, setAll] = useState<EmojiChoice[] | undefined>(undefined)
  useEffect(() => {
    let gone = false
    loadEmojis().then(
      (loaded) => {
        if (!gone) setAll(loaded)
      },
      () => {},
    )
    return () => {
      gone = true
    }
  }, [])
  const box = useRef<HTMLDivElement>(null)
  const leave = useRef(onLeave)
  useEffect(() => {
    leave.current = onLeave
  })
  useEffect(() => {
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!box.current?.contains(target) && !button.current?.contains(target)) leave.current()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [button])
  // The one picked goes in the marked place, and the next pick in the other.
  const put = (picked: string[]) => {
    const next = [...emojis]
    let place = Math.min(slot, next.length)
    for (const emoji of picked.slice(0, MAX_EMOJIS)) {
      next[place] = emoji
      place = (place + 1) % MAX_EMOJIS
    }
    setSlot(place)
    setSearch('')
    onChange(next.slice(0, MAX_EMOJIS).join(''))
  }
  const found = useMemo(() => searchEmojis(search, all), [search, all])
  return (
    <div
      ref={box}
      className="fixed z-[90] rounded-2xl border border-line bg-raised p-3 shadow-2xl"
      style={{ ...at, width: WIDTH }}
      role="dialog"
      aria-label="Choose emojis"
      onKeyDown={(event) => {
        // Only this closes, not the card behind it.
        if (event.key === 'Escape') {
          event.stopPropagation()
          onClose()
        }
      }}
      data-testid="emoji-picker"
    >
      <div className="flex items-center gap-2">
        {Array.from({ length: MAX_EMOJIS }, (_, index) => (
          <span key={index} className="group/slot relative">
            <button
              type="button"
              className={`grid h-10 w-10 place-items-center rounded-lg border bg-surface text-xl ${Math.min(slot, emojis.length) === index ? 'border-accent' : 'border-line'}`}
              onClick={() => setSlot(index)}
              aria-label={`Emoji ${index + 1}${emojis[index] ? `: ${emojis[index]}` : ', empty'}`}
              aria-pressed={Math.min(slot, emojis.length) === index}
              data-testid={`emoji-slot-${index}`}
            >
              {emojis[index] ?? <span className="text-sm text-muted">+</span>}
            </button>
            {emojis[index] ? (
              <button
                type="button"
                className="absolute -top-1.5 -right-1.5 grid h-4 w-4 place-items-center rounded-full border border-line bg-raised text-[10px] leading-none text-muted hover:text-ink"
                onClick={() => {
                  setSlot(index)
                  onChange(emojis.filter((_, other) => other !== index).join(''))
                }}
                aria-label={`Remove ${emojis[index]}`}
                data-testid={`emoji-remove-${index}`}
              >
                ×
              </button>
            ) : null}
          </span>
        ))}
        <button
          type="button"
          className="ml-auto rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-ink disabled:opacity-50 disabled:hover:text-muted"
          onClick={() => onChange(null)}
          disabled={automatic}
          title="Pick them from the title"
          data-testid="emoji-automatic"
        >
          Automatic
        </button>
      </div>
      <input
        autoFocus
        className="mt-3 w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink placeholder:text-muted"
        placeholder="Search, or type any emoji"
        value={search}
        onChange={(event) => {
          // An emoji typed, pasted or put in from the system's own picker is used straight away.
          const typed = splitEmojis(event.target.value)
          if (typed.length) put(typed)
          else setSearch(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          if (search.trim() && found[0]) put([found[0]])
          else if (!search.trim()) onClose()
        }}
        aria-label="Search emojis"
        data-testid="emoji-search"
      />
      <div className="timeline-scroll mt-2 grid max-h-44 grid-cols-8 gap-0.5 overflow-y-auto">
        {found.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="grid h-8 w-8 place-items-center rounded-lg text-lg hover:bg-raised-hover"
            onClick={() => put([emoji])}
            aria-label={`Use ${emoji}`}
            data-testid={`emoji-${emoji}`}
          >
            {emoji}
          </button>
        ))}
      </div>
      {found.length ? null : <p className="py-2 text-xs text-muted">None found. You can type or paste any emoji above.</p>}
    </div>
  )
}
