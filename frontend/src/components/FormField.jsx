/**
 * Labelled input or textarea with an accessible error message.
 * The error is linked with aria-describedby and flagged with aria-invalid.
 */
export default function FormField({
  id,
  label,
  error,
  hint,
  multiline = false,
  ...inputProps
}) {
  const errorId = `${id}-error`
  const hintId = hint ? `${id}-hint` : undefined
  const describedBy = [hintId, error ? errorId : undefined].filter(Boolean).join(' ') || undefined
  const Control = multiline ? 'textarea' : 'input'

  return (
    <div className={`field${error ? ' field--invalid' : ''}`}>
      <label htmlFor={id} className="field__label">
        {label}
        <span className="field__required" aria-hidden="true"> *</span>
      </label>
      <Control
        id={id}
        name={id}
        className="field__control"
        aria-invalid={error ? 'true' : 'false'}
        aria-describedby={describedBy}
        aria-required="true"
        {...inputProps}
      />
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
