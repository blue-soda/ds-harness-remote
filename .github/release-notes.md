## Remote 0.6.5 · 浏览器、PWA 与 DSH 工作区一致性

- 选择 Host A 后，即使 A 的 Remote 面板切换到 B，浏览器和 PWA 仍访问 A。面板断开连接不再中断其他设备对 A 的访问。
- 重新生成、撤销或再次兑换链接时，Server 同步断开被替换会话在各 Host 上的 WebSocket。单个请求超时只清理该请求。
- Server 和 Host 协商双向分片，支持最多 32 MiB 的 WebSocket 消息；Host 插件版本变化后会重新协商。连续小消息合并发送，队列按连接及进程限流。
- 静态资源和已知长度的大文件上传按最多 512 KiB 合并传输。浏览器工作区前台每 6 秒读取状态，后台暂停，返回前台立即刷新。

升级命令：`dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.5`。桌面版把 `--profile web` 换成 `--profile desktop`，安装后重启对应的 DSH 实例。请同时更新自部署 Server 和 Host 插件。旧版 Host 可继续使用原有传输方式，但不支持新的分片协议。

## Remote 0.6.5 · Browser and PWA workspaces

- Browser tabs and PWAs stay on the selected Host when its own Remote panel connects to another device or disconnects.
- Rotating or revoking a link, or redeeming it again, closes the replaced session's active WebSockets across Hosts. A single RPC timeout leaves unrelated requests connected.
- Updated Servers and Hosts negotiate fragmentation for WebSocket messages up to 32 MiB and re-negotiate it when the Host plugin version changes, batch small writes and bound queues. Static assets and large known-length uploads use batches up to 512 KiB.
- Browser status checks pause in hidden tabs and resume on return.

Upgrade both the self-hosted Server and the Host plugin to enable the new transport. For Desktop, use `dsh plugin --profile desktop add -w @blue-soda/dsh-remote@0.6.5`; for Web, use `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.5`. Restart the affected DSH instance. Older Hosts retain the original message limits.
