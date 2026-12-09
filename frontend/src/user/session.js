import { useSyncExternalStore } from 'react'
import { getThemeChoice, setThemeChoice } from '../theme/theme.js'
import { getAccount } from './api.js'

/**
 * The signed in user, shared by every user page. status:
 * 'unknown' (not asked yet), 'loading', 'signed-in', 'signed-out' or 'error'
 * (the server could not be reached; pages offer a retry).
 */
let state = { status: 'unknown', user: null, error: null }
const listeners = new Set()

function set(next) {
  state = next
  listeners.forEach((l) => l())
}

/** Apply the account's saved theme in this browser (the account wins over a local choice). */
function applyTheme(user) {
  if (user?.theme && user.theme !== getThemeChoice()) setThemeChoice(user.theme)
}

/** Ask the server who is signed in. Safe to call more than once; concurrent calls share one request. */
let pending = null
export function loadSession() {
  if (pending) return pending
  set({ ...state, status: 'loading' })
  pending = getAccount()
    .then((data) => {
      applyTheme(data.user)
      set({ status: 'signed-in', user: data.user, error: null })
    })
    .catch((error) => {
      if (error?.code === 'UNAUTHORIZED') set({ status: 'signed-out', user: null, error: null })
      else set({ status: 'error', user: null, error })
    })
    .finally(() => {
      pending = null
    })
  return pending
}

/** After sign in or a profile change: the server's copy of the account. */
export function setSessionUser(user) {
  applyTheme(user)
  set({ status: 'signed-in', user, error: null })
}

/** After sign out, account deletion or any 401. */
export function clearSession() {
  set({ status: 'signed-out', user: null, error: null })
}

/** For tests. */
export function resetSession() {
  pending = null
  state = { status: 'unknown', user: null, error: null }
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSession() {
  return useSyncExternalStore(subscribe, () => state, () => state)
}

/** Where each realm goes after signing in, and which paths belong to it. */
const REALM_HOME = Object.freeze({
  user: { home: '/dashboard', pattern: /^\/(dashboard|account)(\/|$)/ },
  staff: { home: '/admin', pattern: /^\/admin(\/|$)/ },
})

/**
 * Where to go after signing in: the page the person asked for, if it is one
 * of ours and belongs to the realm they signed in to. Anything else (another
 * site, "//evil", a sign in page, the other realm's pages) gives the realm's home.
 */
export function safeNext(next, realm = 'user') {
  const { home, pattern } = REALM_HOME[realm] ?? REALM_HOME.user
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return home
  const path = next.split(/[?#]/)[0]
  if (!pattern.test(path)) return home
  return next
}
