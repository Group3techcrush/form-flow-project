import { vi } from 'vitest'

export function jsonResponse(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  })
}

export function htmlResponse(status, html = '<html><body>502 Bad Gateway</body></html>') {
  return new Response(html, { status, headers: { 'Content-Type': 'text/html' } })
}

/** Route based fetch mock. `routes` maps "METHOD /path" to a function returning a Response or Promise. */
export function mockFetch(routes) {
  const fn = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${url}`
    const handler = routes[key]
    if (!handler) return jsonResponse(404, { error: { code: 'NOT_FOUND', message: 'no mock' } })
    return handler(url, init)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

export const VERSION_OK = () =>
  jsonResponse(200, { version: '1.2.0', commit: 'abc1234def567', buildTime: '2026-12-03T10:00:00Z', environment: 'production' })

export const noContent = () => new Response(null, { status: 204 })
export const apiError = (status, code, message = code, details) =>
  jsonResponse(status, { error: { code, message, ...(details ? { details } : {}) } })

/**
 * Fetch mock routed by "METHOD /path" with the query string ignored; a key
 * ending in * matches any path with that start. Unknown routes answer 404.
 * Returns the vi.fn, so tests can inspect calls (url, init).
 */
export function mockApi(routes) {
  const fn = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? 'GET'} ${url.split('?')[0]}`
    const handler =
      routes[key] ?? Object.entries(routes).find(([k]) => k.endsWith('*') && key.startsWith(k.slice(0, -1)))?.[1]
    if (!handler) return jsonResponse(404, { error: { code: 'NOT_FOUND', message: `no mock for ${key}` } })
    return handler(url, init)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

/** The calls made to one "METHOD /path" (query ignored): [{ url, query, body }]. */
export function callsTo(fn, key) {
  return fn.mock.calls
    .filter(([url, init = {}]) => `${init.method ?? 'GET'} ${url.split('?')[0]}` === key)
    .map(([url, init = {}]) => ({
      url,
      query: new URLSearchParams(url.split('?')[1] ?? ''),
      body: init.body ? JSON.parse(init.body) : undefined,
    }))
}
