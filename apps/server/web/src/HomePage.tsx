import { useState, type CSSProperties } from 'react'
import { ArrowUpRightIcon, LayersIcon, LockIcon, MonitorIcon } from './icons'
import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'

const REPOSITORY = 'https://github.com/blue-soda/ds-harness-remote'
const DSH_COMMAND = 'dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.5'

const FEATURES = [
  {
    title: '端到端加密',
    description: '工作区内容只在你的设备之间解密。',
    Icon: LockIcon,
  },
  {
    title: '浏览器工作区',
    description: '打开 Host 链接，继续工作。',
    Icon: MonitorIcon,
  },
  {
    title: '多 Host',
    description: '在同一账号下切换电脑。',
    Icon: LayersIcon,
  },
] as const

export function HomePage() {
  const [copied, setCopied] = useState(false)
  const copy = (): void => {
    void navigator.clipboard.writeText(DSH_COMMAND).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    })
  }

  return <div className="site">
    <SiteHeader />
    <main>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-card">
          <p className="eyebrow">DeepSeek Harness Remote</p>
          <h1 id="hero-title">把工作电脑，<br />带在身边。</h1>
          <p className="hero-subtitle">在手机或另一台电脑上，继续 DeepSeek Harness 里的工作。</p>
          <div className="hero-actions">
            <button type="button" className="button button-primary" onClick={copy}>
              {copied ? '已复制' : '复制安装命令'}
            </button>
            <a className="text-link" href={REPOSITORY} target="_blank" rel="noreferrer">
              GitHub <ArrowUpRightIcon />
            </a>
          </div>
          <p className="hero-command"><code>{DSH_COMMAND}</code></p>
        </div>
      </section>

      <section className="showcase" aria-labelledby="showcase-title">
        <div className="showcase-panel">
          <p className="eyebrow eyebrow-on-dark">Browser Workspace</p>
          <h2 id="showcase-title"><span>所有主机，</span><span>一个入口。</span></h2>
          <p className="showcase-subtitle">打开 Host 链接，继续 DeepSeek Harness。</p>
          <div className="product-frame">
            <img src="/product-remote.webp" alt="DSH Remote 主机管理界面" width={1120} height={508} decoding="async" />
          </div>
        </div>
      </section>

      <section className="features" aria-labelledby="features-title">
        <header className="section-head">
          <p className="eyebrow">Features</p>
          <h2 id="features-title">简单、私密、随时可用。</h2>
          <p className="section-subtitle">从连接到继续工作，只需要一个 Host 链接。</p>
        </header>
        <div className="feature-grid">
          {FEATURES.map(({ title, description, Icon }, index) => <article
            key={title}
            className="feature-card"
            style={{ '--i': index } as CSSProperties}
          >
            <span className="feature-icon" aria-hidden="true"><Icon /></span>
            <h3>{title}</h3>
            <p>{description}</p>
          </article>)}
        </div>
      </section>
    </main>
    <SiteFooter />
  </div>
}
