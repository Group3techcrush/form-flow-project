import { Link } from '../router/Link.jsx'
import { ThemeToggle } from '../theme/ThemeToggle.jsx'
import './ui/index.js'

export default function Header() {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <a className="brand" href="/" aria-label="FormFlow home">
          <img className="brand__logo" src="/form.png" alt="" width="36" height="36" />
          <span className="brand__name">FormFlow</span>
        </a>
        <div className="site-header__actions">
          <nav aria-label="Main">
            <a className="nav-link" href="/#contact">
              Contact
            </a>
            <Link className="nav-link" to="/login">
              Sign in
            </Link>
          </nav>
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}
