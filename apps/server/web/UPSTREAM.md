# UI 来源

来源：`deepseek-harness-server/web/src`（用户提供的本地 Server 仓库）。

- `theme.tsx`：沿用上游 ThemeProvider；`ThemeToggle.tsx` 重写为站点的原生按钮与图标。
- `HomePage.tsx`、`DevicesPage.tsx`、`SiteHeader.tsx`、`SiteFooter.tsx`、`icons.tsx` 与 `site.css`：为本仓库参考 ICME 2027 的字体、配色与版式重新设计，不再复用上游页面结构、Ant Design 组件与样式。
- `src/fonts/` 与 `public/fonts/overpass-OFL.txt`：内嵌 Overpass 400 / 500 / 600 / 700，遵循 SIL Open Font License 1.1；中文使用系统 CJK 字体回退。
- `public/icon*.png`：由 `dsh-desktop` 的 1024px 透明源图生成，替换原先的 DeepSeek 鲸鱼图标，与当前 DSH 桌面图标一致；桌面清单使用透明满版 `icon.png` / `icon-192.png` / `icon-512.png`，Android 清单使用 70% 透明安全区的 `icon-192-safe.png` / `icon-512-safe.png`（`purpose: any`，不使用 maskable）。
- `LoginPanel.tsx`、`upstream.css`、`selfhost.css` 已删除；网页端不再提供账号登录。
