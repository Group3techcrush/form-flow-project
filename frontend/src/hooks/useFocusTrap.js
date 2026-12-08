import { useEffect } from 'react'

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export const focusableIn = (root) => [...(root?.querySelectorAll(FOCUSABLE) ?? [])].filter((el) => !el.closest('[inert]'))

/**
 * While `active`: keep Tab and Shift+Tab inside `ref`, call `onEscape` on
 * Escape, move focus inside (to `initialFocus` or the first focusable
 * element), and when it ends, return focus to whatever had it before.
 */
export function useFocusTrap(ref, active, { onEscape, initialFocus } = {}) {
  useEffect(() => {
    if (!active) return undefined
    const root = ref.current
    const previous = document.activeElement
    const first = initialFocus?.current ?? focusableIn(root)[0] ?? root
    first?.focus()

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onEscape?.()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusableIn(root)
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const [head, tail] = [items[0], items.at(-1)]
      if (event.shiftKey && (document.activeElement === head || !root.contains(document.activeElement))) {
        event.preventDefault()
        tail.focus()
      } else if (!event.shiftKey && (document.activeElement === tail || !root.contains(document.activeElement))) {
        event.preventDefault()
        head.focus()
      }
    }
    root?.addEventListener('keydown', onKeyDown)
    return () => {
      root?.removeEventListener('keydown', onKeyDown)
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus()
    }
    // onEscape changes identity on every render; the trap must not restart for that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ref, initialFocus])
}
