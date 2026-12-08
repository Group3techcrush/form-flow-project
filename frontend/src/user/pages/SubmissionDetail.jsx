import { Badge, ButtonLink, Card, DataState, EmptyState, Skeleton } from '../../components/ui/index.js'
import { useApi } from '../../hooks/useApi.js'
import { formatFullDateTime, formatRelative } from '../../utils/format.js'
import { getMySubmission } from '../api.js'
import { ReadBadge } from '../parts.jsx'

/** One of the user's messages: full text, when it was sent, delivery and read status. Never who read it. */
export default function SubmissionDetail({ user, params }) {
  const result = useApi(({ signal }) => getMySubmission(params.id, { signal }), params.id)
  const tz = user.timeZone

  if (result.error?.code === 'NOT_FOUND') {
    return (
      <Card>
        <EmptyState title="This message could not be found" headingLevel={2} action={<ButtonLink to="/dashboard/submissions">Back to my messages</ButtonLink>}>
          It may have been sent from another account, or the link is incomplete.
        </EmptyState>
      </Card>
    )
  }

  const item = result.data?.item
  return (
    <DataState status={result.status} error={result.error} onRetry={result.reload} loadingLabel="Loading the message" skeleton={<Skeleton lines={6} />}>
      {item && (
        <>
          <Card title="Status">
            <dl className="details">
              <div>
                <dt>Sent</dt>
                <dd>
                  <time dateTime={item.createdAt}>{formatFullDateTime(item.createdAt, tz)}</time>
                  <span className="details__note">{formatRelative(item.createdAt)}</span>
                </dd>
              </div>
              <div>
                <dt>Delivery</dt>
                <dd>
                  <Badge tone="success">Delivered</Badge>
                  <span className="details__note">Received by FormFlow and stored safely.</span>
                </dd>
              </div>
              <div>
                <dt>Read status</dt>
                <dd>
                  <ReadBadge status={item.status} />
                  <span className="details__note">
                    {item.readAt ? (
                      <>
                        Read by our team on <time dateTime={item.readAt}>{formatFullDateTime(item.readAt, tz)}</time>
                      </>
                    ) : (
                      'Not read yet. You will see the time here once our team opens it.'
                    )}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Reference</dt>
                <dd>
                  <code className="details__code">{item.id}</code>
                </dd>
              </div>
            </dl>
            <p className="details__tz">Times are shown in {tz}. You can change this in your account settings.</p>
          </Card>
          <Card title="Your message">
            <dl className="details details--compact">
              <div>
                <dt>From</dt>
                <dd>
                  {item.name} ({item.email})
                </dd>
              </div>
            </dl>
            <p className="message-text">{item.message}</p>
          </Card>
          <div>
            <ButtonLink to="/dashboard/submissions" variant="secondary">
              Back to my messages
            </ButtonLink>
          </div>
        </>
      )}
    </DataState>
  )
}
