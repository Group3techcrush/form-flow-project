import { useCallback, useState } from 'react'

/**
 * Remembers the cursors of the pages seen so far, so keyset paging can go
 * back as well as forward. Pass `cursor` to the API; call next(nextCursor)
 * with the cursor from the response, previous() to go back, reset() when
 * filters change.
 */
export function useKeysetPages() {
  const [stack, setStack] = useState([null])
  const next = useCallback((cursor) => cursor && setStack((s) => [...s, cursor]), [])
  const previous = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), [])
  const reset = useCallback(() => setStack([null]), [])
  return { cursor: stack.at(-1), page: stack.length, next, previous, reset }
}
