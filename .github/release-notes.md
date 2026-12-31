## Remote 0.6.3 · 浏览器工作区与 PWA

本版新增账号级**浏览器工作区**，并移除 Android 客户端。桌面插件和 VS Code 客户端继续使用现有 Remote 链路。

- **浏览器工作区（PWA）**：Host 的 Remote 面板把长期链接和二维码收在一个紧凑按钮后。Host 在本地生成 256 位密钥，只向 Server 注册 SHA-256 摘要；浏览器打开链接后进入 `/app/remote/`，可安装为 PWA，并在该账号下的 Host 之间切换。所选 Host 自己的 DSH Web 前端通过 Relay 加载，DeepSeek token 不进入浏览器。
- **不提供网页登录**：`/app/login` 已移除并跳转到 `/app/remote/`，浏览器只能通过 Host 链接进入。Host 仍使用 DSH 当前已登录的 DeepSeek 账号完成授权。
- **Host 管理**：`/app/remote/` 可以删除 Host，删除会从账号移除设备、立即断开连接并吊销其浏览器会话；页面不再有退出登录按钮。在浏览器打开的 DSH 工作区中，Remote 面板只显示“已连接 <Host> Host”，不再提供其他 Host 的入口。
- **重新生成链接**：插件可轮换 Host 密钥，旧链接及由它打开的浏览器会话随即失效。
- **Host DSH Web 隧道**：Host 在本地用 DSH 启动 token 换取 DSH Web Cookie，注入 loopback Origin，移除 `Set-Cookie`，经现有 Noise 通道转发 HTTP 与 WebSocket。Server 为每个账号/Host 保存一个隐藏的 `Remote Web` 身份，作为浏览器腿的受信桥接点。
- **大文件上传**：DSH 文件/图片上传改用流式 HTTP 请求转发；超过 1 MiB 或长度未知的请求不再先读入内存，Server 请求超时提高到 10 分钟。双实例测试经浏览器桥上传 2 MB 附件（已知长度与分块两种方式）。
- **安全修正与侧栏状态**：账号密码变更会吊销该账号的长期浏览器会话；Host 链接轮换和 Host 删除都会吊销来源会话；修复 WebSocket `send` 回调把成功误判为错误的问题；修复设置保存和 Host 授权时设备名被系统 hostname 覆盖的问题。
- **Server 界面与文档**：参考 ICME 2027 的字体、配色与版式重绘 `/` 与 `/app/remote/`（内嵌 Overpass、海军蓝/青蓝、浅蓝渐变首屏卡片、内嵌圆角海军蓝产品面板、白色图标卡片与深海军蓝页脚），保留亮/暗主题与移动端并移除原作者署名；首页产品截图同步更新。同时修正顶部 GitHub 胶囊文字的光学垂直居中，并把 Host 管理页与无访问页标题缩小到 32px。插件工作区弹窗的复制/打开/重新生成按钮统一为同一尺寸。补齐长期链接、Host 删除、反向代理上传限制和 0.6.3 验证文档。
- **Android 移除**：Android 客户端、CI/发布 APK 任务、Android 截图与专用文档已删除。移动端入口是浏览器 PWA；VS Code 客户端保留。

浏览器工作区链接是长期 bearer 凭据：密钥只保存在 Host，Server 只保存摘要；任何拿到完整链接的人都能进入该账号的 Host 管理页，直到 Host 轮换密钥或账号删除 Host。浏览器会话有效期为 30 天，并会随轮换、删除 Host、Host 重新授权或账号密码变更而失效。

### 升级 / Upgrade

```sh
dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.3
```

桌面版将命令中的 `--profile web` 换成 `--profile desktop`，并使用桌面版配套的 DSH CLI。安装后重启对应的 DSH 实例。离线分发可将命令中的包名和版本换为下载的插件包路径。浏览器扩展 ZIP 仍是独立启动器；Android 不再发布 APK。

For Desktop, use its bundled CLI and replace `--profile web` with `--profile desktop`. Restart the affected DSH instance. To install the release archive, replace the package specifier with the local path to the downloaded tarball. The browser extension ZIP remains a separate launcher. No Android APK is published.

### English

Remote 0.6.3 adds an account-level **browser workspace** and removes the Android client.

- **Browser workspace (PWA)**: the Host's Remote panel keeps its long-lived link and QR code behind a compact button. The Host generates a 256-bit key locally and registers only its SHA-256 digest; opening the link enters `/app/remote/`, which can be installed as an app and switches between Hosts in that account. The selected Host's own DSH Web frontend is loaded through Relay; the DeepSeek token never enters the browser.
- **No web login**: `/app/login` is gone and redirects to `/app/remote/`; a browser enters only through a Host link. Hosts still authorize with the DeepSeek account DSH is already using.
- **Host management**: `/app/remote/` can remove a Host from the account, disconnect it immediately and revoke browser sessions opened from its link. The page no longer has a logout button. Inside a browser workspace, the Remote panel shows only “Connected to <Host> Host” and no other Host picker.
- **Link rotation**: the plugin can rotate the Host key; the old link and the browser sessions it opened stop working.
- **Host DSH Web tunnel**: the Host exchanges its local DSH launch token for a DSH Web cookie, injects a loopback Origin, strips `Set-Cookie` and forwards HTTP and WebSocket frames over the existing Noise channel. The Server stores one hidden `Remote Web` identity per account/Host as the trusted bridge for the browser leg.
- **Streamed uploads**: DSH file/image uploads use streaming HTTP forwarding; bodies larger than 1 MiB or of unknown length are not buffered first, and the Server request timeout is ten minutes. The two-instance smoke test uploads 2 MB attachments through the browser bridge with known and chunked lengths.
- **Security fixes and sidebar state**: changing an account password revokes its long-lived browser sessions; rotating a Host link or deleting a Host revokes the sessions from that link; the WebSocket send callback no longer treats success as an error; the configured device name is no longer overwritten with the OS hostname during settings updates or Host authorization.
- **Server UI and docs**: redesigned `/` and `/app/remote/` in an ICME 2027-inspired style (bundled Overpass, navy/teal palette, pale-blue hero card, inset rounded navy product panel, white icon cards and a deep-navy footer), keeping light/dark themes and mobile layout while removing the original-author credit; the landing product screenshot was refreshed. The header GitHub label is now optically centered and the Host manager and access-required titles are reduced to 32px. The browser workspace dialog's copy, open and regenerate buttons now share one size. Documented long-lived links, Host removal, reverse-proxy upload limits and the 0.6.3 verification.
- **Android removal**: the Android client, its CI/release APK jobs, screenshots and dedicated docs are gone. The browser PWA is the mobile entry point; the VS Code client remains.

The browser workspace link is a long-lived bearer credential: the key stays on the Host and the Server stores only its digest. Anyone with the full link can enter that account's Host manager until the Host rotates the key or the account deletes the Host. Browser sessions last 30 days and are revoked by key rotation, Host deletion, Host re-authorization or an account password change.

### 验证范围 / Verification

2026-12-31 使用 DSH **0.4.0-rc.2** 的已发布 CLI 和全新测试 home 运行打包后的 0.6.3 插件。两个独立的 Web 实例通过 Relay 双向连接并完成工作区、会话、事件、原生文件、环境、流式搜索和归档检查。Host 暴露长期浏览器工作区链接与二维码后，Chromium 验证了紧凑入口、账号 Host 管理页、Service Worker、PWA manifest、被代理的 DSH WebSocket、2 MB 附件上传以及所选 Host 自己的 DSH Web 界面；在浏览器工作区中 Remote 只显示当前 Host，删除该 Host 后浏览器会话被吊销。另有本地 Server + Playwright 检查首页与主机页的 ICME 2027 风格（内嵌 Overpass、海军蓝/青蓝、浅蓝首屏卡片、内嵌海军蓝产品面板与白色卡片）、亮暗主题、移动端、产品截图、删除确认和 `/app/login` 重定向；smoke 断言弹窗内复制/打开/重新生成按钮均为 116×36。生产部署后，公网首页与 Host 管理页的 ICME 2027 风格、首页产品图、`/app/login` 302、无会话访问提示、长期 Host 链接、Host 管理页、删除确认（仅打开后取消）与 Host 工作区状态均实测通过；生产未执行删除 Host 或重新生成链接。DSH 0.3.0-rc.5 的支持沿用 0.6.2 的结果，本轮未重跑。未验证直连、DSH 0.4.0 正式版、TUI、真实模型或 Codex App Server。Android 客户端已移除。

The 0.6.3 run used the released DSH **0.4.0-rc.2** CLI with a fresh test home and the packed 0.6.3 plugin. Two isolated Web profiles connected in both directions through Relay and covered Workspaces, Sessions, events, native files, environments, streamed search and archive-all. After the Host exposed its long-lived browser workspace link and QR code, Chromium verified the compact entry, the account Host manager, Service Worker, PWA manifest, the proxied DSH WebSocket, a 2 MB attachment upload and the selected Host's own DSH Web UI. Inside the browser workspace the Remote panel showed only the connected Host, and deleting that Host revoked the browser session. A local Server + Playwright pass also checked the ICME 2027-inspired style (bundled Overpass, navy/teal palette, pale-blue hero card, inset navy product panel and white cards), light/dark themes, mobile layout, the product screenshot, the delete confirmation and the `/app/login` redirect; the smoke test asserts that the dialog's copy, open and regenerate buttons all measure 116×36. After production deployment, the ICME 2027-inspired style of the public landing page and Host manager, the landing product image, the `/app/login` 302, the no-session access prompt, the long-lived Host link, the Host manager, the delete confirmation (opened and cancelled) and the browser workspace state were verified; production Host deletion and link rotation were not exercised. DSH 0.3.0-rc.5 support is retained from 0.6.2 and was not re-run. Direct connections, the final DSH 0.4.0 release, TUI, a real model provider and a live Codex App Server were not verified. The Android client was removed.
