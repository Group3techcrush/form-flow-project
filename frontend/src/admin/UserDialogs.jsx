import { useId, useRef, useState } from 'react'
import { Button, Dialog, ErrorSummary, FormAlert, TextField } from '../components/ui/index.js'
import { useApiContext } from '../hooks/apiContext.js'
import { USER_LIMITS } from '../validation/limits.js'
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
import { generatePassword } from './generatePassword.js'
import { adminErrorMessage, createUser, deleteUser, setUserPassword, updateUser } from './api.js'

// Dialogs for managing one end user account from the admin console (DECISIONS D-68).

const PASSWORD_HINT = `At least ${USER_LIMITS.password.min} characters. Very common passwords are refused. Share it with the person privately; they can change it under Account.`
/** Shared state of the dialog forms: values, field errors, a form error and the busy flag. */
function useDialogForm(open, initial) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  // Start clean every time the dialog opens.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setValues(initial)
      setErrors({})
      setFormError('')
      setBusy(false)
    }
  }
  const change = (e) => setValues((v) => ({ ...v, [e.target.name]: e.target.value }))
  return { values, setValues, errors, setErrors, formError, setFormError, busy, setBusy, change }
}

/** Runs a request; a 401 goes back to sign in, anything else becomes field or form errors. */
function useSubmit(form, fields) {
  const { onUnauthorized } = useApiContext()
  return async function run(request) {
    form.setBusy(true)
    form.setFormError('')
    try {
      return await request()
    } catch (err) {
      if (err?.code === 'UNAUTHORIZED') {
        onUnauthorized()
        return undefined
      }
      const found = serverFieldErrors(err, fields)
      form.setErrors(found)
      if (!Object.keys(found).length) form.setFormError(adminErrorMessage(err))
      return undefined
    } finally {
      form.setBusy(false)
    }
  }
}

/** A password input with "Show" and "Generate" buttons. */
function PasswordInput({ id, label, value, onChange, error, hint, onGenerate, inputRef }) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="password-input">
      <TextField
        id={id}
        label={label}
        ref={inputRef}
        type={visible ? 'text' : 'password'}
        autoComplete="new-password"
        spellCheck={false}
        value={value}
        onChange={onChange}
        error={error}
        hint={hint}
      />
      <div className="password-input__tools">
        <Button variant="ghost" size="sm" onClick={() => setVisible((v) => !v)} aria-pressed={visible}>
          {visible ? 'Hide' : 'Show'}
        </Button>
        {onGenerate && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onGenerate(generatePassword())
              setVisible(true)
            }}
          >
            Generate
          </Button>
        )}
      </div>
    </div>
  )
}

const USER_LABELS = { displayName: 'Display name', email: 'Email', password: 'Password' }

/**
 * Create an account (user is null) or edit one: display name and email.
 * onSaved(item) receives the saved account.
 */
export function UserFormDialog({ open, user, onClose, onSaved }) {
  const formId = useId()
  const creating = !user
  const firstField = useRef(null)
  const form = useDialogForm(open, { displayName: user?.displayName ?? '', email: user?.email ?? '', password: '' })
  const run = useSubmit(form, ['displayName', 'email', 'password'])
  const { values, errors } = form

  async function submit(event) {
    event.preventDefault()
    if (form.busy) return
    const found = collectErrors({
      displayName: checkDisplayName(values.displayName),
      email: checkEmail(values.email),
      password: creating ? checkNewPassword(values.password) : undefined,
    })
    form.setErrors(found)
    if (Object.keys(found).length) return

    const displayName = normalizeDisplayName(values.displayName)
    const email = normalizeEmail(values.email)
    let body
    if (creating) body = { displayName, email, password: values.password }
    else {
      body = {}
      if (displayName !== user.displayName) body.displayName = displayName
      if (email !== user.email) body.email = email
      if (!Object.keys(body).length) return onClose()
    }
    const result = await run(() => (creating ? createUser(body) : updateUser(user.id, body)))
    if (result) onSaved(result.item)
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      eyebrow={creating ? 'New account' : 'Edit account'}
      title={creating ? 'Create a user' : `Edit ${user.displayName}`}
      initialFocus={firstField}
      description={
        creating
          ? 'The person can sign in straight away with this email and password.'
          : 'A changed email becomes the address the person signs in with.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={form.busy}>
            {creating ? 'Create user' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={submit} noValidate>
        <ErrorSummary errors={errors} labels={USER_LABELS} />
        <FormAlert message={form.formError} />
        <TextField ref={firstField} id="displayName" label="Display name" autoComplete="off" value={values.displayName} onChange={form.change} error={errors.displayName} maxLength={USER_LIMITS.displayName.max} />
        <TextField
          id="email"
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={values.email}
          onChange={form.change}
          error={errors.email}
          maxLength={USER_LIMITS.email.max}
        />
        {creating && (
          <PasswordInput
            id="password"
            label="Password"
            value={values.password}
            onChange={(e) => form.setValues((v) => ({ ...v, password: e.target.value }))}
            onGenerate={(password) => form.setValues((v) => ({ ...v, password }))}
            error={errors.password}
            hint={PASSWORD_HINT}
          />
        )}
      </form>
    </Dialog>
  )
}

const PASSWORD_LABELS = { password: 'New password', confirm: 'Confirm new password' }

/** Set a new password for someone who lost theirs. Every session of the account ends. */
export function PasswordDialog({ open, user, onClose, onDone }) {
  const formId = useId()
  const form = useDialogForm(open, { password: '', confirm: '' })
  const firstField = useRef(null)
  const run = useSubmit(form, ['password'])
  const { values, errors } = form

  async function submit(event) {
    event.preventDefault()
    if (form.busy) return
    const found = collectErrors({
      password: checkNewPassword(values.password, 'New password'),
      confirm: checkConfirmation(values.password, values.confirm),
    })
    form.setErrors(found)
    if (Object.keys(found).length) return
    const result = await run(async () => {
      await setUserPassword(user.id, values.password)
      return true
    })
    if (result) onDone()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      eyebrow="Security"
      title={`Set a new password for ${user.displayName}`}
      initialFocus={firstField}
      description="They are signed out on every device and sign in again with the new password."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={form.busy}>
            Set password
          </Button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={submit} noValidate>
        <ErrorSummary errors={errors} labels={PASSWORD_LABELS} />
        <FormAlert message={form.formError} />
        <PasswordInput
          id="password"
          inputRef={firstField}
          label="New password"
          value={values.password}
          onChange={form.change}
          onGenerate={(password) => form.setValues((v) => ({ ...v, password, confirm: password }))}
          error={errors.password}
          hint={PASSWORD_HINT}
        />
        <TextField id="confirm" label="Confirm new password" type="password" autoComplete="new-password" value={values.confirm} onChange={form.change} error={errors.confirm} />
      </form>
    </Dialog>
  )
}

/** Delete an account for good. The admin types the email address to confirm. */
export function DeleteUserDialog({ open, user, onClose, onDeleted }) {
  const formId = useId()
  const form = useDialogForm(open, { confirmEmail: '' })
  const firstField = useRef(null)
  const run = useSubmit(form, [])
  const matches = normalizeEmail(form.values.confirmEmail) === user.email

  async function submit(event) {
    event.preventDefault()
    if (form.busy) return
    if (!matches) {
      form.setErrors({ confirmEmail: 'Type the account email exactly as shown' })
      return
    }
    const result = await run(async () => {
      await deleteUser(user.id)
      return true
    })
    if (result) onDeleted()
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      eyebrow="Danger zone"
      title={`Delete ${user.displayName}?`}
      initialFocus={firstField}
      description="The account, its sessions and its activity are deleted for good and cannot be restored. Messages it sent stay in the console, no longer linked to an account."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="danger" loading={form.busy} disabled={!matches}>
            Delete account
          </Button>
        </>
      }
    >
      <form id={formId} className="stack" onSubmit={submit} noValidate>
        <FormAlert message={form.formError} />
        <TextField
          ref={firstField}
          id="confirmEmail"
          label={`Type ${user.email} to confirm`}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={form.values.confirmEmail}
          onChange={form.change}
          error={form.errors.confirmEmail}
        />
      </form>
    </Dialog>
  )
}
