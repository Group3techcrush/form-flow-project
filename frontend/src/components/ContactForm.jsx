import { useEffect, useRef, useState } from 'react'
import { submitContact } from '../api/client.js'
import { errorMessageFor } from '../api/messages.js'
import { FIELDS, LIMITS } from '../validation/limits.js'
import { normalize, validate, validateField } from '../validation/validate.js'
import FormField from './FormField.jsx'

const EMPTY = Object.freeze({ name: '', email: '', message: '' })

/** status: 'idle' | 'submitting' | 'success' | 'error' */
export default function ContactForm() {
  const [values, setValues] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [status, setStatus] = useState('idle')
  const [statusText, setStatusText] = useState('')
  const [attempted, setAttempted] = useState(false)

  const inFlight = useRef(false) // guards against double submits before React re-renders
  const abortRef = useRef(null)
  const formRef = useRef(null)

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
      await submitContact(normalize(values), { signal: abortRef.current.signal })
      setValues(EMPTY)
      setErrors({})
      setAttempted(false)
      setStatus('success')
      setStatusText('Thank you! Your message has been sent. We will get back to you soon.')
    } catch (err) {
      if (abortRef.current?.signal.aborted && err?.name === 'AbortError') return // unmounted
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
  const messageLength = values.message.trim().length

  return (
    <form ref={formRef} className="contact-form" onSubmit={handleSubmit} noValidate aria-busy={submitting} aria-labelledby="form-title">
      <h2 id="form-title" className="contact-form__title">
        Send us a message
      </h2>
      <p className="contact-form__note">All fields are required.</p>

      <FormField
        id="name"
        label="Name"
        type="text"
        autoComplete="name"
        value={values.name}
        onChange={handleChange}
        onBlur={handleBlur}
        maxLength={LIMITS.name.max}
        error={errors.name}
        readOnly={submitting}
      />
      <FormField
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
      <FormField
        id="message"
        label="Message"
        multiline
        rows={6}
        value={values.message}
        onChange={handleChange}
        onBlur={handleBlur}
        maxLength={LIMITS.message.max}
        hint={`${messageLength} / ${LIMITS.message.max} characters (minimum ${LIMITS.message.min})`}
        error={errors.message}
        readOnly={submitting}
      />

      <button type="submit" className="button" disabled={submitting} aria-disabled={submitting}>
        {submitting && <span className="button__spinner" aria-hidden="true" />}
        {submitting ? 'Sending...' : 'Send message'}
      </button>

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
