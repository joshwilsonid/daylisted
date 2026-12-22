import { describe, expect, it } from 'vitest'
import { classifyUtterance, extractStuckTask, findPlannedTitle } from './agent'

describe('classifyUtterance', () => {
  it('routes a stuck task to the coach', () => {
    expect(classifyUtterance("I'm stuck on outlining the app")).toEqual({
      type: 'unstick',
      task: 'outlining the app',
    })
  })

  it('routes reflection requests', () => {
    expect(classifyUtterance('let us reflect on today').type).toBe('reflect')
  })

  it('keeps timed plans as calendar input', () => {
    expect(classifyUtterance('plan 10m outline app features at 3pm')).toEqual({
      type: 'calendar',
      text: 'plan 10m outline app features at 3pm',
    })
  })

  it('logs a named planned block', () => {
    expect(classifyUtterance('log Walk as done')).toEqual({
      type: 'log-planned',
      title: 'Walk',
    })
  })
})

describe('extractStuckTask', () => {
  it('pulls the task out of a coaching phrase', () => {
    expect(extractStuckTask('help me start the weekly update')).toBe('the weekly update')
  })
})

describe('findPlannedTitle', () => {
  it('matches a spoken title to a planned block', () => {
    expect(findPlannedTitle(['Walk', 'Lunch'], 'walk')).toBe('Walk')
  })
})
