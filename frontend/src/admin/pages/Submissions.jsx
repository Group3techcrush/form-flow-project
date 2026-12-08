import { useEffect, useState } from 'react'
import { Badge, Button, Card, DataState, EmptyState, Select, Table, TextField, useToast } from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { useApiContext } from '../../hooks/apiContext.js'
import { Link } from '../../router/Link.jsx'
import { navigate, useLocation } from '../../router/router.js'
import { formatCount, formatDateTime, formatRelative, preview, viewerTimeZone } from '../../utils/format.js'
import { PAGE_SIZES, SUBMISSION_DEFAULTS as DEFAULTS, adminErrorMessage, exportUrl, listSubmissions, markManyRead, markRead } from '../api.js'
import { MessageDialog, OpenedBadge, PagePager } from '../parts.jsx'

const AUTO_REFRESH_MS = 60_000
const SEARCH_DELAY_MS = 350
const DAY = /^\d{4}-\d{2}-\d{2}$/
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Filters live in the address bar, so a refresh or a shared link keeps the same view. */
function readFilters(query) {
  const int = (v, fallback) => (/^\d+$/.test(v ?? '') ? Number(v) : fallback)
  const pageSize = int(query.get('pageSize'), DEFAULTS.pageSize)
  const pick = (key, allowed) => (allowed.includes(query.get(key)) ? query.get(key) : DEFAULTS[key])
  return {
    q: (query.get('q') ?? '').slice(0, 100),
    status: pick('status', ['new', 'read']),
    sender: pick('sender', ['anonymous', 'registered']),
    userId: ID.test(query.get('userId') ?? '') ? query.get('userId').toLowerCase() : '',
    from: DAY.test(query.get('from') ?? '') ? query.get('from') : '',
    to: DAY.test(query.get('to') ?? '') ? query.get('to') : '',
    sort: query.get('sort') === 'oldest' ? 'oldest' : 'newest',
    page: Math.max(1, int(query.get('page'), 1)),
    pageSize: PAGE_SIZES.includes(pageSize) ? pageSize : DEFAULTS.pageSize,
  }
}

function writeFilters(filters) {
  const p = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== DEFAULTS[key] && value !== '') p.set(key, String(value))
  }
  const s = p.toString()
  navigate(`/admin/submissions${s ? `?${s}` : ''}`, { replace: true })
}

const hasFilters = (f) => Boolean(f.q || f.status !== 'all' || f.sender !== 'all' || f.userId || f.from || f.to)

export default function Submissions() {
  const { query } = useLocation()
  const { onUnauthorized } = useApiContext()
  const toast = useToast()
  const [timeZone] = useState(viewerTimeZone)
  const [filters, setFilters] = useState(() => readFilters(query))
  const [searchText, setSearchText] = useState(filters.q)
  const [selected, setSelected] = useState(() => new Set())
  const [open, setOpen] = useState(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(null)

  const list = useApi(
    async ({ signal }) => {
      const data = await listSubmissions(filters, { signal })
      setUpdatedAt(new Date())
      return data
    },
    filters,
    { isEmpty: (d) => d.total === 0, keepPrevious: true },
  )
  const { reload } = list

  // Search as you type, after a short pause.
  useEffect(() => {
    const value = searchText.trim()
    if (value === filters.q) return undefined
    const timer = setTimeout(() => update({ q: value }), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  })

  // Keep the view fresh: every minute while visible, and when the tab becomes visible again.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') reload()
    }
    const timer = setInterval(refresh, AUTO_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reload])

  function update(patch) {
    const next = { ...filters, ...patch, page: patch.page ?? 1 }
    setFilters(next)
    writeFilters(next)
    setSelected(new Set())
  }

  function clearFilters() {
    setSearchText('')
    update({ ...DEFAULTS, pageSize: filters.pageSize })
  }

  const replaceItems = (changed) =>
    list.setData((d) => (d ? { ...d, items: d.items.map((i) => changed.get(i.id) ?? i) } : d))

  async function openMessage(item) {
    setOpen(item)
    if (item.readAt) return
    try {
      const { item: updated } = await markRead(item.id)
      setOpen((current) => (current?.id === updated.id ? updated : current))
      replaceItems(new Map([[updated.id, updated]]))
    } catch (err) {
      if (err?.code === 'UNAUTHORIZED') onUnauthorized() // the message stays readable if recording failed
    }
  }

  async function markSelected() {
    setBulkBusy(true)
    try {
      const { updated } = await markManyRead([...selected])
      toast.show({ message: `${formatCount(updated)} ${updated === 1 ? 'message' : 'messages'} marked as opened` })
      setSelected(new Set())
      reload()
    } catch (err) {
      if (err?.code === 'UNAUTHORIZED') return onUnauthorized()
      toast.show({ message: adminErrorMessage(err), tone: 'danger' })
    } finally {
      setBulkBusy(false)
    }
  }

  const data = list.data
  const items = data?.items ?? []
  const unopenedOnPage = items.filter((i) => !i.readAt)
  const allSelected = unopenedOnPage.length > 0 && unopenedOnPage.every((i) => selected.has(i.id))
  const toggle = (id) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(unopenedOnPage.map((i) => i.id)))
  const first = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0
  const last = data ? Math.min(data.page * data.pageSize, data.total) : 0

  return (
    <>
      <div className="toolbar">
        <p className="toolbar__status" aria-live="polite">
          Times are shown in {timeZone}.{' '}
          {list.refreshing ? 'Updating...' : updatedAt ? `Updated ${formatDateTime(updatedAt.toISOString(), timeZone)}.` : ''}
        </p>
        <div className="toolbar__group">
          <Button variant="secondary" size="sm" onClick={reload}>
            Refresh
          </Button>
          <a className="btn btn--secondary btn--sm" href={exportUrl(filters)} download>
            Export CSV
          </a>
        </div>
      </div>

      <Card>
        <form className="filters filters--admin" role="search" aria-label="Filter messages" onSubmit={(e) => e.preventDefault()}>
          <TextField
            id="f-search"
            label="Search"
            type="search"
            required={false}
            markOptional={false}
            placeholder="Name, email or message text"
            value={searchText}
            maxLength={100}
            onChange={(e) => setSearchText(e.target.value)}
            className="filters__grow"
          />
          <Select
            id="f-status"
            label="Status"
            value={filters.status}
            onChange={(e) => update({ status: e.target.value })}
            options={[
              { value: 'all', label: 'All messages' },
              { value: 'new', label: 'New only' },
              { value: 'read', label: 'Opened only' },
            ]}
          />
          <Select
            id="f-sender"
            label="Sender"
            value={filters.sender}
            onChange={(e) => update({ sender: e.target.value })}
            options={[
              { value: 'all', label: 'Everyone' },
              { value: 'registered', label: 'Registered users' },
              { value: 'anonymous', label: 'Anonymous visitors' },
            ]}
          />
          <TextField id="f-from" label="From" type="date" required={false} markOptional={false} value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
          <TextField id="f-to" label="To" type="date" required={false} markOptional={false} value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
          <Select
            id="f-sort"
            label="Order"
            value={filters.sort}
            onChange={(e) => update({ sort: e.target.value })}
            options={[
              { value: 'newest', label: 'Newest first' },
              { value: 'oldest', label: 'Oldest first' },
            ]}
          />
        </form>

        {filters.userId && (
          <p className="chip">
            Showing messages from one account. <Link to={`/admin/users/${filters.userId}`}>View account</Link>
            <Button variant="ghost" size="sm" onClick={() => update({ userId: '' })}>
              Show everyone
            </Button>
          </p>
        )}
        {hasFilters(filters) && (
          <p>
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          </p>
        )}

        {selected.size > 0 && (
          <div className="bulk-bar" role="region" aria-label="Selected messages">
            <span>
              {formatCount(selected.size)} selected
            </span>
            <Button size="sm" loading={bulkBusy} onClick={markSelected}>
              Mark as opened
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
          </div>
        )}

        <p className="toolbar__status" aria-live="polite">
          {data && data.total > 0
            ? `Showing ${formatCount(first)} to ${formatCount(last)} of ${formatCount(data.total)} ${data.total === 1 ? 'message' : 'messages'}`
            : ''}
        </p>

        <div className={list.refreshing ? 'is-refreshing' : undefined}>
          <DataState
            status={list.status}
            error={list.error}
            onRetry={reload}
            loadingLabel="Loading messages"
            empty={
              hasFilters(filters) ? (
                <EmptyState title="No messages match these filters" action={<Button variant="secondary" onClick={clearFilters}>Clear filters</Button>} />
              ) : (
                <EmptyState title="No messages yet">Messages sent from the contact form will appear here.</EmptyState>
              )
            }
          >
            {data && (
              <>
                <Table
                  caption={`Messages, ${filters.sort === 'oldest' ? 'oldest' : 'newest'} first. Select a sender to read the full message.`}
                  captionHidden
                  rows={items}
                  rowClassName={(row) => (row.readAt ? undefined : 'table__row--new')}
                  columns={[
                    {
                      key: 'select',
                      label: 'Select all new',
                      className: 'table__cell--select',
                      header: (
                        <input
                          type="checkbox"
                          className="checkbox"
                          aria-label="Select every new message on this page"
                          checked={allSelected}
                          disabled={unopenedOnPage.length === 0}
                          onChange={toggleAll}
                        />
                      ),
                      render: (row) =>
                        row.readAt ? null : (
                          <input
                            type="checkbox"
                            className="checkbox"
                            aria-label={`Select the message from ${row.name}`}
                            checked={selected.has(row.id)}
                            onChange={() => toggle(row.id)}
                          />
                        ),
                    },
                    {
                      key: 'from',
                      header: 'From',
                      render: (row) => (
                        <button type="button" className="sender" onClick={() => openMessage(row)}>
                          <span className="sender__name">{row.name}</span>
                          <span className="sender__email">{row.email}</span>
                        </button>
                      ),
                    },
                    { key: 'message', header: 'Message', render: (row) => preview(row.message, 90) },
                    {
                      key: 'received',
                      header: 'Received',
                      render: (row) => (
                        <>
                          <time dateTime={row.createdAt} title={row.createdAt}>
                            {formatDateTime(row.createdAt, timeZone)}
                          </time>
                          <span className="muted">{formatRelative(row.createdAt)}</span>
                        </>
                      ),
                    },
                    { key: 'sender', header: 'Sender', render: (row) => (row.userId ? <Badge tone="accent">Registered</Badge> : <Badge>Anonymous</Badge>) },
                    { key: 'delivery', header: 'Delivery', render: () => <Badge tone="success">Delivered</Badge> },
                    { key: 'status', header: 'Status', render: (row) => <OpenedBadge item={row} /> },
                  ]}
                />
                <PagePager
                  page={data.page}
                  totalPages={data.totalPages}
                  pageSize={filters.pageSize}
                  onPage={(page) => update({ page })}
                  onPageSize={(pageSize) => update({ pageSize })}
                />
              </>
            )}
          </DataState>
        </div>
      </Card>

      {open && <MessageDialog item={open} timeZone={timeZone} onClose={() => setOpen(null)} />}
    </>
  )
}
