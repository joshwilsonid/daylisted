/**
 * How each tier looks in lists: greys with a light edge (status colours stay free for status).
 * Level 1 is the strongest and lightest card; each level down is quieter, darker and indented more.
 */
export function tierRowClass(level: number): string {
  if (level <= 1) return 'border-l-4 border-l-accent bg-tier-1'
  if (level === 2) return 'border-l-4 border-l-accent/50 bg-tier-2'
  // Level 3: an outline, not a card.
  return 'border border-line border-l-4 border-l-accent/25 bg-transparent'
}

/** Indent per level, in pixels. */
export const TIER_INDENT = 22

/** What each level is called, everywhere: level 1 Goal, level 2 Milestone, level 3 Step. */
export const TIER_NAMES = ['', 'Goal', 'Milestone', 'Step']
export const tierName = (level: number) => TIER_NAMES[level] ?? 'Step'
