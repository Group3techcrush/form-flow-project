import { useEffect, useState } from 'react'
import {
  Button,
  ButtonLink,
  Card,
  DataState,
  EmptyState,
  KeysetPagination,
  Select,
  Table,
  TextField,
  useKeysetPages,
} from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { Link } from '../../router/Link.jsx'
import { navigate, useLocation } from '../../router/router.js'
import { formatDateTime, preview } from '../../utils/format.js'
import { listMySubmissions } from '../api.js'
import { ReadBadge } from '../parts.jsx'

const PAGE_SIZE = 20
const SEARCH_DELAY_MS = 350
const DAY = /^\d{4}-\d{2}-\d{2}$/
const STATUSES = [
  { value: 'all', label: 'All messages' },
  { value: 'unread', label: 'Waiting to be read' },
  { value: 'read', label: 'Read by our team' },
]

/** Filters come from and go to the address bar, so back from a message keeps them. */
function readFilters(query) {
  const day = (v) => (DAY.test(v ?? '') ? v : '')
  return {
    q: (query.get('q') ?? '').slice(0, 100),
    status: ['unread', 'read'].includes(query.get('status')) ? query.get('status') : 'all',
    from: day(query.get('from')),
    to: day(query.get('to')),
  }
}

function writeFilters(filters) {
  const p = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value && value !== 'all') p.set(key, value)
  const s = p.toString()
  navigate(`/dashboard/submissions${s ? `?${s}` : ''}`, { replace: true })
}

export default function Submissions({ user }) {
  const { query } = useLocation()
  const [filters, setFilters] = useState(() => readFilters(query))
  const [searchText, setSearchText] = useState(filters.q)
  const pages = useKeysetPages()
  const { reset } = pages

  const list = useApi(
    ({ signal }) => listMySubmissions({ ...filters, limit: PAGE_SIZE, cursor: pages.cursor }, { signal }),
    [filters, pages.cursor],
    { isEmpty: (d) => d.items.length === 0, keepPrevious: true },
  )

  // Search as you type, after a short pause.
  useEffect(() => {
    const value = searchText.trim()
    if (value === filters.q) return undefined
    const timer = setTimeout(() => update({ q: value }), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  })

  function update(patch) {
    const next = { ...filters, ...patch }
    setFilters(next)
    writeFilters(next)
    reset()
  }

  const filtered = Boolean(filters.q || filters.status !== 'all' || filters.from || filters.to)
  const clear = () => {
    setSearchText('')
    update({ q: '', status: 'all', from: '', to: '' })
  }

  return (
    <Card>
      <form className="filters" role="search" aria-label="Filter your messages" onSubmit={(e) => e.preventDefault()}>
        <TextField
          id="f-q"
          label="Search"
          type="search"
          required={false}
          markOptional={false}
          placeholder="Words in your message"
          value={searchText}
          maxLength={100}
          onChange={(e) => setSearchText(e.target.value)}
          className="filters__grow"
        />
        <Select id="f-status" label="Status" value={filters.status} onChange={(e) => update({ status: e.target.value })} options={STATUSES} />
        <TextField id="f-from" label="From" type="date" required={false} markOptional={false} value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} />
        <TextField id="f-to" label="To" type="date" required={false} markOptional={false} value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} />
        {filtered && (
          <Button variant="ghost" className="filters__clear" onClick={clear}>
            Clear filters
          </Button>
        )}
      </form>

      <div className={list.refreshing ? 'is-refreshing' : undefined} aria-busy={list.refreshing || undefined}>
        <DataState
          status={list.status}
          error={list.error}
          onRetry={list.reload}
          loadingLabel="Loading your messages"
          empty={
            filtered ? (
              <EmptyState title="No messages match these filters" action={<Button variant="secondary" onClick={clear}>Clear filters</Button>} />
            ) : (
              <EmptyState title="You have not sent any messages yet" action={<ButtonLink to="/dashboard/new">Send a message</ButtonLink>}>
                Messages you send while signed in appear here.
              </EmptyState>
            )
          }
        >
          {list.data && (
            <>
              <Table
                caption={`Your messages, newest first${filtered ? ', filtered' : ''}`}
                captionHidden
                rows={list.data.items}
                columns={[
                  {
                    key: 'message',
                    header: 'Message',
                    render: (row) => (
                      <Link to={`/dashboard/submissions/${row.id}`} className="table__primary-link">
                        {preview(row.message, 70)}
                      </Link>
                    ),
                  },
                  {
                    key: 'createdAt',
                    header: 'Sent',
                    render: (row) => <time dateTime={row.createdAt}>{formatDateTime(row.createdAt, user.timeZone)}</time>,
                  },
                  { key: 'status', header: 'Status', render: (row) => <ReadBadge status={row.status} /> },
                  {
                    key: 'readAt',
                    header: 'Read on',
                    render: (row) => (row.readAt ? formatDateTime(row.readAt, user.timeZone) : 'Not yet'),
                  },
                ]}
              />
              <KeysetPagination
                page={pages.page}
                hasNext={Boolean(list.data.nextCursor)}
                onNext={() => pages.next(list.data.nextCursor)}
                onPrevious={pages.previous}
                label="Message pages"
              />
            </>
          )}
        </DataState>
      </div>
    </Card>
  )
}
