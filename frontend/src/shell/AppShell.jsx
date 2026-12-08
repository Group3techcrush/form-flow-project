import { useEffect, useRef, useState } from 'react'
import { Badge, Icon } from '../components/ui/index.js'
import { useFocusTrap } from '../hooks/useFocusTrap.js'
import { Link } from '../router/Link.jsx'
import { useLocation } from '../router/router.js'
import { ThemeToggle } from '../theme/ThemeToggle.jsx'
import './shell.css'
import './pages.css'

const COLLAPSED_KEY = 'formflow-sidebar-collapsed'

function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === 'true'
  } catch {
    return false
  }
}

/** Sidebar links. When the sidebar is collapsed the label becomes a tooltip on hover and focus, and stays the link's name. */
function NavList({ items, onNavigate }) {
  return (
    <ul className="shell-nav__list">
      {items.map((item) => (
        <li key={item.to}>
          <Link
            to={item.to}
            current={item.exact ? 'exact' : 'section'}
            className="shell-nav__link"
            onClick={onNavigate}
          >
            <Icon name={item.icon} />
            <span className="shell-nav__label">{item.label}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Where you are: links for the parents, plain text (aria-current) for this page. */
export function Breadcrumbs({ items }) {
  if (!items?.length) return null
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <ol>
        {items.map((item, i) => (
          <li key={item.label}>
            {i < items.length - 1 ? <Link to={item.to}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * The frame of both dashboards. realm: 'user' | 'admin' sets the accent colour
 * and the badge, so the two can never be confused. On wide screens the
 * sidebar can be collapsed to icons with the panel button at the start of the
 * top bar (remembered); on narrow screens it is a drawer opened from the same place. After each page change focus moves to the
 * page heading, so screen readers announce the new page.
 *
 * nav: [{ to, label, icon, exact? }], actions: extra top bar content (account menu),
 * onThemeChange(theme): called after the theme toggle switched theme (to save it).
 */
export function AppShell({ realm = 'user', area, nav, breadcrumbs, title, actions, onThemeChange, children }) {
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const drawerRef = useRef(null)
  const headingRef = useRef(null)
  const { pathname } = useLocation()
  const lastPath = useRef(pathname)

  useFocusTrap(drawerRef, drawerOpen, { onEscape: () => setDrawerOpen(false) })

  // Only on a real page change (not on first load, and not when StrictMode runs effects twice).
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    headingRef.current?.focus()
  }, [pathname])

  function toggleCollapsed() {
    setCollapsed((value) => {
      try {
        window.localStorage.setItem(COLLAPSED_KEY, String(!value))
      } catch {
        // Not remembered when storage is blocked.
      }
      return !value
    })
  }

  return (
    <div className={`shell${collapsed ? ' shell--collapsed' : ''}`} data-realm={realm}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="shell-topbar">
        <button
          type="button"
          className="btn btn--ghost btn--icon shell-topbar__menu"
          aria-label="Open navigation"
          aria-expanded={drawerOpen}
          aria-controls="shell-drawer"
          onClick={() => setDrawerOpen(true)}
        >
          <Icon name="menu" />
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--icon shell-topbar__sidebar"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          aria-controls="shell-sidebar"
          data-tooltip={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={toggleCollapsed}
        >
          <Icon name={collapsed ? 'sidebar' : 'sidebarClose'} />
        </button>
        <Link to={nav[0]?.to ?? '/'} className="shell-brand">
          <img src="/form.png" alt="" width="28" height="28" />
          <span className="shell-brand__name">FormFlow</span>
        </Link>
        <Badge tone="accent">{area}</Badge>
        <div className="shell-topbar__actions">
          <ThemeToggle className="btn btn--ghost btn--icon shell-topbar__theme" onChange={onThemeChange} />
          {actions}
        </div>
      </header>

      <div className="shell-body">
        <nav id="shell-sidebar" className="shell-nav shell-nav--sidebar" aria-label={`${area} navigation`}>
          <NavList items={nav} />
        </nav>

        <main id="main-content" className="shell-main" tabIndex={-1}>
          <div className="shell-main__inner">
            <Breadcrumbs items={breadcrumbs} />
            {title && (
              <h1 ref={headingRef} tabIndex={-1} className="shell-main__title">
                {title}
              </h1>
            )}
            {children}
          </div>
        </main>
      </div>

      {drawerOpen && (
        <div className="shell-drawer-overlay" onMouseDown={(e) => e.target === e.currentTarget && setDrawerOpen(false)}>
          <div ref={drawerRef} id="shell-drawer" className="shell-drawer" role="dialog" aria-modal="true" aria-label={`${area} navigation`}>
            <div className="shell-drawer__header">
              <span className="shell-brand__name">FormFlow</span>
              <span className="shell-drawer__tools">
                <ThemeToggle onChange={onThemeChange} />
                <button type="button" className="btn btn--ghost btn--icon" aria-label="Close navigation" onClick={() => setDrawerOpen(false)}>
                  <Icon name="close" />
                </button>
              </span>
            </div>
            <nav aria-label={`${area} navigation`} className="shell-nav">
              <NavList items={nav} onNavigate={() => setDrawerOpen(false)} />
            </nav>
          </div>
        </div>
      )}
    </div>
  )
}
