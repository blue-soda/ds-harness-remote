# 版本兼容

[English](compatibility.md) · [更新记录](../CHANGELOG.md)

Remote **0.6.2** 使用官方 [DSH 0.3.0-rc.5](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.5) 的两个独立 Web 实例完成验证。建议两端使用相同版本的 DSH 和 Remote。依赖声明允许安装的版本不一定都经过实机验证。

| DSH 版本 | Remote 处理方式 | 0.6.2 验证范围 |
| --- | --- | --- |
| 0.3.0-rc.5 | Typert V3、会话事件分页、工作区作用域、带身份验证的 WebServer 路由 | 本机 Relay 双向互联、Chromium 登录入口和插件设置、Linux 桌面账号和设备状态 |
| 0.2.x 和 0.1.5–0.1.7 | Typert V3，按版本处理历史、文件和网关差异 | 兼容逻辑测试 |
| 0.1.2 alpha.1–rc.1 | 旧版 Typert 会话分页与事件转换 | 旧接口测试 |
| 0.1.1-rc.2 | Host 提供 ApiProxy 时使用该接口 | 保留适配器 |

V3 指 Remote 会话能力，与 DSH 磁盘上的 V4 会话头相互独立。旧版 Typert 客户端无法打开 V3 Host。Remote 0.4.1 移除的实验性业务 RPC 仍不受支持。跨版本连接仅适配已知差异。

[Linux 桌面版 rc.5](https://github.com/ffyfox/dsh-desktop-linux/releases/tag/v0.3.0rc5) 已验证现有登录、设备上线、主机列表和状态推送。两个 Web 实例在强制中继和自动选路两轮中均使用 Relay。本次未验证直连、DSH 0.3.0 正式版、TUI、Android 实机、真实模型或 Codex App Server。复现步骤见[开发指南](development.md)，Codex 的独立要求见[技术说明](codex-remote.md)。
