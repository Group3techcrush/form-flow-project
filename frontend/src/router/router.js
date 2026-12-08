import { useSyncExternalStore } from 'react'

/**
 * A small router on the browser History API (DECISIONS D-51). Enough for
 * FormFlow: the current location as React state, navigation, links and
 * pattern matching with :params. No nested route config: pages decide.
 */

const listeners = new Set()
const notify = () => listeners.forEach((listener) => listener())

function subscribe(listener) {
  if (listeners.size === 0) window.addEventListener('popstate', notify)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('popstate', notify)
  }
}

const snapshot = () => window.location.pathname + window.location.search

/** Go to a path on this site. `replace` swaps the history entry instead of adding one. */
export function navigate(to, { replace = false } = {}) {
  const url = new URL(to, window.location.origin)
  if (url.origin !== window.location.origin) throw new Error('navigate() only goes to paths on this site')
  const path = url.pathname + url.search + url.hash
  if (path === snapshot() + window.location.hash) return
  window.history[replace ? 'replaceState' : 'pushState'](null, '', path)
  notify()
}

/** { pathname, search, params } of the current location, re-rendering on every change. */
export function useLocation() {
  const current = useSyncExternalStore(subscribe, snapshot, () => '/')
  const url = new URL(current, 'http://localhost')
  return { pathname: url.pathname, search: url.search, query: url.searchParams }
}

/**
 * Match "/dashboard/submissions/:id" against a pathname. Returns the params
 * ({ id }) or null. With `prefix`, the pattern may also match the start of a
 * longer path ("/dashboard" matches "/dashboard/activity").
 */
export function matchPath(pattern, pathname, { prefix = false } = {}) {
  const want = pattern.split('/').filter(Boolean)
  const have = pathname.split('/').filter(Boolean)
  if (have.length < want.length || (!prefix && have.length !== want.length)) return null
  const params = {}
  for (const [i, part] of want.entries()) {
    if (part.startsWith(':')) {
      try {
        params[part.slice(1)] = decodeURIComponent(have[i])
      } catch {
        return null
      }
    } else if (part !== have[i]) {
      return null
    }
  }
  return params
}
