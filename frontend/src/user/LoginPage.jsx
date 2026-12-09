import { useEffect, useState } from 'react'
import { Button, ErrorSummary, FormAlert, TextField } from '../components/ui/index.js'
import { Link } from '../router/Link.jsx'
import { navigate, useLocation } from '../router/router.js'
import { checkEmail, checkRequired, collectErrors, normalizeEmail, serverFieldErrors } from '../validation/account.js'
import { signIn } from './api.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { accountErrorMessage } from './messages.js'
import { safeNext, setSessionUser } from './session.js'

const LABELS = { email: 'Email', password: 'Password' }
const NOTICES = {
  registered: 'Your account is ready. Please sign in.',
  'signed-out': 'You have signed out.',
  expired: 'Your session has ended. Please sign in again.',
  deleted: 'Your account has been deleted.',
}

/**
 * The one sign in page for everyone (DECISIONS D-71). The server says whether
 * the address belongs to a staff member or a user, and the page goes to the
 * admin console or the dashboard: the page that was asked for when it belongs
 * to that realm, otherwise the realm's home.
 */
export default function LoginPage() {
  const { query } = useLocation()
  const requested = query.get('next')
  const next = safeNext(requested)
  const notice = NOTICES[query.get('notice')]
  const [values, setValues] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    document.title = 'Sign in · FormFlow'
  }, [])

  const change = (e) => setValues((v) => ({ ...v, [e.target.name]: e.target.value }))

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const found = collectErrors({ email: checkEmail(values.email), password: checkRequired(values.password, 'Password') })
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      const data = await signIn(normalizeEmail(values.email), values.password)
      if (data.realm === 'staff') {
        navigate(safeNext(requested, 'staff'), { replace: true })
        return
      }
      setSessionUser(data.user)
      navigate(next, { replace: true })
    } catch (err) {
      setErrors(serverFieldErrors(err, ['email', 'password']))
      setValues((v) => ({ ...v, password: '' }))
      setFormError(accountErrorMessage(err))
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      intro="Use the email and password of your FormFlow account."
      footer={
        <>
          New to FormFlow? <Link to={`/register${next !== '/dashboard' ? `?next=${encodeURIComponent(next)}` : ''}`}>Create an account</Link>
        </>
      }
    >
      {notice && (
        <p className="auth-notice" role="status">
          {notice}
        </p>
      )}
      <form className="auth-form" onSubmit={submit} noValidate aria-busy={busy}>
        <ErrorSummary errors={errors} labels={LABELS} />
        <FormAlert message={formError} takeFocus={Object.keys(errors).length === 0} />
        <TextField id="email" label="Email" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={values.email} onChange={change} error={errors.email} />
        <TextField id="password" label="Password" type="password" autoComplete="current-password" value={values.password} onChange={change} error={errors.password} />
        <Button type="submit" block loading={busy}>
          {busy ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>
    </AuthLayout>
  )
}
