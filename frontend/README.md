# FormFlow frontend

React 19 single page app built with Vite 8. It shows the FormFlow landing screen and the contact form, and at `/admin` the staff console for reading and tracking messages. It talks to the backend through relative `/api/...` paths only.

## Setup

Requirements: Node.js 24 or later (the Docker build and CI use Node 26).

```bash
npm ci
npm run dev        # http://localhost:5173
```

The Vite dev server proxies `/api` to `http://localhost:3000`, so development uses the same relative URLs as production. Start the backend first (see [../backend/README.md](../backend/README.md)). To point the proxy elsewhere, set `VITE_API_PROXY_TARGET`, for example `VITE_API_PROXY_TARGET=http://localhost:3001 npm run dev`.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | Development server with hot reload and the `/api` proxy |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally (also proxies `/api`) |
| `npm run lint` | ESLint |
| `npm test` | Component and unit tests (Vitest, Testing Library, jsdom; `fetch` is mocked) |
| `npm run test:coverage` | The same tests with a coverage report in `coverage/` (includes the axe accessibility checks in `src/a11y.test.jsx`) |

## Environment variables

| Variable | Purpose |
|---|---|
| `VITE_API_PROXY_TARGET` | Dev and preview only: backend address for the `/api` proxy. Default `http://localhost:3000` |

The production build has no runtime configuration: it only uses relative paths.

## Structure

```
src/
  main.jsx, Root.jsx         Entry; Root picks the realm by path and loads it as its own chunk
  routes.js                  Realm of a path: public, login, register, user, admin or missing
  App.jsx, App.css           Public page: header, introduction, contact form, footer, sign in prompt
  NotFoundPage.jsx           Page not found
  components/                Public page parts (Header, Footer, ContactForm)
  components/ui/             Design system components: Button, TextField, Select, ErrorSummary,
                             FormAlert, Card, StatCard, Table, Dialog (focus trap), Tabs, Toast,
                             DataState (loading, empty, error, success), charts, icons
  styles/                    tokens.css (light and dark, admin accent), base.css
  shell/                     AppShell (sidebar, top bar, breadcrumbs), AuthLayout, page styles
  router/                    Small History API router: navigate, useLocation, matchPath, Link
  theme/                     Theme choice (system, light, dark) and its toggle
  hooks/                     useApi (four view states), useFocusTrap, useKeysetPages, ApiContext
  api/                       fetch wrapper (relative URLs, timeout, error envelope) and messages
  validation/                Field limits and checks mirrored from the backend; code point counting
  utils/format.js            Dates in a chosen time zone, relative times, durations, previews
  user/                      Sign in, registration and the user dashboard (/dashboard, /account)
    session.js, api.js       Session store and /api/auth, /api/me calls
    pages/                   Overview, Submissions, SubmissionDetail, NewMessage, Account
  admin/                     Admin console (/admin)
    api.js, parts.jsx        /api/admin calls; message panel, badges, pager
    pages/                   Overview, Submissions, Users, UserDetail, Activity
  dev/Gallery.jsx            Component gallery at /dev/ui, development builds only
```

## Behaviour

1. Validation runs on submit, then live as the user fixes fields. Errors appear under each field, linked with `aria-describedby` and flagged with `aria-invalid`; focus moves to the first invalid field.
2. While sending, the button is disabled and shows "Sending...", fields are read only, the form has `aria-busy`, and a second submit is ignored.
3. On success the form is cleared and a confirmation is announced through an `aria-live="polite"` status region. On failure the input is kept and a plain message explains what happened (validation, rate limit, service unavailable, no connection, timeout).
4. Responsive from 360 px upwards; 44 px minimum touch targets; 16 px inputs (no iOS zoom); visible focus outlines; `prefers-reduced-motion` respected; colour pairs meet WCAG AA.

## User dashboard

Sending a message needs an account (D-66): the public page links to sign in and registration. `/register` creates one and signs in; `/login` signs in and returns to the page that was asked for. Signed in pages:

1. `/dashboard`: greeting, numbers (sent, unread by staff, read, average time until read), a weekly chart and the latest five messages.
2. `/dashboard/submissions` and `/dashboard/submissions/<id>`: search, status and date filters in the address bar, keyset paging, and the full message with its time in the person's time zone, delivery and read status.
3. `/dashboard/new`: the contact form prefilled with the person's name and email; the confirmation links to the new message.
4. `/account` (name, theme, time zone, password, sessions, delete account).

Going to a dashboard page without a session leads to `/login`, then back.

## Admin console

Open `/admin`. The page checks the staff session and shows the console (violet accent, "Admin console" badge), or sends the person to the shared `/login?next=/admin...` (D-71). `/login` answers with the realm: staff go to the `/admin` page they asked for (only `/admin` paths are accepted), users to their dashboard. Staff accounts are created on the server (see `docs/RUNBOOK.md`).

1. Overview: new today, unread, total, registered users, average time until read; a 14 day trend; latest unread messages; quick filters.
2. Messages: search, status, sender, account, date range and order filters kept in the address bar; paging; CSV export of the current filter; refresh every minute; select new messages and "Mark as opened". Selecting a sender opens the full message in a side panel and records it as opened.
3. Users: search and filter accounts; open one for its details and message history; deactivate or reactivate behind a confirmation.
4. Activity (D-72): every account's events newest first, filtered by type or by account (`?userId=`), keyset paged; each row links to the account.

If the session expires, the console sends the person to `/login` with a notice, and back to the same page after signing in. Signing out goes to `/login` without a return address.

## Docker and Nginx

`Dockerfile` builds the app with Node and serves `dist/` with `nginxinc/nginx-unprivileged` (port 8080, non root). `nginx.conf`:

1. SPA fallback (`try_files $uri /index.html`); `index.html` is `no-cache`, hashed files under `/assets/` are cached for a year. `/admin`, `/dashboard` and `/account` serve the same page with `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`; `/login` and `/register` with `no-store`.
2. `location /api/` proxies to `http://backend:3000` with the `/api` prefix kept, and sets `Host`, `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Request-Id`.
3. JSON error envelopes when the backend is unreachable (503) or the body exceeds 32 kB (413).
4. gzip, `server_tokens off`, and security headers from `nginx/security-headers.conf` (CSP limited to the same origin, `frame-ancestors 'none'`, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
