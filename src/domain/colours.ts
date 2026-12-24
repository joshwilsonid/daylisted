/** Goal colours, in the order of the picker's rows. */
export const GOAL_COLOURS = [
  '#d0587e', '#ef6c3b', '#e4c441', '#3f9b5a', '#7986cb', '#b05cd0',
  '#e95f7b', '#f28a35', '#c0ca33', '#33a68f', '#8e98d9', '#a1887f',
  '#e2553a', '#f5a623', '#7cb342', '#4fa3e8', '#b39ddb', '#8a8a8a',
  '#e88078', '#f6bf26', '#5fb878', '#6b8afd', '#a77bca', '#a79b8e',
]

/** Given to goals in turn: easy to tell apart, and none that look like the default blue or a done grey. */
const AUTOMATIC = ['#3f9b5a', '#ef6c3b', '#b05cd0', '#e4c441', '#4fa3e8', '#d0587e', '#33a68f', '#f5a623', '#a77bca', '#7cb342', '#e2553a', '#a1887f']

/** The first colour no goal has yet, or the one used least once they've all been given out. */
export function nextGoalColour(used: string[]): string {
  const count = (colour: string) => used.filter((entry) => entry === colour).length
  return [...AUTOMATIC].sort((a, b) => count(a) - count(b))[0]
}
