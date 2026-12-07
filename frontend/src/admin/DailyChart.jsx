import { formatCount, formatDay } from './format.js'

// Close to the rendered desktop width, so 12px text in the SVG stays about 12px on screen.
const W = 840
const H = 170
const PAD = { top: 16, right: 8, bottom: 28, left: 8 }
const GAP = 6
const RADIUS = 4

/** Bar with rounded top corners, anchored flat on the baseline. */
function barPath(x, y, w, h) {
  const r = Math.min(RADIUS, w / 2, h)
  const base = y + h
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`
}

/**
 * Messages per day for the last 14 days: one series, one colour, hover
 * titles on every bar, and the same numbers available as a table.
 */
export default function DailyChart({ daily }) {
  const max = Math.max(1, ...daily.map((d) => d.count))
  const innerW = W - PAD.left - PAD.right
  const innerH = H - PAD.top - PAD.bottom
  const slot = innerW / daily.length
  const barW = slot - GAP
  const total = daily.reduce((n, d) => n + d.count, 0)
  const busiest = daily.reduce((best, d) => (d.count > best.count ? d : best), daily[0])
  const labelled = new Set([0, Math.floor((daily.length - 1) / 2), daily.length - 1])
  const summary =
    total === 0
      ? 'No messages in the last 14 days.'
      : `${formatCount(total)} messages in the last 14 days. Busiest day: ${formatDay(busiest.date)} with ${formatCount(busiest.count)}.`

  return (
    <section className="admin-panel admin-chart" aria-labelledby="chart-title">
      <div className="admin-chart__head">
        <h2 id="chart-title" className="admin-panel__title">
          Messages per day
        </h2>
        <p className="admin-muted">Last 14 days</p>
      </div>
      <svg className="admin-chart__svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        <line className="admin-chart__baseline" x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} />
        {daily.map((d, i) => {
          const h = d.count === 0 ? 0 : Math.max(3, (d.count / max) * innerH)
          const x = PAD.left + i * slot + GAP / 2
          const y = H - PAD.bottom - h
          const label = `${formatDay(d.date, undefined, { weekday: 'short', day: 'numeric', month: 'short' })}: ${formatCount(d.count)} ${d.count === 1 ? 'message' : 'messages'}`
          return (
            <g key={d.date} className="admin-chart__day">
              <title>{label}</title>
              {/* Full height hit area, larger than the bar, so hovering is easy. */}
              <rect className="admin-chart__hit" x={x - GAP / 2} y={PAD.top} width={slot} height={innerH} />
              {h > 0 && <path className="admin-chart__bar" d={barPath(x, y, barW, h)} />}
              {d.count === max && d.count > 0 && (
                <text className="admin-chart__value" x={x + barW / 2} y={y - 4} textAnchor="middle">
                  {formatCount(d.count)}
                </text>
              )}
              {labelled.has(i) && (
                <text className="admin-chart__label" x={x + barW / 2} y={H - 8} textAnchor="middle">
                  {formatDay(d.date)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <p className="admin-chart__summary">{summary}</p>
      <details className="admin-chart__table">
        <summary>Show as a table</summary>
        <table className="admin-table admin-table--compact">
          <caption className="admin-visually-hidden">Messages per day, last 14 days</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Messages</th>
            </tr>
          </thead>
          <tbody>
            {daily.map((d) => (
              <tr key={d.date}>
                <td>{formatDay(d.date, undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</td>
                <td>{formatCount(d.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}
