import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { Link } from './Link.jsx'
import { matchPath, navigate, useLocation } from './router.js'

function Where() {
  const { pathname, query } = useLocation()
  return (
    <p data-testid="where">
      {pathname}
      {query.get('tab') ? ` tab=${query.get('tab')}` : ''}
    </p>
  )
}

afterEach(() => window.history.replaceState(null, '', '/'))

describe('matchPath', () => {
  it.each([
    ['/dashboard', '/dashboard', {}, {}],
    ['/dashboard/submissions/:id', '/dashboard/submissions/abc', {}, { id: 'abc' }],
    ['/dashboard/submissions/:id', '/dashboard/submissions/a%20b', {}, { id: 'a b' }],
    ['/dashboard', '/dashboard/activity', {}, null],
    ['/dashboard', '/dashboard/activity', { prefix: true }, {}],
    ['/dashboard/activity', '/dashboard', { prefix: true }, null],
    ['/account', '/dashboard', {}, null],
    ['/x/:id', '/x/%E0%A4%A', {}, null], // malformed escape: no match instead of a crash
  ])('%s against %s %j gives %j', (pattern, pathname, options, expected) => {
    expect(matchPath(pattern, pathname, options)).toEqual(expected)
  })
})

describe('navigation', () => {
  it('navigate pushes history and re-renders; back works', async () => {
    render(<Where />)
    expect(screen.getByTestId('where')).toHaveTextContent('/')
    act(() => navigate('/dashboard?tab=week'))
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard tab=week')
    const before = window.history.length
    act(() => navigate('/dashboard?tab=week')) // same place: no new entry
    expect(window.history.length).toBe(before)
    act(() => navigate('/account', { replace: true }))
    expect(window.history.length).toBe(before)
    expect(screen.getByTestId('where')).toHaveTextContent('/account')
  })

  it('refuses to navigate to another site', () => {
    expect(() => navigate('https://example.com/phish')).toThrow('only goes to paths on this site')
    expect(() => navigate('//example.com/phish')).toThrow()
  })

  it('a plain click on Link navigates without reloading; a modified click is left to the browser', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Link to="/dashboard/activity" current="section">
          Activity
        </Link>
        <Link to="/dashboard" current="exact">
          Overview
        </Link>
        <Where />
      </>,
    )
    await user.click(screen.getByRole('link', { name: 'Activity' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard/activity')
    expect(screen.getByRole('link', { name: 'Activity' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')

    await user.keyboard('{Control>}')
    await user.click(screen.getByRole('link', { name: 'Overview' }))
    await user.keyboard('{/Control}')
    expect(screen.getByTestId('where')).toHaveTextContent('/dashboard/activity')
  })

  it('follows the browser back button', () => {
    render(<Where />)
    act(() => navigate('/one'))
    act(() => {
      window.history.replaceState(null, '', '/two')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(screen.getByTestId('where')).toHaveTextContent('/two')
  })
})
