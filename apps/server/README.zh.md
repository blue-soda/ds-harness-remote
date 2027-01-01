# 自部署 Server

[English](README.md) · **中文**

多账号 Remote Server，支持 WebRTC signaling 与端到端加密 Relay；环境变量配置种子账号，Web 提供首页和位于 `/app/remote/` 的账号级浏览器工作区（可安装 PWA）。网页端不做人工登录。Server 不包含在 Host 插件 bundle 中，需要单独部署。

## 自部署页面

首页 `/` 是公开页面。没有登录页：`/app/login` 会跳转到 `/app/remote/`，浏览器只能通过已授权 Host 生成的长期浏览器工作区链接进入账号区域。Host 和客户端填写同一个 Server 地址并使用同一账号。Host 使用 DSH 当前已登录的 DeepSeek 账号授权（见下文）；设备凭据由 Server 保存，浏览器会话使用 HttpOnly Cookie。

## 浏览器工作区（PWA）

已授权到账号的 Host 把长期浏览器工作区链接和二维码收在 Remote 面板的紧凑按钮中。链接形如 `https://<server>/app/remote/#key=<key>`。Host 在本地生成 256 位密钥并保存在 Server 凭据旁，只把它的 SHA-256 摘要注册到 Server；Server 永远看不到密钥本身。浏览器兑换链接后得到 30 天 HttpOnly 浏览器会话。完整流程与信任边界见[浏览器工作区说明](../../docs/browser-workspace.md)。

```text
POST   /api/v1/devices/self/browser-access       Bearer <Host 设备令牌> { hash } -> { registered: true }
DELETE /api/v1/devices/self/browser-access       Bearer <Host 设备令牌>          -> { revoked: true }
POST   /api/v1/auth/browser-access/redeem        { key }                         -> { account, expiresAt, ... } + Set-Cookie
DELETE /api/v1/account/devices/<deviceId>        浏览器会话                       -> 删除 Host、断开连接并吊销其浏览器会话
```

在插件中重新生成会轮换 Host 密钥，并吊销旧密钥打开的全部浏览器会话。删除 Host 会删除设备行、立即断开连接并吊销来源浏览器会话。

账号页 `/app/remote/` 列出该账号下的 Host；`/app/remote/<hostDeviceId>/` 通过 Server 到 Host 的链路代理该 Host 自己的 DSH Web UI，优先 WebRTC LAN/P2P/TURN，失败时回退 Relay。浏览器本身仍通过 HTTPS/WSS 连接 Server。PWA 资源是 `/app/remote/manifest.webmanifest`、`/app/remote/sw.js` 和 `/app/remote/remote-web.js`。浏览器拿不到 DeepSeek grant；Server 只验证 Host 提交的 grant 一次，随后丢弃。

浏览器工作区顶部显示当前连接模式与线路详情。Server 会注入 `dsh-remote-link-status` meta，并提供只读的 `GET /app/remote/<hostId>/__dsh_remote_link__` 状态端点；该端点需要有效的浏览器会话。

Server 的 Node `requestTimeout` 为 10 分钟，以便流式上传完成；`/app/remote/` 还需要反向代理允许较大的请求体、关闭请求缓冲并设置足够长的读写超时。账号密码变更会吊销该账号的长期浏览器会话。

## Docker 部署

```bash
cd apps/server
cp .env.example .env
# 编辑 .env，设置账号、密码和访问地址
docker compose up -d --build
```

打开 <http://localhost:8080>。设备凭据保存在 `server-data` 卷。示例 `.env` 已启用 Host 的 DeepSeek 授权与首次账号创建，请按部署策略调整这两个值；停止使用 `docker compose down`。

发布镜像由 GitHub Tag 工作流构建。生产环境应使用 HTTPS 反向代理，不要直接把 Node 监听端口暴露到公网。

## 本地启动

需要 Node.js 22、pnpm 9.15.4。在仓库根目录执行：

```bash
pnpm install
pnpm --filter @dsh-remote/protocol build
pnpm --filter @dsh-remote/server build
cp apps/server/.env.example apps/server/.env
```

编辑 `apps/server/.env`，设置账号和至少 12 字符的密码，然后启动：

```bash
cd apps/server
node --env-file=.env dist/main.js
```

打开 <http://localhost:8080>。Host 和客户端填写同一 Server 地址。用 DSH 当前已登录的 DeepSeek 账号授权 Host，然后打开 Host 的浏览器工作区链接。建议账号使用邮箱格式，以兼容现有客户端。

| 环境变量 | 用途 / 默认值 |
| --- | --- |
| `DSH_SERVER_ACCOUNT` | 必填，启动时的种子账号（每次启动按此变量校正该账号） |
| `DSH_SERVER_PASSWORD` | 必填，至少 12 字符；修改后该账号的设备令牌失效，设备需重新授权 |
| `DSH_SERVER_DEEPSEEK_LOGIN` | 设为 `on` 启用 Host 的 DeepSeek 账号授权端点；**默认关闭** |
| `DSH_SERVER_DEEPSEEK_PLATFORM` | 可选，账号平台地址，默认 `https://platform.deepseek.com` |
| `DSH_SERVER_DEEPSEEK_CREATES_ACCOUNTS` | 可选，默认关。设为 `true` 时首次出现的 DeepSeek 身份在为 Host 授权时会自动建号 |
| `DSH_SERVER_PUBLIC_URL` | 浏览器访问地址，默认 `http://localhost:8080` |
| `DSH_SERVER_HOST` | 监听/端口映射地址，默认 `127.0.0.1`；局域网设为 `0.0.0.0` |
| `DSH_SERVER_PORT` | 默认 `8080` |
| `DSH_SERVER_DATA_FILE` | 默认 `data/state.json`，相对启动目录 |
| `DSH_SERVER_LOG_FILE` | 可选，生命周期日志文件；默认为 state.json 同目录下的 `logs/server.log` |
| `DSH_SERVER_LOG_MAX_BYTES` | 可选，单个文件上限，默认 1 MiB；写入会超限时先轮转 |
| `DSH_SERVER_LOG_FILES` | 可选，保留文件数（含当前文件），默认 3，最多 10 |
| `DSH_SERVER_RATE_BROWSERACCESSREGISTER` | 可选，注册 Host 浏览器密钥的每 IP 每分钟限制，默认 60 |
| `DSH_SERVER_RATE_BROWSERACCESSREDEEM` | 可选，兑换 Host 浏览器链接的每 IP 每分钟限制，默认 120 |

**多账号与隔离**：设备与令牌按账号命名空间隔离——不同账号即使设备 `deviceId` 相同也互不影响，设备发现与连接配对都限定在同一账号内，跨账号查询返回 404。`DSH_SERVER_ACCOUNT` 只是启动种子账号，其余账号在重启后保留。没有自助网页注册：只有当首次出现的 DeepSeek 身份为 Host 授权且 `DSH_SERVER_DEEPSEEK_CREATES_ACCOUNTS=true` 时才会建号。

**状态文件升级**：旧版单账号格式（`version: 1`）无法无损并入按账号隔离的结构（两个账号可以合法持有同一 `deviceId`）。检测到旧格式时服务会将其重命名为 `state.json.v1.bak` 并以空账号启动，**不会崩溃、不会删除数据**，代价是设备需重新注册与授权。

**设备数与登出**：插件登出**只清理本地凭证**——不吊销设备、不轮换身份，因此同一安装再次登录会**复用同一设备行**（服务端在 `register` 中作废该设备此前的全部令牌）。每账号设备数上限为 **256**，且**只在新 `deviceId` 注册时判定**（已有设备复用同一行、不占新名额）。代价是：登出后设备**仍留在账号中**（离线可见），且其旧令牌在**下次登录之前仍然有效**（access 1 小时、refresh 30 天），所以登出不是"立即断权"手段。要彻底移除一台设备或释放名额，请在 `/app/remote/` 使用 **删除 Host**（或用浏览器会话调用 `DELETE /api/v1/account/devices/<id>`）；它会立即断开 Host 并吊销其链接打开的浏览器会话。机制与代价详见 [`docs/plugin-integration.md` §6.1](../docs/plugin-integration.md)。

公网使用 HTTPS 反向代理，并将 `DSH_SERVER_PUBLIC_URL` 设为实际域名；代理需支持 `/ws/v1/connect` 的 WebSocket Upgrade，空闲超时大于 75 秒；`/app/remote/` 同样需要 WebSocket Upgrade、较大的上传请求体和足够长的读写超时。Nginx 示例见 [docs/browser-workspace.md](../../docs/browser-workspace.md)。

## WebRTC / P2P

WebRTC signaling 默认启用。Server 按 Client 请求的传输、Server 支持的传输与 Host 声明的 capability 求交集；没有共同传输时返回 `CAPABILITY_NOT_SUPPORTED`。只有协商到非 Relay 传输的连接才会转发 signaling，且只在连接的两个设备之间转发。只声明 Relay 的旧 Client 保持原有的 relay-only 行为。

浏览器桥（`Remote Web` 身份）与 DSH Client 使用同一套自适应传输：加载 werift 并依次尝试 `LAN → P2P → TURN → Relay`；werift 加载失败或协商失败时直接使用 Relay。链路意外关闭后的恢复先用 Relay，下一次新建连接再尝试 P2P。

`GET /api/v1/turn/credentials?connection_id=<id>` 只对该活动连接的 Client 与 Host 可用。协商到 TURN 的连接返回配置的完整 STUN/TURN 列表；直连连接只返回 STUN；未知、已结束或未启用 WebRTC 的连接返回 404。

| 环境变量 | 用途 / 默认值 |
| --- | --- |
| `DSH_SERVER_WEBRTC` | 设为 `off` 关闭 P2P 与 WebRTC signaling；默认启用 |
| `DSH_SERVER_STUN_URLS` | 逗号分隔的 STUN URL；默认 `stun:stun.l.google.com:19302,stun:stun.cloudflare.com:3478`；设为空值表示不下发 STUN |
| `DSH_SERVER_TURN_URLS` | 逗号分隔的 TURN URL；只有条目以 `turn:` 或 `turns:` 开头时才启用 TURN |
| `DSH_SERVER_TURN_USERNAME` | 与 TURN URL 配对的用户名 |
| `DSH_SERVER_TURN_CREDENTIAL` | 与 TURN URL 配对的凭据 |
| `DSH_SERVER_WEBRTC_FALLBACK_TIMEOUT_MS` | WebRTC 尝试回退 Relay 前的等待时间；默认 8000 |

`DSH_SERVER_STUN_URLS` 为空（或关闭 WebRTC）时，共享 werift 工厂会清除 werift 隐式的 `stun.l.google.com` 回退，只收集 host candidate。0.6.6 使用部署者配置的 TURN 凭据，不动态签发带 TTL 的密码。请使用专用 TURN 凭据并在泄露时轮换。要启用浏览器工作区的 P2P，需同时更新本 Server 与 Host 插件。

## DeepSeek 账号授权（Host）

Host 使用 **DSH 已登录的 DeepSeek 账号**授权。Server 端点：

```text
POST /api/v1/auth/deepseek   { token }   -> { account, token, expiresAt, ... }   账号会话响应
```

**它如何确认身份**：Server 拿到客户端提交的账号授权（grant）后，**自己**调用账号平台：

```text
GET {platformOrigin}/auth-api/v0/users/current
    User-Agent: <浏览器 UA>          ← WAF 要求，见下
    x-dsh-auth-token: <grant>
    x-client-*: 5 个客户端标识头
-> { code: 0, data: { biz_code: 0, biz_data: { id, email, id_profile } } }
```

`biz_data.id` 是平台稳定账号 ID，Server 用它作为绑定键，账号名为 `deepseek:<id>`。**grant 只用于这一次查询，用完即弃，不落盘。**

**因此绑定是确定性的**：同一个人无论从哪台设备、用哪个 grant 登录，平台返回同一个 `id` → 绑定到同一个 Server 账号，该账号下的设备互相可见。客户端自报的身份**不参与**绑定（伪造无效）；平台没返回 `id` 时拒绝登录，不做猜测。

**WAF 要求浏览器 UA**：`platform.deepseek.com` 前置的 WAF 对没有浏览器 User-Agent 的请求直接返回 **429**（连平台首页也一样），无论请求头是否完整。因此 `apps/server/src/deepseek.ts` 中的 `BROWSER_USER_AGENT` 是协议的一部分，不是可选的礼貌头；改动它会让所有登录失败（症状：假 token 也返回 502，而不是 401）。

**账号创建**：默认拒绝未绑定的身份（403）。设 `DSH_SERVER_DEEPSEEK_CREATES_ACCOUNTS=true` 后自动建号，账号名为 `deepseek:<id>`。

**回环回调**：DeepSeek 的 Host 登录使用 PKCE，平台只接受回环 `redirect_uri`。Host 插件运行在用户自己的机器上，浏览器登录与回调都在本机完成。Server 没有网页登录、网页回调或网页 DeepSeek 流程；Host 只把拿到的 grant 提交一次到 `POST /api/v1/auth/deepseek`，浏览器只能通过 Host 生成的浏览器工作区链接进入。

**当前部署的安全边界**：`DSH_SERVER_DEEPSEEK_CREATES_ACCOUNTS=true` 允许首次出现的 DeepSeek 身份在为 Host 授权时创建账号。账号之间仍完全隔离；若只面向特定用户，请加白名单或改为预绑定。

## 功能

- 支持多账号设备注册、凭据刷新、设备发现、Control、WebRTC signaling、按连接授权的 ICE/TURN 配置与端到端加密 Relay；账号间完全隔离。
- Host 使用 DSH 已登录的 DeepSeek 账号授权，网页端不做人工登录；浏览器只能通过 Host 的长期链接进入。
- 单进程运行；持久化保存 `data` 目录。重启后设备凭据保留，浏览器会话有效期为 30 天；修改密码后该账号设备需重新授权。

验证：`pnpm --filter @dsh-remote/server test`。真实跨机与长期连接仍待回归。界面说明见 [DESIGN.md](DESIGN.md) 与 [web/UPSTREAM.md](web/UPSTREAM.md)。

## 发布 Tag 检查

发布 Tag 必须与根 `package.json` 和 `packages/plugin/package.json` 的版本一致，例如 `v0.4.15`。Tag 工作流会执行 workspace check、测试、构建、插件 npm 打包、Browser 扩展打包和 SHA256 校验；Server Docker 镜像也从同一个 Tag 构建。

本地可先运行：

```bash
pnpm --filter './packages/**' -r build
pnpm -r check
pnpm -r test
NODE_ENV=production pnpm -r build
node scripts/verify-dsh-plugin.mjs
pnpm --dir packages/plugin pack --pack-destination /tmp/dsh-release-assets
```

## 生命周期日志

Server 是唯一能证明"一条远程连接为什么结束"的一方：它掌管控制心跳与 link 注册表，所以客户端停止应答、
link 因协议错误被丢弃、Host 掉线都在这里最先出现。日志一行一个 JSON 对象，写入 `DSH_SERVER_LOG_FILE`，
并按 `DSH_SERVER_LOG_MAX_BYTES` 轮转为 `.1`、`.2` …，最多保留 `DSH_SERVER_LOG_FILES` 个文件，
因此长期运行也不会把磁盘写满。**只记录标识符与结果码**，不写 token、私钥、握手字节或 relay 密文。

记录的事件：`server.started`、`server.stopped`、`peer.online`（设备、角色、版本、能力数）、
`peer.offline`（设备、角色、code、原因如 `heartbeat-timeout` / `slow-consumer` / `socket-closed`，
以及被牵连的 link 数）、`link.created` / `link.accepted` / `link.rejected` / `link.ready`、
`link.dropped`（connectionId、双方设备、code、当时阶段）、`hello.rejected` / `frame.rejected`。

排查"客户端后台久了断联"时，`peer.offline` 的 `reason: heartbeat-timeout` 与 `link.dropped` 的
`code` 就是证据链的开端；把它与客户端插件日志里的 `remote Harness transport lost; reconnecting`
对齐时间，即可判断断联来自网络、Server 判定还是客户端自身。
