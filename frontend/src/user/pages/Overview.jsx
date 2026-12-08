import { BarChart, ButtonLink, Card, DataState, EmptyState, Icon, Skeleton, StatCard } from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { formatCount, formatDay, formatDuration, hourIn } from '../../utils/format.js'
import { getMyStats, listMySubmissions } from '../api.js'
import { MessageList } from '../parts.jsx'

function greeting(timeZone) {
  const hour = hourIn(new Date(), timeZone)
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

const firstName = (name) => name.split(' ')[0]

export default function Overview({ user }) {
  const tz = user.timeZone
  const stats = useApi(({ signal }) => getMyStats({ tz, weeks: 12 }, { signal }), ['stats', tz], { isEmpty: (s) => s.total === 0 })
  const latest = useApi(({ signal }) => listMySubmissions({ limit: 5 }, { signal }), 'latest', { isEmpty: (d) => d.items.length === 0 })

  const newMessage = (
    <ButtonLink to="/dashboard/new" icon={<Icon name="plus" size={18} />}>
      Send a new message
    </ButtonLink>
  )

  return (
    <>
      <div className="page-intro">
        <p className="page-intro__lead">
          {greeting(tz)}, {firstName(user.displayName)}. Here is how your messages are doing.
        </p>
        {newMessage}
      </div>

      <DataState
        status={stats.status}
        error={stats.error}
        onRetry={stats.reload}
        loadingLabel="Loading your statistics"
        skeleton={<Skeleton lines={4} variant="block" />}
        empty={
          <Card>
            <EmptyState title="You have not sent any messages yet" action={newMessage} headingLevel={2}>
              Messages you send while signed in appear here, and you can see when our team has read them.
            </EmptyState>
          </Card>
        }
      >
        {stats.data && (
          <>
            <section className="stat-grid" aria-label="Your numbers">
              <StatCard label="Messages sent" value={formatCount(stats.data.total)} hint="All time" />
              <StatCard label="Waiting to be read" value={formatCount(stats.data.unread)} hint="Not opened by our team yet" />
              <StatCard label="Read by our team" value={formatCount(stats.data.read)} />
              <StatCard label="Average time until read" value={formatDuration(stats.data.averageSecondsToRead)} />
            </section>
            <Card title="Messages over time">
              <BarChart
                title={`Messages per week, last 12 weeks (weeks start on Monday, ${tz})`}
                data={stats.data.weekly.map((w) => ({ label: formatDay(w.weekStart), value: w.count }))}
              />
            </Card>
          </>
        )}
      </DataState>

      {stats.status !== 'empty' && (
        <Card title="Latest messages" actions={<ButtonLink to="/dashboard/submissions" variant="secondary" size="sm">See all</ButtonLink>}>
          <DataState
            status={latest.status}
            error={latest.error}
            onRetry={latest.reload}
            loadingLabel="Loading your latest messages"
            empty={<EmptyState title="No messages yet" action={newMessage} />}
          >
            {latest.data && <MessageList items={latest.data.items} timeZone={tz} />}
          </DataState>
        </Card>
      )}
    </>
  )
}
