import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, ButtonLink, EmptyState, Skeleton, ToastProvider } from '../components/ui/index.js'
import { ApiContext } from '../hooks/apiContext.js'
import { matchPath, navigate, useLocation } from '../router/router.js'
import { AppShell } from '../shell/AppShell.jsx'
import { getSession, signOut } from './api.js'
import Activity from './pages/Activity.jsx'
import Overview from './pages/Overview.jsx'
import Submissions from './pages/Submissions.jsx'
import UserDetail from './pages/UserDetail.jsx'
import Users from './pages/Users.jsx'
import './admin.css'

const NAV = [
  { to: '/admin', label: 'Overview', icon: 'home', exact: true },
  { to: '/admin/submissions', label: 'Messages', icon: 'inbox' },
  { to: '/admin/users', label: 'Users', icon: 'users' },
  { to: '/admin/activity', label: 'Activity', icon: 'activity' },
]
const HOME = { to: '/admin', label: 'Admin' }

function NotFound() {
  return (
    <EmptyState title="This page does not exist" action={<ButtonLink to="/admin">Go to the overview</ButtonLink>}>
      The link may be old or mistyped.
    </EmptyState>
  )
}

const ROUTES = [
  { path: '/admin', title: 'Overview', crumbs: [], Page: Overview },
  { path: '/admin/submissions', title: 'Messages', crumbs: [HOME], Page: Submissions },
  { path: '/admin/users', title: 'Users', crumbs: [HOME], Page: Users },
  { path: '/admin/users/:id', title: 'User', crumbs: [HOME, { to: '/admin/users', label: 'Users' }], Page: UserDetail },
  { path: '/admin/activity', title: 'Activity', crumbs: [HOME], Page: Activity },
]

function resolve(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  for (const route of ROUTES) {
    const params = matchPath(route.path, path)
    if (params) return { ...route, params }
  }
  return { title: 'Page not found', crumbs: [HOME], Page: NotFound, params: {} }
}

/** The shared sign in page, coming back here afterwards unless the person signed out (D-71). */
function signInUrl(reason, here) {
  const params = new URLSearchParams()
  if (reason !== 'signed-out') params.set('next', here)
  if (reason) params.set('notice', reason)
  return `/login?${params}`
}

/**
 * The staff console under /admin. Checks the staff session; without one it
 * sends the person to the one sign in page (/login, DECISIONS D-71), which
 * returns here. Any 401 from a later request does the same with a notice.
 * Every rule is enforced again by the server.
 */
export default function AdminApp() {
  // phase: checking, signed-in, signed-out (leaving for /login) or unreachable.
  const [state, setState] = useState({ phase: 'checking', user: null, reason: '' })
  const [attempt, setAttempt] = useState(0)
  const { pathname, search } = useLocation()
  const route = resolve(pathname)

  useEffect(() => {
    const controller = new AbortController()
    getSession({ signal: controller.signal })
      .then((data) => setState({ phase: 'signed-in', user: data.user, reason: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        if (err?.code === 'UNAUTHORIZED') setState({ phase: 'signed-out', user: null, reason: '' })
        else setState({ phase: 'unreachable', user: null, reason: '' })
      })
    return () => controller.abort()
  }, [attempt])

  const here = `${pathname}${search}`
  useEffect(() => {
    if (state.phase === 'signed-out') navigate(signInUrl(state.reason, here), { replace: true })
  }, [state.phase, state.reason, here])

  useEffect(() => {
    if (state.phase === 'signed-in') document.title = `${route.title} · FormFlow Admin`
  }, [state.phase, route.title])

  const api = useMemo(() => ({ onUnauthorized: () => setState({ phase: 'signed-out', user: null, reason: 'expired' }) }), [])

  const handleSignOut = useCallback(async () => {
    try {
      await signOut()
    } catch {
      // Signed out locally either way; the server session expires on its own.
    }
    setState({ phase: 'signed-out', user: null, reason: 'signed-out' })
  }, [])

  if (state.phase === 'unreachable') {
    return (
      <main className="user-gate" data-realm="admin">
        <EmptyState
          title="The admin console could not be loaded"
          action={
            <Button
              onClick={() => {
                setState({ phase: 'checking', user: null, reason: '' })
                setAttempt((n) => n + 1)
              }}
            >
              Try again
            </Button>
          }
        >
          The server could not be reached. Check your connection and try again.
        </EmptyState>
      </main>
    )
  }
  if (state.phase !== 'signed-in') {
    return (
      <main className="user-gate" aria-busy="true" data-realm="admin">
        <p role="status">Loading the admin console...</p>
        <Skeleton lines={4} variant="block" />
      </main>
    )
  }

  const { Page } = route
  return (
    <ApiContext.Provider value={api}>
      <ToastProvider>
        <AppShell
          realm="admin"
          area="Admin console"
          nav={NAV}
          title={route.title}
          breadcrumbs={route.crumbs.length ? [...route.crumbs, { to: pathname, label: route.title }] : undefined}
          actions={
            <>
              <span className="shell-user">
                Staff: <strong>{state.user.username}</strong>
              </span>
              <a className="btn btn--ghost btn--sm admin-site-link" href="/">
                View website
              </a>
              <Button variant="ghost" size="sm" onClick={handleSignOut}>
                Sign out
              </Button>
            </>
          }
        >
          <Page key={pathname} user={state.user} params={route.params} />
        </AppShell>
      </ToastProvider>
    </ApiContext.Provider>
  )
}
