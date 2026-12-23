import { describe, expect, it } from 'vitest'
import { layoutDay } from './blocks'

const item = (id: string, start: number, duration: number) => ({ id, startMinutes: start, durationMinutes: duration })

describe('layoutDay', () => {
  it('puts items that start together side by side', () => {
    const placed = layoutDay([item('a', 540, 60), item('b', 550, 30)])
    expect(placed.map((p) => [p.item.id, p.leftPct, p.widthPct])).toEqual([
      ['a', 0, 50],
      ['b', 50, 50],
    ])
  })

  it('indents an item that starts later inside another', () => {
    const placed = layoutDay([item('outing', 570, 225), item('lunch', 720, 30)])
    const lunch = placed.find((p) => p.item.id === 'lunch')
    expect(lunch?.depth).toBe(1)
    expect(lunch?.leftPct).toBeGreaterThan(0)
    expect(placed.find((p) => p.item.id === 'outing')?.widthPct).toBe(100)
  })

  it('gives separate items the full width', () => {
    const placed = layoutDay([item('a', 60, 30), item('b', 120, 30)])
    expect(placed.every((p) => p.leftPct === 0 && p.widthPct === 100)).toBe(true)
  })
})
