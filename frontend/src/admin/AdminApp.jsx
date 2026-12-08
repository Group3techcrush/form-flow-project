import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, ButtonLink, EmptyState, Skeleton, ToastProvider } from '../components/ui/index.js'
import { ApiContext } from '../hooks/apiContext.js'
import { matchPath, useLocation } from '../router/router.js'
import { AppShell } from '../shell/AppShell.jsx'
import { getSession, signOut } from './api.js'
import LoginPage from './LoginPage.jsx'
import Overview from './pages/Overview.jsx'
import Submissions from './pages/Submissions.jsx'
import UserDetail from './pages/UserDetail.jsx'
import Users from './pages/Users.jsx'
import './admin.css'

const NAV = [
  { to: '/admin', label: 'Overview', icon: 'home', exact: true },
  { to: '/admin/submissions', label: 'Messages', icon: 'inbox' },
  { to: '/admin/users', label: 'Users', icon: 'users' },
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
]

function resolve(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  for (const route of ROUTES) {
    const params = matchPath(route.path, path)
    if (params) return { ...route, params }
  }
  return { title: 'Page not found', crumbs: [HOME], Page: NotFound, params: {} }
}

/**
 * The staff console under /admin: checks the staff session, then shows the
 * sign in page or the console. Any 401 from a later request returns to sign
 * in with a notice. Every rule is enforced again by the server.
 */
export default function AdminApp() {
  const [state, setState] = useState({ phase: 'checking', user: null, notice: '' })
  const { pathname } = useLocation()
  const route = resolve(pathname)

  useEffect(() => {
    const controller = new AbortController()
    getSession({ signal: controller.signal })
      .then((data) => setState({ phase: 'signed-in', user: data.user, notice: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        const notice = err?.code === 'UNAUTHORIZED' ? '' : 'The server could not be reached. You can still try to sign in.'
        setState({ phase: 'signed-out', user: null, notice })
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (state.phase === 'signed-in') document.title = `${route.title} · FormFlow Admin`
  }, [state.phase, route.title])

  const handleSignedIn = useCallback((user) => setState({ phase: 'signed-in', user, notice: '' }), [])
  const api = useMemo(
    () => ({ onUnauthorized: () => setState({ phase: 'signed-out', user: null, notice: 'Your session has ended. Please sign in again.' }) }),
    [],
  )

  const handleSignOut = useCallback(async () => {
    try {
      await signOut()
    } catch {
      // Signed out locally either way; the server session expires on its own.
    }
    setState({ phase: 'signed-out', user: null, notice: 'You have signed out.' })
  }, [])

  if (state.phase === 'checking') {
    return (
      <main className="user-gate" aria-busy="true" data-realm="admin">
        <p role="status">Loading the admin console...</p>
        <Skeleton lines={4} variant="block" />
      </main>
    )
  }
  if (state.phase === 'signed-out') return <LoginPage notice={state.notice} onSignedIn={handleSignedIn} />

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
