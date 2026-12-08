import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.jsx'
import { VERSION_OK, mockFetch } from './test/fetchMock.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('landing page', () => {
  it('shows branding, a heading and the release version from /api/version', async () => {
    mockFetch({ 'GET /api/version': VERSION_OK })
    render(<App />)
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

  it('has no public form: visitors sign in or register, then come back to write their message', () => {
    const fetchFn = mockFetch({ 'GET /api/version': VERSION_OK })
    render(<App />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /send message/i })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in and write a message' })).toHaveAttribute('href', '/dashboard/new')
    expect(screen.getByRole('link', { name: 'Create a free account' })).toHaveAttribute('href', '/register?next=%2Fdashboard%2Fnew')
    expect(fetchFn.mock.calls.some(([url]) => url === '/api/submissions')).toBe(false)
  })
})
