const REPOSITORY = 'https://github.com/blue-soda/ds-harness-remote'

export function SiteFooter() {
  return <footer className="site-footer">
    <div className="site-footer-inner">
      <div className="site-footer-intro">
        <a className="site-footer-brand" href="/" aria-label="DSH Remote 首页">
          <span>DSH</span><span>Remote</span>
        </a>
        <p>在手机或另一台电脑上，继续 DeepSeek Harness 里的工作。</p>
      </div>
      <nav className="site-footer-links" aria-label="页脚">
        <a href={REPOSITORY} target="_blank" rel="noreferrer">GitHub</a>
        <span>MIT License</span>
      </nav>
    </div>
    <div className="site-footer-base">
      <span>DeepSeek Harness Remote</span>
      <span>端到端加密 · 浏览器工作区</span>
    </div>
  </footer>
}
