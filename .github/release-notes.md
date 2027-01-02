## Remote 0.6.6 · 真正的 P2P 与浏览器工作区连接状态

- 自托管 Server 默认启用 WebRTC signaling，按 Client 请求、Server 支持与 Host 能力协商本次可用的 LAN/P2P/TURN 传输。只走 Relay 的旧 Client 保持原有行为。
- 新增 `DSH_SERVER_WEBRTC=off`、`DSH_SERVER_STUN_URLS`、`DSH_SERVER_TURN_URLS`、`DSH_SERVER_TURN_USERNAME`、`DSH_SERVER_TURN_CREDENTIAL`、`DSH_SERVER_WEBRTC_FALLBACK_TIMEOUT_MS`。TURN 仅在配置了 `turn:`/`turns:` URL 时启用。
- `connect.accepted` 携带 `transports` 与 `availableTransports`。Client 会跳过 Host 不支持或本次未请求的路径；已回退到 Relay 时不再重复建链；direct 失败后只有在链路确实协商了 TURN 时才继续尝试 TURN。
- Server 的浏览器桥不再强制 Relay：它会加载 werift 并尝试 P2P，不可用时回退 Relay。链路意外断开后的恢复先用 Relay，下一次新建连接再尝试 P2P。
- 浏览器工作区顶部显示连接状态：`LAN`、`P2P`、`TURN`、`Relay`、连接中/重连中/离线，并可展开查看线路、WebRTC 与字节计数。浏览器仍通过 HTTPS/WSS 连接 Server；P2P 是 Server 到 Host 的桥接链路，DSH Client 的 P2P 则是 Client 到 Host 的连接。
- DSH Client 与浏览器工作区的连接状态栏统一为同一套顶部右侧精简布局：图标、Client/工作区、Host、模式和锁图标（悬停提示加密范围）；右侧为 DSH 原生“后台任务”等控件预留空间。窄屏依次隐藏前缀、Host、锁图标和模式文字，手机宽度下保留可点击的状态点；文字与原生标题、后台任务等控件保持垂直对齐，完整说明仍在展开面板中。

升级命令：`dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.6`。桌面版把 `--profile web` 换成 `--profile desktop`，安装后重启对应的 DSH 实例。**请同时更新自部署 Server 和 Host 插件**；npm 包只包含插件，只更新插件无法启用 P2P。网络切换时的安全行为是关闭受影响的连接、快速用 Relay 重建安全通道后由 UI 重新打开 stream，不会在旧连接上静默改道或重放结果未知的操作。

## Remote 0.6.6 · Working P2P and browser-workspace connection status

- The self-hosted Server enables WebRTC signaling by default and negotiates the intersection of Client-requested, Server-supported and Host-advertised transports. Older Clients that advertise only Relay keep the relay-only behavior.
- New `DSH_SERVER_WEBRTC=off`, `DSH_SERVER_STUN_URLS`, `DSH_SERVER_TURN_URLS`, `DSH_SERVER_TURN_USERNAME`, `DSH_SERVER_TURN_CREDENTIAL` and `DSH_SERVER_WEBRTC_FALLBACK_TIMEOUT_MS`. TURN is enabled only when a `turn:`/`turns:` URL is configured.
- `connect.accepted` carries `transports` and `availableTransports`. Clients skip paths the Host did not advertise or this attempt did not request, keep an established Relay fallback instead of rebuilding it, and try TURN after a direct failure only when the link negotiated TURN.
- The Server's browser bridge no longer forces Relay: it loads werift and attempts P2P, falling back to Relay when unavailable. After an unexpected close, recovery uses Relay first and P2P is retried on the next fresh connection.
- The browser workspace shows connection status at the top: `LAN`, `P2P`, `TURN`, `Relay`, connecting/reconnecting/offline, with an expandable route and WebRTC details plus byte counts. The browser still reaches the Server over HTTPS/WSS; P2P applies to the Server-to-Host bridge, while a DSH Client's P2P is its own Client-to-Host link.
- The DSH Client and browser-workspace status bars share one compact, right-anchored layout: icon, Client/workspace, Host, mode and a lock icon whose tooltip explains the encryption. It reserves space for DSH's native session/background-job controls. Narrow screens drop the label, Host, lock and mode text in turn, leaving a clickable status dot at phone widths; the bar stays vertically aligned with the native header controls, and the expandable panel keeps the full explanation.

Upgrade both the self-hosted Server and the Host plugin to enable P2P. For Desktop, use `dsh plugin --profile desktop add -w @blue-soda/dsh-remote@0.6.6`; for Web, use `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.6`. Restart the affected DSH instance. The npm package contains only the plugin. On network changes, the safe behavior is to close the affected connection, quickly rebuild the secure channel over Relay and let the UI reopen streams; it never silently switches an existing Noise connection or replays a mutation with an unknown result.
