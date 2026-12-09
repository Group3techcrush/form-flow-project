import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Root from '../Root.jsx'
import { apiError, callsTo, jsonResponse, mockApi, noContent } from '../test/fetchMock.js'

const STAFF = { username: 'admin', email: 'admin@example.com', role: 'admin' }
const ACCOUNT_ID = '019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05'
const ITEM_NEW = {
  id: '019af1c2-0000-7000-8000-000000000001',
  name: 'Amina Bello',
  email: 'amina@example.com',
  message: 'Hello FormFlow,\nI would like a product demo next week.',
  createdAt: '2026-12-07T09:52:40.820Z',
  readAt: null,
  readBy: null,
  userId: ACCOUNT_ID,
}
const ITEM_READ = {
  id: '019af1c2-0000-7000-8000-000000000002',
  name: 'John Doe',
  email: 'john@example.com',
  message: 'Pricing for a team of twenty?',
  createdAt: '2026-12-05T08:00:00.000Z',
  readAt: '2026-12-05T09:00:00.000Z',
  readBy: 'second',
  userId: null,
}
const STATS = {
  total: 2,
  unread: 1,
  today: 1,
  last7Days: 2,
  last30Days: 2,
  registeredUsers: 3,
  averageSecondsToRead: 3600,
  daily: Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 24 + i)).toISOString().slice(0, 10),
    count: i === 13 ? 1 : 0,
  })),
  timeZone: 'UTC',
  generatedAt: '2026-12-07T10:00:00.000Z',
}
const ACCOUNT = {
  id: ACCOUNT_ID,
  email: 'amina@example.com',
  displayName: 'Amina Bello',
  role: 'user',
  active: true,
  emailVerifiedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  lastLoginAt: '2026-12-07T09:00:00.000Z',
  submissionCount: 1,
  activeSessions: 2,
}
const page = (items, extra = {}) => ({ items, page: 1, pageSize: 25, total: items.length, totalPages: 1, ...extra })
const UNAUTHORIZED = () => apiError(401, 'UNAUTHORIZED', 'Please sign in to continue')
const SESSION = () => jsonResponse(200, { user: STAFF, expiresAt: '2026-12-07T18:00:00.000Z' })

const signedIn = (overrides = {}) => ({
  'GET /api/admin/session': SESSION,
  'DELETE /api/admin/session': noContent,
  'GET /api/admin/stats': () => jsonResponse(200, STATS),
  'GET /api/admin/submissions': () => jsonResponse(200, page([ITEM_NEW, ITEM_READ])),
  'GET /api/admin/users': () => jsonResponse(200, { items: [ACCOUNT], nextCursor: null }),
  [`GET /api/admin/users/${ACCOUNT_ID}`]: () => jsonResponse(200, { item: ACCOUNT }),
  ...overrides,
})

function open(path) {
  window.history.replaceState(null, '', path)
  return render(<Root />)
}
const lastQuery = (fetchFn, key) => callsTo(fetchFn, key).at(-1).query

beforeEach(() => {
  window.localStorage.clear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

const here = () => `${window.location.pathname}${window.location.search}`

describe('admin sign in (one sign in page, D-71)', () => {
  it('sends a visitor without a staff session to /login, then back to the page they wanted', async () => {
    const user = userEvent.setup()
    let session = UNAUTHORIZED
    const fetchFn = mockApi(
      signedIn({
        'GET /api/admin/session': () => session(),
        'POST /api/auth/login': () => {
          session = SESSION
          return jsonResponse(200, { realm: 'staff', user: STAFF, expiresAt: '2026-12-07T18:00:00.000Z' })
        },
      }),
    )
    open('/admin/users?status=active')
    // The first test also pays for loading the lazy admin and sign in chunks.
    expect(await screen.findByRole('heading', { name: 'Sign in', level: 1 }, { timeout: 3000 })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    expect(new URLSearchParams(window.location.search).get('next')).toBe('/admin/users?status=active')
    expect(screen.queryByText('Your session has ended. Please sign in again.')).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/^Email/), ' Admin@Example.com ')
    await user.type(screen.getByLabelText(/^Password/), 'secret passphrase')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Users', level: 1 }, { timeout: 3000 })).toBeInTheDocument()
    expect(here()).toBe('/admin/users?status=active')
    expect(callsTo(fetchFn, 'POST /api/auth/login')[0].body).toEqual({ email: 'admin@example.com', password: 'secret passphrase' })
    expect(callsTo(fetchFn, 'POST /api/admin/session')).toHaveLength(0)
    expect(screen.getByText('Admin console')).toBeInTheDocument()
    expect(document.title).toBe('Users · FormFlow Admin')
  })

  it('takes staff who open /login directly to the overview', async () => {
    const user = userEvent.setup()
    mockApi(signedIn({ 'POST /api/auth/login': () => jsonResponse(200, { realm: 'staff', user: STAFF, expiresAt: '2026-12-07T18:00:00.000Z' }) }))
    open('/login')
    await user.type(await screen.findByLabelText(/^Email/), 'admin@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'secret passphrase')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 }, { timeout: 3000 })).toBeInTheDocument()
    expect(here()).toBe('/admin')
  })

  it('never takes a user into the admin console, even when the link asked for it', async () => {
    const user = userEvent.setup()
    const USER = { id: ACCOUNT_ID, email: 'amina@example.com', displayName: 'Amina Bello', role: 'user', theme: 'system', timeZone: 'UTC' }
    mockApi({
      'POST /api/auth/login': () => jsonResponse(200, { realm: 'user', user: USER, expiresAt: '2026-12-07T18:00:00.000Z' }),
      'GET /api/admin/session': UNAUTHORIZED,
    })
    open('/login?next=%2Fadmin%2Fusers')
    await user.type(await screen.findByLabelText(/^Email/), 'amina@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'secret passphrase')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'))
  })

  it('a user session does not open the admin console', async () => {
    // Separate realms: only the staff session endpoint decides.
    mockApi({ 'GET /api/admin/session': UNAUTHORIZED, 'GET /api/auth/me': () => jsonResponse(200, { user: { id: 'u' } }) })
    open('/admin/users')
    expect(await screen.findByRole('heading', { name: 'Sign in', level: 1 })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })

  it('offers a retry when the server cannot be reached, instead of a sign in form', async () => {
    const user = userEvent.setup()
    let session = () => apiError(503, 'SERVICE_UNAVAILABLE')
    mockApi(signedIn({ 'GET /api/admin/session': () => session() }))
    open('/admin')
    expect(await screen.findByRole('heading', { name: 'The admin console could not be loaded' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin')
    session = SESSION
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 })).toBeInTheDocument()
  })

  it('signs out and says so, without coming back here after the next sign in', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn())
    open('/admin/users')
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'DELETE /api/admin/session')).toHaveLength(1)
    expect(here()).toBe('/login?notice=signed-out')
  })
})

describe('admin overview', () => {
  it('shows the five key numbers, the trend, the latest unread messages and quick filters', async () => {
    const fetchFn = mockApi(signedIn({ 'GET /api/admin/submissions': () => jsonResponse(200, page([ITEM_NEW])) }))
    open('/admin')
    const numbers = await screen.findByRole('region', { name: 'Key numbers' })
    const value = (label) => within(numbers).getByText(label).nextSibling
    expect(value('New today')).toHaveTextContent('1')
    expect(value('Unread')).toHaveTextContent('1')
    expect(value('Total messages')).toHaveTextContent('2')
    expect(value('Registered users')).toHaveTextContent('3')
    expect(value('Average time until read')).toHaveTextContent('1 h')
    expect(screen.getByRole('img', { name: /1 message in total across 14 periods/ })).toBeInTheDocument()
    expect(screen.getByText('Amina Bello')).toBeInTheDocument()
    expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('status')).toBe('new')

    const quick = screen.getByRole('navigation', { name: 'Quick filters' })
    expect(within(quick).getByRole('link', { name: 'Unread messages' })).toHaveAttribute('href', '/admin/submissions?status=new')
    expect(within(quick).getByRole('link', { name: 'From registered users' })).toHaveAttribute('href', '/admin/submissions?sender=registered')
    expect(within(quick).getByRole('link', { name: 'From anonymous visitors' })).toHaveAttribute('href', '/admin/submissions?sender=anonymous')
  })

  it('opens an unread message in place and records it as opened', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({
        'GET /api/admin/submissions': () => jsonResponse(200, page([ITEM_NEW])),
        [`POST /api/admin/submissions/${ITEM_NEW.id}/read`]: () => jsonResponse(200, { item: { ...ITEM_NEW, readAt: '2026-12-07T10:00:00.000Z', readBy: 'admin' } }),
      }),
    )
    open('/admin')
    await screen.findByText('Amina Bello')
    await user.click(screen.getByRole('button', { name: /^Open\s*the message from Amina Bello$/ }))
    expect(await screen.findByText(/First opened by admin/)).toBeInTheDocument()
    expect(callsTo(fetchFn, `POST /api/admin/submissions/${ITEM_NEW.id}/read`)).toHaveLength(1)
  })

  it('celebrates an empty unread list', async () => {
    mockApi(signedIn({ 'GET /api/admin/submissions': () => jsonResponse(200, page([])) }))
    open('/admin')
    expect(await screen.findByRole('heading', { name: 'Everything has been read' })).toBeInTheDocument()
  })
})

describe('admin messages', () => {
  it('lists each message with sender type, time, delivery and status', async () => {
    mockApi(signedIn())
    open('/admin/submissions')
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Registered')).toBeInTheDocument()
    expect(within(rows[0]).getByText('New')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Anonymous')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Opened')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Delivered')).toBeInTheDocument()
    expect(screen.getByText('Showing 1 to 2 of 2 messages')).toBeInTheDocument()
  })

  it('opens a message, records it as opened, links the account, and returns focus when closed', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({
        [`POST /api/admin/submissions/${ITEM_NEW.id}/read`]: () => jsonResponse(200, { item: { ...ITEM_NEW, readAt: '2026-12-07T10:00:00.000Z', readBy: 'admin' } }),
      }),
    )
    open('/admin/submissions')
    const sender = await screen.findByRole('button', { name: /Amina Bello/ })
    await user.click(sender)
    const dialog = screen.getByRole('dialog', { name: 'Amina Bello' })
    expect(within(dialog).getByText(/I would like a product demo/)).toBeInTheDocument()
    expect(await within(dialog).findByText(/First opened by admin/)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'View account' })).toHaveAttribute('href', `/admin/users/${ACCOUNT_ID}`)
    expect(within(dialog).getByRole('link', { name: 'Reply by email' }).getAttribute('href')).toMatch(/^mailto:amina%40example\.com\?subject=/)
    expect(callsTo(fetchFn, `POST /api/admin/submissions/${ITEM_NEW.id}/read`)).toHaveLength(1)
    const row = sender.closest('tr')
    expect(within(row).getByText('Opened')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(dialog).not.toBeInTheDocument()
    expect(sender).toHaveFocus()
  })

  it('does not record an already opened message again', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn())
    open('/admin/submissions')
    await user.click(await screen.findByRole('button', { name: /John Doe/ }))
    expect(screen.getByRole('dialog')).toHaveTextContent('First opened by second')
    expect(fetchFn.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false)
  })

  it('searches after a pause, filters by status and sender, and starts again at page 1', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn())
    open('/admin/submissions?page=2')
    await screen.findByRole('table')
    expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('page')).toBe('2')

    await user.type(screen.getByLabelText('Search'), 'demo')
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('q')).toBe('demo'))
    expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('page')).toBe('1')

    await user.selectOptions(screen.getByLabelText('Status'), 'new')
    await user.selectOptions(screen.getByLabelText('Sender'), 'registered')
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('sender')).toBe('registered'))
    expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('status')).toBe('new')
    expect(window.location.search).toBe('?q=demo&status=new&sender=registered')
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute('href', '/api/admin/submissions/export?q=demo&status=new&sender=registered')
  })

  it('restores filters from the address bar, including one account', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn())
    open(`/admin/submissions?status=read&sort=oldest&userId=${ACCOUNT_ID}`)
    await screen.findByRole('table')
    const query = lastQuery(fetchFn, 'GET /api/admin/submissions')
    expect(query.get('status')).toBe('read')
    expect(query.get('sort')).toBe('oldest')
    expect(query.get('userId')).toBe(ACCOUNT_ID)
    expect(screen.getByLabelText('Status')).toHaveValue('read')
    expect(screen.getByText(/Showing messages from one account/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show everyone' }))
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/submissions').has('userId')).toBe(false))
  })

  it('ignores filter values it does not know', async () => {
    const fetchFn = mockApi(signedIn())
    open('/admin/submissions?status=bogus&sender=x&userId=not-an-id&pageSize=7&from=yesterday')
    await screen.findByRole('table')
    expect(lastQuery(fetchFn, 'GET /api/admin/submissions').toString()).toBe('page=1&pageSize=25')
  })

  it('marks the selected new messages as opened in one request', async () => {
    const user = userEvent.setup()
    let list = page([ITEM_NEW, ITEM_READ])
    const fetchFn = mockApi(
      signedIn({
        'GET /api/admin/submissions': () => jsonResponse(200, list),
        'POST /api/admin/submissions/read': () => {
          list = page([{ ...ITEM_NEW, readAt: '2026-12-07T10:00:00.000Z', readBy: 'admin' }, ITEM_READ])
          return jsonResponse(200, { updated: 1 })
        },
      }),
    )
    open('/admin/submissions')
    await screen.findByRole('table')
    // Only messages that are still new can be selected.
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    await user.click(screen.getByRole('checkbox', { name: 'Select every new message on this page' }))
    const bar = screen.getByRole('region', { name: 'Selected messages' })
    expect(bar).toHaveTextContent('1 selected')
    await user.click(within(bar).getByRole('button', { name: 'Mark as opened' }))

    expect(await screen.findByText('1 message marked as opened')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'POST /api/admin/submissions/read')[0].body).toEqual({ ids: [ITEM_NEW.id] })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Selected messages' })).not.toBeInTheDocument())
    await waitFor(() => expect(screen.queryByText('New')).not.toBeInTheDocument())
  })

  it('pages through results and changes the page size', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({
        'GET /api/admin/submissions': (url) => {
          const p = Number(new URLSearchParams(url.split('?')[1]).get('page') ?? 1)
          return jsonResponse(200, page([ITEM_READ], { page: p, total: 60, totalPages: 3 }))
        },
      }),
    )
    open('/admin/submissions')
    expect(await screen.findByText('Page 1 of 3')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument()
    expect(window.location.search).toBe('?page=2')
    await user.selectOptions(screen.getByLabelText('Per page'), '50')
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('pageSize')).toBe('50'))
    expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('page')).toBe('1')
  })

  it('shows friendly empty states, different when filters hide everything', async () => {
    const user = userEvent.setup()
    mockApi(signedIn({ 'GET /api/admin/submissions': () => jsonResponse(200, page([])) }))
    open('/admin/submissions')
    expect(await screen.findByRole('heading', { name: 'No messages yet' })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Status'), 'new')
    expect(await screen.findByRole('heading', { name: 'No messages match these filters' })).toBeInTheDocument()
  })

  it('shows an error with a retry when the list cannot load', async () => {
    const user = userEvent.setup()
    let fail = true
    mockApi(signedIn({ 'GET /api/admin/submissions': () => (fail ? apiError(503, 'SERVICE_UNAVAILABLE') : jsonResponse(200, page([ITEM_READ]))) }))
    open('/admin/submissions')
    expect(await screen.findByText('FormFlow is temporarily unavailable')).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
  })

  it('returns to sign in when the session expires', async () => {
    mockApi(signedIn({ 'GET /api/admin/submissions': UNAUTHORIZED }))
    open('/admin/submissions')
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sign in', level: 1 })).toBeInTheDocument()
    expect(new URLSearchParams(window.location.search).get('next')).toBe('/admin/submissions')
  })
})

describe('admin users', () => {
  it('lists accounts with status and links to each one; searches and filters', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn())
    open('/admin/users')
    const table = await screen.findByRole('table')
    const row = within(table).getAllByRole('row')[1]
    expect(within(row).getByRole('link', { name: 'Amina Bello' })).toHaveAttribute('href', `/admin/users/${ACCOUNT_ID}`)
    expect(within(row).getByText('amina@example.com')).toBeInTheDocument()
    expect(within(row).getByText('Active')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Search'), 'amina')
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/users').get('q')).toBe('amina'))
    await user.selectOptions(screen.getByLabelText('Status'), 'inactive')
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/users').get('status')).toBe('inactive'))
  })

  it('pages with keyset cursors', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({
        'GET /api/admin/users': (url) =>
          jsonResponse(200, url.includes('cursor=next1') ? { items: [{ ...ACCOUNT, id: 'x2', displayName: 'Bola' }], nextCursor: null } : { items: [ACCOUNT], nextCursor: 'next1' }),
      }),
    )
    open('/admin/users')
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('link', { name: 'Bola' })).toBeInTheDocument()
    expect(lastQuery(fetchFn, 'GET /api/admin/users').get('cursor')).toBe('next1')
  })

  it('says when no account matches', async () => {
    mockApi(signedIn({ 'GET /api/admin/users': () => jsonResponse(200, { items: [], nextCursor: null }) }))
    open('/admin/users')
    expect(await screen.findByRole('heading', { name: 'No accounts yet' })).toBeInTheDocument()
  })
})

describe('admin user detail', () => {
  it('shows the account and its message history', async () => {
    const fetchFn = mockApi(signedIn({ 'GET /api/admin/submissions': () => jsonResponse(200, page([ITEM_NEW])) }))
    open(`/admin/users/${ACCOUNT_ID}`)
    expect(await screen.findByRole('heading', { name: 'Amina Bello' })).toBeInTheDocument()
    expect(screen.getByText('Messages sent').nextSibling).toHaveTextContent('1')
    expect(screen.getByText('Signed in sessions').nextSibling).toHaveTextContent('2')
    expect(await screen.findByText(/I would like a product demo/)).toBeInTheDocument()
    expect(lastQuery(fetchFn, 'GET /api/admin/submissions').get('userId')).toBe(ACCOUNT_ID)
    expect(screen.getByRole('link', { name: 'Open in messages' })).toHaveAttribute('href', `/admin/submissions?userId=${ACCOUNT_ID}`)
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('AdminUsersUser')
  })

  it('deactivates only after confirmation, and can reactivate', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({
        'GET /api/admin/submissions': () => jsonResponse(200, page([])),
        [`POST /api/admin/users/${ACCOUNT_ID}/deactivate`]: () => jsonResponse(200, { item: { ...ACCOUNT, active: false, activeSessions: 0 } }),
        [`POST /api/admin/users/${ACCOUNT_ID}/reactivate`]: () => jsonResponse(200, { item: ACCOUNT }),
      }),
    )
    open(`/admin/users/${ACCOUNT_ID}`)
    const trigger = await screen.findByRole('button', { name: 'Deactivate account' })

    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Amina Bello?' })
    expect(dialog).toHaveTextContent('signed out on every device')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(trigger).toHaveFocus()
    expect(callsTo(fetchFn, `POST /api/admin/users/${ACCOUNT_ID}/deactivate`)).toHaveLength(0)

    await user.click(trigger)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByText('Amina Bello was deactivated and signed out everywhere')).toBeInTheDocument()
    expect(screen.getByText('Deactivated')).toBeInTheDocument()
    expect(callsTo(fetchFn, `POST /api/admin/users/${ACCOUNT_ID}/deactivate`)).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Reactivate account' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Reactivate Amina Bello?' })).getByRole('button', { name: 'Reactivate' }))
    expect(await screen.findByText('Amina Bello can sign in again')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
  })

  it('keeps the dialog open with the reason when the change fails', async () => {
    const user = userEvent.setup()
    mockApi(signedIn({ 'GET /api/admin/submissions': () => jsonResponse(200, page([])), [`POST /api/admin/users/${ACCOUNT_ID}/deactivate`]: () => apiError(503, 'SERVICE_UNAVAILABLE') }))
    open(`/admin/users/${ACCOUNT_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Deactivate account' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The service is temporarily unavailable')
  })

  it('says so when the account does not exist', async () => {
    mockApi(signedIn({ 'GET /api/admin/users/*': () => apiError(404, 'NOT_FOUND'), 'GET /api/admin/submissions': () => jsonResponse(200, page([])) }))
    open('/admin/users/019af1c2-0000-7000-8000-00000000dead')
    expect(await screen.findByRole('heading', { name: 'This account does not exist' })).toBeInTheDocument()
  })
})

describe('admin user management (create, edit, password, delete)', () => {
  const NEW_PASSWORD = 'a fresh password 2026'
  const noHistory = { 'GET /api/admin/submissions': () => jsonResponse(200, page([])) }

  it('creates a user from the list, checking the fields first, then opens the new account', async () => {
    const user = userEvent.setup()
    const created = { ...ACCOUNT, id: '019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d99', email: 'nadia@example.com', displayName: 'Nadia Ali', submissionCount: 0 }
    const fetchFn = mockApi(
      signedIn({
        ...noHistory,
        'POST /api/admin/users': () => jsonResponse(201, { item: created }),
        [`GET /api/admin/users/${created.id}`]: () => jsonResponse(200, { item: created }),
      }),
    )
    open('/admin/users')
    await user.click(await screen.findByRole('button', { name: 'New user' }, { timeout: 3000 }))
    const dialog = screen.getByRole('dialog', { name: 'Create a user' })

    await user.click(within(dialog).getByRole('button', { name: 'Create user' }))
    expect(within(dialog).getByRole('heading', { name: 'There is a problem' })).toBeInTheDocument()
    expect(callsTo(fetchFn, 'POST /api/admin/users')).toHaveLength(0)

    await user.type(within(dialog).getByLabelText(/^Display name/), '  Nadia   Ali ')
    await user.type(within(dialog).getByLabelText(/^Email/), ' Nadia@Example.com')
    await user.click(within(dialog).getByRole('button', { name: 'Generate' }))
    const password = within(dialog).getByLabelText(/^Password/)
    expect(password).toHaveAttribute('type', 'text') // shown, so it can be copied
    expect(password.value).toMatch(/^[A-Za-z2-9]{20}$/)
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }))

    expect(await screen.findByText('Account created for Nadia Ali')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'POST /api/admin/users')[0].body).toEqual({ displayName: 'Nadia Ali', email: 'nadia@example.com', password: password.value })
    await waitFor(() => expect(window.location.pathname).toBe(`/admin/users/${created.id}`))
  })

  it('shows a taken email next to the field', async () => {
    const user = userEvent.setup()
    mockApi(
      signedIn({
        'POST /api/admin/users': () =>
          jsonResponse(409, {
            error: { code: 'CONFLICT', message: 'x', details: [{ field: 'email', message: 'An account with this email already exists' }] },
          }),
      }),
    )
    open('/admin/users')
    await user.click(await screen.findByRole('button', { name: 'New user' }, { timeout: 3000 }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText(/^Display name/), 'Amina Bello')
    await user.type(within(dialog).getByLabelText(/^Email/), 'amina@example.com')
    await user.type(within(dialog).getByLabelText(/^Password/), NEW_PASSWORD)
    await user.click(within(dialog).getByRole('button', { name: 'Create user' }))
    expect(await within(dialog).findByLabelText(/^Email/)).toHaveAccessibleDescription('An account with this email already exists')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('edits the details, sending only what changed', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({ ...noHistory, [`PATCH /api/admin/users/${ACCOUNT_ID}`]: () => jsonResponse(200, { item: { ...ACCOUNT, displayName: 'Amina B. Musa' } }) }),
    )
    open(`/admin/users/${ACCOUNT_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Edit details' }, { timeout: 3000 }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Amina Bello' })
    expect(within(dialog).getByLabelText(/^Email/)).toHaveValue('amina@example.com')
    expect(within(dialog).queryByLabelText(/^Password/)).not.toBeInTheDocument()
    const name = within(dialog).getByLabelText(/^Display name/)
    await user.clear(name)
    await user.type(name, 'Amina B. Musa')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText('Account details saved')).toBeInTheDocument()
    expect(callsTo(fetchFn, `PATCH /api/admin/users/${ACCOUNT_ID}`)[0].body).toEqual({ displayName: 'Amina B. Musa' })
    expect(screen.getByRole('heading', { name: 'Amina B. Musa' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn(noHistory))
    open(`/admin/users/${ACCOUNT_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Edit details' }, { timeout: 3000 }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(callsTo(fetchFn, `PATCH /api/admin/users/${ACCOUNT_ID}`)).toHaveLength(0)
  })

  it('sets a new password after checking both fields match', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn({ ...noHistory, [`POST /api/admin/users/${ACCOUNT_ID}/password`]: noContent }))
    open(`/admin/users/${ACCOUNT_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Set new password' }, { timeout: 3000 }))
    const dialog = screen.getByRole('dialog', { name: 'Set a new password for Amina Bello' })
    expect(dialog).toHaveTextContent('signed out on every device')
    await user.type(within(dialog).getByLabelText(/^New password/), NEW_PASSWORD)
    await user.type(within(dialog).getByLabelText(/^Confirm new password/), 'something else entirely')
    await user.click(within(dialog).getByRole('button', { name: 'Set password' }))
    expect(within(dialog).getByLabelText(/^Confirm new password/)).toHaveAccessibleDescription('The two passwords do not match')
    expect(callsTo(fetchFn, `POST /api/admin/users/${ACCOUNT_ID}/password`)).toHaveLength(0)

    const confirm = within(dialog).getByLabelText(/^Confirm new password/)
    await user.clear(confirm)
    await user.type(confirm, NEW_PASSWORD)
    await user.click(within(dialog).getByRole('button', { name: 'Set password' }))
    expect(await screen.findByText('New password set. Amina Bello was signed out everywhere.')).toBeInTheDocument()
    expect(callsTo(fetchFn, `POST /api/admin/users/${ACCOUNT_ID}/password`)[0].body).toEqual({ password: NEW_PASSWORD })
  })

  it('deletes only after the email is typed, then returns to the list', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn({ ...noHistory, [`DELETE /api/admin/users/${ACCOUNT_ID}`]: noContent }))
    open(`/admin/users/${ACCOUNT_ID}`)
    expect(await screen.findByRole('heading', { name: 'Danger zone' }, { timeout: 3000 })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete account' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete Amina Bello?' })
    expect(dialog).toHaveTextContent('cannot be restored')
    const confirmButton = within(dialog).getByRole('button', { name: 'Delete account' })
    expect(confirmButton).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/Type amina@example.com to confirm/), 'amina@example')
    expect(confirmButton).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/Type amina@example.com to confirm/), '.com')
    await user.click(confirmButton)

    expect(await screen.findByText('Amina Bello was deleted')).toBeInTheDocument()
    expect(callsTo(fetchFn, `DELETE /api/admin/users/${ACCOUNT_ID}`)).toHaveLength(1)
    await waitFor(() => expect(window.location.pathname).toBe('/admin/users'))
  })

  it('keeps the delete dialog open with the reason when it fails', async () => {
    const user = userEvent.setup()
    mockApi(signedIn({ ...noHistory, [`DELETE /api/admin/users/${ACCOUNT_ID}`]: () => apiError(503, 'SERVICE_UNAVAILABLE') }))
    open(`/admin/users/${ACCOUNT_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Delete account' }, { timeout: 3000 }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText(/to confirm/), 'amina@example.com')
    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The service is temporarily unavailable')
    expect(window.location.pathname).toBe(`/admin/users/${ACCOUNT_ID}`)
  })
})

describe('admin user dialogs focus', () => {
  it.each([
    ['/admin/users', 'New user', /^Display name/],
    [`/admin/users/${ACCOUNT_ID}`, 'Edit details', /^Display name/],
    [`/admin/users/${ACCOUNT_ID}`, 'Set new password', /^New password/],
    [`/admin/users/${ACCOUNT_ID}`, 'Delete account', /to confirm/],
  ])('%s: "%s" puts focus in its first field', async (path, button, field) => {
    const user = userEvent.setup()
    mockApi(signedIn({ 'GET /api/admin/submissions': () => jsonResponse(200, page([])) }))
    open(path)
    await user.click(await screen.findByRole('button', { name: button }, { timeout: 3000 }))
    expect(within(screen.getByRole('dialog')).getByLabelText(field)).toHaveFocus()
  })
})

describe('admin activity (D-72)', () => {
  const AMINA = { id: ACCOUNT_ID, email: 'amina@example.com', displayName: 'Amina Bello' }
  const FEED = {
    items: [
      { key: 'e1', type: 'signed_in', at: '2026-12-07T10:00:00.000Z', user: AMINA },
      { key: `${ITEM_NEW.id}:read`, type: 'submission_read', at: '2026-12-07T09:30:00.000Z', user: AMINA, submissionId: ITEM_NEW.id, readBy: 'second' },
      { key: 'old:sent', type: 'submission_sent', at: '2026-11-01T09:00:00.000Z', user: null, submissionId: 'old', senderName: 'John Doe' },
    ],
    nextCursor: 'cursor-2',
  }

  it('is in the console menu and lists everyone\'s activity in words, with who did it', async () => {
    mockApi(signedIn({ 'GET /api/admin/activity': () => jsonResponse(200, FEED) }))
    open('/admin/activity')
    expect(await screen.findByRole('heading', { name: 'Activity', level: 1 }, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Activity/, current: 'page' })).toHaveAttribute('href', '/admin/activity')

    const list = await screen.findByRole('list', { name: 'Activity, newest first' })
    const [first, second, third] = within(list).getAllByRole('listitem')
    expect(within(first).getByText('Signed in')).toBeInTheDocument()
    expect(within(first).getByRole('link', { name: 'Amina Bello' })).toHaveAttribute('href', `/admin/users/${ACCOUNT_ID}`)
    expect(within(first).getByText('amina@example.com')).toBeInTheDocument()
    expect(within(second).getByText('Message opened by second')).toBeInTheDocument()
    expect(within(second).getByRole('link', { name: 'View their messages' })).toHaveAttribute('href', `/admin/submissions?userId=${ACCOUNT_ID}`)
    expect(within(third).getByText('Sent a message')).toBeInTheDocument()
    expect(within(third).getByText('John Doe (no account)')).toBeInTheDocument()
    expect(within(third).queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText(/kept for one year/)).toBeInTheDocument()
  })

  it('filters by type in the address bar and pages with the cursor', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn({ 'GET /api/admin/activity': () => jsonResponse(200, FEED) }))
    open('/admin/activity')
    await screen.findByRole('list', { name: 'Activity, newest first' }, { timeout: 3000 })
    expect(lastQuery(fetchFn, 'GET /api/admin/activity').get('type')).toBeNull()

    await user.selectOptions(screen.getByLabelText('Show'), 'signed_in')
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/activity').get('type')).toBe('signed_in'))
    expect(window.location.search).toBe('?type=signed_in')

    await user.click(screen.getByRole('button', { name: /Next/ }))
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/activity').get('cursor')).toBe('cursor-2'))
    expect(lastQuery(fetchFn, 'GET /api/admin/activity').get('type')).toBe('signed_in')
  })

  it('shows one account from its page, and can go back to everyone', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn({ 'GET /api/admin/activity': () => jsonResponse(200, { items: [], nextCursor: null }) }))
    open(`/admin/users/${ACCOUNT_ID}`)
    await screen.findByRole('heading', { name: 'Amina Bello' }, { timeout: 3000 })
    const button = screen.getAllByRole('link', { name: 'Activity' }).find((l) => l.getAttribute('href').includes('userId='))
    expect(button).toHaveAttribute('href', `/admin/activity?userId=${ACCOUNT_ID}`)
    await user.click(button)
    expect(await screen.findByText(/Showing activity of one account/)).toBeInTheDocument()
    expect(lastQuery(fetchFn, 'GET /api/admin/activity').get('userId')).toBe(ACCOUNT_ID)
    expect(screen.getByRole('heading', { name: 'No activity matches' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show everyone' }))
    await waitFor(() => expect(lastQuery(fetchFn, 'GET /api/admin/activity').get('userId')).toBeNull())
    expect(window.location.search).toBe('')
    expect(await screen.findByRole('heading', { name: 'No activity yet' })).toBeInTheDocument()
  })

  it('ignores filter values it does not know', async () => {
    const fetchFn = mockApi(signedIn({ 'GET /api/admin/activity': () => jsonResponse(200, FEED) }))
    open('/admin/activity?type=drop_tables&userId=not-an-id')
    await screen.findByRole('list', { name: 'Activity, newest first' }, { timeout: 3000 })
    const q = lastQuery(fetchFn, 'GET /api/admin/activity')
    expect(q.get('type')).toBeNull()
    expect(q.get('userId')).toBeNull()
  })
})
