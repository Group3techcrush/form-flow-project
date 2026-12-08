import { useId, useRef } from 'react'

/**
 * Tabs with the WAI-ARIA keyboard pattern: arrow keys move between tabs and
 * select them, Home and End jump to the ends, Tab moves into the panel.
 * tabs: [{ id, label, content }]. Controlled with `selected` and `onChange`.
 */
export function Tabs({ tabs, selected, onChange, label }) {
  const base = useId()
  const refs = useRef({})
  const index = Math.max(0, tabs.findIndex((t) => t.id === selected))

  function onKeyDown(event) {
    const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }
    if (!(event.key in moves)) return
    event.preventDefault()
    const next = tabs[(moves[event.key] + tabs.length) % tabs.length]
    onChange(next.id)
    refs.current[next.id]?.focus()
  }

  const current = tabs[index]
  return (
    <div className="tabs">
      <div role="tablist" aria-label={label} className="tabs__list" onKeyDown={onKeyDown}>
        {tabs.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${t.id}`}
            aria-selected={t.id === current.id}
            aria-controls={`${base}-panel-${t.id}`}
            tabIndex={t.id === current.id ? 0 : -1}
            className="tabs__tab"
            onClick={() => onChange(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${base}-panel-${current.id}`} aria-labelledby={`${base}-tab-${current.id}`} tabIndex={0} className="tabs__panel">
        {current.content}
      </div>
    </div>
  )
}
