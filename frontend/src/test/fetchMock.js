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
