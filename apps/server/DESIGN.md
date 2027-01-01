# Self-hosted Server UI

## Overview

仅适用于 `apps/server/web/src`。界面由 `HomePage`（landing）和 `DevicesPage`（Host 管理）组成；Host 本身仍通过 `/app/remote/<hostId>/` 使用各自的 DSH Web UI。网页端不提供登录，浏览器只能从 Host 插件生成的长期链接进入，或使用已经建立且仍然有效的浏览器会话。

## Visual direction

参考 [ICME 2027](https://2027.ieeeicme.org/) 的字体、配色与版式节奏，但不复制其标志、照片、插画或文字内容。以海军蓝 `#182a54` 为主色、青蓝 `#0d7f96` / `#1593ab` 为辅助色，画布 `#f7f9fc`、卡片 `#ffffff`、正文 `#1b1718`、辅助文字 `#5d6b7e`。首屏使用浅蓝渐变与半透明白色卡片，产品区改为内嵌的圆角海军蓝面板，特性区使用白色卡片，页脚为深海军蓝；不再使用纯黑满屏区或冷暖硬切。深色模式使用 `#0a1526` 画布、`#12233d` 卡片、`#67c7d8` 青蓝与 `#1b8aa3` 主按钮；支持系统偏好、手动切换与 `localStorage` 记忆。

## Typography

- 全站：`Overpass`（400 / 500 / 600 / 700，随站内打包，SIL OFL 1.1，见 `web/public/fonts/overpass-OFL.txt`）；中文回退 `PingFang SC` / `Noto Sans SC` / `Microsoft YaHei`。
- 首屏标题 56px / 700 / `-0.03em`，Host 管理页 / 无访问页标题 32px / 700，区块标题 38px / 700，卡片标题 20-22px / 600。
- 正文 17px / 1.6，辅助文字 14-15px；eyebrow 为 12px / 700 / `0.16em` 大写并带一条短横线。
- Overpass `@font-face` 设置 `ascent-override:100%`、`descent-override:25%`、`line-gap-override:0%`（与 ICME 2027 一致），使 12px 标签及胶囊按钮内的文字在视觉上垂直居中。
- 标题与短句使用 `text-wrap: balance`，正文使用 `text-wrap: pretty` 减少孤字。
- 命令使用 SF Mono / 系统等宽字体。

## Layout

- 顶部导航高 64px，白色 86% 透明、18px 模糊与 1px 蓝灰线；左侧为 `DSH Remote` 双色字标，右侧为 GitHub 海军蓝胶囊按钮与主题开关。
- `HomePage`：浅蓝渐变首屏与半透明白色卡片（eyebrow、标题、副标题、胶囊主按钮、GitHub 文本链接、安装命令）；内嵌 32px 圆角海军蓝产品面板（eyebrow、标题、产品截图）；三个带线性图标的能力卡片；深海军蓝页脚。
- `DevicesPage`：eyebrow、页面标题与在线计数；三列 Host 卡片（960px 以下两列、640px 以下单列）；底部删除确认；深海军蓝页脚。
- 无 Host、会话过期或链接失效时显示白色圆角卡片式文字引导，不提供登录入口。
- 页面最大宽度 1080px，容器内边距 24px，卡片内边距 28-36px。

## Components

- 按钮：999px 全圆角、最小高度 44px、15px / 600；主按钮海军蓝填充、白色文字与柔和阴影，hover 上浮 1px，active 缩放 .98；暗色模式的主按钮改用青蓝。灰色与红色按钮只用于次级与危险操作。
- 卡片：20px 圆角、1px 蓝灰描边、`0 8px 24px rgba(24,42,84,.06)` 静止阴影与 `0 18px 40px rgba(24,42,84,.12)` hover 阴影；过渡 500ms `cubic-bezier(0.25,0.1,0.25,1)`。
- 产品截图：`public/product-remote.webp`（1680×762，由本地 Host 管理页的真实布局截图生成），置于白色 16px 圆角框中，是 landing 的唯一产品媒体。
- 浏览器应用图标：由 `dsh-desktop` 的 1024px 透明源图生成。桌面端使用满版透明的 `icon.png` / `icon-192.png` / `icon-512.png`（`?v=20261231-3`）；Android 的 manifest 使用同一源图居中缩放到 70% 的透明安全区 `icon-192-safe.png` / `icon-512-safe.png`（`?v=20261231-5`，`purpose: any`），避免 Android/Edge 的 maskable 处理把透明背景涂黑或裁掉人物。manifest 按 `User-Agent` 返回并带 `Vary: User-Agent`，不再引用 maskable 图标；旧 `icon-maskable-512.png` 保留用于兼容已缓存清单。账户页注入 manifest 与 Service Worker 注册，可直接安装 PWA。已安装的旧 PWA 需卸载重装刷新图标。
- 无会话的账号页显示“需要 Host 链接”，并提供 Host 链接/密钥输入框；独立运行的 PWA 如果与浏览器不共享会话，也在同一页粘贴一次 Host 链接。兑换成功后跳转到 `/app/remote/` 的 Host 管理页。
- 全部使用原生 React 组件与手写 CSS（`site.css`）；遵循 `prefers-reduced-motion`。页脚不再保留原作者署名。
- 浏览器工作区插件弹窗的“复制链接 / 在浏览器中打开 / 重新生成”统一为 116×36px、12px 字号、8px 圆角。
