import { useState } from 'react'
import { BarChart, Button, ButtonLink, Card, DataState, EmptyState, Skeleton, StatCard } from '../../components/ui/index.js'
import { useApiContext } from '../../hooks/apiContext.js'
import { useApi } from '../../hooks/useApi.js'
import { formatCount, formatDateTime, formatDay, formatDuration, preview, viewerTimeZone } from '../../utils/format.js'
import { getStats, listSubmissions, markRead } from '../api.js'
import { MessageDialog } from '../parts.jsx'

/** YYYY-MM-DD of today in the viewer's own calendar (the date inputs use local days). */
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function Overview() {
  const [timeZone] = useState(viewerTimeZone)
  const stats = useApi(({ signal }) => getStats(timeZone, { signal }), ['stats', timeZone])
  const unread = useApi(({ signal }) => listSubmissions({ status: 'new', page: 1, pageSize: 10 }, { signal }), 'unread', {
    isEmpty: (d) => d.total === 0,
  })
  const today = localToday()
  const s = stats.data
  const { onUnauthorized } = useApiContext()
  const [open, setOpen] = useState(null)

  async function openMessage(item) {
    setOpen(item)
    try {
      const { item: updated } = await markRead(item.id)
      setOpen((current) => (current?.id === updated.id ? updated : current))
    } catch (err) {
      if (err?.code === 'UNAUTHORIZED') onUnauthorized()
    }
  }

  function close() {
    setOpen(null)
    // It was opened: refresh the unread list and the numbers.
    unread.reload()
    stats.reload()
  }

  return (
    <>
      <nav className="quick-filters" aria-label="Quick filters">
        <ButtonLink to="/admin/submissions?status=new" variant="secondary" size="sm">
          Unread messages
        </ButtonLink>
        <ButtonLink to={`/admin/submissions?from=${today}&to=${today}`} variant="secondary" size="sm">
          Received today
        </ButtonLink>
        <ButtonLink to="/admin/submissions?sender=registered" variant="secondary" size="sm">
          From registered users
        </ButtonLink>
        <ButtonLink to="/admin/submissions?sender=anonymous" variant="secondary" size="sm">
          From anonymous visitors
        </ButtonLink>
        <ButtonLink to="/admin/users" variant="secondary" size="sm">
          Manage users
        </ButtonLink>
      </nav>

      <DataState status={stats.status} error={stats.error} onRetry={stats.reload} loadingLabel="Loading the numbers" skeleton={<Skeleton lines={3} variant="block" />}>
        {s && (
          <>
            <section className="kpi-grid" aria-label="Key numbers">
              <StatCard label="New today" value={formatCount(s.today)} hint={`Since midnight, ${timeZone}`} />
              <StatCard label="Unread" value={formatCount(s.unread)} hint="Not opened yet" />
              <StatCard label="Total messages" value={formatCount(s.total)} hint={`${formatCount(s.last7Days)} in the last 7 days`} />
              <StatCard label="Registered users" value={formatCount(s.registeredUsers)} />
              <StatCard label="Average time until read" value={formatDuration(s.averageSecondsToRead)} />
            </section>
            <Card title="Trend">
              <BarChart title={`Messages per day, last 14 days (${timeZone})`} data={s.daily.map((d) => ({ label: formatDay(d.date), value: d.count }))} />
            </Card>
          </>
        )}
      </DataState>

      <Card
        title="Latest unread messages"
        actions={
          <ButtonLink to="/admin/submissions?status=new" variant="secondary" size="sm">
            See all unread
          </ButtonLink>
        }
      >
        <DataState
          status={unread.status}
          error={unread.error}
          onRetry={unread.reload}
          loadingLabel="Loading unread messages"
          empty={<EmptyState title="Everything has been read">New messages appear here as they arrive.</EmptyState>}
        >
          {unread.data && (
            <ul className="message-list">
              {unread.data.items.slice(0, 5).map((item) => (
                <li key={item.id} className="message-list__item">
                  <span className="message-list__link">
                    <strong>{item.name}</strong>: {preview(item.message, 70)}
                  </span>
                  <span className="message-list__meta">
                    <time dateTime={item.createdAt}>{formatDateTime(item.createdAt, timeZone)}</time>
                    <Button variant="secondary" size="sm" onClick={() => openMessage(item)}>
                      Open<span className="visually-hidden"> the message from {item.name}</span>
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DataState>
      </Card>
      {open && <MessageDialog item={open} timeZone={timeZone} onClose={close} />}
    </>
  )
}
