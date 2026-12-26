import { describe, expect, it } from 'vitest'
import { emojisFor, loadEmojis, searchEmojis, splitEmojis, titleEmojis } from './emoji'

describe('titleEmojis', () => {
  it('picks one emoji per matching keyword, in title order', () => {
    expect(titleEmojis('Outline app features')).toBe('📝📱')
    expect(titleEmojis('Coffee with Sam')).toBe('☕🥐')
    expect(titleEmojis('Gym')).toBe('🏋️💪')
    expect(titleEmojis('Design review')).toBe('🎨🔍')
  })

  it('handles plurals, hyphens and case', () => {
    expect(titleEmojis('EMAILS')).toBe('📧📥')
    expect(titleEmojis('Wrap-up notes')).toBe('📝✍️')
  })

  it('falls back to a pin and calendar, and leaves titles that start with an emoji alone', () => {
    expect(titleEmojis('Zorblax')).toBe('📌🗓️')
    expect(titleEmojis('🎂 Cake')).toBe('')
  })
})

describe('chosen emojis', () => {
  it('win over the ones from the title, even when there are none', () => {
    expect(emojisFor('Gym', '🦊')).toBe('🦊')
    expect(emojisFor('Gym', '')).toBe('')
    expect(emojisFor('Gym', undefined)).toBe('🏋️💪')
  })
  it('are split whole, dropping other text', () => {
    expect(splitEmojis('a👨‍👩‍👧 1🇬🇧👍🏽')).toEqual(['👨‍👩‍👧', '🇬🇧', '👍🏽'])
  })
  it('are found by keyword', () => {
    expect(searchEmojis('coff')).toContain('☕')
    expect(searchEmojis('zzz')).toEqual([])
    expect(new Set(searchEmojis('')).size).toBe(searchEmojis('').length)
  })
})

describe('searching every emoji', () => {
  it('finds everyday words, plurals and several words together', async () => {
    const all = await loadEmojis()
    const top = (text: string) => searchEmojis(text, all).slice(0, 12)
    expect(top('christmas')).toEqual(expect.arrayContaining(['🎄', '🎅', '🎁']))
    expect(top('Christmas Festivities')).toContain('🎄')
    expect(top('presents')).toContain('🎁')
    expect(top('christmas tree')[0]).toBe('🎄')
    expect(top('pizza')[0]).toBe('🍕')
    expect(top('fox')[0]).toBe('🦊')
    expect(top('zzzz')).toEqual([])
    const shown = searchEmojis('', all)
    expect(shown.length).toBeGreaterThan(1500)
    expect(new Set(shown).size).toBe(shown.length)
  })
})

describe('titles without a listed keyword', () => {
  it('understands other forms of a word', () => {
    expect(titleEmojis('Tidying up')).toBe('🧹🧽')
    expect(titleEmojis('Planned')).toBe(titleEmojis('Plan'))
    expect(titleEmojis('Open presents')).toBe('🎁🎀')
  })
  it('uses the emoji of the thing named', () => {
    expect(titleEmojis('Feed the hamsters')).toBe('🐹')
    expect(titleEmojis('Sushi with Tom')).toBe('🍣')
  })
  it('does not guess from vague words or names', () => {
    for (const title of ['New activity', 'Time with Sam', 'Random thing']) expect(titleEmojis(title)).toBe('📌🗓️')
  })
})
