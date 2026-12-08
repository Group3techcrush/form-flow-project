import { Card, DataState, EmptyState, Icon } from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { Link } from '../../router/Link.jsx'
import { formatDateTime, formatRelative } from '../../utils/format.js'
import { getMyActivity } from '../api.js'

const EVENTS = {
  account_created: ['You created your account', 'user'],
  signed_in: ['You signed in', 'user'],
  password_changed: ['You changed your password', 'check'],
  session_revoked: ['You signed out a session', 'close'],
  signed_out_everywhere: ['You signed out on every device', 'close'],
  submission_sent: ['You sent a message', 'inbox'],
  submission_read: ['Our team read your message', 'check'],
}

export default function Activity({ user }) {
  const feed = useApi(({ signal }) => getMyActivity({ limit: 50 }, { signal }), 'activity', { isEmpty: (d) => d.items.length === 0 })
  return (
    <Card title="Recent activity">
      <DataState
        status={feed.status}
        error={feed.error}
        onRetry={feed.reload}
        loadingLabel="Loading your activity"
        empty={<EmptyState title="Nothing has happened yet" />}
      >
        {feed.data && (
          <ol className="activity">
            {feed.data.items.map((item, i) => {
              const [text, icon] = EVENTS[item.type] ?? ['Something happened', 'activity']
              return (
                <li key={`${item.type}-${item.at}-${i}`} className="activity__item">
                  <span className="activity__icon">
                    <Icon name={icon} size={16} />
                  </span>
                  <span className="activity__text">
                    {item.submissionId ? <Link to={`/dashboard/submissions/${item.submissionId}`}>{text}</Link> : text}
                  </span>
                  <time className="activity__time" dateTime={item.at} title={formatDateTime(item.at, user.timeZone)}>
                    {formatRelative(item.at)}
                  </time>
                </li>
              )
            })}
          </ol>
        )}
      </DataState>
      <p className="page-note">Account events are kept for one year. Only what happened and when is stored, never where you were.</p>
    </Card>
  )
}
