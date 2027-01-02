# 验证历史

按日期追加的验证记录（当时的构建、测试与实机结论）。**当前基线**摘要见 [development.md](development.md) 的
Validation Baseline 小节；这里保留过程与当时的口径，便于回溯"某个结论是哪次验证得出的"。

### 2027-01-01 Remote 0.6.6

- 自部署 Server 默认启用 WebRTC signaling。`connect.request` 计算 Client 请求、Server 支持与 Host capability 的交集；`connect.accepted` 注入 `transports` / `availableTransports`；只走 Relay 的连接不转发 SDP/ICE；新增 `GET /api/v1/turn/credentials`，只有该连接的 Client 与 Host 可获取，且只在协商到 TURN 时下发 TURN 凭据。
- DSH Client 跳过 Host 不支持或本次未请求的路径；direct 失败后仅在协商到 TURN 时再试 TURN；已经回退到 Relay 后不再拆除重建。Server 浏览器桥改为加载 werift 并按 `LAN → P2P → TURN → Relay` 尝试；链路意外关闭后的恢复固定使用 Relay。被代理 DSH 页面注入 `dsh-remote-link-status`，浏览器工作区顶部显示与 DSH Client 一致的模式与重连状态。
- 排查测试时发现 werift 0.24.4 在未配置 STUN 时仍会隐式查询 `stun.l.google.com`；本机多网卡环境下每个 ICE 传输会等待 5 秒 STUN 超时，令 8 秒协商窗口边缘失败。共享 werift 工厂现在在没有 STUN 配置时清除这个隐式 server，只收集 host candidate；回归测试覆盖空列表、仅 TURN 与显式 STUN 三种情况。修复后本机 DataChannel 连接从约 6 秒降到约 0.6 秒，连续多帧测试约 0.4 秒。
- `pnpm -r check`、`pnpm -r build`、插件包校验通过；`pnpm -r test` **945 通过、3 跳过**（Crypto 7、Protocol 236、browser 1、webrtc 64、client-core 41、vscode 13、Server 83、Plugin 500 / 3 跳过）。新增协议 hints、Server signaling/ICE 权限、浏览器状态、werift 隐式 STUN、桥恢复、DSH Web 会话续期、状态超时与共享标签回归用例。
- 最终打包 `artifacts/release/blue-soda-dsh-remote-0.6.6.tgz`（统一状态栏、桥恢复与垂直对齐修复后的 SHA256 `cd70b341bf0d080fd3282998bda2f7c3d0ab503a5d9f37d92cd3a7f1bc1f470b`，内含 0.6.6）。DSH Client 与浏览器工作区的连接状态栏统一为顶部右侧精简布局，为 DSH 原生“后台任务”等控件预留空间；状态栏保留图标、标签、Host、模式和锁图标，窄屏逐级收缩到可点击状态点。
- UI 修复前的本地双实例 smoke（DSH 0.4.0-rc.2）：强制 Relay 与 `--auto` 均通过。强制 Relay 时 DSH Client 与浏览器桥都显示 `Relay`；自动模式 DSH Client 为 `LAN`、浏览器桥为 `P2P`，浏览器顶部 `data-connection-mode` 为 `P2P`。面板双向连接、浏览器固定、轮换链接关闭旧 WebSocket、PWA 独立上下文、2 MB 两种上传、Host DSH Web UI 与删除 Host 撤销均通过。
- UI 修复前的本地双实例 smoke（DSH 0.3.0-rc.5）：强制 Relay 与 `--auto` 均通过，模式断言与 0.4.0-rc.2 一致；`session/searchStream` 按版本条件跳过。
- UI 修复只涉及连接状态栏布局；修复后的构建通过插件 check/build，并在生产浏览器工作区的 1440–320 像素宽度下验证状态栏内容与左侧会话标题、右侧原生 SessionPanelToggle 均无重叠，锁图标和详情面板正常。DSH Client 与浏览器工作区共用同一套头部结构与媒体查询，浏览器工作区完成了自动化几何断言。没有重新运行四组本地 smoke。
- 状态栏垂直对齐修复（2027-01-02）：窄屏下状态栏原用 `top:8px`，比 DSH 原生标题与 SessionPanelToggle 的垂直中心高 3px；宽屏的 `top:12px` 也偏低 1px。统一改为 `top:11px` 后，760–360 像素宽度复测状态栏内容、原生标题和原生控件的垂直中心均为 25px，且无横向重叠。
- 后续修复（2027-01-02）：浏览器桥的 Relay 恢复只尝试一次，下一次连接重新尝试自适应路径；桥在没有任何 HTTP 请求或 WebSocket 后空闲一分钟会被回收。链路状态诊断读取共享并限制 2 秒，超时先返回基础统计；状态轮询支持超时与前台恢复。Host 插件在并发请求间共享 DSH Web 会话交换，HTTP 401 时只对非流式 GET/HEAD 自动续期并重试一次，不重放上传或写请求。DSH Client 与浏览器工作区在重连时隐藏过期线路。
- 本机没有可用的 TURN 服务，TURN 转发路径只验证了配置门控，未验证经 TURN 的真实连接；未验证跨地域 P2P、真实手机或真实网络切换。启用 P2P 需同时更新 Server 与 Host 插件。
- 生产部署（2027-01-02）：生产 Server 源码已与提交 `3aba25a` 对齐（根版本 0.6.6），重新构建并重启；Server 测试 80/80 通过。Host 插件通过 `plugin_manager` 更新到包含统一状态栏的 0.6.6 构建；生产浏览器工作区顶部状态与详情面板验证通过。Host 插件 HMR 使现有浏览器桥掉线后，Server 按设计以 Relay 恢复；下一次新建桥接才会再次尝试 P2P。测试 web profile 已更新到同一构建并重启，远端连接自动恢复。npm 0.6.6 仍未发布。
- 生产更新（2027-01-02，后续）：Server 源码已同步到最新提交 `6a987ea` 并重新构建、重启，Server 测试 83/83 通过；Host 插件更新到包含桥恢复与会话续期修复的 0.6.6 构建；生产浏览器工作区页面、状态栏和详情面板复验通过。测试 web 使用同一构建重启，远端连接自动恢复为 LAN。npm 0.6.6 仍未发布。

### 2027-01-01 Remote 0.6.5

- 本地双实例测试发现同一设备退出 Client 角色时会连带断开 Host 链路。修复后，面板切回本地不影响浏览器，轮换链接会关闭旧会话的 WebSocket 并拒绝其后续 HTTP 请求。DSH 0.3.0-rc.5、0.4.0-rc.2 双实例均通过。
- 32 MiB 二进制消息及跨分片 UTF-8 文本通过本地 WebSocket 回环测试。5 MiB 静态文件的本机对照实验中，普通 64 KiB 读取路径调用 93 次，Remote Web 合并后调用 10 次，均返回 5,242,880 字节。该结果只比较调用次数。
- 评审修改前：全量测试 926 通过、3 跳过。Server、插件已本地构建，未发布。
- 评审收尾（同日）：`browser-access/redeem` 在替换 cookie 时同时删除 8 小时短会话并撤销其活动 WebSocket；`forwardBrowserMessages.stop()` 恢复因背压暂停的 socket；`RemoteWebBridge` 在 Host 插件版本变化后重新探测 `framed`。新增 Server 回归测试 3 个、插件 loopback 流式响应测试 1 个；`docs/protocol.md` 补齐 `framed`、`ws.sendBatch`、`ws.read.more`、Remote Web 限额和隧道固定约束；发布说明恢复升级命令。
- 最终验证：`pnpm -r check` / `pnpm -r test` 均 **exit 0**：Crypto **7**、Protocol **234**、browser **1**、webrtc **62**、client-core **41**、vscode **13**、Server **76**、Plugin **496 通过 / 3 跳过**，合计 **930 通过 / 3 跳过**。Server 与插件构建、`verify-version-sync`、`verify-dsh-plugin` 通过；重新打包 `artifacts/release/blue-soda-dsh-remote-0.6.5.tgz`（SHA256 `f5257485597287095a6997941edc975ad7b4e86e99c80293c52c2aa9b652fc2a`，内含 0.6.5）。
- 最终本地双实例 smoke（DSH 0.4.0-rc.2，强制 Relay，使用最终 Server 构建与 0.6.5 tarball）：通过。浏览器固定、轮换链接关闭旧 WebSocket 并拒绝旧 HTTP 会话、移动端 PWA 独立上下文的持久 cookie 隔离、2 MB 附件两种上传、Host DSH Web UI 与状态、删除 Host 后的连接和会话撤销均通过。
- 最终本地双实例 smoke（DSH 0.3.0-rc.5，强制 Relay，使用最终 Server 构建与 0.6.5 tarball）：通过。覆盖面板双向连接、浏览器固定、轮换撤销、移动端 PWA、Host 管理和两种上传；该版本的 `session/searchStream` 检查按脚本版本条件跳过，不宣称验证了流式搜索。
- DSH 0.4.0-rc.2 `--auto` smoke 重跑通过，输出显示自动选路为 Relay；首轮在浏览器工作区被 DSH 首次“开始使用”引导层挡住点击，已在 `scripts/dsh-local-smoke.mjs` 中按需关闭该引导层，复验通过。这是测试 UI 时序问题，不是 0.6.5 协议回归。

2027-01-01 Remote 0.6.4 图标满版与版本升级：

- 手机端透明 `any` 图标在 Android/Edge 上不再被安全区裁切，但 70% 安全区让手机图标人物比电脑端小；最终桌面与 Android 共用同一套满版透明 `icon-192.png` / `icon-512.png`（`?v=20261231-6`），manifest 不再按 `User-Agent` 分叉、不包含 maskable。手机重装 PWA 后人物大小与电脑端一致；旧的 `icon-*-safe.png` 与 `icon-maskable-512.png` 仍作为静态资源保留，用于兼容已缓存清单。
- 插件版本从 0.6.3 提升到 0.6.4：根/插件 `package.json`、两份 `dsh-plugin.json`、`packages/plugin/src/version.ts` 全部为 0.6.4；`verify-version-sync` 与 `verify-dsh-plugin` 通过。重新构建并打包 `artifacts/release/blue-soda-dsh-remote-0.6.4.tgz`（SHA256 `dc4adb1dfd7f74b6d767212ab7f90a5e561c8fe6bcdb081f8c05fc321f736d3e`，内含 0.6.4 版本与 README）；本机 Desktop profile 已替换为 0.6.4 构建并通过 HMR 重载，生产 Host 上报 0.6.4。
- 用户面版本同步：README/README.zh.md、`packages/plugin/README.md`、`docs/dsh-tui.md` 与落地页安装命令改为 0.6.4；CHANGELOG 与 `.github/release-notes.md` 增加 0.6.4；兼容性文档说明 0.6.4 沿用 0.6.3 的 DSH 0.4.0-rc.2 双实例基线，本轮未重跑双实例 smoke。
- 验证：`pnpm -r check` / `pnpm -r test` 均 **exit 0**：Crypto 7、Protocol 234、browser 1、webrtc 62、client-core 41、vscode 13、Server 67、Plugin 492 通过 / 3 跳过，合计 **917 通过 / 3 跳过**。生产 Server 的桌面与 Android manifest 均返回 `/icon-192.png?v=20261231-6`、`/icon-512.png?v=20261231-6`，Host 在线 0.6.4；npm 0.6.4 尚未发布。

2027-01-01 手机 PWA 图标透明背景修复（本轮）：

- 手机 PWA 使用 v4 `maskable` 图标时，Android/Edge 的 maskable 处理把透明安全区背景渲染成黑色。`remoteWebManifest` 现在按 `User-Agent` 返回不同图标集合：桌面端继续使用满版透明 `icon-192.png` / `icon-512.png`（`?v=20261231-3`）；Android 使用同一 1024px 透明源图居中缩放到 70% 的 `icon-192-safe.png` / `icon-512-safe.png`（`?v=20261231-5`），`purpose` 全部为 `any`，清单中不再有 `maskable`。manifest 响应新增 `Vary: User-Agent`。旧 `icon-maskable-512.png` 文件保留用于兼容已缓存清单。
- 生产验证：桌面 UA 清单返回 v3 满版 any 图标；Android UA 清单返回 v5 安全区 any 图标；两者均带 `Vary: User-Agent`，且都不含 maskable；安全区图标 512 内容包围盒 `(77, 77, 435, 435)`、透明角点为 0；Host 在线。全量 `pnpm -r check` / `pnpm -r test` 均 **exit 0**：Server 68、Plugin 492 通过 / 3 跳过，合计 **918 通过 / 3 跳过**；Server 与插件构建通过。
- 手机需要删除旧 PWA 后重新安装才能拿到 Android 新清单/图标；电脑端 PWA 图标不需要重装。

2026-12-31 手机 PWA 自适应图标遮罩修复（本轮）：

- 电脑端 v3 透明满版图标与当前 DSH 图标一致；手机端（Edge/Android）使用 `purpose: maskable` 图标时会套用系统自适应遮罩，满版图标的头饰与肩部被裁掉。`icon-maskable-512.png` 改为同一 1024px 透明源图居中缩放到 **70%** 的透明安全区，`icon.png` / `icon-192.png` / `icon-512.png` 保持满版透明。manifest 的 maskable URL 升到 `?v=20261231-4`，any 图标与 favicon 保持 `?v=20261231-3`。
- 生产验证：manifest 中 maskable 指向 `v4`，文件为 512 RGBA，alpha bbox `(77, 77, 435, 435)`（内容占 70%）；any 图标仍为 v3 满版图。Server 66 项测试与构建通过；重启后 Host 在线。手机需要删除旧 PWA 后重新安装才能刷新桌面图标，电脑端 PWA 图标不需要重装。

2026-12-31 PWA 启动、WebSocket 读取批次与透明满版图标（本轮）：

- PWA 启动 `AUTH_INVALID`：Nginx 日志显示 Android 端的 `GET /app/remote/` 为 **403**，同一时段 `GET /api/v1/auth/me` 为 **200**；403 响应体是 `AUTH_INVALID`。安装后的 PWA 从桌面图标启动时，顶层导航带 `Sec-Fetch-Site: cross-site`，被 Server 的全局跨站检查拦截；普通浏览器打开 Host 链接不带该头。Server 现允许公开页面（`/`、`/app`、`/app/login`、`/app/remote/`）的顶层文档导航带该头；`/api/v1/auth/me` 与 `POST /api/v1/auth/browser-access/redeem` 的跨站请求仍返回 403。生产 curl 验证：带 cross-site 与不匹配 Origin 的 `/app/remote/` 返回 200，跨站 API/redeem 为 403。
- WebSocket 响应上限：新增 `remote-web.ws.closed` 日志后，生产日志显示 Android 端 `api/remote.mux` 反复因 `pump-failed / RESPONSE_TOO_LARGE` 关闭。原因是 Host 的 `ws.read` 一次最多返回 64 MiB 的排队消息，超过 Remote 控制通道 4 MiB 的单条消息上限。现在队列保持 **64 MiB / 65536 条**、空闲关闭 **10 分钟**，每次 `ws.read` 最多返回 **1 MiB**；重跑工作区实测 WebSocket 1 个连接、0 次断开、0 次错误，日志不再出现新的 `RESPONSE_TOO_LARGE`。同时修复了慢网络下 Host 侧 WebSocket 队列只允许 256 条/空闲 60 秒导致的主动断开。
- 图标：PWA 图标从白底、84% 内容的 v2 改为使用 `dsh-desktop` 的 1024px 透明源图 `customize/assets/icon.png`，保留透明背景与满版人物，与当前 DSH 桌面图标一致；`icon.png`（256）、`icon-192.png`、`icon-512.png` 与 `icon-maskable-512.png` 均由该源图缩放，maskable 不再使用 70% 安全区白底。manifest 与 favicon 版本升到 `?v=20261231-3`。生产验证四张图均返回 200，RGBA 透明背景，alpha 包围盒覆盖整个画布；页面 favicon/apple-touch-icon 也指向 v3。已安装的旧 PWA 需卸载重装刷新图标。
- 验证与范围：Server **66** 项测试、Plugin loopback **11** 项测试通过；全量 `pnpm -r check` / `pnpm -r test` 均 **exit 0**：Crypto 7、Protocol 234、browser 1、webrtc 62、client-core 41、vscode 13、Server 66、Plugin 492 通过 / 3 跳过，合计 **916 通过 / 3 跳过**。Server 与插件构建通过；生产 Server 已重启，`/health` 正常。Host 插件仍以本地 0.6.3 构建安装，分发给其他 Host 需要后续 0.6.4；仓库改动尚未 commit/push。

2026-12-31 浏览器工作区连接稳定性、PWA 链接入口与静态资源压缩（本轮）：

- 连接：Server BFF 与 Host 插件的浏览器/DSH WebSocket 单帧上限从 2 MiB 提高到 **32 MiB**，Host 侧队列从 8 MiB 提高到 64 MiB；生产 Server 的 `DSH_SERVER_PEER_TIMEOUT_MS` 从 45000 调到 **120000**。此前浏览器工作区停在上传插件包阶段，DSH 主连接曾在 20.5 秒的 6.9MB 包传输期间因 `heartbeat-timeout` 离线；长会话超过 2 MiB 的帧也会触发 1009 断开。修复后生产 Host 保持在线，实测 WebSocket 1 个连接、0 次断开、0 次错误。
- 6.9MB 包分析：DSH 0.4.0-rc.2 的 Web 页面预加载两个客户端插件组合包。核心 UI 组合包 **57 个模块 / 7,052,073 字节**，主要是 `dsh-client-ui-primitives`（1.50MB）、`dsh-client-ui-conversation`（716KB）、`dsh-cordis-client-runner`（543KB）、`dsh-client-ui-chat`（528KB）、`dsh-client-ui-plugin-manager`（471KB）、`dsh-client-ui-workspace`（291KB）和 `dsh-client-ui-settings-models`（290KB）。第二个组合包 **40 个模块 / 约 4.2MB**，主要是 `dsh-api-remotes`（1.34MB）、`dsh-client-ui-schedule`（630KB）、`dsh-client-ui-trajectory`（381KB）和 `dsh-deepseek-chat-import`（303KB）；我们的 `@blue-soda/dsh-remote` 客户端约占 220KB。两者都是 DSH 前端代码，不是会话历史。会话历史仍由 `history-policy.ts` 按 50/30/20/12/6/3/1 条分页加载，单条加密消息上限 4 MiB。
- 压缩与缓存：Server 对 `/plugins/`、`/assets/` 等静态资源转发浏览器 `Accept-Encoding`，Host 插件保留该值；文档 HTML 与 API 仍强制 identity 以便注入。实测核心包 **7,052,073 → 1,989,079 字节**（约 32.5s → 8.5s），第二个包 **4,307,190 → 1,034,684 字节**（约 25.0s → 7.5s）。两个包都带 `Cache-Control: public, max-age=31536000, immutable`；持久化浏览器 profile 首次打开 9,291ms、第二次 1,726ms，全新浏览器上下文首次打开 16,051ms，均为 gzip 响应。
- PWA：无会话的 `/app/remote/` 现在提供 Host 链接/密钥输入框；生产 Playwright 验证了空输入禁用、无效输入提示、粘贴完整 Host 链接后兑换成功并进入“主机”页。manifest 的三个图标均带 `?v=20261231-2` 并返回 `200 image/png`；图标重新由 `dsh-desktop.ico` 生成，普通图标内容占 84%、maskable 占 70%，内容包围盒在 512 画布上中心为 (255.5, 255.5)。已安装的旧 PWA 需要卸载重装才能稳定刷新图标；如果独立运行环境不共享浏览器会话，需要在 PWA 里粘贴一次 Host 链接。
- 状态流：把 Remote Web 页面内的 `/ds-harness-remote/status.events` 改为相对路径后，代理链路无法在合理时间内返回 SSE 响应头，会占住一个请求。最终改为 Host 插件检测到 `dsh-remote-host-id` 时跳过 EventSource，直接使用 unary `status` 轮询；本地 DSH 页面仍使用 SSE。最终生产检查没有 `status.events` 请求、没有失败请求、没有控制台错误，页面显示“已连接 <Host> Host”。
- 构建与测试：`pnpm -r check` **exit 0**；`pnpm -r test` **exit 0**：Crypto 7、Protocol 234、browser 1、webrtc 62、client-core 41、vscode 13、Server 64、Plugin **492 通过 / 3 跳过（50 个文件）**。Plugin 本轮新增 `remote-web-headers.test.ts` 3 个用例与状态流关闭流式回退用例 1 个；`werift` 协商用例本轮通过。Server 构建、插件构建与打包、生产 Server 重启与 `/health` 均通过。本轮未重跑本地双实例 smoke。
- 部署范围：生产 Server 已包含本轮全部 Server 改动（32 MiB WebSocket 单帧、心跳配置、Host 链接表单、图标 v2、静态资源 `Accept-Encoding` 转发）。本机 Desktop profile 已替换为包含 Host 插件改动（32 MiB 单帧、队列 64 MiB、静态资源保留编码、Remote Web 状态轮询）的本地构建，并通过 HMR 重新加载。Host 插件版本仍为 0.6.3，npm 上的 0.6.3 是较早构建；分发给其他 Host 需要后续发布 0.6.4。仓库本轮改动尚未 commit/push。

2026-12-31 浏览器应用图标与手机 PWA 入口（本轮）：

- 图标：使用用户指定的 `/home/sakakibara/Workspace/dsh-desktop/assets/bin/dsh-desktop.ico` 的 256px 画面生成 `apps/server/web/public/icon.png`（256）、`icon-192.png`、`icon-512.png` 与 `icon-maskable-512.png`（80% 安全区、白底）。manifest 与页面 favicon 使用 `?v=20261231` 版本参数；已安装的 PWA 需要卸载重装才能稳定刷新图标。
- PWA：账户页由 Server 注入 manifest 与 Service Worker 注册，可直接安装；生产验证账户页 HTML 含 manifest 与注册脚本，manifest 中三个图标均返回 `200 image/png`，`navigator.serviceWorker.ready` 的 scope 为 `https://sakakibara.ink:8443/app/remote/` 且已有 controller，favicon 指向 `/icon.png?v=20261231`。Server check / build / 64 个测试通过，生产构建、重启与 `/health` 正常。
- 手机：用户确认手机端 DSH 已卸载；生产 Server 上手机 Host（Android、0.6.3）离线且没有 `browserAccessHash`，账户的 24 个浏览器会话全部来自桌面 Host。手机现在是纯 PWA 客户端：`/app/remote/` 的 start_url 不带 Host key，必须先用桌面 Host 的长期链接（桌面 DSH 的 Remote 面板中查看二维码/链接）在手机 Chrome 中打开并建立 30 天会话，然后从该账户页安装/打开 PWA；PWA 图标就会是新图标。手机旧 Host 条目属于已卸载的 DSH，可在 Host 管理页删除，避免误点离线条目。手机端 DSH 已不在，因此手机 Host 的浏览器工作区按钮不再适用。
- 范围：本轮只改 Server 的图标、manifest/favicon 和文档，Host 插件与 npm 0.6.3 包不受影响。生产 Server 已包含改动；仓库 main/tag 仍停在 `a1008e4`，本轮改动尚未 commit/push。

2026-12-31 0.6.3 发布前微调与 npm 打包（本轮）：

- GitHub 胶囊：保留 36px 几何居中，给 Overpass 四个字重增加 `ascent-override:100%`、`descent-override:25%`、`line-gap-override:0%`（与 ICME 2027 一致）。生产 2x 截图实测文字墨迹中心从 61 调到 63（胶囊中心 64），箭头中心 64.5，`安装应用 / GitHub / 主题` 三个控件中心均为 32px。插件弹窗的复制 / 打开 / 重新生成按钮仍为 116×36。
- 标题与产品图：Host 管理页标题与“需要 Host 链接”无访问页标题从 44px / 40px 降到 32px（移动端 28px）；`public/product-remote.webp` 按新标题重新生成（2160×980 原图缩到 1680×762），首页图片尺寸改为 1120×508。`apps/server/DESIGN.md`、`docs/development.md`、`CHANGELOG.md`、`.github/release-notes.md` 同步更新；`CHANGELOG.md` 的 0.6.3 标题改为 `0.6.3 - 2026-12-31`。
- 构建与检查：`pnpm --filter './packages/**' -r build`、`pnpm -r check`、`NODE_ENV=production pnpm -r build`、`node scripts/verify-dsh-plugin.mjs`、`git diff --check` 均通过；Server 64 个测试通过。`pnpm -r test` 中 Protocol **234**、Server **64**、browser **1**、webrtc **62**、client-core **41**、vscode **13** 通过；Plugin **486 通过 / 3 跳过 / 2 失败**。失败的是 `werift-rtc.test.ts` 两个 WebRTC DataChannel 协商用例（8s 超时）：本机物理网卡地址为 CGNAT `100.64.198.190`，按设计被排除，只剩 `192.168.196.1`、`198.18.0.1` 两个虚拟网卡候选。该测试在正常私网下此前通过，本次没有改动 WebRTC 代码；这属于发布 CI 的环境边界。
- npm 发布准备：`packages/plugin` 版本 0.6.3；重新打包 `artifacts/release/blue-soda-dsh-remote-0.6.3.tgz`（SHA256 仍为 `ddcfb9457ae20f2ce7c8fff423ce58e02b9496dc296b5a2c98ccc0ec496165d8`，约 996K）。包内版本 0.6.3、README 与工作树一致，仍包含 116×36 按钮 CSS。npm registry 在本环境不可达（`npm whoami` / `npm view` 报 `ECONNRESET`），因此无法在本机核对登录状态或 0.6.3 是否已存在；发布前需在可访问 registry 的终端确认。npm 包只包含 Host 插件，Server 浏览器页面不随 npm 发布，已单独部署。
- 生产部署与验证：Server 重新构建、64 个测试通过并重启，Host 在线；生产 Playwright 通过首页 / Host 管理页的 Overpass、配色、32px 标题、1680×762 产品图、亮暗主题、移动端、PWA manifest 配色、`/app/login` 302、旧认证端点 404、无会话访问卡片、Host 管理页与删除确认（仅打开后取消）。独立 Host 工作区验证通过长期链接进入并显示“已连接当前 Host”。截图：`/home/sakakibara/Workspace/tmp/prod-ui/header-install-actions-fixed.png`、`production-icme-home-light.png`、`production-icme-home-dark.png`、`production-icme-home-mobile.png`、`production-icme-remote-light.png` 等。
- 本轮未 commit / push。发布前需提交全部改动，包括 `packages/plugin/dist/index.js` 与 `packages/plugin/dist/client.github.js`；否则 Release 工作流的 `git diff --exit-code` 预构建校验会失败。推荐推送 tag 让 CI 完成 npm、GitHub Packages、浏览器扩展与 GitHub Release；仅手动发布 npm 时使用 `npm publish artifacts/release/blue-soda-dsh-remote-0.6.3.tgz --access public`。

2026-12-31 ICME 2027 风格调整（本轮）：

- 视觉参考：[ICME 2027](https://2027.ieeeicme.org/) 的字体、配色与版式节奏，未复制其标志、照片、插画或文字内容。主体改为内嵌 Overpass（400 / 500 / 600 / 700，SIL OFL 1.1）、海军蓝 `#182a54`、青蓝 `#0d7f96` / `#1593ab`、冷灰蓝 `#f7f9fc` 画布；首屏为浅蓝渐变与半透明白色卡片；原来的纯黑产品区替换为内嵌 32px 圆角海军蓝面板；特性区加入三个带线性图标的白色卡片；页脚改为深海军蓝。亮/暗主题、移动端与 `prefers-reduced-motion` 保留，中文回退系统 CJK 字体。
- 字体与安全：`Overpass-*.woff2` 放在 `apps/server/web/src/fonts/` 并由构建输出到 `/assets/`，授权文件在 `apps/server/web/public/fonts/overpass-OFL.txt` 并可由 `/fonts/overpass-OFL.txt` 访问。CSP 新增 `font-src 'self'`；Server 的静态白名单与 PWA manifest 配色同步更新。未引入新的运行时依赖。
- 构建与测试：`pnpm -r test` 与 `pnpm -r check` **exit 0**；Protocol **234 通过 / 7 文件**、Server **64 通过 / 6 文件**、Plugin **488 通过 / 3 跳过 / 49 文件**；Server 构建通过并输出四个 Overpass 字重。`git diff --check` 通过。
- 产品图与页面元数据：`public/product-remote.webp` 由新的 Host 管理页布局重新生成（1680×762，约 30 KB）；首页图片尺寸同步为 1120×508。PWA manifest、`theme-color`、诊断页与离线页配色更新；`theme.tsx` 在切换主题时同步更新 `theme-color`。
- 本地视觉检查（Playwright + 本地 Server）：Overpass 400 / 600 / 700 加载、CSP 字体授权、亮色画布、暗色画布、海军蓝主按钮与 999px 圆角、内嵌渐变海军蓝产品面板、深海军蓝页脚、1680×762 产品图、Host 管理页与删除确认、无会话访问卡片、320px / 390px 无横向溢出均已验证。截图位于 `/home/sakakibara/Workspace/tmp/icme-ui/`。
- 本地双实例 smoke（DSH **0.4.0-rc.2**、打包后的 0.6.3 插件、全新测试目录）：Host / Client 登录与状态流、双向 Relay 工作区 / 会话 / 事件 / 文件 / 搜索 / 归档、紧凑弹窗入口与复制 / 打开 / 重新生成按钮 **116×36** 断言、浏览器链接登录、Host 管理页、Service Worker、PWA manifest、2 MB 上传、被代理 DSH WebSocket 均通过；最后加载 Host 自己的 DSH Web UI 时，DSH 客户端模块 `@deepseek-ai/dsh-typert-registry` 加载失败（“Failed to load plugins”），本轮三次本地复跑均在同一阶段出现。该失败发生在 DSH 自身客户端模块加载，不是本次 CSS/CSP 或 Server 代理改动；上一轮也偶发过同一错误并曾复跑通过。生产环境上的同一 Host 工作区已单独验证成功。
- 生产部署与验证：同步到 `sakakibara-ink`，远端 Node **22.23.3** 上 Server 构建与 **64** 个测试通过，重启后 `/health` 正常，Host 0.6.3 在线；响应头包含 `font-src 'self'`。生产 Playwright 验证了首页与 Host 管理页的 Overpass 500 加载、海军蓝/青蓝配色、亮暗主题、产品图、PWA manifest 颜色、`/app/login` 302、旧认证端点 404、无会话访问卡片、Host 管理页与删除确认（仅打开后取消）。独立工作区验证通过长期 Host 链接正常点击并加载 Host DSH Web UI，Remote 显示“已连接当前 Host”且不再显示其他 Host 入口；Host 的状态流 `/ds-harness-remote/status.events` 返回 404 后插件按设计回退到轮询，属于预期。截图位于 `/home/sakakibara/Workspace/tmp/prod-ui/`（`production-icme-*.png`）。
- 生产未执行删除 Host 或重新生成链接。本轮只更新 Server 的浏览器页面、字体与文档；Host 插件与 0.6.3 tarball 未改动（SHA256 仍为 `ddcfb9457ae20f2ce7c8fff423ce58e02b9496dc296b5a2c98ccc0ec496165d8`），因此不需要再次安装 Host 插件或操作 Host 链接。上一轮的 Apple 风格条目保留为历史，当前基线以本轮 ICME 2027 风格为准。

2026-12-31 Apple 风格重绘与插件弹窗按钮统一（本轮）：

- 版本与构建：版本仍为 `0.6.3`，`pnpm -r test`、`pnpm -r check`、Server 构建与插件打包均通过。最终插件 tarball 为 `artifacts/release/blue-soda-dsh-remote-0.6.3.tgz`（约 996K），SHA256 为 `ddcfb9457ae20f2ce7c8fff423ce58e02b9496dc296b5a2c98ccc0ec496165d8`。
- 测试：Protocol **234 通过 / 7 文件**、Server **64 通过 / 6 文件**、Plugin **488 通过 / 3 跳过 / 49 文件**。`scripts/dsh-local-smoke.mjs` 新增断言：浏览器工作区弹窗中“复制链接 / 在浏览器中打开 / 重新生成”的渲染边界必须全部为 **116×36**。使用 DSH **0.4.0-rc.2** 与全新测试目录重跑本地双实例 smoke **exit 0**，覆盖紧凑入口、长期链接、PWA、Service Worker、2 MB 上传、被代理的 DSH WebSocket、Host 状态和删除 Host 后的会话吊销。
- 插件弹窗：`packages/plugin/src/client.ts` 将复制、打开、重新生成、刷新与确认按钮统一为 `116×36px`、`box-sizing:border-box`、12px 字号、500 字重、8px 圆角与不换行；尺寸不再随文字长度变化。插件已安装到当前 Desktop profile 并通过 HMR 重新加载。
- Apple 风格 UI：`/` 与 `/app/remote/` 使用 `#f5f5f7` 画布、`#ffffff` 卡片、`#1d1d1f` 正文、`#86868b` 辅助文字与唯一强调色 `#0071e3`；SF Pro / 系统字体栈；80px 与 56px 紧字距标题；48px 磨砂顶栏；24px 卡片、32px 内边距与 999px 胶囊按钮；500ms `cubic-bezier(0.25,0.1,0.25,1)`；不使用渐变或装饰插画。保留亮/暗主题、移动端与 `prefers-reduced-motion`，并移除原作者署名。
- 首页产品区：新增 `apps/server/web/public/product-remote.webp`（1680×814，约 22 KB），由真实布局的假 Host 界面截图生成；首页在黑底产品区展示该图，Server 静态资源白名单与 `/app/remote/` 管理页、删除确认、无访问页同步改为 Apple 风格。
- 本地视觉检查：Playwright 检查 `/` 与 `/app/remote/` 的亮/暗主题、移动端、产品图加载、删除确认、无会话“需要 Host 链接”页与 `/app/login` 重定向。截图位于 `/home/sakakibara/Workspace/tmp/apple-ui/`。
- 生产部署与验证：同步到 `sakakibara-ink`，远端 Node **22.23.3** 上 Server 构建与 **64** 个测试通过，重启服务后 `/health` 正常，`/product-remote.webp` 返回 `200 image/webp`。生产 Playwright 检查了亮色画布 `rgb(245,245,247)`、深色画布 `rgb(0,0,0)`、主按钮 `rgb(0,113,227)` 与 `999px` 圆角、SF Pro 字体栈、无渐变、桌面与移动端无横向溢出、产品图加载、`/app/login` 302、`/api/v1/auth/providers` 与旧票据端点 404、无会话访问提示、长期 Host 链接、Host 管理页、删除确认（仅打开后取消）以及 Host 工作区只显示当前已连接 Host。截图位于 `/home/sakakibara/Workspace/tmp/prod-ui/production-home-light.png`、`production-home-dark.png`、`production-home-mobile.png`、`production-remote-light.png`、`production-remote-dark.png`、`production-remote-delete.png`、`production-remote-mobile.png` 与 `production-host-workspace.png`。
- 生产未执行删除 Host 或重新生成链接，避免影响正在使用的 Host；这两条路径由 Server 用例与本地 smoke 覆盖。上一轮条目中的暖纸/衬线视觉已被本轮 Apple 风格取代，其链接、网页登录移除和 Host 管理功能结论保持有效。

2026-12-31 浏览器工作区持久链接、网页登录移除与界面重绘（本轮）：

- 版本与构建：根/插件版本仍为 `0.6.3`，五处版本一致；`pnpm --filter './packages/**' -r build`、`pnpm --dir packages/plugin build`、`pnpm --filter @dsh-remote/server build` 与插件打包通过。生产插件 tarball SHA256 为 `3dd20e33aa72032697f336fdc705fc978420ada2ed337a21572a1fe4236d925e`。
- 测试：`pnpm -r test` 与 `pnpm -r check` **exit 0**；Protocol **234 通过 / 7 文件**、Server **64 通过 / 6 文件**、Plugin **488 通过 / 3 跳过 / 49 文件**。新增覆盖：Host 链接摘要注册与重复摘要冲突、链接兑换、密钥轮换与会话吊销、Host 删除并断开实时连接、旧的无来源浏览器会话在重载时失效、`/app/login` 重定向、本地浏览器密钥权限与轮换。
- 网页登录移除：删除 `deepseek-web.ts` 及 22 个专用用例、`/app/login` 登录页、`/api/v1/auth/providers`、DeepSeek 网页登录与回调状态、`deepseekDeviceId`、`LoginPanel` 及 `/app/remote/` 退出按钮。生产入口只挂载 Host 的 DeepSeek 授权；账号密码、注册码和 OAuth 端点仅作为测试/互操作替身保留。
- 持久链接：Host 在本地生成 256 位密钥（`browser-access.key`，`0600`），只向 Server 注册 SHA-256 摘要；链接形如 `/app/remote/#key=...`，可长期重复使用，打开时刷新 30 天 HttpOnly 会话。Host 重新生成会轮换密钥并吊销旧来源会话；删除 Host 会移除设备行、立即断开连接并吊销来源会话。Server 拒绝把同一摘要注册给两台 Host，并在启动时丢弃没有 Host 来源的旧网页会话。
- Host 插件：浏览器工作区入口改为 Remote 面板页头的紧凑按钮；点击后打开包含链接、二维码、复制/打开与重新生成的对话框。浏览器工作区通过被代理 DSH HTML 中的 Host 身份 meta 显示“已连接 <Host> Host”，隐藏 Host 列表、选择提示与链接按钮；`remoteWeb.link` 不再返回过期时间。
- UI：重绘 `/` 与 `/app/remote/`，暖纸/深墨主题、衬线展示标题、圆角卡片、轻动效与磨砂表面；支持系统偏好、手动切换与移动端。移除原作者署名。删除 `upstream.css`、`selfhost.css`、`LoginPanel.tsx`。
- 本地双实例（DSH **0.4.0-rc.2**、全新测试 home、打包后的 0.6.3 插件、强制 Relay）**exit 0**：紧凑入口、长期链接复用与轮换、旧密钥 401、账号 Host 管理页、Service Worker、PWA manifest、2 MB 上传、被代理 DSH WebSocket、Host DSH UI、Remote 仅显示当前 Host，以及删除 Host 后会话被吊销。测试使用的 Shell 通过 `NODE_PATH` 复用可用的 Node 原生模块；未修改仓库测试逻辑。
- 本地视觉检查（Playwright + 本地 Server）：`/`、`/app/remote/` 的亮/暗主题与移动端，删除确认对话框，无会话的“需要 Host 链接”页，以及 `/app/login` 重定向。截图：`/home/sakakibara/Workspace/tmp/redesign/server-ui/`。
- 生产部署：同步到 `sakakibara-ink`，远端 Node **22.23.3** 上 Server 构建与 **64** 个测试通过，重启服务后 `/health` 正常；`/app/login` 返回 302 到 `/app/remote/`，`/api/v1/auth/providers` 与旧 `/api/v1/auth/browser-ticket` 均为 404，无会话的 `/app/remote/` 显示“需要 Host 链接”，公开首页无登录入口或原作者署名。Desktop profile 的插件文件已替换为最终 tarball，并通过 HMR 重新加载（Server 日志显示 Host 短暂离线后重新上线）。
- 生产链接验证：Host `magicbook`（0.6.3、DSH 0.4.0-rc.2）在线；使用 Host 现有设备凭据注册其本地浏览器密钥后，Chromium 通过长期链接进入 `/app/remote/` Host 管理页，打开 `magicbook` 的 DSH 工作区，Remote 侧栏与面板显示“已连接 magicbook Host”，且不再显示其他 Host 列表或“选择在线主机”提示。截图：`/home/sakakibara/Workspace/tmp/prod-ui/production-remote.png`、`production-host-workspace.png`、`production-home.png`、`production-access-required.png`。
- 生产未执行删除 Host 或重新生成链接，避免影响正在使用的 Host；这两条路径由 Server 用例和本地双实例 smoke 覆盖。未重新执行真实的 Host DeepSeek 重新授权；未验证直连、DSH 0.4.0 正式版、TUI、真实模型或 Codex App Server。临时生产链接文件在验证后删除。

2026-12-31 网页端 DeepSeek 账号辅助登录（已在本轮移除；以下为历史记录）：

> 该功能随后在同一 0.6.3 周期内移除；当前实现与入口见上方最新条目。



- 平台约束实测：`POST https://platform.deepseek.com/auth-api/v0/dsh/auth_init` 对公网 `redirect_uri` 返回 `50005 PAYLOAD_SCHEMA_MISMATCH`；对 `http://localhost:<端口>/oauth/callback` 与 `http://127.0.0.1:<端口>/oauth/callback` 返回 `code: 0` 与 `authorize_url`。官方授权页为 DeepSeek 开放平台，页面提示“当前客户端将获得调用 DeepSeek 模型的账号授权”。
- Server 实现：新增公开的 `GET /api/v1/auth/providers`，以及 `POST /api/v1/auth/deepseek/web/start`、`POST /api/v1/auth/deepseek/web/complete`。固定回环回调为 `http://localhost:15081/oauth/callback`；登录尝试 10 分钟、一次性、仅存内存，绑定 HttpOnly `dsh_ds_login` Cookie；校验 state/PKCE 后才换取 code；调用 `/auth-api/v0/users/current` 验证身份后立即丢弃 grant；绑定或创建 `deepseek:<id>` 账号，签发 30 天 HttpOnly 会话，JSON 不含会话 token。`/app/login` 根据 providers 隐藏未启用的方式（生产密码登录关闭，因此只显示 DeepSeek 登录），并在完成官方登录后提示粘贴一次 localhost 回调地址。状态文件新增稳定的 `deepseekDeviceId` UUID，仅用于平台 code exchange。
- 测试：`pnpm -r test` 与 `pnpm -r check` **exit 0**；Protocol **234**、Server **81 通过 / 7 文件**（新增 deepseek-web 22 个用例，覆盖 PKCE、state、过期、重放、错误回调和来源校验）、Plugin **487 通过 / 3 跳过**。Server 与 web 类型检查、生产 Server 构建通过。
- 浏览器端到端（模拟平台 + Playwright，本地完整 Server）：从 `/app/login` 点击“使用 DeepSeek 账号登录”，打开官方授权页并重定向到 `http://localhost:15081/oauth/callback?...`；捕获失败的 localhost 回调地址后粘贴回原页面，成功完成身份换取、创建 `deepseek:mock-user`、签发 30 天 `dsh_session`、进入 `/app/remote/` 并可通过 `/api/v1/auth/me` 查询；确认 grant 与 state 未写入 `state.json`。截图：`/home/sakakibara/Workspace/tmp/web-ds-login/login-deepseek.png`、`login-deepseek-panel.png`。
- 生产部署：同步到 `sakakibara-ink`，远端 Node **22.23.3** 上构建 Server 并运行 Server 测试 **81 通过 / 7 文件**，重启服务；`GET https://sakakibara.ink:8443/api/v1/auth/providers` 返回 `{ passwordLogin: false, deepseekWebLogin: true, deepseekRedirectUri: "http://localhost:15081/oauth/callback" }`。Chromium 打开 `/app/login`，确认不显示密码表单、显示 DeepSeek 登录按钮和 Host 票据提示；点击后打开 `platform.deepseek.com` 的“DeepSeek 开放平台”授权页，并在原页面显示回调粘贴面板。截图：`/home/sakakibara/Workspace/tmp/web-ds-login/production-login.png`、`production-login-panel.png`。
- 未自动验证：生产环境上真实 DeepSeek 账号的完整登录（需要用户在官方页输入凭据并复制一次回调地址）；未实现完全自动的公网网页登录（平台目前只接受回环 redirect_uri）。测试启动后留下的平台登录尝试会自然过期。

2026-12-31 0.6.3 浏览器工作区/PWA、Android 移除与流式上传（本轮）：

- 版本：根与 `packages/plugin` 的 `package.json`、两份 `dsh-plugin.json`、`packages/plugin/src/version.ts` 均为 `0.6.3`；Android 客户端、Android CI/发布任务与 Android 截图已删除。
- 构建与检查：`pnpm --filter './packages/**' -r build`、`pnpm --filter @dsh-remote/server build`、`pnpm --dir packages/plugin build` 通过；`pnpm -r test` **exit 0**。Protocol **234 通过 / 7 文件**、Server **58 通过 / 6 文件**、Plugin **487 通过 / 3 跳过 / 49 文件**。
- 端到端（`scripts/dsh-local-smoke.mjs`，DSH 0.4.0-rc.2、打包后的 0.6.3 tgz、全新测试 home，强制 Relay）**exit 0**：两端登录与在线；双向工作区/会话/事件/原生文件/环境/搜索/归档；插件 Remote 面板显示浏览器链接与二维码；Chromium 用票据登录、显示账号 Host 选择页、Service Worker 与 PWA manifest；经 Server BFF 代理的 DSH WebSocket 流；**2 MB 附件上传**（已知 `Content-Length` 与分块 `ReadableStream` 两种方式）；选择 Host 后加载其自己的 DSH Web 界面。
- 流式上传：`loopback` 新增 `http.open stream`、`http.write`/`http.end`/`http.head`；Host 侧单元测试覆盖 2 MB 请求体逐帧转发与响应头等待。Server 只读 `Content-Length > 1 MiB` 或长度未知的请求时走流式路径，小请求保持单次调用。Server `requestTimeout` 10 分钟。
- 安全修正：账号密码变更清理该账号的 `webSessions` 与进程内 Web 会话（Server 单测覆盖其他账号不受影响）；WebSocket `send` 回调改为 `error == null` 才判成功；修正设置保存/Host 授权覆盖配置设备名的问题。
- 文档：新增 [browser-workspace.md](browser-workspace.md)；更新 README、Server README、protocol/server/plugin-integration/compatibility/release/dsh-tui、设计文档、TODO、CHANGELOG 与发布说明；当时说明公开 PWA 不直接发起 DSH 的 loopback-only DeepSeek OAuth，而由已授权 Host 签发一次性票据；随后已增加网页 DeepSeek 辅助登录（见上一条）。
- 未覆盖：DSH 0.3.0-rc.5 本轮未重跑；直连（LAN/P2P/TURN）、DSH 0.4.0 正式版、dsh-TUI、真实模型供应商、Codex App Server 实际会话；未在实体手机浏览器上实际点击“安装应用”。Android 已移除，不再验收。

生产部署与实测（2026-12-31，`sakakibara-ink`，`https://sakakibara.ink:8443`）：

- 代码经 rsync 同步到 `/root/Workspace/ds-harness-remote`，保留 `apps/server/.env`、数据文件 `/var/lib/ds-harness-remote/state.json` 与备份；远端安装依赖、构建 packages 与 Server，并在 **Node 22.23.3** 上运行 Server 测试 **58 通过 / 6 文件**。
- 服务 `ds-harness-remote.service` 重启后正常监听；公网 `/health`、`/app/remote/`、manifest、`sw.js`、注册脚本与图标均返回 200。当时的生产 `/app/login` 只提供账号密码表单，并在启用说明中指引使用 Host 签发的浏览器工作区链接；密码登录已关闭时提交会得到明确提示（Chromium 验证；随后已增加网页 DeepSeek 辅助登录，见上一条）。
- Nginx 的 `/etc/nginx/snippets/dsh-remote-proxy.conf` 增加 `client_max_body_size 256m;` 与 `proxy_request_buffering off;`，保留 WebSocket Upgrade 与 3600 秒读写超时；`nginx -t` 通过并 reload。
- 本机 Desktop profile 通过 DSH 插件管理器热升级到 0.6.3，Host（`magicbook`）重新连接生产 Server 并在线。用该 Host 的设备授权向生产 Server 申请浏览器票据后，Chromium 验证了 PWA 登录、`#ticket` 清除、Service Worker、manifest、Host 选择页，以及 `/app/remote/<hostId>/` 加载该 Host 的真实 DSH Web 界面（标题 `DeepSeek Harness`，URL 正确）。测试结束后调用 `/api/v1/auth/logout` 撤销了测试浏览器会话。
- 部署前备份位于 `/root/backups/dsh-remote-20261231-034023`（仓库源码、Server 环境文件、状态文件与 Nginx 配置）。

2026-12-31 DSH 0.4.0-rc.2 适配与双实例验证：

- 构建与静态检查：`pnpm --filter './packages/**' -r build`、`pnpm -r check`、
  `node scripts/verify-dsh-plugin.mjs`、`node packages/plugin/scripts/verify-version-sync.mjs` 通过。
- 测试：`pnpm -r test` **exit 0**；Plugin **484 通过 / 3 跳过 / 49 文件**。新增的 0.4.0
  用例覆盖绝对 `location` 与旧相对路径转换、`readBytes` 的绝对 `baseFile`、文件变更流、
  `session/searchStream`、`workspace/updateEnvironment`、`workspace/checkResources`、
  `workspace/archiveAllSessions`、`session/resumeQueue`，以及 CodeX 虚拟工作区文件与环境投影。
- 双实例测试（`scripts/dsh-local-smoke.mjs`）：使用已安装的 DSH **0.4.0-rc.2** CLI 和全新
  DSH home（强制 Relay 与 `--auto` 各一轮），两轮实际传输均为 Relay。两端加载插件，Chromium
  中显示 Remote 登录入口和插件设置，状态流鉴权正常；双向打开工作区、创建会话、读取会话事件与
  原生工作区文件，检查并替换工作区环境，打开 `session/searchStream`，归档全部会话，再切回本地。
- 未覆盖：直连（LAN/P2P/TURN）、DSH 0.4.0 正式版、dsh-TUI、Android 实机、真实模型供应商、
  Codex App Server 实际会话、DSH 桌面版 0.4.0。测试未调用模型。

2026-10-14 Codex 可用性与"用户想要什么"的权威（本轮）：

- 构建与静态检查：`pnpm --filter './packages/**' -r build`、`pnpm -r check`、
  `node scripts/verify-dsh-plugin.mjs`、`git diff --check` 全部通过。
- 测试：`pnpm -r test` **exit 0**；Plugin **394 通过 / 46 文件**、Protocol **234 / 7**。
- 端到端矩阵（`scripts/remote-e2e.mts --fast`）：**11 场景 / 54 断言全绿，exit 0**。含
  `browse-*`、`open-*`、`browsing-death`、`control-switch-semantics`、`cancel-during-window`、
  `codex-off-harness-session`（负例）、`control-off-{harness,codex}:window`、
  `codex-off-codex:window`。此前失败的 `cancel-during-window` 由 5/6 变 **6/6**。
- 设计变更：Codex 可用性改由 `codex.app.capability {available}` 声明（Host 只陈述事实、只在真实
  翻转时发送；首次观察只记不发；替换式重启不算失去），判定权归 Client（`available:false` 且正在看的
  会话属于该主机才走恢复阶梯，`available:true` 永远不是丧失）；`CodexRemoteDomain` 增加世代号，旧世代
  的启动完成不得改写状态；恢复动作改为在读用户意图（`lastWorkspaceSelection`）之后才采纳结果，落地时
  发现用户已回答（取消/另选工作区）则丢弃结果并回到本地 —— 该判据与恢复路径对 DSH 与 Codex 共用。
- 诊断链补全（本轮查出真因的三层掩盖）：`handleProcessFailure` 记 spawn 的 `errno`/`syscall`、
  候选逐个记码且域对外的码取第一个候选、账号探测记原始码、上游错误保留 `upstreamCode`。
  实测：`CODEX_BINARY_UNAVAILABLE`（最后候选）← `CODEX_ACCOUNT_UNREACHABLE`（分类）←
  `CODEX_REQUEST_TIMEOUT`（15 秒预算）← `-32603`（上游 JSON-RPC internal error）。**根因之一是
  VPN 未开启**：账号后端不可达时冷启动的 app-server 先超时、放宽到 60 秒后报 `-32603`；VPN 开启后
  域立即 `ready`，出网恢复后 60 秒慢重试自行回到 ready（无需重写设置）。
- 用户实测（Desktop 为 Host、隔离 web 为 Client，VPN 开启，Desktop 已重启到本轮构建）：功能全部正常。
  客户端日志客观记录：`trying the quick window` ×6、`kept its view through a quick reconnect` ×3、
  `falling back to the local shell` ×3、`remote session recovered` ×5、`recovery gave up` ×0、
  `Codex session loss ignored` ×15（看 DSH 会话/仅浏览时 Codex 域变化被忽略）。日志同时出现
  `reason:"codex-closed"` 与 `reason:"transport-closed"`（含 `CONTROL_DISABLED`）两类丧失走**同一条**
  阶梯。
- 未覆盖：UI 渲染（顶部文案、页面重载时机）仍为人工判读；`recovery gave up`（日程走完）与两个冻结
  场景（`freeze-*:schedule`）自本轮改动后尚未跑过；Android/VS Code 客户端未同步验证新事件
  （`codex.app.capability` 对它们是增量，可忽略）。

2026-10-14 慢场景（完整矩阵的后半）与 harness 的两处缺陷：

- 慢场景结论（逐个复跑验证）：`*-off-*:schedule`（harness/codex 各两条）全绿，走完"快速窗口耗尽 →
  第 10 秒回退 → 日程接回同一工作区 → 清掉重连标记"；`*-off-*:giveup` 全绿，走完"日程有界且明确放弃 →
  收起顶部重连标记 → 不再自启 → 用户就是本地"；`freeze-{harness,codex}:schedule` 全绿，走完"静默停顿
  被自身的写失败发现 → 窗口 → 日程接回"。
- **harness 缺陷 1（误报产品失败）**：`countLog` 统计的是**整个日志文件**，于是"前面已经跑过
  `:giveup`"之后，`waitFor('recovery gave up')` 立刻返回，断言读到的是仍在飞行中的日程
  （`control-off-codex:giveup` 因此报 "the header stops advertising a reconnect"）。改为**按场景游标计数**
  （runner 在每个场景前推进 `scenarioCursor`），复跑即 10/10。
- **harness 缺陷 2（冻结一直是空操作）**：挂起脚本用 `foreach ($pid in @(...))`，而 **`$PID` 是 PowerShell
  只读自动变量** → 循环每次迭代都失败、`spawnSync` 的失败又被忽略 → "冻结"什么都没做，场景只是在等一个
  从未发生的停机（诊断探针显示被"冻结"的宿主**仍能回答自己的 loopback 端点**）。改用 `$target` 变量，
  并让 NT 状态与 `OpenProcess` 失败**抛出**。
- **对端静默时，Server 的心跳检测正常（已对着线上 Server 日志核实，2026-10-14）**：冻结场景等待期间
  客户端每 10 秒读到的 `online` 一直是 `true`，那只是**超时还没到**——线上日志在同一时刻给出完整链条：
  `18:17:07.649 link.dropped` + `peer.offline host reason=heartbeat-timeout linksDropped=1`（即 Server
  在文档所述 40–65 秒窗口内判定离线**并通知了 client**），客户端随即进入快速窗口；`18:17:27 peer.online
  host`（解冻后重连）、`18:17:48→18:17:50 link.created/accepted/ready`（恢复）。同日 `heartbeat-timeout`
  共 32 次、全部集中在 e2e 实例，安全类关键词（identity mismatch / replay / tamper / decrypt）为 **0**；
  `hello.rejected AUTH_INVALID` 只出现在 10-08/10-10（旧事件），当日无一条。**因此这条不是缺陷**：
  诊断输出保留价值在于"`online=true` 但宿主已不应答"这种组合，而它现在被解释清楚了（超时窗口未到）。
  线上配置与文档一致（`DSH_SERVER_HEARTBEAT_INTERVAL_MS=20000`、`DSH_SERVER_PEER_TIMEOUT_MS=45000`）。
- **harness 缺陷 3（计数窗口切错位置）**：按场景计数时用**字节**游标去切**字符**下标（日志每行的 `…`
  是多字节）→ 切片起点偏后，正好切掉场景**最早**那几行（`trying the quick window` 就在那里），于是
  "窗口已打开"被读成"没打开"（`control-off-codex:window` 因此报错）。改为按字节 `subarray` 切片。
- **最终完整矩阵（2026-10-14 全部 21 场景）：138/138 断言通过，exit 0**，耗时 1253 秒；含
  `browse-*`、`open-*`、`restart-client-*`、`browsing-death`、`control-switch-semantics`、
  `cancel-during-window`、`codex-off-harness-session`，以及 2 类会话 × 3 类失去（控制开关 / Codex 开关 /
  冻结进程）× 3 个阶段（窗口 / 日程 / 放弃）。

2026-09-20 开源自部署 Server 补充验证：check、11 个核心测试与生产 build 通过；构建产物本地启动后，健康检查、页面及静态资源、账号登录、Cookie 鉴权与未授权拒绝通过。Docker daemon 未运行，未验证镜像构建和容器启动；真实跨机与反向代理长期连接仍待验证。独立 Server 的既有联调结果不等于本版本已完成部署验收。

2026-10-06 Plugin 补充验证：`pnpm --filter ds-harness-remote build` 与 `pnpm -r check` 通过；
全量 Plugin 测试 **322 个**，其中 **6 个既有失败**（`tests/codex-domain.test.ts` 5 个 Windows
路径分隔符/目录顺序平台假设，`tests/werift-rtc.test.ts` 1 个 `lan` 候选断言受本机虚拟网卡
影响），**316 通过**；本轮新增 `tests/method-policy.test.ts`（6 个，覆盖 `codex.app.call`
allowlist 的上游字段、历史分页上限与 fail-closed 行为）、`tests/harness-api-history.test.ts`
（2 个，页大小钳制），并在 `tests/codex-virtual-harness.test.ts` 增加本地端点委派与载体历史
页钳制的断言。Codex App Server 版本探测基线为 **0.160.0**（`codex app-server
generate-json-schema` 产物用于逐字段对照），另有 `scripts/codex-app-server-smoke.mts` 在真实
0.160.0 上做只读端到端检查。真实跨机结论见下节"用户实测确认"。

2026-10-10 远程会话恢复重构验证：`pnpm --filter './packages/**' -r build`、`pnpm -r check`、
`node scripts/verify-dsh-plugin.mjs` 与 `git diff --check` 通过；`pnpm -r test` 全绿——
Plugin **380 通过 / 46 文件**、Protocol **234 通过 / 7 文件**、Server **49 通过 / 5 文件**、
Android **307**、WebRTC 62、Client Core 39、VS Code 13、Browser 1、Crypto 7。本轮新增
`tests/client-recovery.test.ts`（8 个，恢复目标按设备+种类+目录归一、Codex 不落回 DSH 工作区、
按 root 重匹配被改号的 Codex 工作区、Codex 单独失效不重建传输、跨 Host 的 Refresh 不抢会话、
"关闭 Codex"与"从不提供 Codex"给不同 code）与 `tests/host-control-switch.test.ts`（4 个，
控制开关两条端点都写服务端标志且写在前、reconnect 不悄悄解除暂停、写标志失败仍保持本地暂停），
并扩展 `tests/client-target-store.test.ts` 覆盖 `workspace` 字段的往返与容错。

同时修正 `fixtures/protocol/v1/account/authorization.json` 中两条与实现冲突的用例：
`reject-client-device-with-harness-version` 与 `reject-client-registration-with-host-code`
按已落地的"描述符故意不严格、`role` 被忽略"契约改为接受并断言归一化结果（`role` 被剥离、
`harnessVersion` 保留），`docs/protocol.md` §7 同步改写。这两条此前在干净工作树上也失败，
属于身份重做（去掉描述符 `role`）时漏掉的 fixture/doc 同步。

未完成的验收边界：真机跨机回归（Desktop/Android 实际开关"允许控制"与 Codex 后的自动接回）、
`werift-rtc.test.ts` 的 `lan`/`p2p` 断言在本机虚拟网卡环境下的历史失败、以及
`docs/protocol.md` §8.1.2 / `docs/server.md` / `docs/plugin-integration.md` 仍在描述已删除的
`/api/v1/devices/register-owned-role` 端点（跨仓库契约，需与独立 Server 仓库一同确认后再改）。

2026-10-30 Codex 同一 thread 的多条 rollout 与 Session 标识修正：

- 现象：把 `thread/list` 的行键 `<id>~<createdAt>~<n>` 当作 Session id 发布后，DSH 客户端拿这个 id 请求
  历史/文件/终端会失败 —— 客户端侧 `~` 不匹配直接 `CODEX_SESSION_INVALID`，历史页还会因 Host 还原成真实
  thread id 而撞上"history header id 与请求 id 不一致"。
- 实测（真实 Codex 0.165.0-alpha.1.2，`codex app-server` + `~/.codex` 只读核对）：`thread/list` 会为同一个
  thread id 返回多行（38 个 thread / 45 行，7 行为重复），每行对应一个 rollout 文件；`thread/read` 只读
  state DB `threads.rollout_path` 指向的当前 rollout；`thread/resume|fork` 带被取代的 rollout `path` 被上游
  拒绝（`cannot resume paginated thread … with stale path … omit path and resume by thread id`）；
  `thread/read` / `thread/turns/list` 没有 `path` 参数。**即被取代的 rollout 没有可读写的入口**，行键再花哨
  也只能落回同一个 thread。
- 结论与修正：Session 标识恢复为 `codex:<threadId>`；Host 在 `thread/list` 按 thread id 去重、保留
  `updatedAt` 最新的一行（与 state DB 的 `rollout_path` 逐条一致：45 行 0 处不符）；客户端 catalog 同样按
  thread id 去重；旧复合键只作为输入兼容，在文件、终端、流与历史四个入口统一解析回真实 thread id。
- 验证：Plugin **413 通过 / 47 文件**、Client Core **41 通过**；`check`、`verify-dsh-plugin.mjs`、
  `git diff --check` 通过；构建产物（`dist/index.js`）对真实 Codex 只读跑通 `thread/list`（29 行、无重复、
  无 `~`）与旧键 `dsh/sessionHistory`（命中真实 thread id）。
- 未覆盖：真实 Desktop 跨机 UI 点击回归；上游若将来提供按 rollout 读取的接口，才谈得上"每个分支一个 Session"。
