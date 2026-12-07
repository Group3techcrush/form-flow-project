import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsonResponse } from '../test/fetchMock.js'
import AdminApp from './AdminApp.jsx'

const USER = { username: 'admin', role: 'admin' }
const ITEM_NEW = {
  id: '6b122ac3e0db20a6bb6a602d',
  name: 'Amina Bello',
  email: 'amina@example.com',
  message: 'Hello FormFlow,\nI would like a product demo next week.',
  createdAt: '2026-12-07T09:52:40.820Z',
  readAt: null,
  readBy: null,
}
const ITEM_READ = {
  id: '6b122ac3e0db20a6bb6a6030',
  name: 'John Doe',
  email: 'john@example.com',
  message: 'Pricing for a team of twenty?',
  createdAt: '2026-12-05T08:00:00.000Z',
  readAt: '2026-12-05T09:00:00.000Z',
  readBy: 'second',
}
const STATS = {
  total: 2,
  unread: 1,
  today: 1,
  last7Days: 2,
  last30Days: 2,
  daily: Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 24 + i)).toISOString().slice(0, 10),
    count: i === 13 ? 1 : 0,
  })),
  timeZone: 'UTC',
  generatedAt: '2026-12-07T10:00:00.000Z',
}
const page = (items, extra = {}) => ({ items, page: 1, pageSize: 25, total: items.length, totalPages: 1, ...extra })
const UNAUTHORIZED = () => jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Please sign in to continue' } })

/** Fetch mock routed by "METHOD /path" (query string ignored); records every call. */
function mockApi(routes) {
  const fn = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${url.split('?')[0]}`
    const handler = routes[key] ?? Object.entries(routes).find(([k]) => k.endsWith('*') && key.startsWith(k.slice(0, -1)))?.[1]
    if (!handler) return jsonResponse(404, { error: { code: 'NOT_FOUND', message: `no mock for ${key}` } })
    return handler(url, init)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

const signedInRoutes = (overrides = {}) => ({
  'GET /api/admin/session': () => jsonResponse(200, { user: USER, expiresAt: '2026-12-07T18:00:00.000Z' }),
  'GET /api/admin/stats': () => jsonResponse(200, STATS),
  'GET /api/admin/submissions': () => jsonResponse(200, page([ITEM_NEW, ITEM_READ])),
  ...overrides,
})

const callsTo = (fn, prefix, method = 'GET') =>
  fn.mock.calls.filter(([url, init = {}]) => url.startsWith(prefix) && (init.method ?? 'GET') === method)

beforeEach(() => {
  window.history.replaceState(null, '', '/admin')
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('admin sign in', () => {
  it('shows the sign in form when there is no session, then the dashboard after signing in', async () => {
    const fetchFn = mockApi({
      ...signedInRoutes(),
      'GET /api/admin/session': UNAUTHORIZED,
      'POST /api/admin/session': () => jsonResponse(200, { user: USER, expiresAt: '2026-12-07T18:00:00.000Z' }),
    })
    const user = userEvent.setup()
    render(<AdminApp />)

    const username = await screen.findByLabelText('Username')
    expect(screen.getByRole('heading', { name: 'Sign in to view messages' })).toBeInTheDocument()
    expect(username).toHaveFocus()
    expect(document.title).toBe('FormFlow Admin')

    await user.type(username, 'admin')
    await user.type(screen.getByLabelText('Password'), 'correct horse battery staple')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: 'Messages', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('admin', { selector: 'strong' })).toBeInTheDocument()
    const [, init] = callsTo(fetchFn, '/api/admin/session', 'POST')[0]
    expect(JSON.parse(init.body)).toEqual({ username: 'admin', password: 'correct horse battery staple' })
    expect(init.credentials).toBe('same-origin')
  })

  it('explains a wrong password, clears it and keeps the username', async () => {
    mockApi({
      'GET /api/admin/session': UNAUTHORIZED,
      'POST /api/admin/session': () =>
        jsonResponse(401, { error: { code: 'INVALID_CREDENTIALS', message: 'Incorrect username or password' } }),
    })
    const user = userEvent.setup()
    render(<AdminApp />)
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'wrong password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect username or password.')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByLabelText('Password')).toHaveFocus()
    expect(screen.getByLabelText('Username')).toHaveValue('admin')
  })

  it('asks for both fields before sending anything, and can show the password', async () => {
    const fetchFn = mockApi({ 'GET /api/admin/session': UNAUTHORIZED })
    const user = userEvent.setup()
    render(<AdminApp />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your username and password.')
    expect(callsTo(fetchFn, '/api/admin/session', 'POST')).toHaveLength(0)

    const password = screen.getByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'Show' }))
    expect(password).toHaveAttribute('type', 'text')
  })

  it('reports rate limiting in plain language', async () => {
    mockApi({
      'GET /api/admin/session': UNAUTHORIZED,
      'POST /api/admin/session': () => jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'x' } }),
    })
    const user = userEvent.setup()
    render(<AdminApp />)
    await user.type(await screen.findByLabelText('Username'), 'admin')
    await user.type(screen.getByLabelText('Password'), 'whatever pw')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many sign in attempts')
  })
})

describe('admin dashboard', () => {
  it('shows the summary, the chart and each message with sender, time, delivery and status', async () => {
    mockApi(signedInRoutes())
    render(<AdminApp />)

    const table = await screen.findByRole('table', { name: /Messages, newest first/ })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByRole('button', { name: /Amina Bello amina@example.com/ })).toBeInTheDocument()
    expect(within(rows[0]).getByText('Delivered')).toBeInTheDocument()
    expect(within(rows[0]).getByText('New')).toBeInTheDocument()
    expect(rows[0].querySelector('time')).toHaveAttribute('dateTime', ITEM_NEW.createdAt)
    expect(within(rows[1]).getByText('Opened')).toBeInTheDocument()

    const summary = screen.getByRole('region', { name: 'Summary' })
    expect(within(summary).getByText('Total messages').nextSibling).toHaveTextContent('2')
    expect(within(summary).getByText('New').nextSibling).toHaveTextContent('1')
    expect(screen.getByText('Showing 1 to 2 of 2 messages')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /1 messages in the last 14 days/ })).toBeInTheDocument()
  })

  it('opens a message, records it as opened, and returns focus when closed', async () => {
    const fetchFn = mockApi(
      signedInRoutes({
        'POST /api/admin/submissions/*': () =>
          jsonResponse(200, { item: { ...ITEM_NEW, readAt: '2026-12-07T10:05:00.000Z', readBy: 'admin' } }),
      }),
    )
    const user = userEvent.setup()
    render(<AdminApp />)
    const sender = await screen.findByRole('button', { name: /Amina Bello/ })
    await user.click(sender)

    const dialog = screen.getByRole('dialog', { name: 'Amina Bello' })
    expect(within(dialog).getByText(/I would like a product demo next week\./)).toBeInTheDocument()
    expect(within(dialog).getByText(ITEM_NEW.id)).toBeInTheDocument()
    expect(within(dialog).getByText('Delivered')).toBeInTheDocument()
    expect(within(dialog).getByText(/UTC: 2026-12-07 09:52:40Z/)).toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getByText(/First opened by admin/)).toBeInTheDocument())

    const reply = within(dialog).getByRole('link', { name: 'Reply by email' })
    expect(reply).toHaveAttribute('href', 'mailto:amina%40example.com?subject=Re%3A%20Your%20message%20to%20FormFlow')

    expect(callsTo(fetchFn, `/api/admin/submissions/${ITEM_NEW.id}/read`, 'POST')).toHaveLength(1)
    const summary = screen.getByRole('region', { name: 'Summary' })
    expect(within(summary).getByText('New').nextSibling).toHaveTextContent('0')

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(sender).toHaveFocus()
    expect(within(sender.closest('tr')).getByText('Opened')).toBeInTheDocument()
  })

  it('does not record an already opened message again', async () => {
    const fetchFn = mockApi(signedInRoutes())
    const user = userEvent.setup()
    render(<AdminApp />)
    await user.click(await screen.findByRole('button', { name: /John Doe/ }))
    expect(screen.getByRole('dialog')).toHaveTextContent('First opened by second')
    expect(callsTo(fetchFn, '/api/admin/submissions/', 'POST')).toHaveLength(0)
  })

  it('searches after a short pause and filters by status, starting again at page 1', async () => {
    const fetchFn = mockApi(signedInRoutes())
    const user = userEvent.setup()
    render(<AdminApp />)
    await screen.findByRole('table', { name: /Messages, / })

    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'amina')
    await waitFor(() => expect(callsTo(fetchFn, '/api/admin/submissions?q=amina')).toHaveLength(1))
    expect(window.location.search).toBe('?q=amina')

    await user.selectOptions(screen.getByLabelText('Status'), 'new')
    await waitFor(() =>
      expect(callsTo(fetchFn, '/api/admin/submissions?q=amina&status=new&page=1&pageSize=25')).toHaveLength(1),
    )
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
      'href',
      '/api/admin/submissions/export?q=amina&status=new',
    )

    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('')
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('restores filters from the address bar', async () => {
    window.history.replaceState(null, '', '/admin?status=read&sort=oldest&page=2&pageSize=10')
    const fetchFn = mockApi(signedInRoutes())
    render(<AdminApp />)
    await screen.findByRole('table', { name: /Messages, / })
    expect(callsTo(fetchFn, '/api/admin/submissions?status=read&sort=oldest&page=2&pageSize=10')).toHaveLength(1)
    expect(screen.getByLabelText('Order')).toHaveValue('oldest')
  })

  it('shows friendly empty states', async () => {
    mockApi(signedInRoutes({ 'GET /api/admin/submissions': () => jsonResponse(200, page([])) }))
    render(<AdminApp />)
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument()
  })

  it('pages through results', async () => {
    const fetchFn = mockApi(
      signedInRoutes({ 'GET /api/admin/submissions': () => jsonResponse(200, page([ITEM_NEW], { total: 30, totalPages: 2 })) }),
    )
    const user = userEvent.setup()
    render(<AdminApp />)
    await screen.findByText('Page 1 of 2')
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(callsTo(fetchFn, '/api/admin/submissions?page=2&pageSize=25')).toHaveLength(1))
  })

  it('shows an error with a retry when the list cannot load', async () => {
    let fail = true
    mockApi(
      signedInRoutes({
        'GET /api/admin/submissions': () =>
          fail
            ? jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'x' } })
            : jsonResponse(200, page([ITEM_NEW])),
      }),
    )
    const user = userEvent.setup()
    render(<AdminApp />)
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: /Amina Bello/ })).toBeInTheDocument()
  })

  it('returns to sign in when the session expires', async () => {
    mockApi(signedInRoutes({ 'GET /api/admin/submissions': UNAUTHORIZED }))
    render(<AdminApp />)
    expect(await screen.findByText('Your session has ended. Please sign in again.')).toBeInTheDocument()
    expect(screen.getByLabelText('Username')).toBeInTheDocument()
  })

  it('signs out', async () => {
    const fetchFn = mockApi(signedInRoutes({ 'DELETE /api/admin/session': () => new Response(null, { status: 204 }) }))
    const user = userEvent.setup()
    render(<AdminApp />)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument()
    expect(callsTo(fetchFn, '/api/admin/session', 'DELETE')).toHaveLength(1)
  })
})
