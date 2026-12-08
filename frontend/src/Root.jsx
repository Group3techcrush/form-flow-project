import { Suspense, lazy } from 'react'
import App from './App.jsx'
import NotFoundPage from './NotFoundPage.jsx'
import { useLocation } from './router/router.js'
import { realmOf } from './routes.js'

// Each realm is a separate chunk: visitors to the contact page download neither dashboard.
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'))
const UserApp = lazy(() => import('./user/UserApp.jsx'))
const LoginPage = lazy(() => import('./user/LoginPage.jsx'))
const RegisterPage = lazy(() => import('./user/RegisterPage.jsx'))

// Development only: a gallery of the design system at /dev/ui. The DEV check is
// replaced by `false` in production builds, so the import is dropped entirely.
const Gallery = import.meta.env.DEV ? lazy(() => import('./dev/Gallery.jsx')) : null

function Loading() {
  return (
    <p className="page-loading" role="status">
      Loading...
    </p>
  )
}

export default function Root({ pathname: initial }) {
  const location = useLocation()
  const pathname = initial ?? location.pathname
  if (Gallery && pathname.startsWith('/dev/ui')) {
    return (
      <Suspense fallback={null}>
        <Gallery pathname={pathname} />
      </Suspense>
    )
  }
  const realm = realmOf(pathname)
  if (realm === 'public') return <App />
  if (realm === 'missing') return <NotFoundPage />
  const Page = { admin: AdminApp, user: UserApp, login: LoginPage, register: RegisterPage }[realm]
  return (
    <Suspense fallback={<Loading />}>
      <Page />
    </Suspense>
  )
}
