import { Badge } from '../components/ui/index.js'
import { Link } from '../router/Link.jsx'
import { ThemeToggle } from '../theme/ThemeToggle.jsx'
import './shell.css'
import './pages.css'

/**
 * The frame of the sign in and registration pages: brand, one card, a way
 * back. realm 'admin' switches to the staff accent and shows an Admin badge.
 */
export function AuthLayout({ title, intro, children, footer, realm = 'user' }) {
  return (
    <div className="auth-page" data-realm={realm}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="auth-page__bar">
        <span className="auth-page__brandline">
          <Link to="/" className="shell-brand auth-page__brand">
            <img className="brand__logo" src="/form.png" alt="" width="32" height="32" />
            <span className="shell-brand__name">FormFlow</span>
          </Link>
          {realm === 'admin' && <Badge tone="accent">Admin</Badge>}
        </span>
        <ThemeToggle />
      </header>
      <main id="main-content" className="auth-page__main" tabIndex={-1}>
        <div className="auth-card">
          <h1 className="auth-card__title">{title}</h1>
          {intro && <p className="auth-card__intro">{intro}</p>}
          {children}
        </div>
        {footer && <p className="auth-page__footer">{footer}</p>}
      </main>
    </div>
  )
}
