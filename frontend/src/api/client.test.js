import { afterEach, describe, expect, it, vi } from 'vitest'
import { htmlResponse, jsonResponse, mockFetch } from '../test/fetchMock.js'
import { ApiError, apiRequest, submitContact } from './client.js'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('api client', () => {
  it('posts JSON to a relative path and returns the body', async () => {
    const fetchFn = mockFetch({ 'POST /api/submissions': () => jsonResponse(201, { id: '1' }) })
    await expect(submitContact({ name: 'a' })).resolves.toEqual({ id: '1' })
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('/api/submissions')
    expect(init.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(init.body)).toEqual({ name: 'a' })
  })

  it('refuses absolute URLs', async () => {
    await expect(apiRequest('http://localhost:3000/api/health')).rejects.toThrow('relative')
  })

  it('maps the error envelope to code and field errors', async () => {
    mockFetch({
      'POST /api/submissions': () =>
        jsonResponse(400, {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: [
              { field: 'email', message: 'Must be a valid email address' },
              { field: 'email', message: 'second ignored' },
            ],
            requestId: 'req-1',
          },
        }),
    })
    const err = await submitContact({}).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err).toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
      requestId: 'req-1',
      fieldErrors: { email: 'Must be a valid email address' },
    })
  })

  it.each([
    [502, 'SERVICE_UNAVAILABLE'],
    [503, 'SERVICE_UNAVAILABLE'],
    [504, 'SERVICE_UNAVAILABLE'],
    [500, 'INTERNAL_ERROR'],
    [429, 'RATE_LIMITED'],
  ])('tolerates a non JSON %i page (for example from Nginx)', async (status, code) => {
    mockFetch({ 'POST /api/submissions': () => htmlResponse(status) })
    await expect(submitContact({})).rejects.toMatchObject({ code, status })
  })

  it('tolerates a JSON content type with an invalid body', async () => {
    mockFetch({
      'GET /api/version': () => new Response('{oops', { status: 503, headers: { 'Content-Type': 'application/json' } }),
    })
    await expect(apiRequest('/api/version')).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
  })

  it('maps a network failure to NETWORK_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(apiRequest('/api/version')).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  })

  it('aborts after the timeout and reports TIMEOUT', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (url, init) =>
          new Promise((_, reject) => {
            init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          }),
      ),
    )
    const pending = apiRequest('/api/version', { timeoutMs: 10000 })
    const assertion = expect(pending).rejects.toMatchObject({ code: 'TIMEOUT' })
    await vi.advanceTimersByTimeAsync(10000)
    await assertion
  })

  it('rethrows the AbortError when the caller cancels', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (url, init) =>
          new Promise((_, reject) => {
            init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          }),
      ),
    )
    const controller = new AbortController()
    const pending = apiRequest('/api/version', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('resolves a 204 No Content with null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    await expect(apiRequest('/api/auth/logout', { method: 'POST' })).resolves.toBeNull()
  })

  it('treats a 2xx without JSON as BAD_RESPONSE', async () => {
    mockFetch({ 'GET /api/version': () => htmlResponse(200, '<html></html>') })
    await expect(apiRequest('/api/version')).rejects.toMatchObject({ code: 'BAD_RESPONSE' })
  })
})
