import { Sparkline } from './Charts.jsx'

/** A surface with an optional heading and actions. */
export function Card({ title, titleId, actions, as: Tag = 'section', className, children, ...rest }) {
  const headingId = title ? (titleId ?? `card-${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`) : undefined
  return (
    <Tag className={['card-ui', className].filter(Boolean).join(' ')} aria-labelledby={headingId} {...rest}>
      {(title || actions) && (
        <header className="card-ui__header">
          {title && (
            <h2 id={headingId} className="card-ui__title">
              {title}
            </h2>
          )}
          {actions && <div className="card-ui__actions">{actions}</div>}
        </header>
      )}
      {children}
    </Tag>
  )
}

/** One headline number. `trend` is an optional series drawn as a sparkline (with its own text alternative). */
export function StatCard({ label, value, hint, trend, trendLabel }) {
  return (
    <div className="stat-card">
      <p className="stat-card__label">{label}</p>
      <p className="stat-card__value">{value}</p>
      {hint && <p className="stat-card__hint">{hint}</p>}
      {trend && <Sparkline values={trend} label={trendLabel ?? `${label} trend`} />}
    </div>
  )
}
