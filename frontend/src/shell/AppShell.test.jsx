import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { navigate } from '../router/router.js'
import { AppShell } from './AppShell.jsx'

const NAV = [
  { to: '/dashboard', label: 'Overview', icon: 'home', exact: true },
  { to: '/dashboard/submissions', label: 'Messages', icon: 'inbox' },
  { to: '/account', label: 'Account', icon: 'user' },
]

const shell = (props = {}) => (
  <AppShell
    area="Dashboard"
    nav={NAV}
    title="Messages"
    breadcrumbs={[
      { to: '/dashboard', label: 'Dashboard' },
      { to: '/dashboard/submissions', label: 'Messages' },
    ]}
    {...props}
  >
    <p>Page content</p>
  </AppShell>
)

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '/dashboard/submissions/abc')
})
afterEach(() => window.history.replaceState(null, '', '/'))

describe('AppShell', () => {
  it('has a skip link to the main content, landmarks, a breadcrumb and one h1', () => {
    render(shell())
    const skip = screen.getByRole('link', { name: 'Skip to content' })
    expect(skip).toHaveAttribute('href', '#main-content')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content')
    expect(screen.getByRole('banner')).toHaveTextContent('Dashboard')
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' })
    expect(within(crumbs).getByText('Messages')).toHaveAttribute('aria-current', 'page')
    expect(within(crumbs).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('marks the current section in the sidebar', () => {
    render(shell())
    const nav = screen.getByRole('navigation', { name: 'Dashboard navigation' })
    expect(within(nav).getByRole('link', { name: 'Messages' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')
  })

  it('collapses the sidebar to icons, keeps names for screen readers and remembers it', async () => {
    const user = userEvent.setup()
    const { unmount } = render(shell())
    // The toggle sits at the start of the top bar, not at the foot of the sidebar.
    const banner = screen.getByRole('banner')
    await user.click(within(banner).getByRole('button', { name: 'Collapse sidebar' }))
    const toggle = within(banner).getByRole('button', { name: 'Expand sidebar' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAttribute('aria-controls', 'shell-sidebar')
    expect(toggle).toHaveAttribute('data-tooltip', 'Expand sidebar')
    const nav = screen.getByRole('navigation', { name: 'Dashboard navigation' })
    expect(nav).toHaveAttribute('id', 'shell-sidebar')
    expect(within(nav).queryByRole('button')).not.toBeInTheDocument()
    // Collapsed, each label is a tooltip that still names the link.
    expect(within(nav).getByRole('link', { name: 'Messages' })).toBeInTheDocument()
    unmount()
    render(shell())
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument()
  })

  it('opens a focus trapped drawer on small screens, closes on Escape and returns focus', async () => {
    const user = userEvent.setup()
    render(shell())
    const open = screen.getByRole('button', { name: 'Open navigation' })
    await user.click(open)
    const drawer = screen.getByRole('dialog', { name: 'Dashboard navigation' })
    expect(open).toHaveAttribute('aria-expanded', 'true')
    expect(drawer).toContainElement(document.activeElement)
    for (let i = 0; i < 5; i++) await user.tab()
    expect(drawer).toContainElement(document.activeElement)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(open).toHaveFocus()
  })

  it('closes the drawer after choosing a page', async () => {
    const user = userEvent.setup()
    render(shell())
    await user.click(screen.getByRole('button', { name: 'Open navigation' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Account' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.location.pathname).toBe('/account')
  })

  it('moves focus to the page heading after navigation, not on first load', () => {
    render(shell())
    const heading = screen.getByRole('heading', { level: 1 })
    expect(heading).not.toHaveFocus()
    act(() => navigate('/dashboard'))
    expect(heading).toHaveFocus()
  })

  it('shows the realm on the frame so the admin console looks different', () => {
    const { container } = render(shell({ realm: 'admin', area: 'Admin' }))
    expect(container.querySelector('.shell')).toHaveAttribute('data-realm', 'admin')
  })
})
