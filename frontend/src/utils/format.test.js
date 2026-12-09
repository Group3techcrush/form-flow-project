import { describe, expect, it } from 'vitest'
import { filterParams } from '../admin/api.js'
import { realmOf } from '../routes.js'
import { safeNext } from '../user/session.js'
import { formatDateTime, formatDay, formatDuration, formatRelative, hourIn, preview, timeZoneOptions } from './format.js'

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

describe('time zones', () => {
  it('formats in the chosen zone and falls back for an unknown one', () => {
    const at = '2026-12-06T23:30:00Z'
    expect(formatDateTime(at, 'Africa/Lagos', 'en-GB')).toContain('7 Dec 2026')
    expect(formatDateTime(at, 'America/New_York', 'en-GB')).toContain('6 Dec 2026')
    expect(() => formatDateTime(at, 'Mars/Base', 'en-GB')).not.toThrow()
    expect(hourIn(new Date(at), 'Africa/Lagos')).toBe(0)
    expect(hourIn(new Date(at), 'UTC')).toBe(23)
  })

  it('offers UTC first and always includes the saved zone', () => {
    const zones = timeZoneOptions('Africa/Lagos')
    expect(zones[0]).toBe('UTC')
    expect(zones).toContain('Africa/Lagos')
    expect(new Set(zones).size).toBe(zones.length)
  })
})

describe('formatDay', () => {
  it('never shifts the calendar day, whatever the viewer time zone', () => {
    expect(formatDay('2026-12-07', 'en-GB')).toBe('7 Dec')
  })
})

describe('formatDuration and preview', () => {
  it.each([
    [null, 'Not yet'],
    [30, 'under a minute'],
    [45 * 60, '45 min'],
    [3 * 3600, '3 h'],
    [3 * 3600 + 20 * 60, '3 h 20 min'],
    [86_400, '1 day'],
    [2 * 86_400 + 4 * 3600, '2 days 4 h'],
  ])('%s seconds is %s', (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text)
  })

  it('shortens by characters, never splitting an emoji', () => {
    expect(preview('Hello\n\n  world')).toBe('Hello world')
    expect(preview('😀'.repeat(5), 3)).toBe('😀😀😀...')
  })
})

describe('filterParams', () => {
  it('sends only the filters that are set, with local day boundaries as ISO instants', () => {
    const params = filterParams({ q: 'x', status: 'all', sender: 'registered', userId: 'abc', from: '2026-12-01', to: '', sort: 'newest', page: 2, pageSize: 50 })
    expect(params.get('q')).toBe('x')
    expect(params.has('status')).toBe(false)
    expect(params.has('sort')).toBe(false)
    expect(params.get('sender')).toBe('registered')
    expect(params.get('userId')).toBe('abc')
    expect(params.get('from')).toBe(new Date('2026-12-01T00:00:00').toISOString())
    expect(params.get('page')).toBe('2')
    expect(params.get('pageSize')).toBe('50')
    expect(filterParams({ to: '2026-12-02' }, { paging: false }).toString()).toBe(
      `to=${encodeURIComponent(new Date('2026-12-02T23:59:59.999').toISOString())}`,
    )
  })
})

describe('routing', () => {
  it.each([
    ['/', 'public'],
    ['/admin', 'admin'],
    ['/admin/', 'admin'],
    ['/admin/users/x', 'admin'],
    ['/administrator', 'missing'],
    ['/dashboard', 'user'],
    ['/dashboard/submissions/1', 'user'],
    ['/dashboards', 'missing'],
    ['/account', 'user'],
    ['/login', 'login'],
    ['/login/', 'login'],
    ['/register', 'register'],
    ['/nope', 'missing'],
  ])('%s belongs to %s', (path, realm) => {
    expect(realmOf(path)).toBe(realm)
  })

  it('only returns to our own dashboard pages after sign in', () => {
    expect(safeNext('/dashboard/submissions?status=read')).toBe('/dashboard/submissions?status=read')
    expect(safeNext('/account')).toBe('/account')
    for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil.example', '/admin', '/login', '/dashboardx', 'javascript:alert(1)']) {
      expect(safeNext(bad), String(bad)).toBe('/dashboard')
    }
  })

  it('sends staff only to admin console pages, never to a user page or another site (D-71)', () => {
    expect(safeNext('/admin/users?status=active', 'staff')).toBe('/admin/users?status=active')
    expect(safeNext('/admin', 'staff')).toBe('/admin')
    for (const bad of [null, '', '/dashboard', '/account', '/administrator', '//evil.example', '/\\evil.example', 'https://evil.example/admin']) {
      expect(safeNext(bad, 'staff'), String(bad)).toBe('/admin')
    }
    expect(safeNext('/dashboard', 'unknown realm')).toBe('/dashboard')
  })
})
