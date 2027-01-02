# DSH Remote 文档

## 当前仓库边界

本仓库只实现以下内容：

- DeepSeek Harness Plugin（常驻 Host + 本地 Remote 工作区入口，无用户可见的 Client 模式）
- 账号级浏览器工作区/PWA（Host 维护的长期链接、Host 管理页、删除 Host、逐 Host 的 DSH Web 代理与安装入口）
- VS Code Client（账号授权 + Host 信任固定 + rc.2 ApiProxy / v0.1.2 Typert Remote 会话/Prompt）
- `protocol`、`crypto`、`webrtc`、`client-core` 等共享包
- 用于客户端和插件联调的 Mock Host

本仓库另提供 [自部署 Server](../apps/server/README.zh.md)：多账号（环境变量配置种子账号）鉴权、设备注册与凭据、Control/Relay，以及账号级浏览器工作区 Host 管理页和可安装 PWA。网页端不提供登录；Host 用 DSH 的 DeepSeek 账号授权，浏览器只能通过 Host 的长期链接进入。

上游自定义的 Remote Web 会话站点和 Admin 后端仍未纳入本仓库；自部署 Server 的浏览器工作区复用各 Host 自己的 DSH Web 前端，而不是复制上游站点。Android Client 已在 0.6.3 移除，移动端改用浏览器 PWA。

## 权威文档

- [Server 设计说明](server.md)：定义外部 Server 的职责、API、安全边界、数据模型和部署要求；完整站点设计；自部署实现见上述运行文档。
- [浏览器工作区](browser-workspace.md)：账号级链接、Host 选择、PWA 安装、DS 账号授权与 Server 信任边界。
- [Host Plugin 接入指南](plugin-integration.md)：定义账号登录、Host 授权注册、设备凭证轮换、WebSocket 和本地状态隔离要求。
- [Remote Protocol v1](protocol.md)：定义 Host、Server、Client 的线协议，是本仓库 Plugin、Client 和共享协议包的实现依据。
- [产品与功能设计](design/README.md)：定义 Plugin、Client 和共享基础能力。

## 主题说明

- [自动安装指南](installation.zh.md)（[English](installation.md)）：安装命令、Windows 独立运行环境、服务账户、目录配置与卸载。
- [dsh-TUI Remote 使用指南](dsh-tui.md)：介绍 dsh-TUI profile 安装、`/remote` 命令、扫码登录、状态查询、ApiProxy/Typert carrier 兼容与排障。
- [Codex Remote 技术说明](codex-remote.md)：说明 Codex 工作区展示、数据边界、配置、安全限制和当前验证状态。
- [端到端加密](end-to-end-encryption.md)：解释 Noise IK、设备身份固定、密钥生命周期、Server 可见元数据、重放保护与安全边界。
- [网络与传输](network.md)：解释出站连接、Control/Data plane、LAN/P2P/TURN/Relay 选路、NAT、降级、断线恢复与当前验证状态。
- [版本兼容说明](compatibility.zh.md)（[English](compatibility.md)）：记录 Plugin 与各版本 DeepSeek Harness 的 carrier、Session 和 Desktop 兼容范围。
- [配置与 `role` 契约](config-and-role.md)：面向发行版集成者，说明 `role` 的真实作用（**只在连接上**）、配置写回路径与 seed 默认值的存活条件。
- [开发、构建、测试与运维](development.md)：仓库结构、环境、构建命令、单元测试与端到端矩阵、安装/服务端运维与发布入口 —— **新接触项目从这里开始**。
- [不变量与已被采纳的决定](decisions.md)：改动身份、角色、控制开关、恢复阶梯、登录绑定、allowlist 或日志前必读。
- [发布与发版清单](release.md)：包名与归属、五处版本号必须一致、三条硬规则，以及历次发布的实测复盘。
- [验证历史](validation-history.md)：按日期追加的构建、实机结论与尚未完成的验收边界（当前基线摘要见 [decisions.md](decisions.md)）。
- [排查记录](incidents/)：按需阅读的历史排查与验收过程（包含已移除 Android 客户端的历史排查）；其中的**当前约束**已摘要进 [decisions.md](decisions.md)。
- [升级说明](upgrade-0.2.0.md)：从旧版本升级时的行为变化（[0.1.7 说明](upgrade-0.1.7.md)）。

## 阅读路径

- **在 dsh-TUI 中使用 Remote**：先读[dsh-TUI Remote 使用指南](dsh-tui.md)，再按需查看[插件包说明](../packages/plugin/README.md)。
- **安装或使用其他 Plugin 入口**：先读[根 README](../README.md)，再读[插件包说明](../packages/plugin/README.md)。
- **了解 Codex Remote 的实现边界**：先读[Codex Remote 技术说明](codex-remote.md)，需要实现级字段时再查[协议](protocol.md)。
- **了解安全与网络边界**：先读[端到端加密](end-to-end-encryption.md)和[网络与传输](network.md)，需要实现级字段时再查[协议](protocol.md)。
- **实现或审查 Plugin**：读[功能设计](design/plugin/functional-design.md)和[Host 接入指南](plugin-integration.md)。
- **实现外部 Server**：以[协议](protocol.md)为线协议权威，再参考[Server 设计](server.md)。
- **跟踪尚未完成的工作**：读[开发任务](../TODO.md)。
- **改动恢复/Codex/身份行为之前**：先读 [decisions.md](decisions.md) 的《丧失的两种事实，与"用户想要什么"的权威》与 **Validation Baseline**；端到端验收用 `node --import tsx/esm scripts/remote-e2e.mts`（两分钟到半小时，取决于是否含 `slow` 场景，用法见 docs/decisions.md 的 Development 节）。

文档优先级：`protocol.md` 的线协议约束高于示例代码；Server 设计发生变化时必须同步检查协议兼容性和版本号。

2027-01-01 Remote 0.6.6 让 P2P 真正可用：Server 默认启用 WebRTC signaling 与按连接授权的 ICE/TURN 配置；DSH Client 与浏览器工作区 Server 桥都可使用 LAN/P2P/TURN 并回退 Relay；浏览器工作区顶部显示与 DSH Client 一致的连接状态；两端状态栏统一为顶部右侧精简布局，并为原生“后台任务”等控件预留空间，窄屏逐级收缩。随后修复限制 Relay 恢复为一次、回收空闲浏览器桥、处理 DSH Web 会话过期并补强状态轮询。升级需同时更新 Server 与 Host 插件。

2027-01-01 Remote 0.6.5 修复浏览器工作区路由和会话撤销，增加大消息分片、批量传输和后台轮询控制。详见[浏览器工作区](browser-workspace.md)。

2027-01-01 Remote 0.6.5 收尾：重新兑换链接会撤销短会话及其 WebSocket，Host 插件版本变化后重新协商 `framed`，`protocol.md` 同步分片/批量协议与 Remote Web 限额。

2027-01-01 Remote 0.6.4：浏览器工作区连接/PWA 稳定性修复，插件版本升至 0.6.4；README、落地页安装命令与 CHANGELOG/发布说明同步为 0.6.4；PWA 图标统一为透明满版 any（`?v=20261231-6`），不再包含 maskable；全量测试 917 通过 / 3 跳过。
2027-01-01 手机 PWA 图标透明背景：Android 的 manifest 改为返回 `purpose: any` 的透明安全区图标（同一源图居中 70%），不再使用 `maskable`，避免 Edge/Android 把透明区域渲染成黑底；桌面端继续使用满版透明 any 图标。manifest 按 User-Agent 返回并带 `Vary: User-Agent`。
2026-12-31 手机 PWA 自适应遮罩图标：电脑端 any 图标保持满版透明、与当前 DSH 一致；手机端使用的 `purpose: maskable` 改为同一 1024px 透明源图居中缩放到 70% 的透明安全区，避免 Android/Edge 系统遮罩裁掉头饰与肩部。maskable URL 升到 `?v=20261231-4`，any 图标与 favicon 保持 `?v=20261231-3`。
2026-12-31 PWA 启动与图标：PWA 从桌面图标启动时的公开页面导航带 `Sec-Fetch-Site: cross-site`，Server 不再把它当跨站 API 拦截（跨站 API 与兑换仍 403），修复 PWA 启动 `AUTH_INVALID`；Host `ws.read` 每次最多返回 1 MiB，避免 Remote 控制通道超 4 MiB 引发 `RESPONSE_TOO_LARGE` 和 WebSocket 周期重连；PWA 图标改为与当前 DSH 图标一致的透明满版 `?v=20261231-3`。
2026-12-31 浏览器工作区连接与 PWA 修复：WebSocket 单帧上限提升到 32 MiB，生产 Host 心跳容忍 120 秒；DSH 前端两个组合包经 gzip 从约 11.2MB 降到约 3MB，持久浏览器缓存后工作区打开约 1.7 秒；PWA 无会话页可粘贴 Host 链接，图标改为居中版本 `?v=20261231-2`。Host 插件本地已更新，待 0.6.4 分发。
2026-12-31 浏览器应用图标与手机 PWA：图标改用 `dsh-desktop.ico`，manifest/favicon 使用版本参数；账户页可直接安装 PWA。手机端 DSH 卸载后，手机作为纯 PWA 客户端，需先用桌面 Host 的长期链接建立会话。
2026-12-31 0.6.3 发布前微调：GitHub 胶囊文字按 Overpass 字体度量光学居中，Host 管理页 / 无访问页标题降到 32px，产品图重建为 1680×762；npm tarball 已按 0.6.3 打包。
2026-12-31 ICME 2027 风格调整：`/` 与 `/app/remote/` 改用内嵌 Overpass、海军蓝/青蓝、浅蓝渐变首屏卡片、内嵌圆角海军蓝产品面板、白色图标卡片与深海军蓝页脚，替换纯黑产品区；首页产品截图同步更新，亮/暗主题与移动端保留。
2026-12-31 Apple 风格重绘与按钮统一：`/` 与 `/app/remote/` 改为冷灰画布、单一系统蓝、SF Pro、24px 卡片、999px 胶囊按钮、500ms 缓动与真实产品截图，亮/暗与移动端保留；插件工作区弹窗的复制/打开/重新生成按钮统一为 116×36。
2026-12-31 网页登录移除与长期 Host 链接：网页端 DeepSeek 辅助登录和 `/app/login` 已删除；Host 只在本地生成 256 位密钥并向 Server 注册摘要，浏览器通过 `#key=` 长期链接进入，Host 可轮换密钥，账号可在 `/app/remote/` 删除 Host。浏览器打开的 DSH 工作区只显示当前已连接 Host。
2026-12-31 账号级浏览器工作区/PWA：Host 以自身的 Remote Client 身份接入 Host，并把该 Host 的 DSH Web 前端代理到 `/app/remote/<hostId>/`。浏览器只持有 Server 会话；DS token 不离开 Host。Server 因此是这段浏览器腿的受信终止点；Relay Gateway 在插件客户端之间仍只转发密文，loopback 预览也不经该代理。Android Client 在 0.6.3 移除。
2026-09-20 原生侧栏扩展：官方文件树/只读预览、默认开启且可在详细 Remote 设置中关闭的终端，以及受限 loopback HTTP/WebSocket 预览，配置与边界见根 README，线协议见 `protocol.md`。
