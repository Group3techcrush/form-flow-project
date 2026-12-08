import { Icon } from '../components/ui/icons.jsx'
import { setThemeChoice, useTheme } from './theme.js'

/** Switches between light and dark. The label says what a press will do. */
export function ThemeToggle({ className = 'btn btn--ghost btn--icon', onChange }) {
  const { theme } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        setThemeChoice(next)
        onChange?.(next)
      }} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
    </button>
  )
}
