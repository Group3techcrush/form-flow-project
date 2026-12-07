import { useCallback, useEffect, useState } from 'react'
import './admin.css'
import { getSession, signOut } from './api.js'
import Dashboard from './Dashboard.jsx'
import LoginPage from './LoginPage.jsx'

/**
 * Admin console root: checks the session cookie, then shows the sign in page
 * or the dashboard. Any 401 from a later request returns here with a notice.
 */
export default function AdminApp() {
  const [state, setState] = useState({ phase: 'checking', user: null, notice: '' })

  useEffect(() => {
    document.title = 'FormFlow Admin'
    const controller = new AbortController()
    getSession({ signal: controller.signal })
      .then((data) => setState({ phase: 'signed-in', user: data.user, notice: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        const notice =
          err?.code === 'UNAUTHORIZED' ? '' : 'The server could not be reached. You can still try to sign in.'
        setState({ phase: 'signed-out', user: null, notice })
      })
    return () => controller.abort()
  }, [])

  const handleSignedIn = useCallback((user) => setState({ phase: 'signed-in', user, notice: '' }), [])

  const handleExpired = useCallback(
    () => setState({ phase: 'signed-out', user: null, notice: 'Your session has ended. Please sign in again.' }),
    [],
  )

  const handleSignOut = useCallback(async () => {
    try {
      await signOut()
    } finally {
      setState({ phase: 'signed-out', user: null, notice: 'You have signed out.' })
    }
  }, [])

  if (state.phase === 'checking') {
    return (
      <div className="admin admin-center" role="status" aria-live="polite">
        <span className="admin-spinner" aria-hidden="true" />
        <span>Loading the admin console...</span>
      </div>
    )
  }
  if (state.phase === 'signed-out') {
    return <LoginPage notice={state.notice} onSignedIn={handleSignedIn} />
  }
  return <Dashboard user={state.user} onSignOut={handleSignOut} onSessionExpired={handleExpired} />
}
