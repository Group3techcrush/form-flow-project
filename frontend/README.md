# FormFlow frontend

React 19 single page app built with Vite 8. It shows the FormFlow landing screen and the contact form, and talks to the backend through relative `/api/...` paths only.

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
```

## Behaviour

* Validation runs on submit, then live as the user fixes fields. Errors appear under each field, linked with `aria-describedby` and flagged with `aria-invalid`; focus moves to the first invalid field.
* While sending, the button is disabled and shows "Sending...", fields are read only, the form has `aria-busy`, and a second submit is ignored.
* On success the form is cleared and a confirmation is announced through an `aria-live="polite"` status region. On failure the input is kept and a plain message explains what happened (validation, rate limit, service unavailable, no connection, timeout).
* Responsive from 360 px upwards; 44 px minimum touch targets; 16 px inputs (no iOS zoom); visible focus outlines; `prefers-reduced-motion` respected; colour pairs meet WCAG AA.

## Docker and Nginx

`Dockerfile` builds the app with Node and serves `dist/` with `nginxinc/nginx-unprivileged` (port 8080, non root). `nginx.conf`:

* SPA fallback (`try_files $uri /index.html`); `index.html` is `no-cache`, hashed files under `/assets/` are cached for a year.
* `location /api/` proxies to `http://backend:3000` with the `/api` prefix kept, and sets `Host`, `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Request-Id`.
* JSON error envelopes when the backend is unreachable (503) or the body exceeds 32 kB (413).
* gzip, `server_tokens off`, and security headers from `nginx/security-headers.conf` (CSP limited to the same origin, `frame-ancestors 'none'`, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
