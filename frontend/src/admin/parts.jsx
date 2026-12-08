import { useState } from 'react'
import { Badge, Button, Dialog, Select } from '../components/ui/index.js'
import { Link } from '../router/Link.jsx'
import { formatDateTime, formatFullDateTime, formatRelative } from '../utils/format.js'
import { PAGE_SIZES } from './api.js'

/** Opened by staff or not, in words. */
export function OpenedBadge({ item }) {
  return item.readAt ? <Badge tone="neutral">Opened</Badge> : <Badge tone="accent">New</Badge>
}

/** Account status in words. */
export function ActiveBadge({ active }) {
  return active ? <Badge tone="success">Active</Badge> : <Badge tone="danger">Deactivated</Badge>
}

/** Previous and next with "Page x of y" and a page size, for the numbered admin message list. */
export function PagePager({ page, totalPages, pageSize, onPage, onPageSize, idPrefix = 'list' }) {
  return (
    <nav className="pager" aria-label="Pages">
      {onPageSize && (
        <Select
          id={`${idPrefix}-size`}
          label="Per page"
          value={pageSize}
          onChange={(e) => onPageSize(Number(e.target.value))}
          options={PAGE_SIZES.map((n) => ({ value: n, label: String(n) }))}
        />
      )}
      <div className="pager__pages">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span className="pager__label" aria-live="polite">
          Page {page} of {totalPages}
        </span>
        <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  )
}

/**
 * The full message in a side panel: sender, exact time, delivery, opened by
 * whom and when, reference, account link and the text. Focus is trapped and
 * returns to the row that opened it.
 */
export function MessageDialog({ item, timeZone, onClose }) {
  const [copied, setCopied] = useState('')
  if (!item) return null

  async function copyReference() {
    try {
      await navigator.clipboard.writeText(item.id)
      setCopied('Reference copied')
    } catch {
      setCopied('Copy is not available here. Select the reference and copy it manually.')
    }
  }

  // Percent-encode the address: an address containing "?" must not be able to add mail headers.
  const replyHref = `mailto:${encodeURIComponent(item.email)}?subject=${encodeURIComponent('Re: Your message to FormFlow')}`

  return (
    <Dialog
      open
      variant="side"
      onClose={onClose}
      eyebrow="Message from"
      title={item.name}
      footer={
        <>
          <a className="btn btn--primary" href={replyHref}>
            Reply by email
          </a>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <dl className="details">
        <div>
          <dt>Email</dt>
          <dd>
            <a href={replyHref}>{item.email}</a>
          </dd>
        </div>
        <div>
          <dt>Sender</dt>
          <dd>
            {item.userId ? (
              <>
                <Badge tone="accent">Registered</Badge>
                <Link to={`/admin/users/${item.userId}`}>View account</Link>
                <Link to={`/admin/submissions?userId=${item.userId}`}>All messages from this account</Link>
              </>
            ) : (
              <Badge>Anonymous</Badge>
            )}
          </dd>
        </div>
        <div>
          <dt>Received</dt>
          <dd>
            <time dateTime={item.createdAt}>{formatFullDateTime(item.createdAt, timeZone)}</time>
            <span className="details__note">
              {formatRelative(item.createdAt)}. UTC: {item.createdAt.replace('T', ' ').replace(/\.\d+Z$/, 'Z')}
            </span>
          </dd>
        </div>
        <div>
          <dt>Delivery</dt>
          <dd>
            <Badge tone="success">Delivered</Badge>
            <span className="details__note">Received by the server and stored securely in the database.</span>
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <OpenedBadge item={item} />
            {item.readAt && (
              <span className="details__note">
                First opened by {item.readBy} on {formatDateTime(item.readAt, timeZone)}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Reference</dt>
          <dd>
            <code className="details__code">{item.id}</code>
            <Button variant="ghost" size="sm" onClick={copyReference}>
              Copy
            </Button>
            <span className="details__note" role="status">
              {copied}
            </span>
          </dd>
        </div>
      </dl>
      <h3 className="dialog__section">Message</h3>
      <p className="message-text">{item.message}</p>
      <p className="details__note">Times are shown in {timeZone}.</p>
    </Dialog>
  )
}
