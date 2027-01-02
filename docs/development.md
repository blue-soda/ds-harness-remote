# 开发、构建、测试与运维

这份文档面向**第一次接触本仓库的人或 agent**：只 clone 仓库、只读文档区，就能把项目跑起来、改得动、测得通、发得出去。

- 产品是什么、支持哪些客户端：见[根 README](../README.md)（[中文](../README.zh.md)）
- 协议权威：见[protocol.md](protocol.md)；Server 设计：见[server.md](server.md)
- 为什么这样设计（不变量与历史决定）：见[decisions.md](decisions.md)
- 发布与版本号规则：见[release.md](release.md)

## 1. 仓库结构

```text
apps/
  vscode/       VS Code 扩展客户端
  browser/      Chrome/Edge MV3 轻量入口（换凭证 + 打开在线 Host）
  server/       开源自部署 Server（多账号 Relay、账号级浏览器工作区/PWA、Docker 部署）
packages/
  plugin/       核心：Host runtime + Remote 面板 + 原生能力代理（构建产物 dist/ 必须提交）
  protocol/     线协议类型与校验
  crypto/       X25519、HKDF、ChaCha20-Poly1305、Noise IK
  webrtc/       LAN/P2P/TURN/Relay 传输
  client-core/  RPC 关联与事件分发
examples/
  mock-host/    外部 Server 互操作工具
scripts/        安装、校验、端到端测试等脚本（全部在 git 内）
docs/           文档区（本文件、协议、设计、排查记录等）
```

根 `package.json` **故意不声明 scripts**：它是 DSH Desktop 的 GitHub 安装边界，声明 scripts 会让 pnpm 误判需要构建。
根 `index.js`、`packages/plugin/dist/index.js`、`packages/plugin/dist/client.github.js`、`packages/plugin/bin/ds-harness-remote.js`
**必须提交**（GitHub 默认禁用构建脚本，安装时直接用这些产物）。

## 2. 环境与依赖

- 插件工作区使用 Node.js **24.22.3** 和 **pnpm 9.15.4**。官方 DSH 源码仓库使用 pnpm 11 系列。
- Windows 安装脚本会把独立 Node/pnpm/DSH 放到 `%LOCALAPPDATA%\dsh-remote`（`DSH_INSTALL_DIR` 可覆盖）

```bash
pnpm install --frozen-lockfile
pnpm --filter './packages/**' -r build     # 先构建共享包，首次检出后 也能解析 dist 类型
```

## 3. 构建

```bash
pnpm -r build                              # 全仓
pnpm -r check                              # 类型检查（不产出）
NODE_ENV=production pnpm -r build          # 发布用构建
pnpm --dir packages/plugin build  # 只构建插件（产出 packages/plugin/dist）
pnpm --filter @dsh-remote/server build     # Server（tsc + Web 资源）
```

插件改动后要重新提交 `packages/plugin/dist/`（见上）。

## 4. 测试

```bash
pnpm -r test                               # 全仓单元/集成测试
pnpm --dir packages/plugin test            # 只跑插件
pnpm --filter @dsh-remote/server test
node scripts/verify-dsh-plugin.mjs         # 校验插件清单、版本号五处一致、bundle 边界
node packages/plugin/scripts/verify-version-sync.mjs
```

### 双实例测试

`scripts/dsh-local-smoke.mjs` 使用官方 DSH CLI、Web 测试 overlay、本仓库的 Server 和已打包的插件。两个 Web 实例和 Server 只监听回环地址，使用端口 63731、63721 和 63701。每次运行在指定根目录下新建独立的 `smoke-*/host`、`smoke-*/client` 和 Server 数据文件；设置 `DSH_SMOKE_RUN` 可以固定该运行目录。首次安装可能需要访问包仓库。测试使用临时本地账号，无需真实账号或模型密钥。

先按前文构建全仓。将 `DSH_CHECKOUT` 指向官方 `dsh-v0.3.0-rc.5` 检出目录，准备好对应版本的运行依赖与编译后的 `apps/cli/lib/bin.js`。使用官方已发布的同版依赖时，可以从本仓库调用 TypeScript 编译上游 CLI。

```bash
export DSH_CHECKOUT="$HOME/Workspace/deepseek-harness"
export DSH_REMOTE_TEST_ROOT="$HOME/Workspace/tmp/test-dsh-home"
tsc="$PWD/node_modules/.bin/tsc"
(cd "$DSH_CHECKOUT" && "$tsc" apps/cli/src/bin.ts --target ESNext --module nodenext \
  --moduleResolution nodenext --rewriteRelativeImportExtensions --skipLibCheck \
  --outDir apps/cli/lib --rootDir apps/cli/src)
mkdir -p artifacts/release
pnpm --dir packages/plugin pack --pack-destination "$PWD/artifacts/release"
archive="artifacts/release/blue-soda-dsh-remote-$(node -p "require('./packages/plugin/package.json').version").tgz"
node scripts/dsh-local-smoke.mjs "$archive"
node scripts/dsh-local-smoke.mjs "$archive" --auto
```

使用已经发布的 DSH 安装（例如 DSH 0.4.0-rc.2）时不需要检出源码。把 `DSH_CLI` 指向该安装的 `lib/bin.js` 即可；脚本从 DSH 包清单读取版本，0.4 使用绝对 `location` 调用工作区文件接口，并额外验证工作区环境、流式会话搜索和归档全部会话。没有 `DSH_CHECKOUT` 时不加载只存在于源码检出的 Web 测试 overlay。

```bash
export DSH_CLI="<DSH 安装>/node_modules/@deepseek-ai/dsh/lib/bin.js"
export DSH_REMOTE_TEST_ROOT="$HOME/Workspace/tmp/dsh-test-home"
export DSH_SMOKE_RUN="$DSH_REMOTE_TEST_ROOT/run-0.4.0"
node scripts/dsh-local-smoke.mjs "$archive"
node scripts/dsh-local-smoke.mjs "$archive" --auto
```

不带 `--auto` 时 Client 强制使用 Relay，并断言输出的实际传输方式为 `Relay`；`--auto` 使用自动选路，并断言 DSH Client 与浏览器工作区 Server 桥实际为 `LAN` 或 `P2P`。Server 以 `webRtc: { iceServers: [] }` 启动，只验证本机直连信令，不依赖公网 STUN。浏览器顶部连接状态也会按同一模式断言（`data-connection-mode`），并打印实际值。设置 `DSH_SMOKE_PLAYWRIGHT` 为已安装 Playwright 的 `index.mjs` 绝对路径并准备 Chromium，还会在浏览器中关闭首次启动提示，检查状态流、侧栏授权入口、插件详情页设置、Remote 面板的紧凑浏览器工作区入口，以及账号级 PWA 的 Host 管理、Service Worker、manifest、经 Server 代理的 Host DSH WebSocket 流和 Host 的 DSH 前端；同时保存截图。未设置 Playwright 时，长期 Host 链接和 PWA 资源仍通过 HTTP 做冒烟检查。浏览器还会模拟 DSH 仍有会话但 Remote 授权失败、设备列表为空的情况，确认登录按钮可以重试。两端分别通过本地控制接口选择对方，然后通过原生 API 创建会话、读取事件和测试文件，检查工作区环境与流式会话搜索并切回本地。Host 端还会经控制接口生成长期浏览器链接，另一个浏览器兑换后打开 `/app/remote/` 的 Host 管理页，再进入该 Host 的 DSH 前端并确认 Remote 只显示当前 Host；随后通过被代理的 DSH Web 上传一个 2 MB 附件，打开 DSH WebSocket 流，最后在 Host 管理页删除 Host 并验证会话被吊销。上传测试同时覆盖已知 `Content-Length` 与分块请求，验证 `http.write`/`http.end`/`http.head` 的流式转发。运行后进程关闭，测试目录保留，其中包含临时设备凭据、`dsh.log` 和浏览器截图，请勿上传。

### Windows 端到端矩阵（`scripts/remote-e2e.mts`）

起一台 headless Host 与一台 headless Client，通过插件自己的 loopback 控制协议拨动开关，断言客户端状态机与日志。
**不覆盖界面渲染**（顶部文案、页面重载时机仍需人工确认）。

```bash
node --import tsx/esm scripts/remote-e2e.mts --list        # 权威场景清单（fast/slow 标注）
node --import tsx/esm scripts/remote-e2e.mts --fast        # 快速一半
node --import tsx/esm scripts/remote-e2e.mts               # 完整矩阵（当前 22 场景 / 141 断言，约 18 分钟）
node --import tsx/esm scripts/remote-e2e.mts --login-host  # 一次性授权 headless Host（打印 URL 并等待）
node --import tsx/esm scripts/remote-e2e.mts --against=<id|name> browse-codex   # 不拨开关的场景
```

约定与坑：

- home：Host 默认 `C:\Workspace\.dsh-remote-e2e\host`、Client 默认 `C:\Workspace\.dsh-remote-client`（`DSH_REMOTE_E2E_HOST/CLIENT` 覆盖），
  **Identity 与授权持久保存**，所以只需一次性授权；
- 端口：脚本默认 63731/63721，本机这些端口落在 Windows 保留区间时会 `EACCES` —— 用
  `DSH_REMOTE_E2E_HOST_PORT` / `DSH_REMOTE_E2E_CLIENT_PORT` 改到空闲端口（如 61000/61001）；
- **Host 启动到上线可能很慢**（本机实测约 4 分钟，Codex 域与账号探测占主要时间）；预检已放宽到 6 分钟，
  超时会打印一次性授权 URL —— 那说明 Host **没被授权**，不是产品故障；
- 结果三类：断言失败 / 场景抛错是产品问题；`environment-limited` 归因于本机到 Server 的链路或 Codex 前置条件；
- Client 每次从**本地 shell** 起跑（否则记忆的上次目标会和开机恢复赛跑，结果不可复现）；
- 冻结用 `NtSuspendProcess` 制造"对端静默"，拨开关是干净断开，两者不同。

## Validation Baseline

当前验证基线（2027-01-02，Remote **0.6.6**）

- `pnpm -r check`、插件包校验、`pnpm -r build` 通过；`pnpm -r test` 共 **945 通过、3 跳过**（Crypto 7、Protocol 236、browser 1、webrtc 64、client-core 41、vscode 13、Server 83、Plugin 500 / 3 跳过）。覆盖 Server WebRTC 信令/ICE 授权、协议 hints、werift 隐式 STUN、浏览器顶部状态、桥恢复、DSH Web 会话续期、状态超时与共享连接标签。
- 0.6.6 的基线是“P2P 真正可用”：自部署 Server 默认启用 WebRTC 信令，DSH Client 与 Server 浏览器桥都按 `LAN → P2P → TURN → Relay` 协商；`connect.accepted` 携带实际 `transports` / `availableTransports`；Relay 回退不再重复建链；浏览器工作区顶部显示与 DSH Client 一致的状态。
- DSH 0.4.0-rc.2 与 0.3.0-rc.5 的本地双实例验证覆盖自动选路和强制 Relay。自动模式下 DSH Client 与浏览器桥都实际使用 `LAN` 或 `P2P` 的 WebRTC 直连（日志打印 DSH Client 为 `LAN`、浏览器桥为 `P2P`，浏览器顶部对应显示 `P2P`）；强制 Relay 时两处均为 `Relay`。面板双向连接、浏览器选定 Host、退出远程模式、轮换链接、移动端 PWA 上下文和两种 2 MB 上传仍通过。
- 0.6.6 后续修复：Relay 恢复只尝试一次；浏览器桥空闲一分钟回收；连接状态诊断读取限制 2 秒；状态轮询超时与前台刷新；DSH Web 会话交换并发共享，401 仅对非流式 GET/HEAD 重试一次；重连时隐藏过期线路。
- 本机没有可用的 TURN 服务，TURN 路径只验证了配置下发与权限门控，未验证经 TURN 的真实媒体转发。真实跨网络/手机 P2P、跨地域网络切换尚未回归。
- 生产验证：Host（Desktop profile）与 Server 已升级到 0.6.6；生产 Server 源码已对齐最新提交 `6a987ea` 并重建，Server 测试 83/83 通过。生产浏览器工作区顶部状态与详情面板已验证，统一状态栏在 1440–320 像素宽度下与左侧会话标题、右侧原生 SessionPanelToggle 均无重叠。Host 插件更新到包含桥恢复与会话续期修复的 0.6.6 构建；Host/Server 重启后浏览器桥按设计以 Relay 恢复，下一次新建桥接才重新尝试 P2P。测试 web 已加载同一构建并恢复远端连接（LAN）。生产 TURN 尚未配置。npm 0.6.6 尚未发布，等待测试后发布。
- 需同时升级自部署 Server 与 Host 插件才能启用 P2P。只升级 npm 插件包不会改变 Server 的桥接行为。

### 0.6.5 历史记录（2027-01-01）

- `pnpm -r check`、插件包校验、插件及 Server 构建通过。`pnpm -r test` 共 930 通过、3 跳过。
- 收尾：重新兑换链接会撤销短会话及其 WebSocket；Host 插件版本变化后 Server 重新探测 `framed`；`protocol.md` 已同步分片/批量字段与 Remote Web 限额。
- DSH 0.3.0-rc.5 与 0.4.0-rc.2 的本地双实例验证覆盖面板双向连接、浏览器选定 Host、退出远程模式、轮换链接和两种上传。自动选路当时仍使用 Relay。0.3.0-rc.5 的 `session/searchStream` 检查按版本条件跳过。

### 0.6.4 历史记录（2027-01-01）

- DSH **0.4.0-rc.2** 沿用 0.6.3 的双实例兼容基线；0.6.4 本轮完成生产浏览器工作区/PWA 验证和全量单元测试，未重跑本地双实例 smoke。DSH 0.3.0-rc.5 沿用 0.6.2 的结果，本轮未重跑。
- 工作区检查：`pnpm -r check` **exit 0**；`pnpm -r test` **exit 0**。Crypto **7**、Protocol **234**、browser **1**、webrtc **62**、client-core **41**、vscode **13**、Server **67**、Plugin **492 通过 / 3 跳过**（50 个文件），合计 **917 通过 / 3 跳过**。本轮新增 Remote Web 请求头用例 3 个、状态流关闭流式回退用例 1 个、公开页面跨站导航用例 2 个、PWA 图标清单用例 1 个；`werift` 协商用例本轮通过。
- 本地双实例（`scripts/dsh-local-smoke.mjs`，DSH 0.4.0-rc.2，强制 Relay）：工作区/会话/事件/文件/环境/搜索/归档，加上紧凑浏览器工作区入口、弹窗按钮统一为 116×36 的断言、长期 Host 链接、PWA assets、账号 Host 管理、删除 Host 后的会话吊销、被代理的 DSH WebSocket、2 MB 上传、Host DSH Web UI，以及只显示当前已连接 Host 的 Remote 状态。本轮未重跑本地双实例 smoke；生产 Host 工作区已实测通过。
- 网页端不提供登录；`/app/login` 重定向到 `/app/remote/`。Server 端用例覆盖 Host 链接摘要注册、重复摘要冲突、链接兑换、Host 删除与会话吊销、密钥轮换和断开实时连接。
- Server UI 参考 ICME 2027 的字体、配色与版式：内嵌 Overpass 字体（SIL OFL 1.1）、海军蓝 `#182a54` 与青蓝 `#0d7f96` / `#1593ab`、浅蓝 `#e9f3fa` 首屏、内嵌圆角海军蓝产品面板、白色卡片与深海军蓝页脚；亮/暗主题与移动端保留，产品图更新为 `1680×762`。设计约束见 [apps/server/DESIGN.md](../apps/server/DESIGN.md)，字体授权在 `apps/server/web/public/fonts/overpass-OFL.txt`。
- 生产 `https://sakakibara.ink:8443`：Desktop Host 0.6.4（DSH 0.4.0-rc.2）在线；长期 Host 链接、Host 管理、真实 DSH Web UI 和“已连接当前 Host”状态已实测，公开首页与无会话账号页符合预期。首页与 Host 管理页的 ICME 2027 风格、内嵌 Overpass 字体与更新后的产品图已实测；浏览器应用图标由 `dsh-desktop` 的 1024px 透明源图生成（桌面和 Android 均使用满版透明 any 图标），账户页可直接安装 PWA。手机端 DSH 已卸载，手机作为 PWA 客户端需使用桌面 Host 的长期链接建立会话。网页登录页已移除。生产未执行删除 Host 或重新生成链接。
- 浏览器工作区稳定性（本轮生产实测）：Server BFF 与 Host 插件的 WebSocket 单帧上限从 2 MiB 提高到 32 MiB，生产 `DSH_SERVER_PEER_TIMEOUT_MS` 设为 120000；静态资源保留 `Accept-Encoding` 并由 DSH 以 gzip 返回。持久浏览器配置文件首次打开约 **9.3 秒**、缓存后约 **1.7 秒**，WebSocket 始终只有 1 个连接、0 次断开、0 次错误，没有失败请求或控制台错误。首次打开两个 DSH 前端组合包（约 6.9MB 与 4.2MB 原始）现在 gzip 后约 2.0MB 与 1.0MB。
- PWA（本轮）：无会话账号页可直接粘贴 Host 链接或密钥，生产实测无效输入会提示、有效链接可进入“主机”页。PWA 从桌面图标启动时的顶层导航带 `Sec-Fetch-Site: cross-site`，Server 现允许 `/app/remote/`、`/` 等公开页面的文档导航，跨站 API 与 Host 链接兑换仍返回 403；这修复了 PWA 启动的 `AUTH_INVALID`。manifest 统一使用满版透明 any 图标（`icon-192.png` / `icon-512.png`，`?v=20261231-6`），不包含 maskable，也不按 `User-Agent` 分叉；这样 Android/Edge 不会把透明背景涂黑，手机人物大小与电脑端一致。已安装的旧 PWA 需卸载重装刷新图标；独立运行环境没有共享会话时必须粘贴一次 Host 链接。Remote Web 页面内 Remote 状态改用 unary 轮询，页面不再访问 Host 本机 SSE 路径。
- WebSocket 读取批次（本轮）：Host 的 `ws.read` 每次最多返回 **1 MiB**，队列仍为 **64 MiB / 65536 条**、空闲关闭 **10 分钟**；Server 新增 `remote-web.ws.closed` 日志。此前一次读取 64 MiB 会超过 Remote 控制通道 **4 MiB** 的单条消息上限，导致 `RESPONSE_TOO_LARGE` 与 DSH WebSocket 周期重连。重跑工作区实测 WebSocket 1 个连接、0 次断开、0 次错误；服务端日志未再出现新的 `RESPONSE_TOO_LARGE`。
- 分发边界（本轮）：插件版本已提升到 **0.6.4**，本机 Desktop profile 已替换为 0.6.4 构建并通过 HMR 重载，生产 Host 上报 0.6.4；npm 0.6.4 尚未发布。本仓库的 README、落地页安装命令和 CHANGELOG/发布说明已同步为 0.6.4；发布 npm 0.6.4 后即可分发给其他 Host。仓库改动尚未 push。
- 详情和边界见[验证历史](validation-history.md)、[兼容性说明](compatibility.zh.md)与[浏览器工作区](browser-workspace.md)。Android 客户端已在 0.6.3 移除。

## 5. 运维

### 5.1 安装 / 卸载（终端用户）

```bash
# Windows（管理员交互式账户提示）
scripts\install.ps1
scripts\uninstall.ps1
# Linux/macOS
sh scripts/install.sh
sh scripts/uninstall.sh
```

Windows 用 WinSW 注册当前用户的服务；卸载保留 profile 与凭证。

### 5.2 DSH 插件

```bash
node packages/plugin/bin/ds-harness-remote.js   # CLI 入口
# dsh-TUI 内：/remote login | status | logout
```

插件安装方式与版本要求见[安装指南](installation.zh.md)、[dsh-TUI 指南](dsh-tui.md)。

### 5.3 自部署 Server

```bash
pnpm --filter @dsh-remote/protocol build
pnpm --filter @dsh-remote/server build
node apps/server/dist/main.js          # 或 systemd 服务 / Docker Compose
```

配置见 `apps/server/README.zh.md` 与 `apps/server/.env`（**不得提交**）。关键环境变量：
`DSH_SERVER_DEEPSEEK_LOGIN=on`、`DSH_SERVER_DEEPSEEK_CREATES_ACCOUNTS`、
`DSH_SERVER_RATE_API|DEEPSEEK|BROWSERACCESSREGISTER|BROWSERACCESSREDEEM`（每 IP 每 60 秒）、
`DSH_SERVER_HEARTBEAT_INTERVAL_MS`（默认 20000）、`DSH_SERVER_PEER_TIMEOUT_MS`（默认 45000，**必须 ≥ 2×interval**，否则启动即失败）、
`DSH_SERVER_LOG_FILE` / `DSH_SERVER_LOG_MAX_BYTES` / `DSH_SERVER_LOG_FILES`。

运维要点（血泪教训）：

- **部署极易落后**：先 `git log -1` 确认提交，再构建、再重启；构建失败不要重启。核对
  `grep -c DSH_SERVER_RATE_ apps/server/dist/server.js` 是否为 1，否则跑的还是旧代码；
- 若远端 checkout 的 `origin` 指向上游仓库，`git pull --ff-only` 会**静默失败**——用正确的远端（如 `fork`）；
- 状态文件 `/var/lib/ds-harness-remote/state.json`；删除 Host 优先使用 `/app/remote/` 的“删除 Host”（会断开连接并吊销来源会话）；直接编辑状态文件前必须**停服务 + 备份**；
- 日志 `/var/lib/ds-harness-remote/logs/server.log`（一行一条 JSON，自动轮转、总量有界）；
  只记标识符与结果码，**不写令牌、私钥、握手字节**；
- 设备行清理要按**设备族**判断：同批次只要有一行在线就全部保留，否则会误删正在使用的设备。

## 6. 发布

[发版清单](release.md) 说明版本同步、打包、复测和手动推送标签的影响。构建与测试记录按版本查看[验证历史](validation-history.md)与[兼容性说明](compatibility.zh.md)。

## 7. 改代码前的必读

[decisions.md](decisions.md) 记录了不变量（设备身份、`role` 只在连接上、控制开关语义、恢复阶梯、登录/登出绑定、
allowlist、日志禁写内容等）。改动这些行为前先读它；`docs/incidents/` 有历史排查过程。
