import { describe, expect, it } from 'vitest'
import { generatePassword } from './generatePassword.js'

describe('generatePassword', () => {
  it('gives 20 characters without look alike symbols, different every time', () => {
    const seen = new Set()
    for (let i = 0; i < 50; i++) {
      const value = generatePassword()
      expect(value).toMatch(/^[A-HJ-NP-Za-km-z2-9]{20}$/)
      seen.add(value)
    }
    expect(seen.size).toBe(50)
  })

  it('accepts another length', () => {
    expect(generatePassword(32)).toHaveLength(32)
  })
})
