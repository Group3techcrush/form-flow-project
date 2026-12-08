import { useCallback, useEffect, useRef, useState } from 'react'
import { useApiContext } from './apiContext.js'

/**
 * Load data for a view and report one of the four view states:
 * 'loading', 'error', 'empty' or 'success'.
 *
 * `load({ signal })` returns a promise; it runs again whenever `key` (any JSON
 * value, for example the filters) changes or `reload()` is called. A 401 calls
 * the realm's onUnauthorized (back to sign in). With `keepPrevious`, the last
 * data stays on screen while the next request runs (`refreshing` is true), so
 * paging and auto refresh do not flash a skeleton.
 */
export function useApi(load, key, { isEmpty = () => false, keepPrevious = false } = {}) {
  const { onUnauthorized } = useApiContext()
  const [reloadCount, setReloadCount] = useState(0)
  const [result, setResult] = useState({ id: null, data: undefined, error: null })
  const loadRef = useRef(load)
  const id = JSON.stringify([key, reloadCount])

  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    const controller = new AbortController()
    loadRef.current({ signal: controller.signal }).then(
      (data) => setResult({ id, data, error: null }),
      (error) => {
        if (controller.signal.aborted) return
        if (error?.code === 'UNAUTHORIZED') onUnauthorized()
        setResult((previous) => ({ id, data: keepPrevious ? previous.data : undefined, error }))
      },
    )
    return () => controller.abort()
  }, [id, keepPrevious, onUnauthorized])

  const reload = useCallback(() => setReloadCount((n) => n + 1), [])
  /** Replace the loaded data locally (after a change the server confirmed). */
  const setData = useCallback((update) => setResult((r) => ({ ...r, data: typeof update === 'function' ? update(r.data) : update })), [])

  const current = result.id === id
  const shown = current || keepPrevious ? result.data : undefined
  let status
  if (current && result.error) status = 'error'
  else if (shown === undefined) status = 'loading'
  else status = isEmpty(shown) ? 'empty' : 'success'

  return { status, data: shown, error: current ? result.error : null, refreshing: !current && shown !== undefined, reload, setData }
}
