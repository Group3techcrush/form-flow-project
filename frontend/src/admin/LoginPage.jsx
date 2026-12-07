import { useEffect, useRef, useState } from 'react'
import { adminErrorMessage, signIn } from './api.js'

export default function LoginPage({ notice, onSignedIn }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const usernameRef = useRef(null)
  const passwordRef = useRef(null)

  useEffect(() => {
    usernameRef.current?.focus()
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy) return
    if (!username.trim() || !password) {
      setError('Enter your username and password.')
      ;(username.trim() ? passwordRef : usernameRef).current?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      const data = await signIn(username.trim(), password)
      setPassword('')
      onSignedIn(data.user)
    } catch (err) {
      setError(adminErrorMessage(err))
      setPassword('')
      passwordRef.current?.focus()
      setBusy(false)
    }
  }

  return (
    <div className="admin admin-login">
      <main className="admin-login__card" aria-labelledby="login-title">
        <div className="admin-brand admin-brand--stacked">
          <img src="/form.png" alt="" width="44" height="44" />
          <span className="admin-brand__name">
            FormFlow <span className="admin-brand__tag">Admin</span>
          </span>
        </div>
        <h1 id="login-title" className="admin-login__title">
          Sign in to view messages
        </h1>
        <p className="admin-login__lead">For authorised staff only.</p>

        {notice && !error && (
          <p className="admin-alert admin-alert--info" role="status">
            {notice}
          </p>
        )}

        <form className="admin-form" onSubmit={handleSubmit} noValidate aria-busy={busy}>
          <div className="admin-field">
            <label htmlFor="admin-username">Username</label>
            <input
              ref={usernameRef}
              id="admin-username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck="false"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              readOnly={busy}
              required
            />
          </div>
          <div className="admin-field">
            <label htmlFor="admin-password">Password</label>
            <div className="admin-password">
              <input
                ref={passwordRef}
                id="admin-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                readOnly={busy}
                required
              />
              <button
                type="button"
                className="admin-btn admin-btn--ghost admin-password__toggle"
                aria-pressed={showPassword}
                aria-controls="admin-password"
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <div role="alert" className={error ? 'admin-alert admin-alert--error' : 'admin-alert--empty'}>
            {error}
          </div>

          <button type="submit" className="admin-btn admin-btn--primary admin-btn--block" disabled={busy}>
            {busy && <span className="admin-spinner admin-spinner--light" aria-hidden="true" />}
            {busy ? 'Signing in...' : 'Sign in'}
          </button>
        </form>
        <p className="admin-login__back">
          <a href="/">Back to the website</a>
        </p>
      </main>
    </div>
  )
}
