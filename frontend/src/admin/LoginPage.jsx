import { useEffect, useRef, useState } from 'react'
import { Button, FormAlert, TextField } from '../components/ui/index.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { adminErrorMessage, signIn } from './api.js'

/** Staff sign in. Separate from the user sign in: other accounts, other cookie, violet accent. */
export default function LoginPage({ notice, onSignedIn }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const usernameRef = useRef(null)
  const passwordRef = useRef(null)

  useEffect(() => {
    document.title = 'Sign in · FormFlow Admin'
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
      setBusy(false)
      passwordRef.current?.focus()
    }
  }

  return (
    <AuthLayout
      realm="admin"
      title="Sign in to the admin console"
      intro="For authorised staff only."
      footer={<a href="/">Back to the website</a>}
    >
      {notice && !error && (
        <p className="auth-notice" role="status">
          {notice}
        </p>
      )}
      <form className="auth-form" onSubmit={handleSubmit} noValidate aria-busy={busy}>
        <FormAlert message={error} takeFocus={false} />
        <TextField
          ref={usernameRef}
          id="admin-username"
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          readOnly={busy}
        />
        <div className="password-field">
          <TextField
            ref={passwordRef}
            id="admin-password"
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            readOnly={busy}
          />
          <Button variant="ghost" size="sm" className="password-field__toggle" aria-pressed={showPassword} aria-controls="admin-password" onClick={() => setShowPassword((v) => !v)}>
            {showPassword ? 'Hide' : 'Show'}
          </Button>
        </div>
        <Button type="submit" block loading={busy}>
          {busy ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  )
}
