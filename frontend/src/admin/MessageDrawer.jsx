import { useEffect, useRef, useState } from 'react'
import { CheckIcon } from './icons.jsx'
import { formatDateTime, formatFullDateTime, formatRelative } from './format.js'

/**
 * Full message in a side panel (a modal dialog): sender, exact received time,
 * delivery and opened status, reference id and the complete text.
 * Escape or the backdrop closes it; focus returns to the row that opened it.
 */
export default function MessageDrawer({ item, now, timeZone, onClose }) {
  const panelRef = useRef(null)
  const closeRef = useRef(null)
  const [copied, setCopied] = useState('')

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      // Keep keyboard focus inside the dialog.
      const focusable = panelRef.current.querySelectorAll('a[href], button:not([disabled]), [tabindex="0"]')
      if (focusable.length === 0) return
      const firstEl = focusable[0]
      const lastEl = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === firstEl) {
        e.preventDefault()
        lastEl.focus()
      } else if (!e.shiftKey && document.activeElement === lastEl) {
        e.preventDefault()
        firstEl.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.classList.add('admin-no-scroll')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('admin-no-scroll')
    }
  }, [onClose])

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(item.id)
      setCopied('Reference copied')
    } catch {
      setCopied('Copy is not available here. Select the reference and copy it manually.')
    }
  }

  const subject = encodeURIComponent('Re: Your message to FormFlow')
  // Percent-encode the address: an address containing "?" must not be able to add mail headers (bcc and so on).
  const replyHref = `mailto:${encodeURIComponent(item.email)}?subject=${subject}`

  return (
    <div className="admin-drawer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside
        ref={panelRef}
        className="admin-drawer__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        aria-describedby="drawer-meta"
      >
        <div className="admin-drawer__head">
          <div>
            <p className="admin-drawer__eyebrow">Message from</p>
            <h2 id="drawer-title" className="admin-drawer__title">
              {item.name}
            </h2>
            <a className="admin-drawer__email" href={replyHref}>
              {item.email}
            </a>
          </div>
          <button ref={closeRef} type="button" className="admin-btn admin-btn--ghost admin-drawer__close" onClick={onClose}>
            Close
          </button>
        </div>

        <dl id="drawer-meta" className="admin-meta">
          <div>
            <dt>Received</dt>
            <dd>
              <time dateTime={item.createdAt}>{formatFullDateTime(item.createdAt)}</time>
              <span className="admin-muted">
                {formatRelative(item.createdAt, now)}. UTC: {item.createdAt.replace('T', ' ').replace(/\.\d+Z$/, 'Z')}
              </span>
            </dd>
          </div>
          <div>
            <dt>Delivery</dt>
            <dd>
              <span className="admin-badge admin-badge--success">
                <CheckIcon /> Delivered
              </span>
              <span className="admin-muted">Received by the server and stored securely in the database.</span>
            </dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              {item.readAt ? (
                <>
                  <span className="admin-badge admin-badge--neutral">Opened</span>
                  <span className="admin-muted">
                    First opened by {item.readBy} on {formatDateTime(item.readAt)}
                  </span>
                </>
              ) : (
                <span className="admin-badge admin-badge--new">
                  <span className="admin-dot" aria-hidden="true" />
                  New
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>Reference</dt>
            <dd className="admin-reference">
              <code tabIndex={0}>{item.id}</code>
              <button type="button" className="admin-link" onClick={copyReference}>
                Copy
              </button>
              <span className="admin-muted" role="status">
                {copied}
              </span>
            </dd>
          </div>
        </dl>

        <section className="admin-drawer__body" aria-label="Message text">
          <h3 className="admin-drawer__section">Message</h3>
          <p className="admin-drawer__message">{item.message}</p>
        </section>

        <div className="admin-drawer__actions">
          <a className="admin-btn admin-btn--primary" href={replyHref}>
            Reply by email
          </a>
          <button type="button" className="admin-btn admin-btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="admin-drawer__tz">Times are shown in {timeZone}.</p>
      </aside>
    </div>
  )
}
