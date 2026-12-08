/**
 * Which part of the app a path belongs to. Each realm is its own lazily loaded
 * chunk, so visitors to the contact page download neither dashboard.
 *   admin    /admin and below: the staff console
 *   user     /dashboard and below, /account: the signed in user's dashboard
 *   login    /login, register /register
 *   public   / (the contact page)
 *   missing  anything else
 */
export function realmOf(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (path === '/admin' || path.startsWith('/admin/')) return 'admin'
  if (/^\/(dashboard|account)(\/|$)/.test(path)) return 'user'
  if (path === '/login') return 'login'
  if (path === '/register') return 'register'
  if (path === '/' || path === '/index.html') return 'public'
  return 'missing'
}

export function isAdminPath(pathname) {
  return realmOf(pathname) === 'admin'
}
