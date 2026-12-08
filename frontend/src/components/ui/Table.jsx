import { Button } from './Button.jsx'
import { Icon } from './icons.jsx'

const ARIA_SORT = { asc: 'ascending', desc: 'descending' }

/**
 * A data table. Sortable columns have a button in their header and
 * aria-sort, so the order is announced. On narrow screens each row becomes a
 * stacked card: every cell repeats its column name (data-label).
 *
 * columns: [{ key, header, label?, render?(row), sortable?, align? }] (label: the column name
 * for stacked cards when the header is not plain text, such as a select all checkbox)
 * rowClassName(row): optional class per row
 * sort: { key, direction: 'asc' | 'desc' }, onSortChange(nextSort)
 */
export function Table({ caption, captionHidden = false, columns, rows, rowKey = (row) => row.id, rowClassName, sort, onSortChange }) {
  function toggle(key) {
    const direction = sort?.key === key && sort.direction === 'desc' ? 'asc' : 'desc'
    onSortChange?.({ key, direction })
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <caption className={captionHidden ? 'visually-hidden' : 'table__caption'}>{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key
              return (
                <th
                  key={c.key}
                  scope="col"
                  data-label={typeof c.header === 'string' ? undefined : c.label}
                  className={[c.align === 'end' && 'table__cell--end', c.className].filter(Boolean).join(' ') || undefined}
                  aria-sort={c.sortable ? (active ? ARIA_SORT[sort.direction] : 'none') : undefined}
                >
                  {c.sortable ? (
                    <button type="button" className="table__sort" onClick={() => toggle(c.key)}>
                      {c.header}
                      <Icon
                        name={active && sort.direction === 'asc' ? 'chevronUp' : 'chevronDown'}
                        size={14}
                        className={active ? 'table__sort-icon table__sort-icon--active' : 'table__sort-icon'}
                      />
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={rowClassName?.(row)}>
              {columns.map((c) => (
                <td
                  key={c.key}
                  data-label={typeof c.header === 'string' ? c.header : c.label}
                  className={[c.align === 'end' && 'table__cell--end', c.className].filter(Boolean).join(' ') || undefined}
                >
                  <div className="table__value">{c.render ? c.render(row) : row[c.key]}</div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Previous and next buttons for keyset lists, with the page number announced. */
export function KeysetPagination({ page, hasNext, onPrevious, onNext, label = 'Pages' }) {
  if (page === 1 && !hasNext) return null
  return (
    <nav className="pagination" aria-label={label}>
      <Button variant="secondary" size="sm" icon={<Icon name="chevronLeft" size={16} />} onClick={onPrevious} disabled={page === 1}>
        Previous
      </Button>
      <p className="pagination__status" aria-live="polite">
        Page {page}
      </p>
      <Button variant="secondary" size="sm" onClick={onNext} disabled={!hasNext}>
        Next
      </Button>
    </nav>
  )
}
