# 版本兼容

[English](compatibility.md) · [更新记录](../CHANGELOG.md)

Remote **0.6.6** 已在 **0.4.0-rc.2** 和 **0.3.0-rc.5** 上通过本地双实例验证，自动选路与强制 Relay 两种运行方式均通过。自动模式下 DSH Client 与 Server 浏览器桥都实际协商到 LAN/P2P WebRTC，浏览器工作区顶部显示 `P2P`；强制 Relay 时显示 `Relay`。轮换链接仍会关闭旧的浏览器 WebSocket 并吊销其 HTTP 会话。启用 P2P 需要同时升级自托管 Server 与 Host 插件；只升级 npm 插件包不能改变 Server 桥接方式。下表保留早期验证记录。

Remote **0.6.5** 也在相同的 Harness 版本上通过本地双实例验证。A 的面板连接 B 时，浏览器仍读到 A 的工作区文件；面板退出远程模式后浏览器连接保持在线；轮换链接后旧连接关闭。该版本尚未启用 P2P。

Remote **0.6.3** 使用 DSH **0.4.0-rc.2** 的两个独立 Web 实例完成验证。[DSH 0.3.0-rc.5](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.5) 沿用 0.6.2 的支持与验证结果，本轮未重跑。建议两端使用相同版本的 DSH 和 Remote。依赖声明允许安装的版本不一定都经过实机验证。

Remote **0.6.4** 沿用同一 DSH 兼容基线，并包含浏览器工作区/PWA 稳定性修复。下表的双实例验证在 0.6.3 上完成，0.6.4 未重跑；0.6.4 补丁已通过生产浏览器工作区/PWA 检查和全量单元测试。

| DSH 版本 | Remote 处理方式 | 0.6.3 验证范围 |
| --- | --- | --- |
| 0.4.0-rc.2 | Typert V3、绝对路径的工作区文件定位、工作区环境与资源检查、流式会话搜索、带身份验证的 WebServer 路由、DSH Web 隧道 | 强制中继双向互联；Chromium 中插件授权/设置与紧凑浏览器工作区链接；账号 Host 管理、PWA 安装资源、删除 Host、代理 DSH Web UI、WebSocket 流与 2 MB 上传；工作区/会话/事件/文件/环境/搜索/归档检查 |
| 0.3.0-rc.5 | Typert V3、会话事件分页、工作区作用域、带身份验证的 WebServer 路由 | 沿用 0.6.2 结果（本机 Relay 双向互联、Chromium 登录入口和插件设置、Linux 桌面账号和设备状态）；0.6.3 未重跑 |
| 0.2.x 和 0.1.5–0.1.7 | Typert V3，按版本处理历史、文件和网关差异 | 兼容逻辑测试 |
| 0.1.2 alpha.1–rc.1 | 旧版 Typert 会话分页与事件转换 | 旧接口测试 |
| 0.1.1-rc.2 | Host 提供 ApiProxy 时使用该接口 | 保留适配器 |

V3 指 Remote 会话能力，与 DSH 磁盘上的 V4 会话头相互独立。旧版 Typert 客户端无法打开 V3 Host。Remote 0.4.1 移除的实验性业务 RPC 仍不受支持。跨版本连接仅适配已知差异。

0.6.3 使用已发布的 DSH 0.4.0-rc.2 CLI、全新测试 home 和打包后的 0.6.3 插件运行。两端加载插件、登录同一个本机 Relay-only Server，并交换工作区、会话、会话事件、原生工作区文件、工作区环境检查与替换、流式会话搜索，归档全部会话后切回本地。随后 Host 暴露长期浏览器工作区链接与二维码；Chromium 兑换后显示账号 Host 管理页、Service Worker 与 PWA manifest，通过被代理的 DSH Web 上传 **2 MB** 附件（已知长度与分块两种方式），打开被代理的 DSH WebSocket 流，加载所选 Host 自己的 DSH Web 界面，确认 Remote 只显示当前已连接 Host，并删除该 Host 验证浏览器会话被吊销。[Linux 桌面版 rc.5](https://github.com/ffyfox/dsh-desktop-linux/releases/tag/v0.3.0rc5) 的结果沿用此前轮次。本次未验证直连、DSH 0.4.0 正式版、TUI、真实模型或 Codex App Server。Android 客户端已在 0.6.3 移除，移动端改用浏览器 PWA。复现步骤见[开发指南](development.md)，信任边界见[浏览器工作区](browser-workspace.md)，Codex 的独立要求见[技术说明](codex-remote.md)。
