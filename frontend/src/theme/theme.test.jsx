import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { THEME_KEY, getThemeChoice, resolveTheme, setThemeChoice } from './theme.js'
import { ThemeToggle } from './ThemeToggle.jsx'

let prefersDark = false
const changeListeners = []

beforeEach(() => {
  window.localStorage.clear()
  prefersDark = false
  vi.stubGlobal('matchMedia', (query) => ({
    get matches() {
      return query.includes('dark') && prefersDark
    },
    addEventListener: (_, fn) => changeListeners.push(fn),
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.documentElement.setAttribute('data-theme', 'light')
})

describe('theme', () => {
  it('defaults to the device setting and ignores junk in storage', () => {
    expect(getThemeChoice()).toBe('system')
    expect(resolveTheme()).toBe('light')
    prefersDark = true
    expect(resolveTheme()).toBe('dark')
    window.localStorage.setItem(THEME_KEY, 'purple')
    expect(getThemeChoice()).toBe('system')
  })

  it('stores a manual choice, applies it to <html>, and "system" clears it', () => {
    setThemeChoice('dark')
    expect(window.localStorage.getItem(THEME_KEY)).toBe('dark')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    setThemeChoice('system')
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull()
    expect(document.documentElement).toHaveAttribute('data-theme', 'light')
    expect(() => setThemeChoice('neon')).toThrow('Unknown theme')
  })

  it('the toggle says what it will do and switches the theme', async () => {
    const user = userEvent.setup()
    render(<ThemeToggle />)
    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
    expect(screen.getByRole('button', { name: 'Switch to light theme' })).toBeInTheDocument()
  })

  it('theme-init.js (run before first paint) agrees with the module', async () => {
    window.localStorage.setItem(THEME_KEY, 'dark')
    // The same file the page loads from /theme-init.js.
    await import('../../public/theme-init.js?init=1')
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark')
  })
})
