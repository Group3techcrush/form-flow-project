import { useId } from 'react'

const fmt = (n) => new Intl.NumberFormat().format(n)

/** A tiny trend line. Read as a sentence by screen readers ("from 3 to 8, highest 9"). */
export function Sparkline({ values, label, width = 120, height = 32 }) {
  if (!values?.length) return null
  const max = Math.max(...values, 1)
  const step = values.length > 1 ? width / (values.length - 1) : 0
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`).join(' ')
  const summary = `${label}: from ${fmt(values[0])} to ${fmt(values.at(-1))}, highest ${fmt(Math.max(...values))}`
  return (
    <svg className="sparkline" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={summary}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

/**
 * A bar chart in plain SVG. Screen readers get a one sentence summary, and
 * everyone can open the exact numbers as a table. data: [{ label, value }].
 */
export function BarChart({ data, title, unit = 'messages', unitOne = unit.replace(/s$/, ''), height = 180 }) {
  const id = useId()
  const total = data.reduce((n, d) => n + d.value, 0)
  const max = Math.max(...data.map((d) => d.value), 0)
  const top = max > 0 ? data.find((d) => d.value === max) : null
  const summary =
    data.length === 0
      ? `No ${unit} to show.`
      : `${fmt(total)} ${total === 1 ? unitOne : unit} in total across ${data.length} ${data.length === 1 ? 'period' : 'periods'}. ` +
        (top ? `Highest: ${top.label} with ${fmt(top.value)}.` : `No ${unit} in this period.`)

  const width = 600
  const plotTop = 16
  const plotBottom = height - 28
  const slot = data.length ? width / data.length : width
  const barWidth = Math.max(2, Math.min(40, slot * 0.6))
  const scale = (v) => (max > 0 ? (v / max) * (plotBottom - plotTop) : 0)
  // Label a few bars only, so labels never overlap on narrow screens.
  const labelEvery = Math.max(1, Math.ceil(data.length / 6))

  return (
    <figure className="bar-chart" aria-labelledby={`${id}-title`}>
      <figcaption id={`${id}-title`} className="bar-chart__title">
        {title}
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} className="bar-chart__svg" role="img" aria-labelledby={`${id}-summary`}>
        <line x1="0" x2={width} y1={plotBottom} y2={plotBottom} className="bar-chart__axis" />
        {data.map((d, i) => {
          const h = scale(d.value)
          const x = i * slot + (slot - barWidth) / 2
          return (
            <g key={d.label}>
              <rect x={x} y={plotBottom - h} width={barWidth} height={Math.max(h, d.value > 0 ? 2 : 0)} rx="3" className="bar-chart__bar">
                <title>{`${d.label}: ${fmt(d.value)}`}</title>
              </rect>
              {i % labelEvery === 0 && (
                <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" className="bar-chart__label">
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <p id={`${id}-summary`} className="bar-chart__summary">
        {summary}
      </p>
      <details className="bar-chart__details">
        <summary>Show as a table</summary>
        <table className="bar-chart__table">
          <caption className="visually-hidden">{title}</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">{unit[0].toUpperCase() + unit.slice(1)}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.label}>
                <th scope="row">{d.label}</th>
                <td>{fmt(d.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}
