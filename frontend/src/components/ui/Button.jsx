import { Link } from '../../router/Link.jsx'

const classes = ({ variant = 'primary', size = 'md', block, className }) =>
  ['btn', `btn--${variant}`, size === 'sm' && 'btn--sm', block && 'btn--block', className].filter(Boolean).join(' ')

/**
 * A button. variant: primary | secondary | ghost | danger. While `loading` it
 * shows a spinner, announces busy and ignores clicks, but keeps its label.
 */
export function Button({ type = 'button', variant, size, block, loading = false, icon, disabled, className, children, ...rest }) {
  return (
    <button
      type={type}
      className={classes({ variant, size, block, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="btn__spinner" aria-hidden="true" /> : icon}
      <span>{children}</span>
    </button>
  )
}

/** A link that looks like a button (for navigation, never for actions). */
export function ButtonLink({ to, variant, size, block, icon, className, children, ...rest }) {
  return (
    <Link to={to} className={classes({ variant, size, block, className })} {...rest}>
      {icon}
      <span>{children}</span>
    </Link>
  )
}
