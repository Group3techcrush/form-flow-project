import { useState } from 'react'
import { ApiError } from '../api/client.js'
import {
  Badge,
  BarChart,
  Button,
  Card,
  DataState,
  Dialog,
  EmptyState,
  ErrorSummary,
  KeysetPagination,
  Select,
  StatCard,
  Table,
  Tabs,
  TextField,
  ToastProvider,
  useKeysetPages,
  useToast,
} from '../components/ui/index.js'
import { AppShell } from '../shell/AppShell.jsx'

/**
 * Development only (npm run dev, then /dev/ui): every design system component
 * in one page, for review in both themes and at any width. Not in production builds.
 */
const NAV = [
  { to: '/dev/ui', label: 'Components', icon: 'home', exact: true },
  { to: '/dev/ui/states', label: 'States', icon: 'activity' },
  { to: '/dev/ui/forms', label: 'Forms', icon: 'inbox' },
]

const WEEKS = ['13 Oct', '20 Oct', '27 Oct', '3 Nov', '10 Nov', '17 Nov', '24 Nov', '1 Dec'].map((label, i) => ({
  label,
  value: [2, 5, 1, 0, 7, 3, 4, 6][i],
}))

const ROWS = [
  { id: 'a', subject: 'Question about invoices', sent: '8 Dec 2026, 09:12', status: 'unread' },
  { id: 'b', subject: 'Thanks for the quick reply 😀', sent: '6 Dec 2026, 16:40', status: 'read' },
  { id: 'c', subject: 'Login problem on mobile', sent: '2 Dec 2026, 11:05', status: 'read' },
]

function Components() {
  const toast = useToast()
  const [dialog, setDialog] = useState(false)
  const [sort, setSort] = useState({ key: 'sent', direction: 'desc' })
  const [tab, setTab] = useState('week')
  const pages = useKeysetPages()
  return (
    <>
      <div className="stat-grid">
        <StatCard label="Messages sent" value="28" hint="Last 8 weeks" trend={WEEKS.map((w) => w.value)} />
        <StatCard label="Read by staff" value="24" />
        <StatCard label="Waiting" value="4" hint="Not read yet" />
        <StatCard label="Average time to read" value="3 h" />
      </div>
      <Card title="Buttons and badges">
        <div className="gallery-row">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Button loading>Saving</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="gallery-row">
          <Badge>Neutral</Badge>
          <Badge tone="accent">Accent</Badge>
          <Badge tone="success">Read</Badge>
          <Badge tone="warning">Unread</Badge>
          <Badge tone="danger">Deactivated</Badge>
        </div>
        <div className="gallery-row">
          <Button variant="secondary" onClick={() => toast.show({ message: 'Password changed' })}>
            Show a toast
          </Button>
          <Button variant="secondary" onClick={() => toast.show({ message: 'Could not save. Try again.', tone: 'danger' })}>
            Show an error toast
          </Button>
          <Button variant="danger" onClick={() => setDialog(true)}>
            Open a dialog
          </Button>
        </div>
      </Card>
      <Card title="Table">
        <Table
          caption="Your messages"
          captionHidden
          sort={sort}
          onSortChange={setSort}
          columns={[
            { key: 'subject', header: 'Message', sortable: false },
            { key: 'sent', header: 'Sent', sortable: true },
            {
              key: 'status',
              header: 'Status',
              render: (r) => <Badge tone={r.status === 'read' ? 'success' : 'warning'}>{r.status === 'read' ? 'Read' : 'Unread'}</Badge>,
            },
          ]}
          rows={ROWS}
        />
        <KeysetPagination page={pages.page} hasNext={pages.page < 3} onNext={() => pages.next(`c${pages.page + 1}`)} onPrevious={pages.previous} />
      </Card>
      <Card title="Chart and tabs">
        <Tabs
          label="Period"
          selected={tab}
          onChange={setTab}
          tabs={[
            { id: 'week', label: 'By week', content: <BarChart title="Messages per week" data={WEEKS} /> },
            { id: 'empty', label: 'Empty', content: <BarChart title="Messages per week" data={WEEKS.map((w) => ({ ...w, value: 0 }))} /> },
          ]}
        />
      </Card>
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Delete your account?"
        description="Your messages stay with FormFlow but are no longer linked to you. This cannot be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(false)}>
              Cancel
            </Button>
            <Button variant="danger">Delete account</Button>
          </>
        }
      >
        <TextField id="gallery-password" label="Password" type="password" value="" onChange={() => {}} />
      </Dialog>
    </>
  )
}

function States() {
  return (
    <>
      <Card title="Loading">
        <DataState status="loading" />
      </Card>
      <Card title="Empty">
        <DataState status="empty" empty={<EmptyState title="No messages yet" action={<Button>Send a message</Button>}>Messages you send while signed in appear here.</EmptyState>} />
      </Card>
      <Card title="Error">
        <DataState status="error" error={new ApiError({ code: 'INTERNAL_ERROR', status: 500 })} onRetry={() => {}} />
      </Card>
      <Card title="Service unavailable">
        <DataState status="error" error={new ApiError({ code: 'SERVICE_UNAVAILABLE', status: 503 })} onRetry={() => {}} />
      </Card>
    </>
  )
}

function Forms() {
  const [values, setValues] = useState({ displayName: '', bio: '', tz: 'UTC' })
  const errors = { displayName: 'Display name is required', bio: values.bio ? undefined : 'Tell us a little about yourself' }
  const set = (e) => setValues((v) => ({ ...v, [e.target.name.replace('g-', '')]: e.target.value }))
  return (
    <Card title="Form with an error summary">
      <form className="gallery-form" noValidate onSubmit={(e) => e.preventDefault()}>
        <ErrorSummary errors={{ 'g-displayName': errors.displayName, 'g-bio': errors.bio }} labels={{ 'g-displayName': 'Display name', 'g-bio': 'About you' }} takeFocus={false} />
        <TextField id="g-displayName" label="Display name" value={values.displayName} onChange={set} error={errors.displayName} counter={{ min: 2, max: 100 }} />
        <TextField id="g-bio" label="About you" multiline rows={4} value={values.bio} onChange={set} error={errors.bio} counter={{ max: 200 }} hint="Emoji count as one character, like the server counts them." />
        <Select id="g-tz" label="Time zone" value={values.tz} onChange={set} options={[{ value: 'UTC', label: 'UTC' }, { value: 'Africa/Lagos', label: 'Africa/Lagos' }, { value: 'Europe/London', label: 'Europe/London' }]} />
        <Button type="submit">Save</Button>
      </form>
    </Card>
  )
}

const PAGES = {
  '/dev/ui': ['Components', Components],
  '/dev/ui/states': ['Data states', States],
  '/dev/ui/forms': ['Forms', Forms],
}

export default function Gallery({ pathname }) {
  const [title, Page] = PAGES[pathname] ?? PAGES['/dev/ui']
  return (
    <ToastProvider>
      <AppShell
        area="Design system"
        nav={NAV}
        title={title}
        breadcrumbs={[
          { to: '/dev/ui', label: 'Design system' },
          { to: pathname, label: title },
        ]}
        actions={<Badge tone="warning">Dev only</Badge>}
      >
        <Page />
      </AppShell>
    </ToastProvider>
  )
}
