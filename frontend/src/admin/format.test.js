import { describe, expect, it } from 'vitest'
import { filterParams } from './api.js'
import { formatDay, formatRelative } from './format.js'
import { isAdminPath } from '../routes.js'

describe('formatRelative', () => {
  const now = Date.parse('2026-12-07T12:00:00Z')
  it('describes recent and older times in words', () => {
    expect(formatRelative('2026-12-07T11:59:50Z', now, 'en')).toBe('just now')
    expect(formatRelative('2026-12-07T11:55:00Z', now, 'en')).toBe('5 minutes ago')
    expect(formatRelative('2026-12-07T09:00:00Z', now, 'en')).toBe('3 hours ago')
    expect(formatRelative('2026-12-06T12:00:00Z', now, 'en')).toBe('yesterday')
    expect(formatRelative('2026-11-23T12:00:00Z', now, 'en')).toBe('2 weeks ago')
  })
})

describe('formatDay', () => {
  it('never shifts the calendar day, whatever the viewer time zone', () => {
    expect(formatDay('2026-12-07', 'en-GB')).toBe('7 Dec')
  })
})

describe('filterParams', () => {
  it('sends only the filters that are set, with local day boundaries as ISO instants', () => {
    const params = filterParams({ q: 'x', status: 'all', from: '2026-12-01', to: '', sort: 'newest', page: 2, pageSize: 50 })
    expect(params.get('q')).toBe('x')
    expect(params.has('status')).toBe(false)
    expect(params.has('sort')).toBe(false)
    expect(params.get('from')).toBe(new Date('2026-12-01T00:00:00').toISOString())
    expect(params.get('page')).toBe('2')
    expect(params.get('pageSize')).toBe('50')
    expect(filterParams({ to: '2026-12-02' }, { paging: false }).toString()).toBe(
      `to=${encodeURIComponent(new Date('2026-12-02T23:59:59.999').toISOString())}`,
    )
  })
})

describe('isAdminPath', () => {
  it('matches /admin and below only', () => {
    expect(isAdminPath('/admin')).toBe(true)
    expect(isAdminPath('/admin/')).toBe(true)
    expect(isAdminPath('/administrator')).toBe(false)
    expect(isAdminPath('/')).toBe(false)
  })
})
