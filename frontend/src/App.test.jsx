import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.jsx'
import { VERSION_OK, htmlResponse, jsonResponse, mockFetch } from './test/fetchMock.js'

const VALID = { name: 'John Doe', email: 'john@example.com', message: 'I would like to know more about FormFlow.' }

afterEach(() => {
  vi.unstubAllGlobals()
})

function setup(routes) {
  const fetchFn = mockFetch({ 'GET /api/version': VERSION_OK, ...routes })
  const user = userEvent.setup()
  render(<App />)
  const fields = {
    name: screen.getByLabelText(/^Name/),
    email: screen.getByLabelText(/^Email/),
    message: screen.getByLabelText(/^Message/),
  }
  const submit = screen.getByRole('button', { name: /send message/i })
  const status = screen.getByRole('status')
  return { fetchFn, user, fields, submit, status }
}

async function fill(user, fields, values = VALID) {
  for (const [key, value] of Object.entries(values)) {
    await user.clear(fields[key])
    if (value) await user.type(fields[key], value)
  }
}

const submissionCalls = (fetchFn) => fetchFn.mock.calls.filter(([url]) => url === '/api/submissions')

describe('landing page', () => {
  it('shows branding, a heading and the release version from /api/version', async () => {
    setup()
    expect(screen.getByRole('banner')).toHaveTextContent('FormFlow')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Get in touch with FormFlow')
    expect(await screen.findByTestId('release')).toHaveTextContent('Version 1.2.0 (abc1234)')
  })

  it('hides the version when the API is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    render(<App />)
    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(screen.queryByTestId('release')).not.toBeInTheDocument()
  })

  it('uses the field name "message" (not "msg")', () => {
    const { fields } = setup()
    expect(fields.message).toHaveAttribute('name', 'message')
    expect(fields.message).toHaveAttribute('id', 'message')
  })
})

describe('client side validation', () => {
  it('blocks an empty submit, shows field errors and focuses the first invalid field', async () => {
    const { fetchFn, user, fields, submit, status } = setup()
    await user.click(submit)

    expect(submissionCalls(fetchFn)).toHaveLength(0)
    expect(screen.getByText('Name is required')).toBeInTheDocument()
    expect(screen.getByText('Email is required')).toBeInTheDocument()
    expect(screen.getByText('Message is required')).toBeInTheDocument()
    expect(fields.name).toHaveAttribute('aria-invalid', 'true')
    expect(fields.name).toHaveAccessibleDescription('Name is required')
    expect(fields.name).toHaveFocus()
    expect(status).toHaveTextContent(/correct the highlighted fields/i)
  })

  it('rejects whitespace only values and a bad email format', async () => {
    const { fetchFn, user, fields, submit } = setup()
    await fill(user, fields, { name: '   ', email: 'john@', message: '          ' })
    await user.click(submit)
    expect(submissionCalls(fetchFn)).toHaveLength(0)
    expect(screen.getByText('Name is required')).toBeInTheDocument()
    expect(screen.getByText('Must be a valid email address')).toBeInTheDocument()
    expect(screen.getByText('Message is required')).toBeInTheDocument()
  })

  it('clears an error as soon as the field becomes valid', async () => {
    const { user, fields, submit } = setup()
    await user.click(submit)
    await user.type(fields.name, 'Jo')
    expect(screen.queryByText('Name is required')).not.toBeInTheDocument()
    expect(fields.name).toHaveAttribute('aria-invalid', 'false')
  })

  it('counts the message like the API: an emoji is one character, and the counter is linked to the field', async () => {
    const user = userEvent.setup()
    const { fields } = setup()
    // The browser's maxLength counts UTF-16 units (an emoji is 2), so counted fields do not use it.
    expect(fields.name).not.toHaveAttribute('maxLength')
    expect(fields.message).not.toHaveAttribute('maxLength')
    expect(fields.email).toHaveAttribute('maxLength', '254')
    await user.type(fields.message, 'Hi 😀😀')
    const counter = screen.getByText('5 / 2000 characters (minimum 10)')
    expect(fields.message.getAttribute('aria-describedby')).toContain(counter.id)
  })

  it('lists every problem in an error summary that links to the fields', async () => {
    const user = userEvent.setup()
    const { fields, submit } = setup()
    await user.type(fields.email, 'bad')
    await user.click(submit)
    const summary = screen.getByRole('alert')
    expect(summary).toHaveTextContent('There is a problem')
    const links = within(summary).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual([
      'Name: Name is required',
      'Email: Must be a valid email address',
      'Message: Message is required',
    ])
    expect(fields.name).toHaveFocus() // focus goes to the first field, the summary is announced
    await user.click(links[1])
    expect(fields.email).toHaveFocus()
  })
})

describe('submitting', () => {
  it('shows a busy state, prevents duplicate submits and sends normalised JSON once', async () => {
    let resolveRequest
    const { fetchFn, user, fields, submit, status } = setup({
      'POST /api/submissions': () =>
        new Promise((resolve) => {
          resolveRequest = () => resolve(jsonResponse(201, { id: 'abc', ...VALID, createdAt: '2026-12-03T10:00:00.000Z' }))
        }),
    })
    await fill(user, fields, { ...VALID, name: '  John   Doe ', email: 'John@Example.com' })
    await user.click(submit)

    const busyButton = screen.getByRole('button', { name: /sending/i })
    expect(busyButton).toBeDisabled()
    expect(screen.getByRole('form', { name: /send us a message/i })).toHaveAttribute('aria-busy', 'true')
    expect(fields.name).toHaveAttribute('readonly')
    expect(status).toHaveTextContent('Sending your message...')

    // Second click and Enter while in flight: ignored.
    await user.click(busyButton)
    await user.type(fields.email, '{Enter}')
    expect(submissionCalls(fetchFn)).toHaveLength(1)

    const [, init] = submissionCalls(fetchFn)[0]
    expect(JSON.parse(init.body)).toEqual({ name: 'John Doe', email: 'john@example.com', message: VALID.message })

    resolveRequest()
    await waitFor(() => expect(status).toHaveTextContent(/your message has been sent/i))
  })

  it('on success clears the form and shows the success message', async () => {
    const { user, fields, submit, status } = setup({
      'POST /api/submissions': () => jsonResponse(201, { id: 'abc', ...VALID, createdAt: '2026-12-03T10:00:00.000Z' }),
    })
    await fill(user, fields)
    await user.click(submit)

    await waitFor(() => expect(status).toHaveTextContent('Thank you! Your message has been sent.'))
    expect(status).toHaveClass('status--success')
    expect(status).toHaveAttribute('aria-live', 'polite')
    expect(fields.name).toHaveValue('')
    expect(fields.email).toHaveValue('')
    expect(fields.message).toHaveValue('')
    expect(screen.getByRole('button', { name: /send message/i })).toBeEnabled()
  })
})

describe('error rendering', () => {
  it('shows server side field errors next to the fields and keeps the input', async () => {
    const { user, fields, submit, status } = setup({
      'POST /api/submissions': () =>
        jsonResponse(400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: [{ field: 'email', message: 'Must be a valid email address' }],
            requestId: 'r1',
          },
        }),
    })
    await fill(user, fields)
    await user.click(submit)

    await waitFor(() => expect(status).toHaveTextContent(/correct the highlighted fields/i))
    expect(fields.email).toHaveAttribute('aria-invalid', 'true')
    expect(fields.email).toHaveAccessibleDescription('Must be a valid email address')
    expect(fields.email).toHaveFocus()
    expect(fields.name).toHaveValue(VALID.name)
  })

  it.each([
    ['backend returns 503', () => jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'x', requestId: 'r' } }), /temporarily unavailable/i],
    ['Nginx returns a 502 HTML page', () => htmlResponse(502), /temporarily unavailable/i],
    ['rate limited', () => jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'x' } }), /wait a minute/i],
    ['unexpected 500', () => jsonResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'x' } }), /something went wrong/i],
  ])('shows a friendly message when the %s, keeping the input', async (_label, handler, expected) => {
    const { user, fields, submit, status } = setup({ 'POST /api/submissions': handler })
    await fill(user, fields)
    await user.click(submit)

    await waitFor(() => expect(status).toHaveTextContent(expected))
    expect(status).toHaveClass('status--error')
    expect(fields.message).toHaveValue(VALID.message)
    expect(screen.getByRole('button', { name: /send message/i })).toBeEnabled()
  })

  it('shows a friendly message when the backend is unreachable', async () => {
    const { user, fields, submit, status } = setup()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await fill(user, fields)
    await user.click(submit)
    await waitFor(() => expect(status).toHaveTextContent(/could not reach FormFlow/i))
    expect(within(status).queryByText(/Failed to fetch/)).not.toBeInTheDocument()
  })
})
