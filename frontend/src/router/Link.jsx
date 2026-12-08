import { matchPath, navigate, useLocation } from './router.js'

/** A plain click that the router should handle (not a new tab, download or modified click). */
function isPlainClick(event, target) {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !(event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) &&
    (!target || target === '_self')
  )
}

/**
 * An ordinary <a href> that navigates without reloading the page. `current`
 * sets aria-current="page" when the link points at the current page ("exact")
 * or at a section containing it ("section").
 */
export function Link({ to, replace = false, current, onClick, target, children, ...rest }) {
  const { pathname } = useLocation()
  const isCurrent =
    current === 'section' ? matchPath(to, pathname, { prefix: true }) !== null : current === 'exact' && to === pathname
  return (
    <a
      href={to}
      target={target}
      aria-current={isCurrent ? 'page' : undefined}
      onClick={(event) => {
        onClick?.(event)
        if (!isPlainClick(event, target)) return
        event.preventDefault()
        navigate(to, { replace })
      }}
      {...rest}
    >
      {children}
    </a>
  )
}
