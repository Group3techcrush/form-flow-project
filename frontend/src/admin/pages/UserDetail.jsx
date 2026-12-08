import { useState } from 'react'
import { Button, ButtonLink, Card, DataState, Dialog, EmptyState, FormAlert, Skeleton, Table, useToast } from '../../components/ui/index.js'
import { useApiContext } from '../../hooks/apiContext.js'
import { useApi } from '../../hooks/useApi.js'
import { formatCount, formatDateTime, formatFullDateTime, formatRelative, preview, viewerTimeZone } from '../../utils/format.js'
import { adminErrorMessage, getUser, listSubmissions, setUserActive } from '../api.js'
import { ActiveBadge, OpenedBadge, PagePager } from '../parts.jsx'

const HISTORY_PAGE_SIZE = 10

/** One account: details, deactivate or reactivate with confirmation, and its message history. */
export default function UserDetail({ params }) {
  const { onUnauthorized } = useApiContext()
  const toast = useToast()
  const [timeZone] = useState(viewerTimeZone)
  const [page, setPage] = useState(1)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const account = useApi(({ signal }) => getUser(params.id, { signal }), params.id)
  const history = useApi(
    ({ signal }) => listSubmissions({ userId: params.id, page, pageSize: HISTORY_PAGE_SIZE }, { signal }),
    [params.id, page],
    { isEmpty: (d) => d.total === 0, keepPrevious: true },
  )

  if (account.error?.code === 'NOT_FOUND') {
    return (
      <Card>
        <EmptyState title="This account does not exist" headingLevel={2} action={<ButtonLink to="/admin/users">Back to users</ButtonLink>}>
          It may have been deleted by its owner.
        </EmptyState>
      </Card>
    )
  }

  const user = account.data?.item

  async function changeActive() {
    setBusy(true)
    setError('')
    try {
      const { item } = await setUserActive(user.id, !user.active)
      account.setData({ item })
      setConfirming(false)
      toast.show({ message: item.active ? `${item.displayName} can sign in again` : `${item.displayName} was deactivated and signed out everywhere` })
    } catch (err) {
      if (err?.code === 'UNAUTHORIZED') return onUnauthorized()
      setError(adminErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DataState status={account.status} error={account.error} onRetry={account.reload} loadingLabel="Loading the account" skeleton={<Skeleton lines={5} />}>
        {user && (
          <Card
            title={user.displayName}
            actions={
              <Button variant={user.active ? 'danger' : 'primary'} onClick={() => setConfirming(true)}>
                {user.active ? 'Deactivate account' : 'Reactivate account'}
              </Button>
            }
          >
            <dl className="details">
              <div>
                <dt>Email</dt>
                <dd className="details__code">{user.email}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <ActiveBadge active={user.active} />
                  {!user.active && <span className="details__note">Cannot sign in. Messages and data are kept.</span>}
                </dd>
              </div>
              <div>
                <dt>Joined</dt>
                <dd>{formatFullDateTime(user.createdAt, timeZone)}</dd>
              </div>
              <div>
                <dt>Last sign in</dt>
                <dd>{user.lastLoginAt ? `${formatDateTime(user.lastLoginAt, timeZone)} (${formatRelative(user.lastLoginAt)})` : 'Never'}</dd>
              </div>
              <div>
                <dt>Email verified</dt>
                <dd>{user.emailVerifiedAt ? formatDateTime(user.emailVerifiedAt, timeZone) : 'No (verification is not enabled)'}</dd>
              </div>
              <div>
                <dt>Messages sent</dt>
                <dd>{formatCount(user.submissionCount)}</dd>
              </div>
              <div>
                <dt>Signed in sessions</dt>
                <dd>{formatCount(user.activeSessions)}</dd>
              </div>
              <div>
                <dt>Account id</dt>
                <dd className="details__code">{user.id}</dd>
              </div>
            </dl>
          </Card>
        )}
      </DataState>

      <Card
        title="Message history"
        actions={
          <ButtonLink to={`/admin/submissions?userId=${params.id}`} variant="secondary" size="sm">
            Open in messages
          </ButtonLink>
        }
      >
        <div className={history.refreshing ? 'is-refreshing' : undefined}>
          <DataState
            status={history.status}
            error={history.error}
            onRetry={history.reload}
            loadingLabel="Loading the message history"
            empty={<EmptyState title="No messages from this account yet" />}
          >
            {history.data && (
              <>
                <Table
                  caption="Messages from this account, newest first"
                  captionHidden
                  rows={history.data.items}
                  columns={[
                    { key: 'message', header: 'Message', render: (m) => preview(m.message, 90) },
                    { key: 'received', header: 'Received', render: (m) => formatDateTime(m.createdAt, timeZone) },
                    { key: 'status', header: 'Status', render: (m) => <OpenedBadge item={m} /> },
                  ]}
                />
                {history.data.totalPages > 1 && <PagePager page={history.data.page} totalPages={history.data.totalPages} onPage={setPage} idPrefix="history" />}
              </>
            )}
          </DataState>
        </div>
      </Card>

      {user && (
        <Dialog
          open={confirming}
          onClose={() => setConfirming(false)}
          title={user.active ? `Deactivate ${user.displayName}?` : `Reactivate ${user.displayName}?`}
          description={
            user.active
              ? 'They are signed out on every device at once and cannot sign in until the account is reactivated. Their messages and data are kept.'
              : 'They can sign in again with their existing password.'
          }
          footer={
            <>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button variant={user.active ? 'danger' : 'primary'} loading={busy} onClick={changeActive}>
                {user.active ? 'Deactivate' : 'Reactivate'}
              </Button>
            </>
          }
        >
          <FormAlert message={error} />
        </Dialog>
      )}
    </>
  )
}
