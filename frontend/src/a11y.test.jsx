import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Root from './Root.jsx'
import { axeViolations } from './test/axe.js'
import { apiError, jsonResponse, mockApi } from './test/fetchMock.js'
import { resetSession } from './user/session.js'

// Automated accessibility checks (axe) on every screen of both realms, in the
// states people meet: forms with errors, open dialogs, lists and empty pages.

const ACCOUNT_ID = '019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05'
const USER = {
  id: ACCOUNT_ID,
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  role: 'user',
  emailVerifiedAt: null,
  theme: 'system',
  timeZone: 'UTC',
  createdAt: '2026-12-01T10:00:00.000Z',
}
const MSG = {
  id: '019af1c2-0000-7000-8000-000000000001',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  message: 'Hello, can I get an invoice for December?',
  createdAt: '2026-12-06T23:30:00.000Z',
  delivery: 'delivered',
  status: 'read',
  readAt: '2026-12-07T09:00:00.000Z',
}
const ADMIN_MSG = { ...MSG, readAt: null, readBy: null, userId: ACCOUNT_ID }
const ACCOUNT = { ...USER, active: true, lastLoginAt: '2026-12-07T09:00:00.000Z', submissionCount: 1, activeSessions: 1 }
const UNAUTHORIZED = () => apiError(401, 'UNAUTHORIZED')

const userRoutes = {
  'GET /api/version': () => jsonResponse(200, { version: '1.0.0', commit: 'abc1234' }),
  'GET /api/auth/me': () => jsonResponse(200, { user: USER, expiresAt: '2026-12-09T10:00:00.000Z', emailVerificationEnabled: false }),
  'GET /api/me/stats': () =>
    jsonResponse(200, { total: 1, read: 1, unread: 0, averageSecondsToRead: 34_200, weekly: [{ weekStart: '2026-11-30', count: 1 }], timeZone: 'UTC' }),
  'GET /api/me/submissions': () => jsonResponse(200, { items: [MSG], nextCursor: null }),
  [`GET /api/me/submissions/${MSG.id}`]: () => jsonResponse(200, { item: MSG }),
  'GET /api/auth/sessions': () =>
    jsonResponse(200, {
      items: [{ id: 's1', userAgentLabel: 'Chrome on Linux', createdAt: '2026-12-08T09:00:00.000Z', lastSeenAt: '2026-12-08T10:00:00.000Z', expiresAt: '2026-12-09T09:00:00.000Z', current: true }],
    }),
}
const ADA = { id: ACCOUNT_ID, email: USER.email, displayName: USER.displayName }
const adminRoutes = {
  'GET /api/admin/session': () => jsonResponse(200, { user: { username: 'admin', email: 'admin@example.com', role: 'admin' } }),
  'GET /api/admin/activity': () =>
    jsonResponse(200, {
      items: [
        { key: 'e1', type: 'signed_in', at: '2026-12-07T10:00:00.000Z', user: ADA },
        { key: `${MSG.id}:read`, type: 'submission_read', at: '2026-12-07T09:00:00.000Z', user: ADA, submissionId: MSG.id, readBy: 'admin' },
        { key: 'm2:sent', type: 'submission_sent', at: '2026-11-01T09:00:00.000Z', user: null, submissionId: 'm2', senderName: 'Old Visitor' },
      ],
      nextCursor: 'next',
    }),
  'GET /api/admin/stats': () =>
    jsonResponse(200, {
      total: 1,
      unread: 1,
      today: 1,
      last7Days: 1,
      last30Days: 1,
      registeredUsers: 1,
      averageSecondsToRead: null,
      daily: Array.from({ length: 14 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 24 + i)).toISOString().slice(0, 10), count: i === 13 ? 1 : 0 })),
      timeZone: 'UTC',
    }),
  'GET /api/admin/submissions': () => jsonResponse(200, { items: [ADMIN_MSG], page: 1, pageSize: 25, total: 1, totalPages: 1 }),
  'POST /api/admin/submissions/*': () => jsonResponse(200, { item: { ...ADMIN_MSG, readAt: '2026-12-08T10:00:00.000Z', readBy: 'admin' } }),
  'GET /api/admin/users': () => jsonResponse(200, { items: [ACCOUNT], nextCursor: null }),
  [`GET /api/admin/users/${ACCOUNT_ID}`]: () => jsonResponse(200, { item: ACCOUNT }),
}

async function scan() {
  expect(await axeViolations()).toEqual([])
}
function open(path) {
  window.history.replaceState(null, '', path)
  return render(<Root />)
}

beforeEach(() => {
  resetSession()
  window.localStorage.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

it('the helper reports real problems', async () => {
  render(
    <main>
      <h1>Check</h1>
      <img src="x.png" />
      <input type="text" />
    </main>,
  )
  const found = await axeViolations()
  expect(found.map((v) => v.split(' ')[0])).toEqual(expect.arrayContaining(['image-alt', 'label']))
})

describe('public pages', () => {
  it('home page with the sign in prompt', async () => {
    mockApi({ 'GET /api/version': userRoutes['GET /api/version'] })
    open('/')
    await screen.findByRole('link', { name: 'Sign in and write a message' }, { timeout: 3000 })
    await scan()
  })

  it('page not found', async () => {
    mockApi({})
    open('/nope')
    await screen.findByRole('heading', { level: 1 }, { timeout: 3000 })
    await scan()
  })

  it('sign in and registration, with errors shown', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /api/auth/me': UNAUTHORIZED })
    const { unmount } = open('/login')
    await user.click(await screen.findByRole('button', { name: 'Sign in' }, { timeout: 3000 }))
    await scan()
    unmount()
    open('/register')
    await user.click(await screen.findByRole('button', { name: 'Create account' }, { timeout: 3000 }))
    await screen.findByRole('heading', { name: 'There is a problem' })
    await scan()
  })
})

describe('user dashboard', () => {
  it.each([
    ['/dashboard', 'Overview'],
    ['/dashboard/submissions', 'My messages'],
    [`/dashboard/submissions/${MSG.id}`, 'Message'],
    ['/dashboard/new', 'New message'],
    ['/account', 'Account settings'],
  ])('%s', async (path, heading) => {
    mockApi(userRoutes)
    open(path)
    await screen.findByRole('heading', { name: heading, level: 1 }, { timeout: 3000 })
    // Wait until the data views have finished loading.
    await screen.findAllByText(/Ada|invoice|Chrome on Linux|read/i)
    await scan()
  })

  it('new message form after a failed submit', async () => {
    mockApi(userRoutes)
    open('/dashboard/new')
    const message = await screen.findByLabelText(/^Message/, {}, { timeout: 3000 })
    await userEvent.setup().click(screen.getByRole('button', { name: /Send message/ }))
    await waitFor(() => expect(message).toHaveAttribute('aria-invalid', 'true'))
    await scan()
  })

  it('account page with the delete dialog open', async () => {
    mockApi(userRoutes)
    open('/account')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Delete my account' }, { timeout: 3000 }))
    await screen.findByRole('dialog')
    await scan()
  })
})

describe('admin console', () => {
  it('the shared sign in page, reached from /admin, with an error', async () => {
    mockApi({ 'GET /api/admin/session': UNAUTHORIZED })
    open('/admin')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Sign in' }, { timeout: 3000 }))
    await screen.findByRole('alert')
    await scan()
  })

  it.each([
    ['/admin', 'Overview'],
    ['/admin/submissions', 'Messages'],
    ['/admin/users', 'Users'],
    [`/admin/users/${ACCOUNT_ID}`, 'User'],
    ['/admin/activity', 'Activity'],
  ])('%s', async (path, heading) => {
    mockApi(adminRoutes)
    open(path)
    await screen.findByRole('heading', { name: heading, level: 1 }, { timeout: 3000 })
    await screen.findAllByText(/Ada Lovelace/)
    await scan()
  })

  it('message panel and selection bar', async () => {
    const user = userEvent.setup()
    mockApi(adminRoutes)
    open('/admin/submissions')
    await user.click(await screen.findByRole('checkbox', { name: /Select the message from/ }, { timeout: 3000 }))
    await scan()
    await user.click(screen.getByRole('button', { name: /Ada Lovelace/ }))
    await within(screen.getByRole('dialog')).findByText(/First opened by admin/)
    await scan()
  })

  it.each([
    ['/admin/users', 'New user'],
    [`/admin/users/${ACCOUNT_ID}`, 'Edit details'],
    [`/admin/users/${ACCOUNT_ID}`, 'Set new password'],
    [`/admin/users/${ACCOUNT_ID}`, 'Delete account'],
  ])('%s with the "%s" dialog open, after a failed submit', async (path, button) => {
    const user = userEvent.setup()
    mockApi(adminRoutes)
    open(path)
    await user.click(await screen.findByRole('button', { name: button }, { timeout: 3000 }))
    const dialog = screen.getByRole('dialog')
    const submit = within(dialog).getAllByRole('button').at(-1)
    if (!submit.disabled) await user.click(submit)
    await scan()
  })

  it('collapsed sidebar with its toggle in the top bar', async () => {
    window.localStorage.setItem('formflow-sidebar-collapsed', 'true')
    mockApi(adminRoutes)
    open('/admin/users')
    await screen.findByRole('button', { name: 'Expand sidebar' }, { timeout: 3000 })
    await screen.findAllByText(/Ada Lovelace/)
    await scan()
  })

  it('deactivate confirmation', async () => {
    mockApi(adminRoutes)
    open(`/admin/users/${ACCOUNT_ID}`)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Deactivate account' }, { timeout: 3000 }))
    await screen.findByRole('dialog')
    await scan()
  })
})
