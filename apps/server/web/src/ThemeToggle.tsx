import { useColorTheme } from './theme'
import { MoonIcon, SunIcon } from './icons'

export function ThemeToggle() {
  const { colorTheme, toggleColorTheme } = useColorTheme()
  const nextTheme = colorTheme === 'light' ? 'dark' : 'light'
  const label = nextTheme === 'dark' ? '切换到深色模式' : '切换到浅色模式'
  return <button
    type="button"
    className="icon-button theme-toggle"
    aria-label={label}
    title={label}
    onClick={toggleColorTheme}
  >
    {nextTheme === 'dark' ? <MoonIcon /> : <SunIcon />}
  </button>
}
