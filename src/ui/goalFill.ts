import type { CSSProperties } from 'react'

/** Activities with no colour of their own or from their goal: a calm blue. Grey means done. */
const DEFAULT_FILL = '#7986cb'
/** Done activities: greyed out, whatever their colour. */
const DONE_FILL = '#3a3a3a'

function luminance(hex: string): number {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value
  const [r, g, b] = [0, 2, 4].map((at) => {
    const channel = parseInt(full.slice(at, at + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Dark or white text, whichever reads better on `hex`. */
export function inkOn(hex: string): string {
  const light = luminance(hex)
  const onDark = (1.05) / (light + 0.05)
  const onLight = (light + 0.05) / (luminance('#1f1f1f') + 0.05)
  return onLight >= onDark ? '#1f1f1f' : '#f2f2f2'
}

/**
 * The fill of an activity on the calendar: its goal's colour (a default blue without one), or grey
 * once it is done, with readable text. Now and missed are marked on top (amber outline, stripes).
 */
export function activityFill(goal: string | undefined, done = false): CSSProperties {
  if (done) return { background: DONE_FILL, color: '#b5b5b5' }
  const background = goal ?? DEFAULT_FILL
  return { background, color: inkOn(background) }
}
