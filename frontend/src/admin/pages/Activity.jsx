import { useState } from 'react'
import { Button, Card, DataState, EmptyState, Icon, KeysetPagination, Select, useKeysetPages } from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { Link } from '../../router/Link.jsx'
import { navigate, useLocation } from '../../router/router.js'
import { formatDateTime, formatRelative, viewerTimeZone } from '../../utils/format.js'
import { listActivity } from '../api.js'

const PAGE_SIZE = 25
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** What each entry says, and its icon. Read from the staff point of view. */
const ACTIVITY_EVENTS = Object.freeze({
  account_created: { label: 'Account created', icon: 'userPlus' },
  signed_in: { label: 'Signed in', icon: 'user' },
  password_changed: { label: 'Password changed', icon: 'key' },
  session_revoked: { label: 'Signed out of one device', icon: 'close' },
  signed_out_everywhere: { label: 'Signed out on every device', icon: 'power' },
  submission_sent: { label: 'Sent a message', icon: 'inbox' },
  submission_read: { label: 'Message opened', icon: 'check' },
})

const TYPE_OPTIONS = [{ value: '', label: 'All activity' }, ...Object.entries(ACTIVITY_EVENTS).map(([value, { label }]) => ({ value, label }))]

function readFilters(query) {
  const type = query.get('type') ?? ''
  const userId = query.get('userId') ?? ''
  return {
    type: Object.hasOwn(ACTIVITY_EVENTS, type) ? type : '',
    userId: ID.test(userId) ? userId.toLowerCase() : '',
  }
}

function Who({ item }) {
  if (item.user) {
    return (
      <span className="activity__who">
        <Link to={`/admin/users/${item.user.id}`}>{item.user.displayName}</Link>
        <span className="activity__email">{item.user.email}</span>
      </span>
    )
  }
  // Messages sent before sign in was required (D-66) have no account.
  return <span className="activity__who">{item.senderName ? `${item.senderName} (no account)` : 'Deleted account'}</span>
}

function What({ item }) {
  const { label } = ACTIVITY_EVENTS[item.type] ?? { label: 'Something happened' }
  if (item.type === 'submission_read') return `${label} by ${item.readBy}`
  return label
}

/**
 * Every account's activity, newest first (DECISIONS D-72): sign ins, account
 * changes, messages sent and messages opened by staff. Filters live in the
 * address bar, so a link from a user's page shows only that account.
 */
export default function Activity() {
  const [timeZone] = useState(viewerTimeZone)
  const { query } = useLocation()
  const filters = readFilters(query)
  const pages = useKeysetPages()

  const feed = useApi(
    ({ signal }) => listActivity({ ...filters, cursor: pages.cursor, limit: PAGE_SIZE }, { signal }),
    [filters.type, filters.userId, pages.cursor],
    { isEmpty: (d) => d.items.length === 0, keepPrevious: true },
  )

  function update(changes) {
    const next = { ...filters, ...changes }
    const params = new URLSearchParams()
    if (next.userId) params.set('userId', next.userId)
    if (next.type) params.set('type', next.type)
    const search = params.toString()
    pages.reset()
    navigate(`/admin/activity${search ? `?${search}` : ''}`, { replace: true })
  }

  const filtered = Boolean(filters.type || filters.userId)

  return (
    <Card title="All activity">
      <form className="filters" aria-label="Filter activity" onSubmit={(e) => e.preventDefault()}>
        <Select id="activity-type" label="Show" value={filters.type} onChange={(e) => update({ type: e.target.value })} options={TYPE_OPTIONS} />
      </form>
      {filters.userId && (
        <p className="chip">
          Showing activity of one account. <Link to={`/admin/users/${filters.userId}`}>View account</Link>
          <Button variant="ghost" size="sm" onClick={() => update({ userId: '' })}>
            Show everyone
          </Button>
        </p>
      )}
      <div className={feed.refreshing ? 'is-refreshing' : undefined}>
        <DataState
          status={feed.status}
          error={feed.error}
          onRetry={feed.reload}
          loadingLabel="Loading activity"
          empty={
            <EmptyState title={filtered ? 'No activity matches' : 'No activity yet'}>
              {filtered ? 'Try another filter.' : 'Sign ins, account changes and messages appear here as they happen.'}
            </EmptyState>
          }
        >
          {feed.data && (
            <>
              <ol className="activity" aria-label="Activity, newest first">
                {feed.data.items.map((item) => {
                  const { icon } = ACTIVITY_EVENTS[item.type] ?? { icon: 'activity' }
                  return (
                    <li key={item.key} className="activity__item">
                      <span className="activity__icon" aria-hidden="true">
                        <Icon name={icon} size={16} />
                      </span>
                      <span className="activity__text">
                        <strong className="activity__what">
                          <What item={item} />
                        </strong>
                        <Who item={item} />
                        {item.submissionId && item.user && (
                          <Link to={`/admin/submissions?userId=${item.user.id}`} className="activity__link">
                            View their messages
                          </Link>
                        )}
                      </span>
                      <time className="activity__time" dateTime={item.at} title={formatDateTime(item.at, timeZone)}>
                        {formatRelative(item.at)}
                      </time>
                    </li>
                  )
                })}
              </ol>
              <KeysetPagination
                page={pages.page}
                hasNext={Boolean(feed.data.nextCursor)}
                onNext={() => pages.next(feed.data.nextCursor)}
                onPrevious={pages.previous}
                label="Activity pages"
              />
            </>
          )}
        </DataState>
      </div>
      <p className="page-note">
        Sign ins and account changes are kept for one year. Only what happened and when is stored, never where people were or which device they used.
      </p>
    </Card>
  )
}
