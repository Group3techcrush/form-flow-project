import { useCallback, useEffect, useRef, useState } from 'react'
import { adminErrorMessage, exportUrl, getStats, listSubmissions, markRead } from './api.js'
import DailyChart from './DailyChart.jsx'
import { formatCount, formatDateTime, formatRelative, viewerTimeZone } from './format.js'
import { CheckIcon } from './icons.jsx'
import MessageDrawer from './MessageDrawer.jsx'

const DEFAULTS = Object.freeze({ q: '', status: 'all', from: '', to: '', sort: 'newest', page: 1, pageSize: 25 })
const PAGE_SIZES = [10, 25, 50, 100]
const AUTO_REFRESH_MS = 60_000
const SEARCH_DELAY_MS = 350
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Filters live in the address bar, so a refresh or a shared link keeps the same view. */
function readFilters(search) {
  const p = new URLSearchParams(search)
  const int = (v, fallback) => (/^\d+$/.test(v ?? '') ? Number(v) : fallback)
  const pageSize = int(p.get('pageSize'), DEFAULTS.pageSize)
  return {
    q: (p.get('q') ?? '').slice(0, 100),
    status: ['new', 'read'].includes(p.get('status')) ? p.get('status') : 'all',
    from: DAY.test(p.get('from') ?? '') ? p.get('from') : '',
    to: DAY.test(p.get('to') ?? '') ? p.get('to') : '',
    sort: p.get('sort') === 'oldest' ? 'oldest' : 'newest',
    page: Math.max(1, int(p.get('page'), 1)),
    pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : DEFAULTS.pageSize,
  }
}

function writeFilters(filters) {
  const p = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== DEFAULTS[key] && value !== '') p.set(key, String(value))
  }
  const query = p.toString()
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
}

const hasFilters = (f) => Boolean(f.q || f.status !== 'all' || f.from || f.to)

export default function Dashboard({ user, onSignOut, onSessionExpired }) {
  const [filters, setFilters] = useState(() => readFilters(window.location.search))
  const [searchText, setSearchText] = useState(filters.q)
  const [reloadKey, setReloadKey] = useState(0)
  const [listResult, setListResult] = useState({ key: null, data: null, error: '' })
  const [statsResult, setStatsResult] = useState({ key: null, data: null })
  const [lastUpdated, setLastUpdated] = useState(null)
  const [selected, setSelected] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  const returnFocusRef = useRef(null)
  const [timeZone] = useState(viewerTimeZone)

  const listKey = JSON.stringify([filters, reloadKey])
  const loading = listResult.key !== listKey

  const handleError = useCallback(
    (err) => {
      if (err?.code === 'UNAUTHORIZED') {
        onSessionExpired()
        return true
      }
      return false
    },
    [onSessionExpired],
  )

  useEffect(() => writeFilters(filters), [filters])

  // Messages for the current filters.
  useEffect(() => {
    const controller = new AbortController()
    listSubmissions(filters, { signal: controller.signal })
      .then((data) => {
        setListResult({ key: listKey, data, error: '' })
        setLastUpdated(new Date())
        setNow(Date.now())
      })
      .catch((err) => {
        if (controller.signal.aborted || handleError(err)) return
        setListResult((prev) => ({ key: listKey, data: prev.data, error: adminErrorMessage(err) }))
      })
    return () => controller.abort()
  }, [filters, listKey, handleError])

  // Headline numbers, refreshed together with the list.
  useEffect(() => {
    const controller = new AbortController()
    getStats(timeZone, { signal: controller.signal })
      .then((data) => setStatsResult({ key: reloadKey, data }))
      .catch((err) => {
        if (!controller.signal.aborted) handleError(err)
      })
    return () => controller.abort()
  }, [reloadKey, timeZone, handleError])

  // Search as you type, after a short pause.
  useEffect(() => {
    const value = searchText.trim()
    if (value === filters.q) return undefined
    const timer = setTimeout(() => setFilters((f) => ({ ...f, q: value, page: 1 })), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [searchText, filters.q])

  // Keep the view fresh: every minute while visible, and when the tab becomes visible again.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setReloadKey((k) => k + 1)
    }
    const timer = setInterval(refresh, AUTO_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  const update = (patch) => setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }))
  const clearFilters = () => {
    setSearchText('')
    setFilters({ ...DEFAULTS, pageSize: filters.pageSize })
  }

  async function openMessage(item, trigger) {
    returnFocusRef.current = trigger ?? null
    setSelected(item)
    if (item.readAt) return
    try {
      const { item: updated } = await markRead(item.id)
      setSelected((current) => (current?.id === updated.id ? updated : current))
      setListResult((prev) =>
        prev.data
          ? { ...prev, data: { ...prev.data, items: prev.data.items.map((i) => (i.id === updated.id ? updated : i)) } }
          : prev,
      )
      setStatsResult((prev) =>
        prev.data ? { ...prev, data: { ...prev.data, unread: Math.max(0, prev.data.unread - 1) } } : prev,
      )
    } catch (err) {
      handleError(err) // the message stays readable even if recording "opened" failed
    }
  }

  function closeMessage() {
    setSelected(null)
    returnFocusRef.current?.focus()
  }

  const data = listResult.data
  const stats = statsResult.data
  const first = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0
  const last = data ? Math.min(data.page * data.pageSize, data.total) : 0

  return (
    <div className="admin">
      <a className="admin-skip" href="#messages">
        Skip to messages
      </a>
      <header className="admin-header">
        <div className="admin-header__inner">
          <a className="admin-brand" href="/admin" aria-label="FormFlow Admin home">
            <img src="/form.png" alt="" width="32" height="32" />
            <span className="admin-brand__name">
              FormFlow <span className="admin-brand__tag">Admin</span>
            </span>
          </a>
          <div className="admin-header__user">
            <span className="admin-header__who">
              Signed in as <strong>{user.username}</strong>
            </span>
            <a className="admin-btn admin-btn--ghost" href="/">
              View website
            </a>
            <button type="button" className="admin-btn admin-btn--secondary" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="admin-main">
        <div className="admin-titlebar">
          <div>
            <h1 className="admin-title">Messages</h1>
            <p className="admin-subtitle">
              Everything sent through the contact form. Times are shown in your time zone ({timeZone}).
            </p>
          </div>
          <div className="admin-titlebar__actions">
            <span className="admin-updated" aria-live="polite">
              {loading && data ? 'Updating...' : lastUpdated ? `Updated ${formatDateTime(lastUpdated.toISOString())}` : ''}
            </span>
            <button type="button" className="admin-btn admin-btn--secondary" onClick={() => setReloadKey((k) => k + 1)}>
              Refresh
            </button>
            <a className="admin-btn admin-btn--secondary" href={exportUrl(filters)} download>
              Export CSV
            </a>
          </div>
        </div>

        <section className="admin-stats" aria-label="Summary">
          <StatTile label="Total messages" value={stats?.total} hint="All time" />
          <StatTile label="New" value={stats?.unread} hint="Not opened yet" accent={stats?.unread > 0} />
          <StatTile label="Today" value={stats?.today} hint="Since midnight" />
          <StatTile label="Last 7 days" value={stats?.last7Days} hint={stats ? `${formatCount(stats.last30Days)} in the last 30 days` : ''} />
        </section>

        {stats && <DailyChart daily={stats.daily} />}

        <section id="messages" className="admin-panel" aria-labelledby="messages-title" tabIndex={-1}>
          <h2 id="messages-title" className="admin-visually-hidden">
            Message list
          </h2>
          <form className="admin-toolbar" role="search" onSubmit={(e) => e.preventDefault()}>
            <div className="admin-field admin-field--grow">
              <label htmlFor="f-search">Search</label>
              <input
                id="f-search"
                type="search"
                placeholder="Name, email or message text"
                value={searchText}
                maxLength={100}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
            <div className="admin-field">
              <label htmlFor="f-status">Status</label>
              <select id="f-status" value={filters.status} onChange={(e) => update({ status: e.target.value })}>
                <option value="all">All messages</option>
                <option value="new">New only</option>
                <option value="read">Opened only</option>
              </select>
            </div>
            <div className="admin-field">
              <label htmlFor="f-from">From</label>
              <input id="f-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
            </div>
            <div className="admin-field">
              <label htmlFor="f-to">To</label>
              <input id="f-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
            </div>
            <div className="admin-field">
              <label htmlFor="f-sort">Order</label>
              <select id="f-sort" value={filters.sort} onChange={(e) => update({ sort: e.target.value })}>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </div>
            {hasFilters(filters) && (
              <button type="button" className="admin-btn admin-btn--ghost admin-toolbar__clear" onClick={clearFilters}>
                Clear filters
              </button>
            )}
          </form>

          {listResult.error && (
            <div className="admin-alert admin-alert--error" role="alert">
              {listResult.error}{' '}
              <button type="button" className="admin-link" onClick={() => setReloadKey((k) => k + 1)}>
                Try again
              </button>
            </div>
          )}

          <p className="admin-count" aria-live="polite">
            {!data
              ? 'Loading messages...'
              : data.total === 0
                ? ''
                : `Showing ${formatCount(first)} to ${formatCount(last)} of ${formatCount(data.total)} ${data.total === 1 ? 'message' : 'messages'}`}
          </p>

          {data && data.total === 0 && (
            <div className="admin-empty">
              {hasFilters(filters) ? (
                <>
                  <p className="admin-empty__title">No messages match these filters.</p>
                  <button type="button" className="admin-btn admin-btn--secondary" onClick={clearFilters}>
                    Clear filters
                  </button>
                </>
              ) : (
                <>
                  <p className="admin-empty__title">No messages yet.</p>
                  <p>Messages sent from the contact form will appear here.</p>
                </>
              )}
            </div>
          )}

          {data && data.total > 0 && (
            <div className={`admin-table-wrap${loading ? ' is-loading' : ''}`}>
              <table className="admin-table">
                <caption className="admin-visually-hidden">
                  Messages, {filters.sort === 'oldest' ? 'oldest' : 'newest'} first. Select a sender to read the full
                  message.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">From</th>
                    <th scope="col">Message</th>
                    <th scope="col">Received</th>
                    <th scope="col">Delivery</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr
                      key={item.id}
                      className={item.readAt ? '' : 'is-new'}
                      onClick={(e) => openMessage(item, e.currentTarget.querySelector('button'))}
                    >
                      <td data-label="From">
                        <button type="button" className="admin-sender">
                          <span className="admin-sender__name">{item.name}</span>{' '}
                          <span className="admin-sender__email">{item.email}</span>
                        </button>
                      </td>
                      <td data-label="Message" className="admin-table__message">
                        <span className="admin-clamp">{item.message}</span>
                      </td>
                      <td data-label="Received" className="admin-table__time">
                        <time dateTime={item.createdAt} title={item.createdAt}>
                          {formatDateTime(item.createdAt)}
                        </time>
                        <span className="admin-muted">{formatRelative(item.createdAt, now)}</span>
                      </td>
                      <td data-label="Delivery">
                        <span className="admin-badge admin-badge--success">
                          <CheckIcon /> Delivered
                        </span>
                      </td>
                      <td data-label="Status">
                        {item.readAt ? (
                          <span className="admin-badge admin-badge--neutral">Opened</span>
                        ) : (
                          <span className="admin-badge admin-badge--new">
                            <span className="admin-dot" aria-hidden="true" />
                            New
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {data && data.total > 0 && (
            <nav className="admin-pagination" aria-label="Pages">
              <div className="admin-field admin-field--inline">
                <label htmlFor="f-size">Per page</label>
                <select id="f-size" value={filters.pageSize} onChange={(e) => update({ pageSize: Number(e.target.value) })}>
                  {PAGE_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="admin-pagination__pages">
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  disabled={data.page <= 1}
                  onClick={() => update({ page: data.page - 1 })}
                >
                  Previous
                </button>
                <span className="admin-pagination__label">
                  Page {data.page} of {data.totalPages}
                </span>
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  disabled={data.page >= data.totalPages}
                  onClick={() => update({ page: data.page + 1 })}
                >
                  Next
                </button>
              </div>
            </nav>
          )}
        </section>
      </main>

      {selected && <MessageDrawer item={selected} now={now} timeZone={timeZone} onClose={closeMessage} />}
    </div>
  )
}

function StatTile({ label, value, hint, accent = false }) {
  return (
    <div className={`admin-stat${accent ? ' admin-stat--accent' : ''}`}>
      <p className="admin-stat__label">{label}</p>
      <p className="admin-stat__value">{value === undefined ? '...' : formatCount(value)}</p>
      {hint && <p className="admin-stat__hint">{hint}</p>}
    </div>
  )
}
