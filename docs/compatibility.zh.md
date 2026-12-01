## 版本兼容

**破坏性更新声明：** Plugin `0.4.1` 已移除早期实验性的 Remote 业务 RPC
（`sessions.*`、`session.*`、`permissions.respond`、`sync.from`）。Harness
会话流量现在只通过官方 rc.2 `ApiProxy` 或 v0.1.2 Typert Remote Gateway 承载；
本插件不提供旧 RPC 的适配层或 wire format 翻译。

除下表之外，`0.4.28` 还已在 **`dsh 0.2.1-alpha.1`**（当前 Desktop 构建）上验证：跨机打开远程
CodeX 工作区、加载会话历史与对话均正常，且其投影与 Workspace baseline 字段满足该版本的要求。
Codex 侧基线（App Server **0.160.0**）、Windows 路径差异、维护风险与"上游升级后的只读自检"
记录在 [Codex Remote 技术说明](codex-remote.md)。

Plugin `0.4.28` 主要用于兼容 DeepSeek Harness `dsh-v0.2.0-rc.2`，同时保留 `dsh-v0.1.7-rc.1`，并保留
`dsh-v0.1.6-alpha.2` 及更早版本的 settings 兼容路径；它也兼容 `dsh-v0.1.1-rc.2` 与
`dsh-v0.1.2-alpha.1`–`rc.1`：rc.2 继续使用官方 legacy `ApiProxy`，v0.1.2 使用官方
Typert Remote Gateway；另外支持 `dsh-v0.1.5-rc.1`、`dsh-v0.1.6-alpha.1` 与 `dsh-v0.2.0-rc.2` 的 Session V3
官方 Typert Remote Gateway——`0.1.6` 上报的 patch 为 `6`，会选中同一个 Session V3
profile，不需要额外的 wire format 适配层。运行 rc.2 的 `0.4.13` Client 仍可通过
legacy capability 降级连接旧 rc.2 Host。`0.4.28` 还会同时从 CLI 入口与 0.2.0 Desktop
外壳的 `@deepseek-ai/dsh-desktop-host` 入口读取 Harness 版本，使当前 Desktop 启动的 Host
继续上报 `harnessVersion`，按版本生效的 Workspace 兼容路径（legacy `workspaceFiles/changes`、
字节范围读取）不会失效。

Remote Web/Desktop 和 Android App 还会把已发布旧会话中仍然上报的已退役 `code`
agent preset 归一为 `ptc`，因此旧会话可以在 `dsh-v0.1.5-rc.1` 或 `dsh-v0.1.6-alpha.1`
上恢复，而无需修改 DeepSeek Harness 本身。

Desktop 两端必须使用兼容的 Harness carrier。`0.4.28` 会在 Host 暴露 rc.2 ApiProxy 时
选择 legacy ApiProxy 路径，Session V3 Desktop Client 也可以通过 Remote 侧的历史与事件归一化
打开 legacy v0.1.2 Typert Remote Host。legacy Typert Client 仍会在切换原生 UI 或修改 Workspace
前拒绝 Session V3 Host。

`0.4.29` 的兼容目标与 0.4.28 相同，新增 Windows 状态文件写入重试，详见 CHANGELOG。

`0.5.0` 的 carrier 代际不变（rc.2 `ApiProxy`；v0.1.2 alpha.1–rc.1、v0.1.5 rc.1、v0.1.6 alpha.1 与 v0.2.0 rc.1 Session V3 Typert Remote），改的是恢复：所有丧失复用同一条阶梯（10 秒快速窗口、强制 relay、保留视图 → 第 10 秒回退本地 → 有界的 5/10/20/30 秒日程，走完彻底放弃），恢复只还原同一个会话（设备 + 工作区种类 + 目录），用户自己的取消或另选工作区优先于之后才落地的恢复，Codex 域改用 `codex.app.capability` 只在真实翻转时声明可用性——因此关闭 Codex 不再干扰同一条链路上的 Harness 会话。设备只有一份身份（`role` 只存在于连接上）。

`0.5.1` 的 carrier 代际与恢复阶梯都不变，改的是"谁可以登录"：只有用户刚在浏览器里完成的授权才会注册这台设备；未登录被当作一种状态而不是错误（面板用登录按钮回应，不显示任何错误文案）。Codex **默认关闭**，需在 DeepSeek Remote 设置卡片中开启且立即生效；已经开启过的安装保持开启——插件的开关写的是 home 级 patch，它在 bundle patch 之后应用。

`0.5.2` 除 Remote 状态药丸的 CSS 外没有任何变化：窄屏下它改为在视口中居中，并与头部其它控件共用同一条中线（不再偏低、偏右）。安装钉版更新为 `0.5.2`；上面 `0.5.1` 的内容仍然适用。

`0.5.3` 同样不改线协议：凭据刷新锁现在会记录持有者，并只在**持有进程已不存在**时被接管（没有持有者的锁在 10 分钟后视为遗弃）；此前它会永久留下，让之后每次登录都报 `SERVER_CREDENTIALS_BUSY`。**活着的实例（包括被挂起的）依旧不抢占**，一次性 refresh token 仍然受保护。上面的内容仍然适用。

`0.5.4` 不改线协议：被另一个实例顶替的连接（`CONNECTION_REPLACED`，服务端码 `4003`）不再终止重连，而是记录「待命」并每 5 分钟重试一次（`reconnect.replacedRetryMs`，默认 `300000`），对方退出后自动接管；此前它会永久停止重连，导致赢家离开后设备一直离线。鉴定类错误仍然终止，自我替换仍然被忽略。上面的内容仍然适用。


0.5.5 不改线协议：插件的 Server 授权现在双向跟随 DSH 的 DeepSeek 会话（DSH 已登录则自动授权本设备；DSH 退出则插件一并登出并断开），对账每 10 秒最多一次。是否建号仍由 Server 侧配置决定，账号按平台 id 匹配。上面的内容仍然适用。

`0.5.6` 同样不改线协议，并恢复了 0.5.5 弄错的形状：Codex Session 重新是 `codex:<threadId>`，`thread/list` 每个 thread 只报一行（最新的 rollout），不再发布 `<id>~<createdAt>~<n>` 行键。0.5.5 产生的客户端键仍会在 Host 上解析回真实 thread id，所以缓存中的 Session 继续可用。上面的内容仍然适用。

`0.5.7` 不改线协议：Remote 历史页（首屏与旧页一致）统一钳到 50/30/20/12/6/3/1 阶梯，保证第一屏始终小；会话中途切换工作目录后，Host 会在派发前把 `workspaceFiles` 路径重定位到实时的 `workingDirectory`；Host 在控制帧队列之外立即应答 Server 心跳，慢处理器不会再让设备看起来离线或卡住自己的重连。上面的内容仍然适用。

`0.5.8` 不改线协议：Codex 历史只建 turn 编号和事件数索引（不取 full items），full items 按尾部窗口加载并沿用 50 条首屏阶梯，seq 连续，客户端复用最近 60 秒的历史页。可选的 `codex-history-cache-stats.json` 诊断文件默认关闭，只有客户端环境设置 `DSH_CODEX_HISTORY_STATS=1` 时才写。上面的内容仍然适用。

`0.5.9` 不改线协议：把 DSH 0.2.2 的 `job/list`、`job/follow` stream 和 `job/kill` 调用加入 Host 的 Remote 白名单；同时把 Client 本地的 `account/*`、`web/*`、`remoteAccess/*`、`schedule/*` 命名空间保持在本地，不再先发 Host、被拒绝后再兜底并打印 warning；当 `workspace/create` 因目录已删除而遇到 ENOENT 时，Host 会按字面路径从工作区列表返回已有条目。缺少 job 端点时客户端会把 `job/list` 退回本地且打不开 `job/follow`；工作区目录消失时则可见但打不开。现在任务列表、实时输出和人工终止都能通过 Remote 使用，Host 自己能打开的工作区 Client 也能打开。上面的内容仍然适用。

`0.6.0` 不改线协议：修复原生工作区文件读取越界，串行化首次身份创建，Codex 在 Thread 终态时释放 writer lease，并让 Windows Codex 发现按新到旧尝试所有已安装 build。Remote 弹窗改为 body portal，避免新版 DSH 移动端侧栏的 transform 限制其布局；卡片入口文案改为 **Codex设置**。协议和端点集合不变。

`0.6.1` 不改线协议：已过期的 Server 凭据按未授权处理，不再因为凭据文件存在就视为“已登录”；长期离线的设备可以通过已登录的 DSH DeepSeek 会话重新授权，而不是一直停在登录界面。上面的内容仍然适用。

