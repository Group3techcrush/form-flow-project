import { useEffect, useRef, useState } from 'react'
import { submitContact } from '../api/client.js'
import { errorMessageFor } from '../api/messages.js'
import { useApiContext } from '../hooks/apiContext.js'
import { FIELDS, LIMITS } from '../validation/limits.js'
import { normalize, validate, validateField } from '../validation/validate.js'
import { Button, ErrorSummary, TextField } from './ui/index.js'

const EMPTY = Object.freeze({ name: '', email: '', message: '' })
const LABELS = Object.freeze({ name: 'Name', email: 'Email', message: 'Message' })

/**
 * The contact form. status: 'idle' | 'submitting' | 'success' | 'error'.
 * `initialValues` prefills fields (the dashboard passes the account's name and
 * email); after a successful send the message is cleared and the prefill kept.
 * `onSent(stored)` receives the stored message (with its id) so the caller can
 * link to it. Sending needs a user session: when it has ended (401) the realm's
 * onUnauthorized takes the person back to sign in.
 */
export default function ContactForm({ initialValues = EMPTY, onSent, title = 'Send us a message' }) {
  const [start] = useState(() => ({ ...EMPTY, ...initialValues }))
  const [values, setValues] = useState(start)
  const [errors, setErrors] = useState({})
  const [status, setStatus] = useState('idle')
  const [statusText, setStatusText] = useState('')
  const [attempted, setAttempted] = useState(false)

  const inFlight = useRef(false) // guards against double submits before React re-renders
  const abortRef = useRef(null)
  const formRef = useRef(null)
  const { onUnauthorized } = useApiContext()

  useEffect(() => () => abortRef.current?.abort(), [])

  function focusFirstInvalid(fieldErrors) {
    const first = FIELDS.find((f) => fieldErrors[f])
    if (first) formRef.current?.elements.namedItem(first)?.focus()
  }

  function handleChange(event) {
    const { name, value } = event.target
    setValues((prev) => ({ ...prev, [name]: value }))
    if (status === 'success' || status === 'error') {
      setStatus('idle')
      setStatusText('')
    }
    // After the first submit attempt, re-check fields as the user fixes them.
    if (attempted) setErrors((prev) => ({ ...prev, [name]: validateField(name, value) }))
  }

  function handleBlur(event) {
    const { name, value } = event.target
    if (attempted || value.trim() !== '') {
      setErrors((prev) => ({ ...prev, [name]: validateField(name, value) }))
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (inFlight.current) return

    setAttempted(true)
    const clientErrors = validate(values)
    setErrors(clientErrors)
    if (Object.keys(clientErrors).length > 0) {
      setStatus('error')
      setStatusText('Please correct the highlighted fields and try again.')
      focusFirstInvalid(clientErrors)
      return
    }

    inFlight.current = true
    abortRef.current = new AbortController()
    setStatus('submitting')
    setStatusText('Sending your message...')

    try {
      const stored = await submitContact(normalize(values), { signal: abortRef.current.signal })
      setValues({ ...start, message: '' })
      setErrors({})
      setAttempted(false)
      setStatus('success')
      setStatusText('Thank you! Your message has been sent. We will get back to you soon.')
      onSent?.(stored)
    } catch (err) {
      if (abortRef.current?.signal.aborted && err?.name === 'AbortError') return // unmounted
      if (err?.code === 'UNAUTHORIZED') {
        setStatus('idle')
        setStatusText('')
        onUnauthorized()
        return
      }
      const serverFieldErrors = {}
      for (const f of FIELDS) if (err?.fieldErrors?.[f]) serverFieldErrors[f] = err.fieldErrors[f]
      setErrors(serverFieldErrors)
      setStatus('error')
      setStatusText(errorMessageFor(err))
      focusFirstInvalid(serverFieldErrors)
    } finally {
      inFlight.current = false
    }
  }

  const submitting = status === 'submitting'

  return (
    <form ref={formRef} className="contact-form" onSubmit={handleSubmit} noValidate aria-busy={submitting} aria-labelledby="form-title">
      <h2 id="form-title" className="contact-form__title">
        {title}
      </h2>
      <p className="contact-form__note">All fields are required.</p>

      {/* Announced as an alert; focus goes to the first invalid field instead. */}
      {status === 'error' && <ErrorSummary errors={errors} labels={LABELS} takeFocus={false} />}

      <TextField
        id="name"
        label="Name"
        type="text"
        autoComplete="name"
        value={values.name}
        onChange={handleChange}
        onBlur={handleBlur}
        error={errors.name}
        readOnly={submitting}
      />
      <TextField
        id="email"
        label="Email"
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        value={values.email}
        onChange={handleChange}
        onBlur={handleBlur}
        maxLength={LIMITS.email.max}
        error={errors.email}
        readOnly={submitting}
      />
      <TextField
        id="message"
        label="Message"
        multiline
        rows={6}
        value={values.message}
        onChange={handleChange}
        onBlur={handleBlur}
        counter={LIMITS.message}
        error={errors.message}
        readOnly={submitting}
      />

      <Button type="submit" block loading={submitting}>
        {submitting ? 'Sending...' : 'Send message'}
      </Button>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={`status${status === 'success' ? ' status--success' : ''}${status === 'error' ? ' status--error' : ''}`}
      >
        {statusText}
      </div>
    </form>
  )
}
