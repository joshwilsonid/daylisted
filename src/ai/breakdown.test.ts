import { describe, expect, it } from 'vitest'
import { buildBreakdownPrompt, parseBreakdownReply } from './breakdown'

describe('AI breakdown', () => {
  it('keeps steps within level 3 and rounds lengths to 5 minutes', () => {
    const reply = JSON.stringify({
      steps: [
        { title: ' Plan the page ', minutes: 12, steps: [{ title: 'Sketch', minutes: 3, steps: [{ title: 'too deep' }] }] },
        { title: '', minutes: 5, steps: [] },
        { title: 'Ship it', minutes: 'soon', steps: [] },
      ],
    })
    expect(parseBreakdownReply(reply, 1)).toEqual([
      { title: 'Plan the page', minutes: 10, steps: [{ title: 'Sketch', minutes: 5, steps: [] }] },
      { title: 'Ship it', minutes: 15, steps: [] },
    ])
    // A level 2 activity can only gain level 3 steps, with nothing under them.
    expect(parseBreakdownReply(reply, 2)[0].steps).toEqual([])
  })

  it('says how deep to go and what already exists', () => {
    const prompt = buildBreakdownPrompt({ title: 'Design', level: 2, parents: ['Build app'], existing: ['Sketch'] })
    expect(prompt).toContain('"Build app"')
    expect(prompt).toContain('"Sketch"')
    expect(prompt).toContain('empty steps list')
  })
})
