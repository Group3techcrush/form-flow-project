import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Root from '../Root.jsx'
import { navigate } from '../router/router.js'
import { apiError, callsTo, jsonResponse, mockApi, noContent } from '../test/fetchMock.js'
import { resetSession } from './session.js'

const USER = {
  id: '019af1c2-7b3e-7d41-9a6c-3f2e8b7c1d05',
  email: 'ada@example.com',
  displayName: 'Ada Lovelace',
  role: 'user',
  emailVerifiedAt: null,
  theme: 'system',
  timeZone: 'Africa/Lagos',
  createdAt: '2026-12-01T10:00:00.000Z',
}
const ME = () => jsonResponse(200, { user: USER, expiresAt: '2026-12-09T10:00:00.000Z', emailVerificationEnabled: false })
const UNAUTHORIZED = () => apiError(401, 'UNAUTHORIZED', 'Please sign in to continue')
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
const MSG_WAITING = { ...MSG, id: '019af1c2-0000-7000-8000-000000000002', message: 'Second question about pricing', status: 'unread', readAt: null }
const STATS = {
  total: 2,
  read: 1,
  unread: 1,
  averageSecondsToRead: 34_200,
  weekly: [
    { weekStart: '2026-11-30', count: 0 },
    { weekStart: '2026-12-07', count: 2 },
  ],
  timeZone: 'Africa/Lagos',
  generatedAt: '2026-12-08T10:00:00.000Z',
}
const SESSIONS = [
  { id: 's1', userAgentLabel: 'Chrome on Linux', createdAt: '2026-12-08T09:00:00.000Z', lastSeenAt: '2026-12-08T10:00:00.000Z', expiresAt: '2026-12-09T09:00:00.000Z', current: true },
  { id: 's2', userAgentLabel: 'Safari on iOS', createdAt: '2026-12-07T09:00:00.000Z', lastSeenAt: '2026-12-07T10:00:00.000Z', expiresAt: '2026-12-08T09:00:00.000Z', current: false },
]

const signedIn = (overrides = {}) => ({
  'GET /api/auth/me': ME,
  'GET /api/me/stats': () => jsonResponse(200, STATS),
  'GET /api/me/submissions': () => jsonResponse(200, { items: [MSG_WAITING, MSG], nextCursor: null }),
  'GET /api/me/activity': () => jsonResponse(200, { items: [] }),
  'GET /api/auth/sessions': () => jsonResponse(200, { items: SESSIONS }),
  ...overrides,
})

function open(path) {
  window.history.replaceState(null, '', path)
  return render(<Root />)
}

beforeEach(() => {
  resetSession()
  window.localStorage.clear()
  document.documentElement.setAttribute('data-theme', 'light')
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('route guards', () => {
  it('sends a signed out visitor to sign in, then back to the page they asked for', async () => {
    const user = userEvent.setup()
    let session = UNAUTHORIZED
    const fetchFn = mockApi(
      signedIn({
        'GET /api/auth/me': () => session(),
        'POST /api/auth/login': () => {
          session = ME
          return jsonResponse(200, { user: USER, expiresAt: '2026-12-09T10:00:00.000Z' })
        },
      }),
    )
    open('/dashboard/submissions?status=read')
    // The first test also pays for loading the lazy chunks.
    await screen.findByRole('heading', { name: 'Sign in', level: 1 }, { timeout: 3000 })
    expect(window.location.pathname).toBe('/login')
    expect(new URLSearchParams(window.location.search).get('next')).toBe('/dashboard/submissions?status=read')

    await user.type(screen.getByLabelText(/^Email/), '  Ada@Example.com ')
    await user.type(screen.getByLabelText(/^Password/), 'correct horse battery staple')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    await screen.findByRole('heading', { name: 'My messages', level: 1 }, { timeout: 3000 })
    expect(window.location.pathname + window.location.search).toBe('/dashboard/submissions?status=read')
    expect(callsTo(fetchFn, 'POST /api/auth/login')[0].body).toEqual({ email: 'ada@example.com', password: 'correct horse battery staple' })
    expect(callsTo(fetchFn, 'GET /api/me/submissions').at(-1).query.get('status')).toBe('read')
  })

  it('never follows a "next" that leaves the dashboard', async () => {
    const user = userEvent.setup()
    mockApi(signedIn({ 'POST /api/auth/login': () => jsonResponse(200, { user: USER }) }))
    open('/login?next=https%3A%2F%2Fevil.example')
    await user.type(await screen.findByLabelText(/^Email/), 'ada@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'x')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'))
  })

  it('returns to sign in with a notice when the session ends mid way', async () => {
    let list = () => jsonResponse(200, { items: [MSG], nextCursor: null })
    mockApi(signedIn({ 'GET /api/me/submissions': (...a) => list(...a) }))
    open('/dashboard')
    await screen.findByText(/Good (morning|afternoon|evening), Ada/)
    list = UNAUTHORIZED
    act(() => navigate('/dashboard/submissions'))
    await screen.findByText('Your session has ended. Please sign in again.')
    expect(window.location.pathname).toBe('/login')
  })

  it('offers a retry when the server cannot be reached', async () => {
    let me = () => apiError(503, 'SERVICE_UNAVAILABLE')
    mockApi(signedIn({ 'GET /api/auth/me': () => me() }))
    open('/dashboard')
    expect(await screen.findByRole('alert')).toHaveTextContent('FormFlow is temporarily unavailable')
    me = ME
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Overview', level: 1 })).toBeInTheDocument()
  })
})

describe('overview', () => {
  it('greets the user and shows their numbers, chart and latest messages', async () => {
    mockApi(signedIn())
    open('/dashboard')
    expect(await screen.findByText(/, Ada\. Here is how your messages are doing\./)).toBeInTheDocument()
    const numbers = await screen.findByRole('region', { name: 'Your numbers' })
    expect(within(numbers).getByText('Messages sent').nextSibling).toHaveTextContent('2')
    expect(within(numbers).getByText('Average time until read').nextSibling).toHaveTextContent('9 h 30 min')
    expect(screen.getByRole('img', { name: /2 messages in total across 2 periods/ })).toBeInTheDocument()
    const latest = screen.getByRole('region', { name: 'Latest messages' })
    expect(within(latest).getByRole('link', { name: 'Hello, can I get an invoice for December?' })).toHaveAttribute('href', `/dashboard/submissions/${MSG.id}`)
    expect(within(latest).getByText('Waiting')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Send a new message/ })[0]).toHaveAttribute('href', '/dashboard/new')
    expect(document.title).toBe('Overview · FormFlow')
  })

  it('asks the stats in the user\'s saved time zone', async () => {
    const fetchFn = mockApi(signedIn())
    open('/dashboard')
    await screen.findByRole('region', { name: 'Your numbers' })
    expect(callsTo(fetchFn, 'GET /api/me/stats')[0].query.get('tz')).toBe('Africa/Lagos')
  })

  it('invites a first message when there are none', async () => {
    mockApi(signedIn({ 'GET /api/me/stats': () => jsonResponse(200, { ...STATS, total: 0, read: 0, unread: 0, averageSecondsToRead: null }) }))
    open('/dashboard')
    expect(await screen.findByRole('heading', { name: 'You have not sent any messages yet' })).toBeInTheDocument()
  })
})

describe('my messages: the four view states', () => {
  it('loading: a skeleton announced as loading', async () => {
    mockApi(signedIn({ 'GET /api/me/submissions': () => new Promise(() => {}) }))
    open('/dashboard/submissions')
    expect(await screen.findByText('Loading your messages')).toBeInTheDocument()
  })

  it('empty: a helpful next action, different when filters hide everything', async () => {
    const user = userEvent.setup()
    mockApi(signedIn({ 'GET /api/me/submissions': () => jsonResponse(200, { items: [], nextCursor: null }) }))
    open('/dashboard/submissions')
    expect(await screen.findByRole('link', { name: 'Send a message' })).toHaveAttribute('href', '/dashboard/new')
    await user.selectOptions(screen.getByLabelText('Status'), 'read')
    expect(await screen.findByText('No messages match these filters')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' }).at(-1))
    expect(await screen.findByRole('link', { name: 'Send a message' })).toBeInTheDocument()
  })

  it('error: a message and a retry, with its own text when the service is down', async () => {
    let list = () => apiError(503, 'SERVICE_UNAVAILABLE')
    mockApi(signedIn({ 'GET /api/me/submissions': () => list() }))
    open('/dashboard/submissions')
    const alert = (await screen.findByText('FormFlow is temporarily unavailable')).closest('[role="alert"]')
    expect(alert).toHaveTextContent('FormFlow is temporarily unavailable')
    list = () => apiError(500, 'INTERNAL_ERROR')
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('This could not be loaded')).toBeInTheDocument()
  })

  it('success: each message with its time in the user\'s zone and its status; filters go to the address bar', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn())
    open('/dashboard/submissions')
    const table = await screen.findByRole('table', { name: /Your messages/ })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    // 23:30 UTC on 6 Dec is 00:30 on 7 Dec in Lagos.
    expect(within(rows[1]).getByText(/Dec 7, 2026, 12:30/)).toBeInTheDocument()
    expect(within(rows[1]).getByText('Read')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search'), 'invoice')
    await waitFor(() => expect(callsTo(fetchFn, 'GET /api/me/submissions').at(-1).query.get('q')).toBe('invoice'))
    expect(window.location.search).toBe('?q=invoice')
  })

  it('pages forward and back with keyset cursors', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({
        'GET /api/me/submissions': (url) =>
          url.includes('cursor=c2')
            ? jsonResponse(200, { items: [MSG], nextCursor: null })
            : jsonResponse(200, { items: [MSG_WAITING], nextCursor: 'c2' }),
      }),
    )
    open('/dashboard/submissions')
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Page 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /Previous/ }))
    expect(await screen.findByText('Page 1')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'GET /api/me/submissions').map((c) => c.query.get('cursor'))).toEqual([null, 'c2', null])
  })
})

describe('message detail', () => {
  it('shows the full message, the time in the user\'s zone and when it was read, never by whom', async () => {
    mockApi(signedIn({ [`GET /api/me/submissions/${MSG.id}`]: () => jsonResponse(200, { item: MSG }) }))
    open(`/dashboard/submissions/${MSG.id}`)
    expect(await screen.findByText(MSG.message)).toBeInTheDocument()
    expect(screen.getByText(/Monday, December 7, 2026 at 12:30/)).toBeInTheDocument()
    expect(screen.getByText('Delivered')).toBeInTheDocument()
    expect(screen.getByText(/Read by our team on/)).toBeInTheDocument()
    expect(screen.queryByText(/staff/i)).not.toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toHaveTextContent('DashboardMy messagesMessage')
  })

  it('says so when the message is not found (or not theirs)', async () => {
    mockApi(signedIn({ 'GET /api/me/submissions/*': () => apiError(404, 'NOT_FOUND') }))
    open('/dashboard/submissions/019af1c2-0000-7000-8000-00000000dead')
    expect(await screen.findByRole('heading', { name: 'This message could not be found' })).toBeInTheDocument()
  })
})

describe('new message', () => {
  it('prefills name and email, links the confirmation to the stored message, and keeps the prefill', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({ 'POST /api/submissions': () => jsonResponse(201, { id: 'new-id', name: USER.displayName, email: USER.email, message: 'x', createdAt: '2026-12-08T10:00:00.000Z' }) }),
    )
    open('/dashboard/new')
    expect(await screen.findByLabelText(/^Name/)).toHaveValue('Ada Lovelace')
    expect(screen.getByLabelText(/^Email/)).toHaveValue('ada@example.com')
    await user.type(screen.getByLabelText(/^Message/), 'Please send me the December invoice 🙏')
    await user.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByRole('link', { name: 'View this message and its status' })).toHaveAttribute('href', '/dashboard/submissions/new-id')
    expect(callsTo(fetchFn, 'POST /api/submissions')[0].body).toEqual({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      message: 'Please send me the December invoice 🙏',
    })
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Ada Lovelace')
    expect(screen.getByLabelText(/^Message/)).toHaveValue('')
  })
})

describe('activity', () => {
  it('describes each event in words and links message events', async () => {
    mockApi(
      signedIn({
        'GET /api/me/activity': () =>
          jsonResponse(200, {
            items: [
              { type: 'submission_read', at: '2026-12-08T09:00:00.000Z', submissionId: MSG.id },
              { type: 'password_changed', at: '2026-12-07T09:00:00.000Z' },
            ],
          }),
      }),
    )
    open('/dashboard/activity')
    expect(await screen.findByRole('link', { name: 'Our team read your message' })).toHaveAttribute('href', `/dashboard/submissions/${MSG.id}`)
    expect(screen.getByText('You changed your password')).toBeInTheDocument()
  })
})

describe('registration', () => {
  it('checks every field before sending, counting emoji as one character', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi({ 'GET /api/auth/me': UNAUTHORIZED })
    open('/register')
    await user.type(await screen.findByLabelText(/^Display name/), '😀')
    await user.type(screen.getByLabelText(/^Email/), 'not-an-email')
    await user.type(screen.getByLabelText(/^Password/), 'short')
    await user.type(screen.getByLabelText(/^Confirm password/), 'other')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    const summary = screen.getByRole('alert')
    expect(within(summary).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Display name: Display name must be at least 2 characters',
      'Email: Must be a valid email address',
      'Password: Password must be at least 12 characters',
      'Confirm password: The two passwords do not match',
    ])
    expect(summary).toHaveFocus()
    expect(screen.getByText('1 / 100 characters (minimum 2)')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'POST /api/auth/register')).toHaveLength(0)
  })

  it('maps a server error to its field (a common password), then signs in and goes to the dashboard', async () => {
    const user = userEvent.setup()
    let register = () =>
      apiError(400, 'VALIDATION_ERROR', 'Request validation failed', [{ field: 'password', message: 'Password is too common; choose a stronger password' }])
    const fetchFn = mockApi(
      signedIn({
        'GET /api/auth/me': UNAUTHORIZED,
        'POST /api/auth/register': () => register(),
        'POST /api/auth/login': () => jsonResponse(200, { user: USER }),
      }),
    )
    open('/register')
    await user.type(await screen.findByLabelText(/^Display name/), '  Ada   Lovelace ')
    await user.type(screen.getByLabelText(/^Email/), 'Ada@Example.com')
    await user.type(screen.getByLabelText(/^Password/), 'password1234')
    await user.type(screen.getByLabelText(/^Confirm password/), 'password1234')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Password is too common; choose a stronger password', { selector: '.field__error' })).toBeInTheDocument()
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute('aria-invalid', 'true')

    register = () => jsonResponse(202, { message: 'ok' })
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'))
    expect(callsTo(fetchFn, 'POST /api/auth/register').at(-1).body).toEqual({ displayName: 'Ada Lovelace', email: 'ada@example.com', password: 'password1234' })
  })

  it('sends people whose address was already registered to sign in, without saying so', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /api/auth/me': UNAUTHORIZED,
      'POST /api/auth/register': () => jsonResponse(202, { message: 'ok' }),
      'POST /api/auth/login': () => apiError(401, 'INVALID_CREDENTIALS'),
    })
    open('/register')
    await user.type(await screen.findByLabelText(/^Display name/), 'Ada')
    await user.type(screen.getByLabelText(/^Email/), 'ada@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'a long passphrase here')
    await user.type(screen.getByLabelText(/^Confirm password/), 'a long passphrase here')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Your account is ready. Please sign in.')).toBeInTheDocument()
  })
})

describe('sign in', () => {
  it('explains a wrong password, clears it and keeps the email', async () => {
    const user = userEvent.setup()
    mockApi({ 'GET /api/auth/me': UNAUTHORIZED, 'POST /api/auth/login': () => apiError(401, 'INVALID_CREDENTIALS') })
    open('/login')
    await user.type(await screen.findByLabelText(/^Email/), 'ada@example.com')
    await user.type(screen.getByLabelText(/^Password/), 'wrong password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Incorrect email or password.')
    expect(alert).toHaveFocus()
    expect(screen.getByLabelText(/^Password/)).toHaveValue('')
    expect(screen.getByLabelText(/^Email/)).toHaveValue('ada@example.com')
  })
})

describe('account settings', () => {
  it('lists sessions with this device marked, signs out another one, and confirms before signing out everywhere', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(signedIn({ 'DELETE /api/auth/sessions/s2': noContent, 'DELETE /api/auth/sessions': noContent }))
    open('/account')
    const card = (await screen.findByRole('heading', { name: 'Where you are signed in' })).closest('section')
    const items = await within(card).findAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Chrome on Linux')
    expect(within(items[0]).getByText('This device')).toBeInTheDocument()

    await user.click(within(items[1]).getByRole('button', { name: /Sign out this session/ }))
    await waitFor(() => expect(within(card).getAllByRole('listitem')).toHaveLength(1))
    expect(await screen.findByText('Signed out Safari on iOS')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'DELETE /api/auth/sessions/s2')).toHaveLength(1)

    const trigger = within(card).getByRole('button', { name: 'Sign out everywhere' })
    await user.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Sign out everywhere?' })
    await user.keyboard('{Escape}')
    expect(dialog).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(callsTo(fetchFn, 'DELETE /api/auth/sessions')).toHaveLength(0)

    await user.click(trigger)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out everywhere' }))
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument()
  })

  it('saves theme and time zone to the account and applies the theme at once', async () => {
    const user = userEvent.setup()
    const fetchFn = mockApi(
      signedIn({
        'PATCH /api/auth/me': (_u, init) => jsonResponse(200, { user: { ...USER, ...JSON.parse(init.body) } }),
      }),
    )
    open('/account')
    await user.selectOptions(await screen.findByLabelText('Theme'), 'dark')
    await user.selectOptions(screen.getByLabelText('Time zone'), 'UTC')
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    expect(await screen.findByText('Preferences saved')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'PATCH /api/auth/me')[0].body).toEqual({ theme: 'dark', timeZone: 'UTC' })
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(window.localStorage.getItem('formflow-theme')).toBe('dark')
  })

  it('maps "current password is incorrect" to its field', async () => {
    const user = userEvent.setup()
    mockApi(signedIn({ 'POST /api/auth/password': () => apiError(401, 'INVALID_CREDENTIALS') }))
    open('/account')
    await user.type(await screen.findByLabelText(/^Current password/), 'not my password')
    await user.type(screen.getByLabelText(/^New password/), 'a brand new passphrase')
    await user.type(screen.getByLabelText(/^Confirm new password/), 'a brand new passphrase')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    const summary = (await screen.findByRole('heading', { name: 'There is a problem' })).closest('[role="alert"]')
    expect(summary).toHaveTextContent('Current password: Current password is incorrect')
    expect(screen.getByLabelText(/^Current password/)).toHaveValue('')
  })

  it('deletes the account only after the password is confirmed in a dialog', async () => {
    const user = userEvent.setup()
    let attempt = 0
    const fetchFn = mockApi(signedIn({ 'DELETE /api/auth/account': () => (++attempt === 1 ? apiError(401, 'INVALID_CREDENTIALS') : noContent()) }))
    open('/account')
    await user.click(await screen.findByRole('button', { name: 'Delete my account' }))
    const dialog = screen.getByRole('dialog', { name: 'Delete your account?' })
    const password = within(dialog).getByLabelText(/^Password/)
    expect(password).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }))
    expect(within(dialog).getByText('Password is required')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'DELETE /api/auth/account')).toHaveLength(0)

    await user.type(password, 'wrong')
    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }))
    expect(await within(dialog).findByText('Incorrect password')).toBeInTheDocument()

    await user.type(password, 'right one')
    await user.click(within(dialog).getByRole('button', { name: 'Delete account' }))
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(await screen.findByText('Your account has been deleted.')).toBeInTheDocument()
    expect(callsTo(fetchFn, 'DELETE /api/auth/account').at(-1).body).toEqual({ password: 'right one' })
  })
})
