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

## Environment variables

| Variable | Purpose |
|---|---|
| `VITE_API_PROXY_TARGET` | Dev and preview only: backend address for the `/api` proxy. Default `http://localhost:3000` |

The production build has no runtime configuration: it only uses relative paths.

## Structure

```
src/
  App.jsx                    Page layout: header, introduction, form, footer
  components/
    Header.jsx               Branding and navigation
    ContactForm.jsx          Form state machine: idle, submitting, success, error
    FormField.jsx            Labelled input with accessible error and hint
    Footer.jsx               Release version from GET /api/version
  api/
    client.js                fetch wrapper: relative URLs, 10 s timeout, error envelope mapping,
                             tolerant of non JSON error pages (for example an Nginx 502)
    messages.js              User facing text for each error code
  validation/
    limits.js                Field limits, mirrored from the backend and docs/API.md
    validate.js              Client checks with the same rules and messages as the backend
  index.css, App.css         Design tokens, base styles, components
  Root.jsx, routes.js        Chooses the contact page or the admin console by path
  admin/                     Admin console, loaded as a separate chunk only on /admin
    AdminApp.jsx             Session check: sign in page or dashboard
    LoginPage.jsx            Sign in form
    Dashboard.jsx            Summary tiles, chart, filters (kept in the address bar), table, paging
    DailyChart.jsx           Messages per day (SVG), with a table view
    MessageDrawer.jsx        Full message: sender, received time, delivery, opened by, reference
    api.js, format.js        Admin API calls; dates in the viewer's locale and time zone
    admin.css                Admin styles; the table becomes cards below 900 px
```

## Behaviour

1. Validation runs on submit, then live as the user fixes fields. Errors appear under each field, linked with `aria-describedby` and flagged with `aria-invalid`; focus moves to the first invalid field.
2. While sending, the button is disabled and shows "Sending...", fields are read only, the form has `aria-busy`, and a second submit is ignored.
3. On success the form is cleared and a confirmation is announced through an `aria-live="polite"` status region. On failure the input is kept and a plain message explains what happened (validation, rate limit, service unavailable, no connection, timeout).
4. Responsive from 360 px upwards; 44 px minimum touch targets; 16 px inputs (no iOS zoom); visible focus outlines; `prefers-reduced-motion` respected; colour pairs meet WCAG AA.

## Admin console

Open `/admin`. The page checks the session cookie and shows either the sign in form or the dashboard. Accounts are created on the server (see `docs/RUNBOOK.md`). In the dashboard:

1. Four summary tiles: total messages, new (not opened yet), today, last 7 days.
2. A chart of messages per day for the last 14 days, with a table view for screen readers.
3. Search, status, date range and order filters. They are saved in the address bar, so a refresh or a shared link keeps the view.
4. A table with sender, message preview, received date and time (with "3 days ago"), delivery and status. Selecting a row opens the full message and records it as opened.
5. Export of the current filter as CSV, a refresh button, automatic refresh every minute, and sign out.

If the session expires, the console returns to the sign in page with a notice.

## Docker and Nginx

`Dockerfile` builds the app with Node and serves `dist/` with `nginxinc/nginx-unprivileged` (port 8080, non root). `nginx.conf`:

1. SPA fallback (`try_files $uri /index.html`); `index.html` is `no-cache`, hashed files under `/assets/` are cached for a year. `/admin` serves the same page with `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`.
2. `location /api/` proxies to `http://backend:3000` with the `/api` prefix kept, and sets `Host`, `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Request-Id`.
3. JSON error envelopes when the backend is unreachable (503) or the body exceeds 32 kB (413).
4. gzip, `server_tokens off`, and security headers from `nginx/security-headers.conf` (CSP limited to the same origin, `frame-ancestors 'none'`, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
