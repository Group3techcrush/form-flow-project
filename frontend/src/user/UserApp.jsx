import { useCallback, useEffect, useMemo, useRef } from 'react'
import { Button, DataState, EmptyState, Skeleton, ToastProvider } from '../components/ui/index.js'
import { ApiContext } from '../hooks/apiContext.js'
import { ButtonLink } from '../components/ui/Button.jsx'
import { matchPath, navigate, useLocation } from '../router/router.js'
import { AppShell } from '../shell/AppShell.jsx'
import { signOut, updateProfile } from './api.js'
import Account from './pages/Account.jsx'
import Activity from './pages/Activity.jsx'
import NewMessage from './pages/NewMessage.jsx'
import Overview from './pages/Overview.jsx'
import SubmissionDetail from './pages/SubmissionDetail.jsx'
import Submissions from './pages/Submissions.jsx'
import { clearSession, loadSession, setSessionUser, useSession } from './session.js'

const USER_NAV = Object.freeze([
  { to: '/dashboard', label: 'Overview', icon: 'home', exact: true },
  { to: '/dashboard/submissions', label: 'My messages', icon: 'inbox' },
  { to: '/dashboard/new', label: 'New message', icon: 'plus' },
  { to: '/dashboard/activity', label: 'Activity', icon: 'activity' },
  { to: '/account', label: 'Account', icon: 'user' },
])

const HOME = { to: '/dashboard', label: 'Dashboard' }
const ROUTES = [
  { path: '/dashboard', title: 'Overview', crumbs: [], Page: Overview },
  { path: '/dashboard/submissions', title: 'My messages', crumbs: [HOME], Page: Submissions },
  { path: '/dashboard/submissions/:id', title: 'Message', crumbs: [HOME, { to: '/dashboard/submissions', label: 'My messages' }], Page: SubmissionDetail },
  { path: '/dashboard/new', title: 'New message', crumbs: [HOME], Page: NewMessage },
  { path: '/dashboard/activity', title: 'Activity', crumbs: [HOME], Page: Activity },
  { path: '/account', title: 'Account settings', crumbs: [HOME], Page: Account },
]

function NotFound() {
  return (
    <EmptyState title="This page does not exist" action={<ButtonLink to="/dashboard">Go to your dashboard</ButtonLink>}>
      The link may be old or mistyped.
    </EmptyState>
  )
}

function resolve(pathname) {
  for (const route of ROUTES) {
    const params = matchPath(route.path, pathname)
    if (params) return { ...route, params }
  }
  return { title: 'Page not found', crumbs: [HOME], Page: NotFound, params: {} }
}

/**
 * Everything under /dashboard and /account. Only for a signed in user: anyone
 * else goes to /login and comes back here afterwards. The server enforces the
 * same rule on every request; this guard only spares a page of errors.
 */
export default function UserApp() {
  const session = useSession()
  const { pathname, search } = useLocation()
  const wasSignedIn = useRef(false)
  const route = resolve(pathname)

  useEffect(() => {
    document.title = `${route.title} · FormFlow`
  }, [route.title])

  useEffect(() => {
    if (session.status === 'unknown') loadSession()
    if (session.status === 'signed-in') wasSignedIn.current = true
    if (session.status === 'signed-out') {
      const notice = wasSignedIn.current ? '&notice=expired' : ''
      navigate(`/login?next=${encodeURIComponent(pathname + search)}${notice}`, { replace: true })
    }
  }, [session.status, pathname, search])

  const api = useMemo(() => ({ onUnauthorized: clearSession }), [])

  const handleSignOut = useCallback(async () => {
    try {
      await signOut()
    } catch {
      // Signed out locally either way; the server session expires on its own.
    }
    wasSignedIn.current = false
    navigate('/login?notice=signed-out', { replace: true })
    clearSession()
  }, [])

  // Theme changes from the top bar are saved to the account, quietly: the local change already applied.
  const saveTheme = useCallback((theme) => {
    updateProfile({ theme }).then((data) => setSessionUser(data.user), () => {})
  }, [])

  if (session.status === 'error') {
    return (
      <main id="main-content" className="user-gate">
        <h1 className="user-gate__title">Your dashboard</h1>
        <DataState status="error" error={session.error} onRetry={loadSession} />
      </main>
    )
  }
  if (session.status !== 'signed-in') {
    return (
      <main id="main-content" className="user-gate" aria-busy="true">
        <p role="status" className="visually-hidden">
          Loading your dashboard
        </p>
        <Skeleton lines={4} variant="block" />
      </main>
    )
  }

  const { Page } = route
  const user = session.user
  return (
    <ApiContext.Provider value={api}>
      <ToastProvider>
        <AppShell
          realm="user"
          area="My dashboard"
          nav={USER_NAV}
          title={route.title}
          breadcrumbs={route.crumbs.length ? [...route.crumbs, { to: pathname, label: route.title }] : undefined}
          onThemeChange={saveTheme}
          actions={
            <>
              <span className="shell-user" title={user.email}>
                {user.displayName}
              </span>
              <Button variant="ghost" size="sm" onClick={handleSignOut}>
                Sign out
              </Button>
            </>
          }
        >
          <Page key={pathname} user={user} params={route.params} />
        </AppShell>
      </ToastProvider>
    </ApiContext.Provider>
  )
}
