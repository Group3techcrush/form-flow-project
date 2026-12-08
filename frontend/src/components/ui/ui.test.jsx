import { act, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../api/client.js'
import { countChars } from '../../validation/text.js'
import {
  BarChart,
  Button,
  DataState,
  Dialog,
  EmptyState,
  ErrorSummary,
  KeysetPagination,
  Sparkline,
  StatCard,
  Table,
  Tabs,
  TextField,
  ToastProvider,
  useKeysetPages,
  useToast,
} from './index.js'

describe('countChars', () => {
  it('counts code points like the API, not UTF-16 units', () => {
    expect('😀'.length).toBe(2)
    expect(countChars('😀')).toBe(1)
    expect(countChars('Hi 👋🏽')).toBe(5) // wave plus skin tone modifier: two code points, as zod counts
    expect(countChars('é')).toBe(1)
    expect(countChars('')).toBe(0)
    expect(countChars(undefined)).toBe(0)
  })
})

describe('Button', () => {
  it('while loading keeps its label, is busy and ignores clicks', async () => {
    const onClick = vi.fn()
    render(
      <Button loading onClick={onClick}>
        Save
      </Button>,
    )
    const button = screen.getByRole('button', { name: 'Save' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    await userEvent.setup().click(button)
    expect(onClick).not.toHaveBeenCalled()
  })
})

describe('TextField', () => {
  it('wires label, hint, counter and error to the control', () => {
    render(<TextField id="bio" label="Bio" hint="Shown to staff" counter={{ max: 5 }} value=" 😀😀😀😀😀😀 " error="Too long" onChange={() => {}} />)
    const input = screen.getByLabelText(/^Bio/)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    const described = input.getAttribute('aria-describedby').split(' ')
    expect(described).toEqual(['bio-hint', 'bio-counter', 'bio-error'])
    expect(screen.getByText('6 / 5 characters')).toHaveClass('field__counter--over')
    expect(screen.getByText('Too long')).toHaveAttribute('id', 'bio-error')
  })

  it('marks optional fields in words', () => {
    render(<TextField id="nick" label="Nickname" required={false} value="" onChange={() => {}} />)
    expect(screen.getByLabelText('Nickname (optional)')).not.toHaveAttribute('aria-required')
  })
})

describe('ErrorSummary', () => {
  it('takes focus, lists problems in form order and links to the fields', async () => {
    const user = userEvent.setup()
    render(
      <>
        <ErrorSummary errors={{ password: 'Too short', email: 'Required' }} labels={{ email: 'Email', password: 'Password' }} />
        <input id="email" aria-label="email" />
        <input id="password" aria-label="password" />
      </>,
    )
    const summary = screen.getByRole('alert')
    expect(summary).toHaveFocus()
    const links = within(summary).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Email: Required', 'Password: Too short'])
    await user.click(links[1])
    expect(screen.getByLabelText('password')).toHaveFocus()
  })

  it('renders nothing without errors', () => {
    const { container } = render(<ErrorSummary errors={{}} labels={{ email: 'Email' }} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('DataState: the four states of a data view', () => {
  const view = (props) => (
    <DataState empty={<EmptyState title="No messages yet" action={<a href="/">Send one</a>} />} {...props}>
      <p>The data</p>
    </DataState>
  )

  it('loading: a skeleton, announced as loading, marked busy', () => {
    const { container } = render(view({ status: 'loading', loadingLabel: 'Loading your messages' }))
    expect(screen.getByRole('status')).toHaveTextContent('Loading your messages')
    expect(container.querySelector('[aria-busy="true"] .skeleton')).toBeInTheDocument()
    expect(screen.queryByText('The data')).not.toBeInTheDocument()
  })

  it('empty: a helpful next action', () => {
    render(view({ status: 'empty' }))
    expect(screen.getByRole('heading', { name: 'No messages yet' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Send one' })).toBeInTheDocument()
  })

  it('error: a message and a retry button', async () => {
    const onRetry = vi.fn()
    render(view({ status: 'error', error: new ApiError({ status: 500, code: 'INTERNAL_ERROR' }), onRetry }))
    expect(screen.getByRole('alert')).toHaveTextContent('This could not be loaded')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('error: a distinct message when the service is unavailable', () => {
    render(view({ status: 'error', error: new ApiError({ status: 503, code: 'SERVICE_UNAVAILABLE' }) }))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('FormFlow is temporarily unavailable')
    expect(alert).toHaveTextContent('Nothing is lost')
    expect(alert).toHaveClass('data-state--unavailable')
  })

  it('success: the content', () => {
    render(view({ status: 'success' }))
    expect(screen.getByText('The data')).toBeInTheDocument()
  })
})

function DialogHarness({ onClose: spy = () => {} }) {
  const [open, setOpen] = useState(false)
  const close = () => {
    spy()
    setOpen(false)
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Delete account
      </button>
      <Dialog
        open={open}
        onClose={close}
        title="Delete your account?"
        description="This cannot be undone."
        footer={
          <>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="button">Delete</button>
          </>
        }
      >
        <label>
          Password <input type="password" />
        </label>
      </Dialog>
    </>
  )
}

describe('Dialog', () => {
  it('is a labelled modal that traps focus, closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<DialogHarness onClose={onClose} />)
    const trigger = screen.getByRole('button', { name: 'Delete account' })
    await user.click(trigger)

    const dialog = screen.getByRole('dialog', { name: 'Delete your account?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.')
    const close = within(dialog).getByRole('button', { name: 'Close dialog' })
    const last = within(dialog).getByRole('button', { name: 'Delete' })
    expect(close).toHaveFocus() // first focusable element

    await user.tab({ shift: true }) // wraps backwards to the last
    expect(last).toHaveFocus()
    await user.tab() // and forwards to the first
    expect(close).toHaveFocus()
    for (let i = 0; i < 6; i++) await user.tab()
    expect(dialog).toContainElement(document.activeElement)

    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })

  it('closes from the close button and returns focus there too', async () => {
    const user = userEvent.setup()
    render(<DialogHarness />)
    const trigger = screen.getByRole('button', { name: 'Delete account' })
    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
})

describe('Table', () => {
  const columns = [
    { key: 'name', header: 'Name', sortable: true },
    { key: 'count', header: 'Messages', sortable: true, align: 'end', render: (r) => `${r.count} sent` },
    { key: 'note', header: 'Note' },
  ]
  const rows = [
    { id: 1, name: 'Ada', count: 3, note: 'x' },
    { id: 2, name: 'Bo', count: 1, note: 'y' },
  ]

  it('announces sort order and asks for the next order on click', async () => {
    const onSortChange = vi.fn()
    render(<Table caption="People" columns={columns} rows={rows} sort={{ key: 'count', direction: 'desc' }} onSortChange={onSortChange} />)
    expect(screen.getByRole('table', { name: 'People' })).toBeInTheDocument()
    const headers = screen.getAllByRole('columnheader')
    expect(headers.map((h) => h.getAttribute('aria-sort'))).toEqual(['none', 'descending', null])
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Messages' }))
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'count', direction: 'asc' })
    await user.click(screen.getByRole('button', { name: 'Name' }))
    expect(onSortChange).toHaveBeenLastCalledWith({ key: 'name', direction: 'desc' })
  })

  it('labels every cell with its column for the stacked card layout', () => {
    render(<Table caption="People" columns={columns} rows={rows} />)
    const cell = screen.getByText('3 sent').closest('td')
    expect(cell).toHaveAttribute('data-label', 'Messages')
    expect(screen.getAllByRole('cell').every((td) => td.dataset.label)).toBe(true)
  })
})

describe('keyset paging', () => {
  it('remembers cursors so it can go back, and resets', () => {
    const { result } = renderHook(() => useKeysetPages())
    expect(result.current).toMatchObject({ cursor: null, page: 1 })
    act(() => result.current.next('c2'))
    act(() => result.current.next('c3'))
    expect(result.current).toMatchObject({ cursor: 'c3', page: 3 })
    act(() => result.current.next(null)) // no next page: stays
    expect(result.current.page).toBe(3)
    act(() => result.current.previous())
    expect(result.current).toMatchObject({ cursor: 'c2', page: 2 })
    act(() => result.current.reset())
    expect(result.current).toMatchObject({ cursor: null, page: 1 })
    act(() => result.current.previous())
    expect(result.current.page).toBe(1)
  })

  it('pagination buttons follow the page and hasNext', async () => {
    const onNext = vi.fn()
    const { rerender, container } = render(<KeysetPagination page={1} hasNext={false} onNext={onNext} onPrevious={() => {}} />)
    expect(container).toBeEmptyDOMElement() // a single page needs no controls
    rerender(<KeysetPagination page={1} hasNext onNext={onNext} onPrevious={() => {}} />)
    expect(screen.getByRole('navigation', { name: 'Pages' })).toHaveTextContent('Page 1')
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Next' }))
    expect(onNext).toHaveBeenCalledOnce()
  })
})

describe('Tabs', () => {
  function Harness() {
    const [selected, setSelected] = useState('week')
    const tabs = ['day', 'week', 'month'].map((id) => ({ id, label: id, content: <p>{`${id} panel`}</p> }))
    return <Tabs label="Period" tabs={tabs} selected={selected} onChange={setSelected} />
  }

  it('follows the ARIA tabs keyboard pattern', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const week = screen.getByRole('tab', { name: 'week' })
    expect(week).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'day' })).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('tabpanel', { name: 'week' })).toHaveTextContent('week panel')
    week.focus()
    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'month' })).toHaveFocus()
    await user.keyboard('{ArrowRight}') // wraps
    expect(screen.getByRole('tab', { name: 'day' })).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{End}')
    expect(screen.getByRole('tabpanel')).toHaveTextContent('month panel')
    await user.keyboard('{Home}{ArrowLeft}')
    expect(screen.getByRole('tab', { name: 'month' })).toHaveFocus()
  })
})

describe('charts have text alternatives', () => {
  it('BarChart: summary sentence for screen readers and the exact numbers as a table', () => {
    const data = [
      { label: '1 Dec', value: 2 },
      { label: '8 Dec', value: 5 },
      { label: '15 Dec', value: 0 },
    ]
    render(<BarChart title="Messages per week" data={data} />)
    expect(screen.getByRole('figure', { name: 'Messages per week' })).toBeInTheDocument()
    expect(screen.getByRole('img')).toHaveAccessibleName('7 messages in total across 3 periods. Highest: 8 Dec with 5.')
    const table = screen.getByRole('table', { hidden: true })
    expect(within(table).getAllByRole('row', { hidden: true })).toHaveLength(4)
    expect(within(table).getByRole('rowheader', { name: '8 Dec', hidden: true }).nextSibling).toHaveTextContent('5')
  })

  it('BarChart with nothing to show still says so', () => {
    render(<BarChart title="Messages per week" data={[{ label: '1 Dec', value: 0 }]} />)
    expect(screen.getByRole('img')).toHaveAccessibleName('0 messages in total across 1 period. No messages in this period.')
  })

  it('Sparkline and StatCard', () => {
    render(<StatCard label="Messages" value="12" trend={[1, 4, 2]} />)
    expect(screen.getByRole('img')).toHaveAccessibleName('Messages trend: from 1 to 2, highest 4')
    const { container } = render(<Sparkline values={[]} label="x" />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('Toast', () => {
  function Trigger() {
    const toast = useToast()
    return (
      <>
        <button type="button" onClick={() => toast.show({ message: 'Password changed' })}>
          ok
        </button>
        <button type="button" onClick={() => toast.show({ message: 'Could not save', tone: 'danger' })}>
          fail
        </button>
      </>
    )
  }

  it('announces success politely and errors as alerts, and closes by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'ok' }))
    await user.click(screen.getByRole('button', { name: 'fail' }))
    expect(screen.getByRole('status')).toHaveTextContent('Password changed')
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save')
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Dismiss notification' }))
    expect(screen.getByRole('alert')).toBeEmptyDOMElement()
    act(() => vi.advanceTimersByTime(6000))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    vi.useRealTimers()
  })

  it('useToast outside the provider is a programming error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => renderHook(() => useToast())).toThrow('inside <ToastProvider>')
  })
})
