import type { ReactNode } from 'react'
import { ArrowUpRightIcon } from './icons'
import { ThemeToggle } from './ThemeToggle'

const REPOSITORY = 'https://github.com/blue-soda/ds-harness-remote'

export function SiteHeader({ actions }: { actions?: ReactNode }) {
  return <header className="site-header">
    <div className="site-header-inner">
      <a className="brand" href="/" aria-label="DSH Remote 首页">
        <span className="brand-primary">DSH</span>
        <span className="brand-accent">Remote</span>
      </a>
      <nav className="site-header-actions" aria-label="站点">
        {actions}
        <a className="nav-cta" href={REPOSITORY} target="_blank" rel="noreferrer">
          GitHub <ArrowUpRightIcon />
        </a>
        <ThemeToggle />
      </nav>
    </div>
  </header>
}
