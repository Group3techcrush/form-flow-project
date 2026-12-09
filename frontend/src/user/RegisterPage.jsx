import { useEffect, useState } from 'react'
import { Button, ErrorSummary, FormAlert, TextField } from '../components/ui/index.js'
import { USER_LIMITS } from '../validation/limits.js'
import { Link } from '../router/Link.jsx'
import { navigate, useLocation } from '../router/router.js'
import {
  checkConfirmation,
  checkDisplayName,
  checkEmail,
  checkNewPassword,
  collectErrors,
  normalizeDisplayName,
  normalizeEmail,
  serverFieldErrors,
} from '../validation/account.js'
import { register, signIn } from './api.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { accountErrorMessage } from './messages.js'
import { safeNext, setSessionUser } from './session.js'

const FIELDS = ['displayName', 'email', 'password', 'confirm']
const LABELS = { displayName: 'Display name', email: 'Email', password: 'Password', confirm: 'Confirm password' }

export default function RegisterPage() {
  const { query } = useLocation()
  const next = safeNext(query.get('next'))
  const [values, setValues] = useState({ displayName: '', email: '', password: '', confirm: '' })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    document.title = 'Create an account · FormFlow'
  }, [])

  const change = (e) => setValues((v) => ({ ...v, [e.target.name]: e.target.value }))

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const found = collectErrors({
      displayName: checkDisplayName(values.displayName),
      email: checkEmail(values.email),
      password: checkNewPassword(values.password),
      confirm: checkConfirmation(values.password, values.confirm),
    })
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length) return
    setBusy(true)
    const email = normalizeEmail(values.email)
    try {
      await register({ displayName: normalizeDisplayName(values.displayName), email, password: values.password })
    } catch (err) {
      setErrors(serverFieldErrors(err, FIELDS))
      setFormError(accountErrorMessage(err))
      setBusy(false)
      return
    }
    // The answer is the same whether or not the address was new (no account discovery).
    // Signing in with the new password tells us which: on success go straight in.
    try {
      const data = await signIn(email, values.password)
      if (data.realm === 'staff') {
        // The address belongs to a staff member, who typed their own password: go to the console.
        navigate(safeNext(null, 'staff'), { replace: true })
        return
      }
      setSessionUser(data.user)
      navigate(next, { replace: true })
    } catch {
      navigate(`/login?notice=registered${next !== '/dashboard' ? `&next=${encodeURIComponent(next)}` : ''}`, { replace: true })
    }
  }

  return (
    <AuthLayout
      title="Create an account"
      intro="Messages you send while signed in appear in your own dashboard, with their status."
      footer={
        <>
          Already have an account? <Link to="/login">Sign in</Link>
        </>
      }
    >
      <form className="auth-form" onSubmit={submit} noValidate aria-busy={busy}>
        <ErrorSummary errors={errors} labels={LABELS} />
        <FormAlert message={formError} takeFocus={Object.keys(errors).length === 0} />
        <TextField id="displayName" label="Display name" autoComplete="name" value={values.displayName} onChange={change} error={errors.displayName} counter={USER_LIMITS.displayName} />
        <TextField id="email" label="Email" type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} value={values.email} onChange={change} error={errors.email} />
        <TextField
          id="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          value={values.password}
          onChange={change}
          error={errors.password}
          hint={`At least ${USER_LIMITS.password.min} characters. A short sentence you will remember works well. Very common passwords are refused.`}
        />
        <TextField id="confirm" label="Confirm password" type="password" autoComplete="new-password" value={values.confirm} onChange={change} error={errors.confirm} />
        <Button type="submit" block loading={busy}>
          {busy ? 'Creating your account...' : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  )
}
