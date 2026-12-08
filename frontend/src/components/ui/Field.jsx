import { useEffect, useRef } from 'react'
import { countChars } from '../../validation/text.js'

function describedBy(...ids) {
  return ids.filter(Boolean).join(' ') || undefined
}

/**
 * Label, control, hint, live character counter and error, wired together for
 * screen readers (aria-describedby, aria-invalid). `counter` = { max, min }
 * counts like the API (code points, after trimming). No maxLength attribute on
 * counted fields: browsers count it in UTF-16 units and would cut emoji early.
 */
export function TextField({ id, label, error, hint, counter, multiline = false, required = true, markOptional = true, value = '', className, ...rest }) {
  const Control = multiline ? 'textarea' : 'input'
  const hintId = hint ? `${id}-hint` : undefined
  const counterId = counter ? `${id}-counter` : undefined
  const errorId = error ? `${id}-error` : undefined
  const used = counter ? countChars(String(value).trim()) : 0
  const over = counter && used > counter.max

  return (
    <div className={['field', error && 'field--invalid', className].filter(Boolean).join(' ')}>
      <label htmlFor={id} className="field__label">
        {label}
        {required ? (
          <span className="field__required" aria-hidden="true">
            {' '}
            *
          </span>
        ) : (
          markOptional && <span className="field__optional"> (optional)</span>
        )}
      </label>
      <Control
        id={id}
        name={id}
        value={value}
        className="field__control"
        aria-invalid={error ? 'true' : 'false'}
        aria-required={required ? 'true' : undefined}
        aria-describedby={describedBy(hintId, counterId, errorId)}
        {...rest}
      />
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {counter && (
        <p id={counterId} className={`field__counter${over ? ' field__counter--over' : ''}`}>
          {used} / {counter.max} characters{counter.min ? ` (minimum ${counter.min})` : ''}
        </p>
      )}
      {error && (
        <p id={errorId} className="field__error">
          {error}
        </p>
      )}
    </div>
  )
}

/** A labelled native select. options: [{ value, label }]. */
export function Select({ id, label, error, hint, options, required = false, className, ...rest }) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  return (
    <div className={['field', error && 'field--invalid', className].filter(Boolean).join(' ')}>
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <select
        id={id}
        name={id}
        className="field__control field__control--select"
        aria-invalid={error ? 'true' : 'false'}
        aria-required={required ? 'true' : undefined}
        aria-describedby={describedBy(hintId, errorId)}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field__error">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Shown above a form after a failed submit: a heading and one link per field
 * problem, each moving focus to its field. It is an alert, so screen readers
 * announce it; it also takes focus when it appears unless the form moves focus
 * itself (takeFocus false). errors: { fieldId: message }.
 * `labels` gives the visible field names in form order.
 */
export function ErrorSummary({ errors, labels, title = 'There is a problem', takeFocus = true }) {
  const ref = useRef(null)
  const entries = Object.keys(labels)
    .filter((field) => errors[field])
    .map((field) => [field, errors[field]])
  const signature = entries.map(([field, message]) => `${field}:${message}`).join('|')

  useEffect(() => {
    if (signature && takeFocus) ref.current?.focus()
  }, [signature, takeFocus])

  if (entries.length === 0) return null
  return (
    <div ref={ref} className="error-summary" role="alert" tabIndex={-1} aria-labelledby="error-summary-title">
      <h2 id="error-summary-title" className="error-summary__title">
        {title}
      </h2>
      <ul className="error-summary__list">
        {entries.map(([field, message]) => (
          <li key={field}>
            <a
              href={`#${field}`}
              onClick={(event) => {
                event.preventDefault()
                document.getElementById(field)?.focus()
              }}
            >
              {labels[field]}: {message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * A problem with the whole form (wrong password, service down), announced as
 * an alert. Takes focus when its text appears, unless the error summary is
 * showing field problems (then that summary has focus).
 */
export function FormAlert({ message, takeFocus = true, tone = 'danger' }) {
  const ref = useRef(null)
  useEffect(() => {
    if (message && takeFocus) ref.current?.focus()
  }, [message, takeFocus])
  if (!message) return null
  return (
    <p ref={ref} className={`form-alert form-alert--${tone}`} role="alert" tabIndex={-1}>
      {message}
    </p>
  )
}
