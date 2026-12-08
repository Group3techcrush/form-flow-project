import { useRef, useState } from 'react'
import {
  Badge,
  Button,
  Card,
  DataState,
  Dialog,
  ErrorSummary,
  FormAlert,
  Select,
  TextField,
  useToast,
} from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { navigate } from '../../router/router.js'
import { formatDateTime, formatRelative, timeZoneOptions, viewerTimeZone } from '../../utils/format.js'
import {
  checkConfirmation,
  checkDisplayName,
  checkNewPassword,
  checkRequired,
  collectErrors,
  normalizeDisplayName,
  serverFieldErrors,
} from '../../validation/account.js'
import { USER_LIMITS } from '../../validation/limits.js'
import { changePassword, deleteAccount, listSessions, revokeSession, signOutEverywhere, updateProfile } from '../api.js'
import { accountErrorMessage } from '../messages.js'
import { clearSession, setSessionUser } from '../session.js'

const THEMES = [
  { value: 'system', label: 'Same as my device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

/** Leave the dashboard after the session ended on purpose. */
function leave(notice) {
  navigate(`/login?notice=${notice}`, { replace: true })
  clearSession()
}

function ProfileForm({ user }) {
  const toast = useToast()
  const [displayName, setDisplayName] = useState(user.displayName)
  const [error, setError] = useState()
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    const problem = checkDisplayName(displayName)
    setError(problem)
    setFormError('')
    if (problem || busy) return
    setBusy(true)
    try {
      const data = await updateProfile({ displayName: normalizeDisplayName(displayName) })
      setSessionUser(data.user)
      setDisplayName(data.user.displayName)
      toast.show({ message: 'Display name saved' })
    } catch (err) {
      setError(serverFieldErrors(err, ['displayName']).displayName)
      setFormError(accountErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Profile">
      <form className="stack" onSubmit={submit} noValidate>
        <FormAlert message={formError} takeFocus={!error} />
        <TextField id="displayName" label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} error={error} counter={USER_LIMITS.displayName} autoComplete="name" />
        <TextField id="account-email" label="Email" value={user.email} readOnly required={false} markOptional={false} hint="Your email address cannot be changed yet." />
        <div>
          <Button type="submit" loading={busy}>
            Save name
          </Button>
        </div>
      </form>
    </Card>
  )
}

function PreferencesForm({ user }) {
  const toast = useToast()
  const [theme, setTheme] = useState(user.theme)
  const [timeZone, setTimeZone] = useState(user.timeZone)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [zones] = useState(() => timeZoneOptions(user.timeZone))
  const deviceZone = viewerTimeZone()

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setErrors({})
    setFormError('')
    try {
      const data = await updateProfile({ theme, timeZone })
      setSessionUser(data.user)
      toast.show({ message: 'Preferences saved' })
    } catch (err) {
      setErrors(serverFieldErrors(err, ['theme', 'timeZone']))
      setFormError(accountErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Preferences">
      <form className="stack" onSubmit={submit} noValidate>
        <FormAlert message={formError} />
        <Select id="theme" label="Theme" value={theme} onChange={(e) => setTheme(e.target.value)} options={THEMES} error={errors.theme} hint="Saved to your account, so every browser you sign in with uses it." />
        <Select
          id="timeZone"
          label="Time zone"
          value={timeZone}
          onChange={(e) => setTimeZone(e.target.value)}
          options={zones.map((z) => ({ value: z, label: z === deviceZone ? `${z} (this device)` : z }))}
          error={errors.timeZone}
          hint="Used for every date and time in your dashboard, and for weekly statistics."
        />
        {timeZone !== deviceZone && (
          <p className="page-note">
            This device uses {deviceZone}.{' '}
            <Button variant="ghost" size="sm" onClick={() => setTimeZone(deviceZone)}>
              Use {deviceZone}
            </Button>
          </p>
        )}
        <div>
          <Button type="submit" loading={busy}>
            Save preferences
          </Button>
        </div>
      </form>
    </Card>
  )
}

const PASSWORD_LABELS = { currentPassword: 'Current password', newPassword: 'New password', confirm: 'Confirm new password' }
const EMPTY_PASSWORDS = { currentPassword: '', newPassword: '', confirm: '' }

function PasswordForm({ onChanged }) {
  const toast = useToast()
  const [values, setValues] = useState(EMPTY_PASSWORDS)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const change = (e) => setValues((v) => ({ ...v, [e.target.name]: e.target.value }))

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const found = collectErrors({
      currentPassword: checkRequired(values.currentPassword, 'Current password'),
      newPassword: checkNewPassword(values.newPassword, 'New password'),
      confirm: checkConfirmation(values.newPassword, values.confirm),
    })
    if (!found.newPassword && values.newPassword && values.newPassword === values.currentPassword) {
      found.newPassword = 'Choose a password different from the current one'
    }
    setErrors(found)
    setFormError('')
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      await changePassword(values.currentPassword, values.newPassword)
      setValues(EMPTY_PASSWORDS)
      toast.show({ message: 'Password changed. Every other device was signed out.' })
      onChanged()
    } catch (err) {
      const fields = serverFieldErrors(err, ['currentPassword', 'newPassword'])
      if (err?.code === 'INVALID_CREDENTIALS') fields.currentPassword = 'Current password is incorrect'
      setErrors(fields)
      setValues((v) => ({ ...v, currentPassword: '' }))
      if (!Object.keys(fields).length) setFormError(accountErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Change password">
      <form className="stack" onSubmit={submit} noValidate>
        <ErrorSummary errors={errors} labels={PASSWORD_LABELS} />
        <FormAlert message={formError} />
        <TextField id="currentPassword" label="Current password" type="password" autoComplete="current-password" value={values.currentPassword} onChange={change} error={errors.currentPassword} />
        <TextField
          id="newPassword"
          label="New password"
          type="password"
          autoComplete="new-password"
          value={values.newPassword}
          onChange={change}
          error={errors.newPassword}
          hint={`At least ${USER_LIMITS.password.min} characters. Very common passwords are refused.`}
        />
        <TextField id="confirm" label="Confirm new password" type="password" autoComplete="new-password" value={values.confirm} onChange={change} error={errors.confirm} />
        <div>
          <Button type="submit" loading={busy}>
            Change password
          </Button>
        </div>
      </form>
    </Card>
  )
}

function Sessions({ reloadKey, user }) {
  const toast = useToast()
  const sessions = useApi(({ signal }) => listSessions({ signal }), ['sessions', reloadKey], { isEmpty: (d) => d.items.length === 0 })
  const [busyId, setBusyId] = useState(null)
  const [confirmAll, setConfirmAll] = useState(false)
  const [error, setError] = useState('')

  async function revoke(session) {
    setBusyId(session.id)
    setError('')
    try {
      await revokeSession(session.id)
      if (session.current) return leave('signed-out')
      sessions.setData((d) => ({ ...d, items: d.items.filter((s) => s.id !== session.id) }))
      toast.show({ message: `Signed out ${session.userAgentLabel}` })
    } catch (err) {
      if (err?.code === 'NOT_FOUND') sessions.reload()
      else setError(accountErrorMessage(err))
    } finally {
      setBusyId(null)
    }
  }

  async function everywhere() {
    setBusyId('all')
    try {
      await signOutEverywhere()
      leave('signed-out')
    } catch (err) {
      setConfirmAll(false)
      setError(accountErrorMessage(err))
      setBusyId(null)
    }
  }

  return (
    <Card
      title="Where you are signed in"
      actions={
        <Button variant="secondary" size="sm" onClick={() => setConfirmAll(true)}>
          Sign out everywhere
        </Button>
      }
    >
      <FormAlert message={error} />
      <DataState status={sessions.status} error={sessions.error} onRetry={sessions.reload} loadingLabel="Loading your sessions">
        {sessions.data && (
          <ul className="sessions">
            {sessions.data.items.map((s) => (
              <li key={s.id} className="sessions__item">
                <div className="sessions__info">
                  <p className="sessions__label">
                    {s.userAgentLabel} {s.current && <Badge tone="accent">This device</Badge>}
                  </p>
                  <p className="sessions__meta">
                    Signed in {formatDateTime(s.createdAt, user.timeZone)}. Last active {formatRelative(s.lastSeenAt)}.
                  </p>
                </div>
                <Button variant="secondary" size="sm" loading={busyId === s.id} onClick={() => revoke(s)}>
                  {s.current ? 'Sign out' : 'Sign out this session'}
                  <span className="visually-hidden"> ({s.userAgentLabel})</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </DataState>
      <Dialog
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title="Sign out everywhere?"
        description="Every browser and device signed in to your account is signed out, including this one."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmAll(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busyId === 'all'} onClick={everywhere}>
              Sign out everywhere
            </Button>
          </>
        }
      />
    </Card>
  )
}

function DeleteAccount() {
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [error, setError] = useState()
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const passwordRef = useRef(null)

  const close = () => {
    setOpen(false)
    setPassword('')
    setError(undefined)
    setFormError('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const problem = checkRequired(password, 'Password')
    setError(problem)
    setFormError('')
    if (problem) return
    setBusy(true)
    try {
      await deleteAccount(password)
      leave('deleted')
    } catch (err) {
      setPassword('')
      if (err?.code === 'INVALID_CREDENTIALS') setError('Incorrect password')
      else setFormError(accountErrorMessage(err))
      setBusy(false)
      passwordRef.current?.focus()
    }
  }

  return (
    <Card title="Delete account" className="card-ui--danger">
      <p>
        Deleting your account signs you out everywhere and removes your profile and activity. Messages you sent stay with
        our team, no longer linked to you. This cannot be undone.
      </p>
      <div>
        <Button variant="danger" onClick={() => setOpen(true)}>
          Delete my account
        </Button>
      </div>
      <Dialog
        open={open}
        onClose={close}
        title="Delete your account?"
        description="This cannot be undone. Type your password to confirm."
        initialFocus={passwordRef}
      >
        <form className="stack" onSubmit={submit} noValidate>
          <FormAlert message={formError} />
          <TextField
            id="delete-password"
            label="Password"
            type="password"
            autoComplete="current-password"
            ref={passwordRef}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={error}
          />
          <div className="dialog__footer">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={busy}>
              Delete account
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  )
}

export default function Account({ user }) {
  const [sessionsKey, setSessionsKey] = useState(0)
  return (
    <div className="account-grid">
      <ProfileForm user={user} />
      <PreferencesForm user={user} />
      <PasswordForm onChanged={() => setSessionsKey((k) => k + 1)} />
      <Sessions reloadKey={sessionsKey} user={user} />
      <DeleteAccount />
    </div>
  )
}
