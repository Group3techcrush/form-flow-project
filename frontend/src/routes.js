/** The admin console lives under /admin; everything else is the public contact page. */
export function isAdminPath(pathname) {
  return pathname === '/admin' || pathname.startsWith('/admin/')
}
