import { describe, expect, it } from 'vitest'
import { titleEmojis } from './emoji'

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
