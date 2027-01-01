<p align="center">
  <img src="docs/logo.svg" alt="DeepSeek Harness Remote" width="600">
</p>

<p align="center">
  <a href="README.md">English</a>
  &nbsp;·&nbsp;
  <strong>中文</strong>
  &nbsp;·&nbsp;
  <a href="docs/README.md">文档</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/blue-soda/ds-harness-remote/releases">Releases</a>
  &nbsp;·&nbsp;
  <a href="#browser-workspace-pwa">浏览器 PWA</a>
</p>

<p align="center">
  <a href="apps/server/README.zh.md">自部署</a>
  &nbsp;·&nbsp;
  <a href="https://www.npmjs.com/package/@blue-soda/dsh-remote">npm</a>
  &nbsp;·&nbsp;
  <a href="https://dshfind.com/zh/plugins/blue-soda/ds-harness-remote?ref=badge"><img src="https://dshfind.com/api/badge/blue-soda/ds-harness-remote?metric=downloads&amp;lang=zh" alt="dshfind 下载量" width="137" height="20" align="absmiddle"></a>
</p>

> **这是 fork。** 它基于 [liguobao/ds-harness-remote](https://github.com/liguobao/ds-harness-remote)（MIT）
> 继续开发，并以 [`@blue-soda/dsh-remote`](https://www.npmjs.com/package/@blue-soda/dsh-remote) 发布。
> 原项目与贡献者致谢见 [LICENSE](LICENSE) 与 `contributors`。
>
> 本 fork 的主要工作：
>
> - **多账号自部署 Server**：账号之间设备与令牌完全隔离，支持 DeepSeek 平台登录与微信 OAuth 入口。
> - **Windows 上真正可用的远程 Codex**：工作区授权改为大小写无关比较，并自动发现 ChatGPT 桌面应用内置的 `codex.exe` —— **不需要运行那个应用**就能浏览项目、加载历史并对话。
> - **修掉几处真实故障**：打开远程 Codex 工作区会导致原生窗口不可用、会话历史加载失败、上游已声明的调用字段被误拒，以及 Windows 上状态文件写入的瞬时 `EPERM`（已加重试）。
> - **体验优化**：退出登录只保留导航栏入口；登出同时退出借用的 DeepSeek 账号，但保留设备身份（不消耗账号设备名额）；切到后台再回来自动重连；设置卡片里可开关 Codex 连接，并确认或手填二进制路径。
> - **以 npm 包发布**：包名是 `@blue-soda/dsh-remote`，而插件实例 id、设置命名空间与 CLI 命令名保持不变，**已有安装、设备授权与设置无需迁移**。

## 一次连接，随时可用。

从手机、电脑、浏览器继续使用你的 DeepSeek Harness 实例。

无论使用哪台设备，都可以回到同一个 Harness 会话。Harness 始终运行在工作电脑上，原有的工作区、工具和项目配置保持不变。Remote 只是通往这个工作环境的另一个窗口。

Remote 已支持 DeepSeek Harness 桌面版。手动安装时，通过 DSH 插件管理器使用这个固定版本：

`@blue-soda/dsh-remote@0.6.6`

## 主要特性

- 从另一台设备继续活跃会话，查看最新进展
- 发送新指令、调整任务方向，并在[兼容的 Harness 版本](docs/compatibility.zh.md)中使用图片 Prompt
- 在支持实时会话控制的客户端中回答问题、处理权限请求
- 支持 DeepSeek Harness 桌面版，并可使用固定版本的 Remote 插件
- 打开同一账号下另一台已授权电脑上的 Workspace
- 复用 Harness 原生界面，不另外维护一套桌面会话 UI
- 从 Host 插件的长期链接或二维码打开账号级**浏览器工作区**，安装为 PWA 后在账号下的任意 Host 之间切换，且不向浏览器暴露 DeepSeek token
- 可将纯终端 [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI) profile 作为 Host，并通过 GitHub 二维码授权
- Harness 主机无需开放公网监听端口。你可以从任意可上网的地方，通过双向端到端加密链路安全连接
- 通过 Harness 原生侧栏提供工作区文件、只读预览、终端和已授权本机开发服务预览
- 0.6.6 让 DSH Client 与浏览器工作区的 Server 桥真正使用 P2P：协商 LAN/P2P/TURN 并在不可用时平滑回退 Relay；浏览器工作区顶部也显示与 DSH Client 一致的连接状态。需要同时更新自托管 Server 与 Host 插件。
- 0.6.5 让浏览器和 PWA 始终访问所选 Host 的本地工作区，面板切换目标时不再干扰浏览器连接。请同时更新 Server 与 Host 插件以启用大消息分片和批量传输。
- 0.6.4 稳定浏览器工作区与 PWA：提高 WebSocket 帧、队列与读取批次上限，为 DSH 前端启用 gzip，为已安装 PWA 提供 Host 链接入口，使用无 maskable 黑底的透明满版图标，并将插件版本提升到 0.6.4。
- 0.6.3 增加账号级浏览器工作区/PWA，并移除 Android 客户端；继续支持 DSH `0.4.0-rc.2` 的插件管理器、会话事件、工作区文件与工作区环境接口，并保留对 `0.3.0-rc.5` 的支持。
- 0.6.2 适配 DSH `0.4.0-rc.2`，并包含 [CHANGELOG](CHANGELOG.md) 中记录的插件管理器、工作区文件、状态流和账号修复。
- 0.6.1 将过期的 Remote 凭据视为未授权，长期离线的设备会通过已登录的 DSH 会话重新授权，而不是一直停在“正在登录…”。
- 0.6.0 将原生工作区文件读取限制在工作区内，并修复移动端 Remote 弹窗和回退后残留的退出按钮。

## 安装

### 支持 DeepSeek Harness 桌面版

Remote 已支持 DeepSeek Harness 桌面版。通过下面的命令行安装方式使用这个固定版本：

`@blue-soda/dsh-remote@0.6.6`

### dsh-TUI Host

将 [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI) 作为终端 Host 的配置，请参阅
[dsh-TUI Remote 使用指南](docs/dsh-tui.md)。

### 命令行安装

通过 DSH 插件管理命令，将确切版本加入 `web` profile：

```sh
dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.6
```

`-w` 表示加到 profile 自身的 workspace root；pnpm 低于 11 时不加会直接报
`ERR_PNPM_ADDING_TO_ROOT`。

安装后请重启 Harness。

不要直接用 npm 安装这个包。只有 `dsh plugin` 会更新指定 profile，并加入插件的 bundle 配置层。

<a id="browser-workspace-pwa"></a>

### 浏览器工作区（PWA）

Host 的 Remote 面板把**浏览器工作区**链接和二维码收在一个紧凑按钮之后。链接对应 Host 已授权的账号，而不是某一台 Host。Host 在本地生成 256 位密钥，只把它的 SHA-256 摘要注册到 Server；DeepSeek token 本身不会进入浏览器。随后 Server 会列出该账号下的全部 Host。

使用浏览器的“安装应用”或“添加到主屏幕”。安装后的 PWA 以 `/app/remote/` 为入口，显示 Host 选择页，并通过端到端加密的 Relay 加载所选 Host 自己的 DeepSeek Harness 前端。一个 PWA 可在同一账号下的 Host 之间切换。链接签发的浏览器会话有效期为 30 天，并能在 Server 重启后保留。

链接长期有效：再次打开同一个链接会刷新浏览器会话。Server 不提供网页登录页，浏览器只能通过这样的 Host 链接进入。在插件里点击“重新生成”会轮换 Host 密钥，并吊销旧链接打开的全部浏览器会话；在 `/app/remote/` 删除 Host 也会断开它并吊销其会话。Host 必须已授权到 Server 并保持在线，才能生成链接和提供工作区。手机安装要求 Server 通过 HTTPS 访问，这样浏览器才能注册 Service Worker 并显示安装入口。

本仓库不再构建或分发 Android APK。Android 和其他移动端使用这个浏览器 PWA。

### 自动安装（后台服务）

将 Remote Host 安装为后台服务。服务管理、登录、目录配置和卸载方式见[安装指南](docs/installation.zh.md)。

macOS / Linux：

```sh
curl -fsSL https://raw.githubusercontent.com/blue-soda/ds-harness-remote/main/scripts/install.sh | bash
```

Windows PowerShell（以管理员身份运行）：

```powershell
$installer = "$env:TEMP\install.ps1"
Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/blue-soda/ds-harness-remote/main/scripts/install.ps1 -OutFile $installer
& $installer
```

## 快速开始

1. 从 Harness 侧边栏打开 **Remote** 入口。
2. 在 Remote 卡片里**用 DeepSeek 账号登录**：本 fork 的插件只提供这一种登录方式，GitHub/知乎扫码与账号密码入口已从模态框移除（服务端实现仍保留）。
3. Host 启动后默认允许控制当前机器，远程终端也默认开启；需要时可在详细 Remote 设置中关闭远程终端。
4. 打开 Host 的 Remote 面板，扫描**浏览器工作区**二维码或打开链接；需要主屏幕入口时按提示安装。现有 DSH Desktop 和 VS Code Remote 客户端仍然可用。
5. 在浏览器工作区中选择在线 Host，再选择 Workspace；所选 Host 自己的 DeepSeek Harness 界面会通过端到端加密链路加载，优先 WebRTC LAN/P2P/TURN，失败时回退 Relay。

插件内置的默认 Server 是 `https://sakakibara.ink:8443`；要自建多账号 Server 见[自部署 Server](apps/server/README.zh.md)，其 Web 页面列出浏览器工作区中的 Host 及其状态。

## 自部署 Server

[`apps/server`](apps/server/README.zh.md) 是可独立运行的单进程 Server，**支持多账号**：设备与令牌按账号命名空间隔离，跨账号互不可见。`DSH_SERVER_ACCOUNT`/`DSH_SERVER_PASSWORD` 配置的是**启动种子账号**，其余账号在重启后保留。Server 不提供人工网页登录：Host 用 DSH 当前使用的 DeepSeek 账号授权（`DSH_SERVER_DEEPSEEK_LOGIN=on`），浏览器只能通过 Host 生成的长期浏览器工作区链接进入（`DSH_SERVER_DEEPSEEK_CREATES_ACCOUNTS=true` 允许首次出现的 DeepSeek 身份创建 Server 账号）。Server 的 `/app/remote/` 页面提供账号级浏览器工作区 Host 选择页和可安装 PWA。Host 在本地保存 256 位密钥，只向 Server 注册其 SHA-256 摘要；链接和二维码把密钥放在 URL 片段中。Server 识别该链接、保留 30 天浏览器会话，并允许 Host 轮换密钥或由账号删除 Host 来吊销访问。Host 与客户端填写同一 Server 地址并使用同一账号，设备凭据在重启后保留。0.6.6 起 Server 默认启用 WebRTC signaling，DSH Client 与浏览器工作区的桥接都可使用 LAN/P2P/TURN 并回退 Relay；设 `DSH_SERVER_WEBRTC=off` 可保持 relay-only。Server 仍不包含上游的自定义 Remote Web UI 或 Admin；浏览器工作区使用各 Host 自己的 DSH Web UI。完整配置与部署见 [`apps/server/README.zh.md`](apps/server/README.zh.md)。

## 界面截图

### 桌面端

Host 启动后默认允许控制当前设备，当前电脑即可作为 Host。

在另一台电脑上选择在线 Host，然后打开它的 Workspace。

<p align="center">
  <img src="docs/images/host-list.png" alt="列出在线 Host 的远端工作区选择界面" width="900">
</p>

Workspace 会在 Harness 原生界面中打开，顶部显示当前 Host 和加密连接状态。

<p align="center">
  <img src="docs/images/remote.png" alt="通过端到端加密远程连接运行的 Harness 会话" width="900">
</p>

## 工作方式

```text
DSH Desktop / VS Code 客户端
  ↔ 已认证的端到端加密通道
Host 上的 Remote 插件
  ↔ 支持的 Harness 能力或可选 Codex 工作区支持
Harness 会话/Workspace 或 Codex 项目

浏览器工作区（PWA，/app/remote/）
  ↔ Server Remote Web 桥接
    ↔ Host 上的 Remote 插件
      ↔ Host 自己的 DSH Web UI
```

Harness 主机无需开放公网监听端口。只要能够访问互联网，就可以从任意地方连接，
Remote 通过双向端到端加密链路通信。插件客户端切换到所选 Host 的 Harness 原生 API；浏览器工作区则代理该 Host 自己的 DSH Web UI。两种方式下，原有 Workspace、工具和权限流程都保留在该电脑上。Host 当前注册的全部设置分区也可以
通过 Harness 官方设置 API 在远端配置。凭据值仍然只写，Host 本地的文档打开操作不会暴露到远端。

## 断线恢复、开关，以及什么不会被挪动

任何一次会话丧失都走同一条路径：链路断开、Host 关掉**允许控制本设备**、Host 关掉 Codex，或者对端不再应答
（例如机器被冻结）。恢复固定分三段：

1. **十秒窗口**：至多两次尝试，两次都强制走 Relay；期间**画面保持原样**——不切工作区、不重载。顶部显示
   「重连中」并写明正在接回哪个会话，可以就地取消。
2. **第 10 秒**：客户端回退到自己的本地 shell，所以你不会一直对着一个已经卡住的远程画面。
3. **有界日程**：5、10、20，随后 30 秒，共 **7 次**尝试，接回的是**同一个**会话；用完即**彻底停止**，
   「重连中」随之收起、你留在本地，之后随时可以手动重连。

恢复以**设备 + 工作区种类 + 目录**标识"你原本所在的会话"：Codex 会话恢复后仍是 Codex 工作区，**不会**变成
那台 Host 的 Harness 工作区。**你自己的选择说了算**：如果一次恢复在你取消、或另开了别的工作区之后才落地，
它的结果会被丢弃，你会留在自己选定的地方。

浏览某台 Host 的工作区**不是**会话——它既不占用远程会话，也不武装重连。

**允许控制本设备**只决定这台电脑"能否被控制"：关掉会向 Server 登记标志、**立即断开 Host 链路**，并让 Server
此后拒绝来自该设备的新 Host 连接。它**不会**注销设备、**不会**轮换身份，也**不影响**你用它去控制别人。
关闭控制的设备**仍然列出**，只是标注为离线。

## 实验性 Codex 工作区

Remote 也可以显示已授权 Host 上的 Codex 项目。你从原来的 Workspace 选择器进入，继续在现有 Harness 界面（Desktop、VS Code 或浏览器工作区中的 Host DSH UI）里使用 Codex，不需要学习另一个 Codex 页面。Desktop 选择器和 Host 的 DSH 工作区选择页也可以把 Host 上的目录新增到 Codex 项目目录，不会导入 Harness 存储。

Codex Remote 是面向自有设备的便捷入口。它支持文本 Prompt、可用客户端上的图片 Prompt、模型与
权限控制、停止和审批。它仍以实验功能发布；兼容性工作会继续，而 Codex 会话的丧失恢复与 Harness 会话
**走完全同一条路径**（见[断线恢复、开关，以及什么不会被挪动](#断线恢复开关以及什么不会被挪动)）。

Web 和 Desktop 的审批控件显示所选 Codex 会话经 Host 确认的模式；尚未获知时标明沿用 Host
设置。切换须等 Host 确认成功，发送消息沿用会话当前策略。

Codex 默认关闭，需要在 DeepSeek Remote 设置卡片中手动开启（切换后立即生效，无需重启 DSH）。Host 上装有 ChatGPT 桌面应用时，插件会
自动发现它内置的 `codex.exe` 并直接以 `codex app-server` 通信，**因此不需要运行桌面应用**就能浏览
Codex 项目、加载历史并对话。高级配置和实现细节见
[Codex Remote 技术说明](docs/codex-remote.md)。

较长的 Codex 历史会先取尾部：Host 只建 turn 编号索引（不取 full items），先加载最新 turn，客户端复用最近 60 秒的历史页。可选的
`codex-history-cache-stats.json` 诊断文件**默认关闭**；需要在启动客户端前设置
`DSH_CODEX_HISTORY_STATS=1` 才会产生。文件只含缓存元数据，不含消息正文。

## 端到端加密

Harness 业务流量在 Client 加密，只能由选定的 Host 解密，固定使用
`Noise_IK_25519_ChaChaPoly_SHA256`。连接必须同时通过同账号 membership 与本地固定的设备
identity key 校验。服务端可以协调连接并看到必要的网络元数据，但不能读取会话消息、Prompt、
工具输出、Workspace 路径或 远端文件内容。握手、密钥生命周期、可见元数据、重放保护和
安全边界详见[端到端加密](docs/end-to-end-encryption.md)。

## 网络与传输

Host 只建立出站连接，不监听公网端口，也不要求路由器端口转发。Remote 按
`LAN -> P2P -> TURN -> Relay` 协商路径；WebRTC 不可用或连接失败时，会降级到加密的
WebSocket Relay。0.6.6 起自部署 Server 的浏览器桥使用与 DSH Client 相同的自适应传输，浏览器工作区顶部会显示当前模式；浏览器本身仍通过 HTTPS/WSS 连接 Server。所有路径都承载同一份 Noise 密文，并保持相同的 Host/Client 身份边界。网络拓扑、控制面与数据面、NAT、降级、重连语义和当前验证状态详见[网络与传输](docs/network.md)。

## 安全边界

- 会话流量经过端到端加密；服务端只中继密文，不保存会话明文或设备私钥。
- Server membership 与 Host 本地固定的 peer identity 必须同时授权连接。
- 交互终端使用 Host 本地的 `terminal.enabled`（默认开启），以 Host 用户身份运行，独立于 Agent 审批；不开放通用工具 RPC 或远程桌面。
- Workspace 选择器只列出文件夹，并且只返回受限的只读目录元数据。
- 远端文件预览不能写入、删除、上传、执行文件，也不能调用远端系统的“外部打开”。
- Codex Remote 是可选功能，可以关闭，并遵循与 Remote 其他能力相同的加密 Host 权限边界。
- 移除设备后，其凭证、membership 和已建立的 Remote 连接均会失效。

## 文档

- [插件说明](packages/plugin/README.md)
- [dsh-TUI Remote 使用指南](docs/dsh-tui.md)
- [Codex Remote 技术说明](docs/codex-remote.md)
- [文档索引](docs/README.md)
- [端到端加密](docs/end-to-end-encryption.md)
- [网络与传输](docs/network.md)
- [远程协议](docs/protocol.md)
- [开发进度与路线图](TODO.md)
- 版本兼容详情见[兼容性说明](docs/compatibility.zh.md)。

## 友情链接

- 友情链接：[dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI)（已适配 Remote，参见 [dsh-TUI Remote 使用指南](docs/dsh-tui.md)）
- 友情链接：[LINUX DO 社区](https://linux.do/)
- 友情链接：[赛博刘看山](https://kanshan.r2049.cn/)

## Star History

<a href="https://www.star-history.com/?repos=liguobao%2Fds-harness-remote&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=blue-soda/ds-harness-remote&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=blue-soda/ds-harness-remote&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=blue-soda/ds-harness-remote&type=date&legend=top-left" />
 </picture>
</a>

## 项目声明与商标

本项目是独立的社区项目，不是 DeepSeek 官方产品。DeepSeek 及相关名称和商标归其各自权利人所有。

## License

[MIT](packages/plugin/LICENSE)
