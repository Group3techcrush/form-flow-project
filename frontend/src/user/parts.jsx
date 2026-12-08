import { Badge } from '../components/ui/index.js'
import { Link } from '../router/Link.jsx'
import { formatDateTime, preview } from '../utils/format.js'

/** Read status of one of the user's messages, in words (colour only supports it). */
export function ReadBadge({ status }) {
  return status === 'read' ? <Badge tone="success">Read</Badge> : <Badge tone="warning">Waiting</Badge>
}

/** A compact list of messages: text preview linking to the detail, sent time, status. */
export function MessageList({ items, timeZone }) {
  return (
    <ul className="message-list">
      {items.map((item) => (
        <li key={item.id} className="message-list__item">
          <Link to={`/dashboard/submissions/${item.id}`} className="message-list__link">
            {preview(item.message, 80)}
          </Link>
          <span className="message-list__meta">
            <time dateTime={item.createdAt}>{formatDateTime(item.createdAt, timeZone)}</time>
            <ReadBadge status={item.status} />
          </span>
        </li>
      ))}
    </ul>
  )
}
