import { viewErrorMessage } from '../../api/messages.js'
import { Button } from './Button.jsx'
import { Icon } from './icons.jsx'

/** A short status label. The text carries the meaning; the colour only supports it. */
export function Badge({ tone = 'neutral', children }) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

/** Nothing to show yet, with a helpful next step. */
export function EmptyState({ title, children, action, headingLevel = 3 }) {
  const Heading = `h${headingLevel}`
  return (
    <div className="empty-state">
      <Icon name="inbox" size={32} className="empty-state__icon" />
      <Heading className="empty-state__title">{title}</Heading>
      {children && <p className="empty-state__body">{children}</p>}
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  )
}

/** Grey placeholder blocks while content loads. Hidden from screen readers (DataState announces loading). */
export function Skeleton({ lines = 3, variant = 'text' }) {
  return (
    <div className={`skeleton skeleton--${variant}`} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton__line" data-short={i === lines - 1 || undefined} />
      ))}
    </div>
  )
}

/**
 * The four states every data view has. status: 'loading' | 'error' | 'empty' | 'success'.
 * Loading shows a skeleton and announces it; error shows a message (a distinct
 * one when the service is down) and a retry button; empty shows the empty state.
 */
export function DataState({ status, error, onRetry, loadingLabel = 'Loading', skeleton, empty, children }) {
  if (status === 'loading') {
    return (
      <div className="data-state" aria-busy="true">
        <p className="visually-hidden" role="status">
          {loadingLabel}
        </p>
        {skeleton ?? <Skeleton />}
      </div>
    )
  }
  if (status === 'error') {
    const unavailable = error?.code === 'SERVICE_UNAVAILABLE'
    return (
      <div className={`data-state data-state--error${unavailable ? ' data-state--unavailable' : ''}`} role="alert">
        <Icon name="alert" size={24} className="data-state__icon" />
        <div>
          <p className="data-state__title">{unavailable ? 'FormFlow is temporarily unavailable' : 'This could not be loaded'}</p>
          <p className="data-state__body">{viewErrorMessage(error)}</p>
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" icon={<Icon name="refresh" size={16} />} onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    )
  }
  if (status === 'empty') return empty ?? <EmptyState title="Nothing here yet" />
  return children
}
