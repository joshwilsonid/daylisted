/**
 * How each tier looks in lists: shades of the tier-badge blue (status colours stay free for status).
 * Level 1 is the strongest and lightest card; each level down is quieter, darker and indented more.
 */
export function tierRowClass(level: number): string {
  if (level <= 1) return 'border-l-4 border-l-accent bg-[#33405a]'
  if (level === 2) return 'border-l-4 border-l-accent/55 bg-[#2d3038]'
  // Level 3: an outline, not a card.
  return 'border border-[#3c4043] border-l-4 border-l-accent/30 bg-transparent'
}

/** Indent per level, in pixels. */
export const TIER_INDENT = 22

/** What each level is called, everywhere: level 1 Goal, level 2 Milestone, level 3 Step. */
export const TIER_NAMES = ['', 'Goal', 'Milestone', 'Step']
export const tierName = (level: number) => TIER_NAMES[level] ?? 'Step'
