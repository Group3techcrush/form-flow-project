import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ToastContext } from './toastContext.js'
import { Icon } from './icons.jsx'

const VISIBLE_MS = 6000

/**
 * Short confirmations ("Password changed"). Polite messages go to a status
 * region and errors to an alert region, so screen readers announce both
 * without stealing focus. Each closes by itself after a few seconds or by hand.
 */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const nextId = useRef(1)
  const timers = useRef(new Map())

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    setToasts((list) => list.filter((t) => t.id !== id))
  }, [])

  const show = useCallback(
    ({ message, tone = 'success' }) => {
      const id = nextId.current++
      setToasts((list) => [...list.slice(-2), { id, message, tone }])
      timers.current.set(
        id,
        setTimeout(() => dismiss(id), VISIBLE_MS),
      )
      return id
    },
    [dismiss],
  )

  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach(clearTimeout)
  }, [])

  const value = useMemo(() => ({ show, dismiss }), [show, dismiss])
  const region = (alert) => (
    <div className="toast-region" role={alert ? 'alert' : 'status'} aria-live={alert ? 'assertive' : 'polite'}>
      {toasts
        .filter((t) => (t.tone === 'danger') === alert)
        .map((t) => (
          <div key={t.id} className={`toast toast--${t.tone}`}>
            <Icon name={t.tone === 'danger' ? 'alert' : 'check'} size={18} />
            <p className="toast__message">{t.message}</p>
            <button type="button" className="toast__close" onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
    </div>
  )

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack">
        {region(false)}
        {region(true)}
      </div>
    </ToastContext.Provider>
  )
}
