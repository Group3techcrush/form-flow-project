import { useSyncExternalStore } from 'react'

/** Same key and values as public/theme-init.js, which applies the theme before first paint. */
export const THEME_KEY = 'formflow-theme'
export const THEME_CHOICES = Object.freeze(['system', 'light', 'dark'])

const listeners = new Set()
const darkQuery = () => window.matchMedia?.('(prefers-color-scheme: dark)')

/** What the person chose: 'system' (follow the device), 'light' or 'dark'. */
export function getThemeChoice() {
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    return THEME_CHOICES.includes(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

/** The theme in effect right now: 'light' or 'dark'. */
export function resolveTheme(choice = getThemeChoice()) {
  if (choice === 'light' || choice === 'dark') return choice
  return darkQuery()?.matches ? 'dark' : 'light'
}

function apply() {
  document.documentElement.setAttribute('data-theme', resolveTheme())
  for (const listener of listeners) listener()
}

/** Store a choice and apply it at once. Phase 4 also saves it to the user's account. */
export function setThemeChoice(choice) {
  if (!THEME_CHOICES.includes(choice)) throw new Error(`Unknown theme: ${choice}`)
  try {
    if (choice === 'system') window.localStorage.removeItem(THEME_KEY)
    else window.localStorage.setItem(THEME_KEY, choice)
  } catch {
    // Storage blocked: the choice lasts until the page is reloaded.
  }
  apply()
}

let watching = false
function subscribe(listener) {
  listeners.add(listener)
  if (!watching) {
    watching = true
    // Follow the device when it switches between light and dark (only matters for 'system').
    darkQuery()?.addEventListener?.('change', apply)
  }
  return () => listeners.delete(listener)
}

/** { choice, theme } that re-renders when either changes. */
export function useTheme() {
  const choice = useSyncExternalStore(subscribe, getThemeChoice, () => 'system')
  const theme = useSyncExternalStore(subscribe, () => resolveTheme(choice), () => 'light')
  return { choice, theme }
}
