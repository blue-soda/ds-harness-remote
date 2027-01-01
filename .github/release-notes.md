## Remote 0.6.4 · 浏览器工作区与 PWA 稳定性

本版修复浏览器工作区的连接、首次加载和 PWA 入口/图标问题；DSH 兼容基线仍为 `0.4.0-rc.2`。

- **传输稳定性**：Server 与 Host 插件的 WebSocket 单帧上限提高到 32 MiB；Host 的 Remote Web 队列提高到 64 MiB / 65536 条，单次 `ws.read` 最多返回 1 MiB，空闲关闭改为 10 分钟。1 MiB 批次确保每个 Remote RPC 响应低于 4 MiB 安全通道上限，消除 `RESPONSE_TOO_LARGE` 造成的 DSH 连接周期重连。新增 `remote-web.ws.closed` 日志用于定位关闭原因。
- **加载速度**：DSH 前端静态资源保留浏览器的 `Accept-Encoding`，由 Host 以 gzip 返回大型客户端组合包；immutable HTTP 缓存让后续打开不再重新下载，缓存后打开工作区约 1.7 秒。
- **PWA 入口**：已安装但独立存储没有会话的 PWA 可在 `/app/remote/` 粘贴 Host 链接；Server 允许 PWA 顶层文档导航带 `Sec-Fetch-Site: cross-site`，跨站 API 与 Host 链接兑换仍返回 403。Remote Web 页面内的 Remote 状态读取改用 unary 轮询。
- **图标**：桌面和 Android 使用同一套透明满版图标（`?v=20261231-6`），manifest 不再包含 `maskable`，避免 Android/Edge 把透明区域渲染成黑底，并保持手机与电脑端人物大小一致。
- **版本**：插件与 npm 包版本提升为 0.6.4，本机 Host 已更新。DSH `0.4.0-rc.2` 兼容性沿用 0.6.3 双实例基线，本轮未重跑双实例 smoke；生产浏览器工作区/PWA 检查与全量单元测试（**917 通过 / 3 跳过**）通过。

### 升级 / Upgrade

```sh
dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.4
```

桌面版将命令中的 `--profile web` 换成 `--profile desktop`，并使用桌面版配套的 DSH CLI。安装后重启对应的 DSH 实例。离线分发可将命令中的包名和版本换为下载的插件包路径。

For Desktop, use its bundled CLI and replace `--profile web` with `--profile desktop`. Restart the affected DSH instance. To install the release archive, replace the package specifier with the local path to the downloaded tarball.

### English

Remote 0.6.4 fixes browser-workspace connection, first-load and PWA entry/icon issues; the DSH compatibility baseline remains `0.4.0-rc.2`.

- **Transport stability**: the Server and Host plugin WebSocket frame limit rises to 32 MiB; the Host Remote Web queue becomes 64 MiB / 65536 messages with 1 MiB `ws.read` batches and a 10-minute idle timeout. The 1 MiB batch keeps each Remote RPC response below the 4 MiB secure-channel limit and removes the `RESPONSE_TOO_LARGE` reconnect loop. New `remote-web.ws.closed` logs report the close cause.
- **Load speed**: static DSH frontend assets keep the browser's `Accept-Encoding`, and the Host returns the large client bundles with gzip. Immutable HTTP caching avoids redownloading them; a cached workspace opens in about 1.7 seconds.
- **PWA entry**: an installed PWA without a shared session can paste its Host link at `/app/remote/`; public PWA document navigations may carry `Sec-Fetch-Site: cross-site`, while cross-site APIs and Host-link redemption still return 403. Remote status inside the proxied page uses the unary RPC.
- **Icons**: desktop and Android use the same transparent full-bleed icons (`?v=20261231-6`); the manifest no longer contains `maskable`, avoiding Android/Edge's black background behind transparent areas and keeping the phone character the same size as on desktop.
- **Version**: the plugin and npm package are 0.6.4 and the local Host has been updated. DSH `0.4.0-rc.2` compatibility is retained from the 0.6.3 two-instance baseline; the two-instance smoke was not re-run, while production browser-workspace/PWA checks and the full unit suite (**917 passed / 3 skipped**) passed.
