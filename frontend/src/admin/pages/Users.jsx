import { useEffect, useState } from 'react'
import { Button, Card, DataState, EmptyState, Icon, KeysetPagination, Select, Table, TextField, useKeysetPages, useToast } from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { Link } from '../../router/Link.jsx'
import { navigate } from '../../router/router.js'
import { formatDateTime, formatRelative, viewerTimeZone } from '../../utils/format.js'
import { listUsers } from '../api.js'
import { ActiveBadge } from '../parts.jsx'
import { UserFormDialog } from '../UserDialogs.jsx'

const SEARCH_DELAY_MS = 350
const PAGE_SIZE = 25

/** End user accounts: newest first, search by name or email, filter by status, keyset paged, and "New user". */
export default function Users() {
  const [timeZone] = useState(viewerTimeZone)
  const [filters, setFilters] = useState({ q: '', status: 'all' })
  const [searchText, setSearchText] = useState('')
  const [creating, setCreating] = useState(false)
  const toast = useToast()
  const pages = useKeysetPages()
  const { reset } = pages

  const list = useApi(({ signal }) => listUsers({ ...filters, cursor: pages.cursor, limit: PAGE_SIZE }, { signal }), [filters, pages.cursor], {
    isEmpty: (d) => d.items.length === 0,
    keepPrevious: true,
  })

  useEffect(() => {
    const value = searchText.trim()
    if (value === filters.q) return undefined
    const timer = setTimeout(() => {
      setFilters((f) => ({ ...f, q: value }))
      reset()
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [searchText, filters.q, reset])

  const filtered = Boolean(filters.q || filters.status !== 'all')

  function created(item) {
    setCreating(false)
    toast.show({ message: `Account created for ${item.displayName}` })
    navigate(`/admin/users/${item.id}`)
  }

  return (
    <Card
      title="All accounts"
      actions={
        <Button icon={<Icon name="userPlus" size={18} />} onClick={() => setCreating(true)}>
          New user
        </Button>
      }
    >
      <form className="filters" role="search" aria-label="Find users" onSubmit={(e) => e.preventDefault()}>
        <TextField
          id="u-search"
          label="Search"
          type="search"
          required={false}
          markOptional={false}
          placeholder="Name or email"
          value={searchText}
          maxLength={100}
          onChange={(e) => setSearchText(e.target.value)}
          className="filters__grow"
        />
        <Select
          id="u-status"
          label="Status"
          value={filters.status}
          onChange={(e) => {
            setFilters((f) => ({ ...f, status: e.target.value }))
            reset()
          }}
          options={[
            { value: 'all', label: 'All accounts' },
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Deactivated' },
          ]}
        />
      </form>
      <div className={list.refreshing ? 'is-refreshing' : undefined}>
        <DataState
          status={list.status}
          error={list.error}
          onRetry={list.reload}
          loadingLabel="Loading users"
          empty={
            <EmptyState title={filtered ? 'No accounts match' : 'No accounts yet'}>
              {filtered ? 'Try another name or email.' : 'People who register on the website, and accounts you create, appear here.'}
            </EmptyState>
          }
        >
          {list.data && (
            <>
              <Table
                caption="User accounts, newest first"
                captionHidden
                rows={list.data.items}
                columns={[
                  {
                    key: 'name',
                    header: 'Name',
                    render: (u) => (
                      <Link to={`/admin/users/${u.id}`} className="table__primary-link">
                        {u.displayName}
                      </Link>
                    ),
                  },
                  { key: 'email', header: 'Email', render: (u) => <span className="details__code">{u.email}</span> },
                  { key: 'status', header: 'Status', render: (u) => <ActiveBadge active={u.active} /> },
                  { key: 'joined', header: 'Joined', render: (u) => formatDateTime(u.createdAt, timeZone) },
                  { key: 'last', header: 'Last sign in', render: (u) => (u.lastLoginAt ? formatRelative(u.lastLoginAt) : 'Never') },
                ]}
              />
              <KeysetPagination page={pages.page} hasNext={Boolean(list.data.nextCursor)} onNext={() => pages.next(list.data.nextCursor)} onPrevious={pages.previous} label="User pages" />
            </>
          )}
        </DataState>
      </div>
      <UserFormDialog open={creating} user={null} onClose={() => setCreating(false)} onSaved={created} />
    </Card>
  )
}
