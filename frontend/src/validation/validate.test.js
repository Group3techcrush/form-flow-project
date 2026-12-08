import { describe, expect, it } from 'vitest'
import { normalize, validate, validateField } from './validate.js'

describe('validateField mirrors backend rules', () => {
  it.each([
    ['name', '', 'Name is required'],
    ['name', '    ', 'Name is required'],
    ['name', 'J', 'Name must be at least 2 characters'],
    ['name', 'n'.repeat(101), 'Name must be at most 100 characters'],
    ['name', '  Jo  ', undefined],
    ['email', '', 'Email is required'],
    ['email', 'not-an-email', 'Must be a valid email address'],
    ['email', 'a@b', 'Must be a valid email address'],
    ['email', 'a b@example.com', 'Must be a valid email address'],
    ['email', `${'a'.repeat(243)}@example.com`, 'Email must be at most 254 characters'],
    ['email', '  John.Doe+tag@Example.COM ', undefined],
    ['message', '', 'Message is required'],
    ['message', '\n\t ', 'Message is required'],
    ['message', 'short', 'Message must be at least 10 characters'],
    ['message', 'm'.repeat(2001), 'Message must be at most 2000 characters'],
    ['message', '0123456789', undefined],
    // Counted in Unicode characters like the API: an emoji is one, not two.
    ['name', '😀😀', undefined],
    ['name', '😀', 'Name must be at least 2 characters'],
    ['message', '😀'.repeat(2000), undefined],
    ['message', '😀'.repeat(2001), 'Message must be at most 2000 characters'],
    ['message', 'Hi 😀😀😀😀', 'Message must be at least 10 characters'],
  ])('%s %j gives %s', (field, value, expected) => {
    expect(validateField(field, value)).toBe(expected)
  })

  it('validate returns only failing fields', () => {
    expect(validate({ name: 'John Doe', email: 'bad', message: '0123456789' })).toEqual({
      email: 'Must be a valid email address',
    })
  })

  it('normalize trims, collapses name whitespace and lowercases email', () => {
    expect(normalize({ name: '  John   Doe ', email: ' John@Example.COM ', message: '  hi there  ' })).toEqual({
      name: 'John Doe',
      email: 'john@example.com',
      message: 'hi there',
    })
  })
})
