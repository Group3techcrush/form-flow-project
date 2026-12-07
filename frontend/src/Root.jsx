import { Suspense, lazy } from 'react'
import App from './App.jsx'
import { isAdminPath } from './routes.js'

// The admin console is a separate chunk: visitors to the contact page never download it.
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'))

export default function Root({ pathname = window.location.pathname }) {
  if (!isAdminPath(pathname)) return <App />
  return (
    <Suspense fallback={<p className="admin-loading">Loading...</p>}>
      <AdminApp />
    </Suspense>
  )
}
