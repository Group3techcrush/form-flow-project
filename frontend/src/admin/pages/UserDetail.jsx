import { useState } from 'react'
import { Button, ButtonLink, Card, DataState, Dialog, EmptyState, FormAlert, Icon, Skeleton, Table, useToast } from '../../components/ui/index.js'
import { useApiContext } from '../../hooks/apiContext.js'
import { useApi } from '../../hooks/useApi.js'
import { formatCount, formatDateTime, formatFullDateTime, formatRelative, preview, viewerTimeZone } from '../../utils/format.js'
import { adminErrorMessage, getUser, listSubmissions, setUserActive } from '../api.js'
import { navigate } from '../../router/router.js'
import { ActiveBadge, OpenedBadge, PagePager } from '../parts.jsx'
import { DeleteUserDialog, PasswordDialog, UserFormDialog } from '../UserDialogs.jsx'

const HISTORY_PAGE_SIZE = 10

/**
 * One account: details, edit, set a new password, deactivate or reactivate,
 * delete (each with a dialog), and its message history.
 */
export default function UserDetail({ params }) {
  const { onUnauthorized } = useApiContext()
  const toast = useToast()
  const [timeZone] = useState(viewerTimeZone)
  const [page, setPage] = useState(1)
  const [confirming, setConfirming] = useState(false)
  const [dialog, setDialog] = useState(null) // 'edit' | 'password' | 'delete'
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
          It may have been deleted by its owner or by staff.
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
              <>
                <Button variant="secondary" size="sm" icon={<Icon name="edit" size={16} />} onClick={() => setDialog('edit')}>
                  Edit details
                </Button>
                <Button variant="secondary" size="sm" icon={<Icon name="key" size={16} />} onClick={() => setDialog('password')}>
                  Set new password
                </Button>
                <ButtonLink to={`/admin/activity?userId=${params.id}`} variant="secondary" size="sm" icon={<Icon name="activity" size={16} />}>
                  Activity
                </ButtonLink>
              </>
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

      {user && (
        <Card title="Danger zone" className="danger-zone">
          <div className="danger-zone__row">
            <div>
              <h3 className="danger-zone__title">{user.active ? 'Deactivate this account' : 'Reactivate this account'}</h3>
              <p className="danger-zone__text">
                {user.active
                  ? 'Signs the person out everywhere and blocks sign in. Nothing is deleted, and you can undo it.'
                  : 'Lets the person sign in again with their existing password.'}
              </p>
            </div>
            <Button variant={user.active ? 'secondary' : 'primary'} icon={<Icon name="power" size={16} />} onClick={() => setConfirming(true)}>
              {user.active ? 'Deactivate account' : 'Reactivate account'}
            </Button>
          </div>
          <div className="danger-zone__row">
            <div>
              <h3 className="danger-zone__title">Delete this account</h3>
              <p className="danger-zone__text">Removes the account for good. Its messages stay in the console without the link.</p>
            </div>
            <Button variant="danger" icon={<Icon name="trash" size={16} />} onClick={() => setDialog('delete')}>
              Delete account
            </Button>
          </div>
        </Card>
      )}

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

      {user && (
        <>
          <UserFormDialog
            open={dialog === 'edit'}
            user={user}
            onClose={() => setDialog(null)}
            onSaved={(item) => {
              account.setData({ item })
              setDialog(null)
              toast.show({ message: 'Account details saved' })
            }}
          />
          <PasswordDialog
            open={dialog === 'password'}
            user={user}
            onClose={() => setDialog(null)}
            onDone={() => {
              setDialog(null)
              account.reload()
              toast.show({ message: `New password set. ${user.displayName} was signed out everywhere.` })
            }}
          />
          <DeleteUserDialog
            open={dialog === 'delete'}
            user={user}
            onClose={() => setDialog(null)}
            onDeleted={() => {
              setDialog(null)
              toast.show({ message: `${user.displayName} was deleted` })
              navigate('/admin/users')
            }}
          />
        </>
      )}
    </>
  )
}
