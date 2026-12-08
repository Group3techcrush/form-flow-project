import { useId, useRef } from 'react'
import { useFocusTrap } from '../../hooks/useFocusTrap.js'
import { Button } from './Button.jsx'
import { Icon } from './icons.jsx'

/**
 * A modal dialog. While open, focus stays inside it (Tab wraps), Escape and
 * the close button call onClose, and focus returns to the element that opened
 * it. `initialFocus` is a ref to focus first (for example a password field).
 * variant 'side' slides in from the right as a tall panel (for reading a message).
 */
export function Dialog({ open, onClose, title, description, initialFocus, footer, variant = 'center', eyebrow, children }) {
  const ref = useRef(null)
  const id = useId()
  useFocusTrap(ref, open, { onEscape: onClose, initialFocus })
  if (!open) return null
  return (
    <div className={`dialog-overlay dialog-overlay--${variant}`} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        ref={ref}
        className={`dialog dialog--${variant}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-description` : undefined}
        tabIndex={-1}
      >
        <header className="dialog__header">
          <div>
            {eyebrow && <p className="dialog__eyebrow">{eyebrow}</p>}
            <h2 id={`${id}-title`} className="dialog__title">
              {title}
            </h2>
          </div>
          <Button variant="ghost" size="sm" className="btn--icon" onClick={onClose} aria-label="Close dialog">
            <Icon name="close" size={18} />
          </Button>
        </header>
        {description && (
          <p id={`${id}-description`} className="dialog__description">
            {description}
          </p>
        )}
        <div className="dialog__body">{children}</div>
        {footer && <footer className="dialog__footer">{footer}</footer>}
      </div>
    </div>
  )
}
