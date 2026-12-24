/** Goal colours, in the order of the picker's rows. */
const GOAL_COLOURS = [
  '#d0587e', '#ef6c3b', '#e4c441', '#3f9b5a', '#7986cb', '#b05cd0',
  '#e95f7b', '#f28a35', '#c0ca33', '#33a68f', '#8e98d9', '#a1887f',
  '#e2553a', '#f5a623', '#7cb342', '#4fa3e8', '#b39ddb', '#8a8a8a',
  '#e88078', '#f6bf26', '#5fb878', '#6b8afd', '#a77bca', '#a79b8e',
]

/**
 * A colour: a swatch, none, or any colour with +. `inherited` is what "none" means for a milestone or
 * step (its goal's colour), shown in the none button.
 */
export function ColourPicker({
  value,
  inherited,
  onChange,
}: {
  value?: string
  inherited?: string
  onChange: (color: string | null) => void
}) {
  const custom = value && !GOAL_COLOURS.includes(value) ? value : null
  const swatch = (color: string, label: string) => (
    <button
      key={color}
      type="button"
      className="grid h-8 w-8 place-items-center rounded-full text-on-light hover:scale-110"
      style={{ background: color }}
      onClick={() => onChange(color)}
      aria-label={label}
      aria-pressed={value === color}
      title={label}
      data-testid={`goal-colour-${color}`}
    >
      {value === color ? <CheckMark /> : null}
    </button>
  )
  return (
    <div className="grid w-fit grid-cols-6 gap-2" role="group" aria-label="Goal colour">
      {GOAL_COLOURS.map((color) => swatch(color, `Colour ${color}`))}
      <button
        type="button"
        className={`grid h-8 w-8 place-items-center rounded-full border text-xs text-muted hover:text-ink ${value ? 'border-line' : 'border-ink'}`}
        style={inherited ? { background: inherited } : undefined}
        onClick={() => onChange(null)}
        aria-label={inherited ? 'Same as its goal' : 'No colour'}
        aria-pressed={!value}
        title={inherited ? 'Same as its goal' : 'No colour'}
        data-testid="goal-colour-none"
      >
        {value ? '∅' : <CheckMark />}
      </button>
      {custom ? swatch(custom, 'Your colour') : null}
      <label
        className="grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-raised text-lg text-muted hover:text-ink"
        title="Pick any colour"
      >
        +
        <input
          type="color"
          className="sr-only"
          value={value ?? '#7986cb'}
          onChange={(event) => onChange(event.target.value)}
          aria-label="Pick any colour"
          data-testid="goal-colour-custom"
        />
      </label>
    </div>
  )
}

function CheckMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
