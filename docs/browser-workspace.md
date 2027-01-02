# 浏览器工作区（账号级 PWA）

状态：0.6.3 起，本仓库的移动端入口是账号级浏览器工作区；仓库内的 Android Client 已删除。浏览器工作区不是一套新的会话 UI，而是把所选 Host 自己的 DeepSeek Harness Web 前端经端到端加密通道带到浏览器。Server 到 Host 的链路优先 WebRTC LAN/P2P/TURN，失败时自动回退 Relay。

## 1. 入口与使用

```text
https://<server>/app/remote/#key=<Host 本地密钥>
```

- Host 的 Remote 面板把**浏览器工作区**收在一个紧凑按钮中；点击后才展示链接、二维码、复制/打开和重新生成。链接属于 Host 已授权的 Server 账号，不属于某台 Host。
- Server 不提供网页登录。`/app/login` 仅重定向到 `/app/remote/`；没有有效会话时，账号页显示“需要 Host 链接”，并提供输入框直接粘贴 Host 链接或密钥；兑换后进入账号 Host 管理页。独立运行的 PWA 也通过这一入口建立会话。
- Host 在本地生成并保存 256 位密钥；链接与二维码把密钥放在 URL 片段中。浏览器脚本读取片段，通过 `POST /api/v1/auth/browser-access/redeem` 兑换 30 天 HttpOnly、`SameSite=Strict` 浏览器会话。片段不会随请求发送给 Server，也不进入反向代理或访问日志。
- 兑换成功后浏览器保留 `#key` 片段，因此同一个链接可以收藏、再次打开或重复使用；每次打开都会刷新浏览器会话。
- 页面可安装为 PWA。安装后的 `start_url` 与 `scope` 都是 `/app/remote/`，可以在同一账号的 Host 之间切换；PWA 启动时不带片段，凭 30 天会话进入。独立运行环境的存储如果与浏览器不共享，PWA 会在同一页面要求粘贴一次 Host 链接；会话过期后重新粘贴即可。
- 选择在线 Host 后进入 `/app/remote/<hostId>/`，加载该 Host 自己的 DSH Web UI。
- BFF 会把 Host 身份与链路状态端点写入被代理 DSH 页面的 meta（`dsh-remote-host-id`、`dsh-remote-host-name`、`dsh-remote-link-status`）。Host 插件读取它后，Remote 状态显示“已连接 <Host> Host”，并隐藏其他 Host 的列表与入口，不能从该页面再连接别的 Host；顶部另有与 DSH Client 一致的连接模式状态。
- 离线、DSH Web 不可用、DSH Web 拒绝认证或桥接失败时，BFF 返回独立的说明页；Host 不在线时不会使用旧缓存冒充工作区。

PWA 资产由 Server 提供：

| 路径 | 用途 |
| --- | --- |
| `/app/remote/manifest.webmanifest` | 独立应用 manifest，`start_url`/`scope` 为 `/app/remote/` |
| `/app/remote/sw.js` | pass-through Service Worker，只用于满足安装条件，不缓存任何认证内容 |
| `/app/remote/remote-web.js` | 在账号页和 Host 的 DSH 页注册 Service Worker |

Host 的 DSH HTML 响应会被注入同一份 manifest、Apple/移动 Web App meta、注册脚本和 Host 身份 meta；BFF 不移除也不替换 DSH 页面本身。

PWA 图标来自 `dsh-desktop` 的 1024px 透明源图（与当前 DSH 图标一致）。桌面端和 Android 都使用满版透明的 `icon.png`（256）、`icon-192.png`、`icon-512.png`，manifest 图标使用 `?v=20261231-6`；清单不包含 maskable，也不按 `User-Agent` 分叉，因此 Android/Edge 不会把透明背景涂黑，人物大小与电脑端一致。旧的 `icon-maskable-512.png` 与 `icon-*-safe.png` 仅保留用于兼容已缓存清单。已安装的旧 PWA 可能缓存旧图标，需要卸载重装才能稳定刷新。

## 2. 浏览器会话与持久链接

浏览器会话只有一条入口：**Host 的浏览器工作区链接**。Server 不提供网页登录，也不恢复账号密码或扫码登录按钮。

### 2.1 Host 密钥与链接

1. Host 已经用 DSH 的 DeepSeek 账号授权到 Server，持有 Server 设备凭据。
2. Host 控制接口 `remoteWeb.link` 读取或生成 `browser-access.key`（与 `server-credentials.json` 同目录，权限 `0600`）中的 256 位随机密钥。
3. Host 只把密钥的 SHA-256 摘要通过 `POST /api/v1/devices/self/browser-access` 注册到 Server，Server 把它存到该 Host 设备行的 `browserAccessHash`。
4. 插件把密钥放在 URL 片段 `#key=` 中，并生成二维码。
5. 浏览器调用 `POST /api/v1/auth/browser-access/redeem`。Server 以密钥摘要找到对应 Host 与账号，签发 30 天 HttpOnly 浏览器会话。签发前会清除该浏览器当前持有的旧会话 Cookie，避免反复打开链接累积会话。
6. 该会话用于 `/app/remote/`、`/app/remote/<hostId>/` 和 `/api/v1/auth/me`。页面刷新和 Server 重启后仍可使用。

### 2.2 安全机制与边界

- 密钥只在 Host 本地生成和保存；Server 只保存 SHA-256 摘要。即使 `state.json` 泄露，也不能反推出链接密钥。
- 链接密钥只放在 URL 片段，避免进入查询串、反向代理日志和应用访问日志；兑换请求是 POST JSON，响应设置 HttpOnly、`SameSite=Strict`、HTTPS 下带 `Secure` 的 Cookie。
- 每个摘要只能属于一台设备。Server 拒绝把同一摘要注册到两台 Host，避免一个账号的 Host 冒领另一个账号的链接。
- 兑换与摘要注册都有每 IP 限流（`DSH_SERVER_RATE_BROWSERACCESSREDEEM`、`DSH_SERVER_RATE_BROWSERACCESSREGISTER`）。
- 这是**长期 bearer 链接**，没有设备绑定：任何拿到完整链接的人都能进入该账号的浏览器工作区，直到被吊销。请把它当作密码保存，不要发到公开渠道。
- 吊销方式：
  - Host 插件点击**重新生成**：轮换本地密钥、更新摘要，并删除旧密钥产生的全部浏览器会话。
  - Host 插件“退出授权”：请求 Server 删除摘要和来源会话，并清除本地密钥。
  - Host 重新授权：设备注册会清除旧摘要并吊销其浏览器会话；插件同时丢弃本地密钥。
  - `/app/remote/` 删除 Host：删除设备行、立即断开连接、吊销该 Host 的浏览器会话。
  - 账号密码变更（包括重新应用 `DSH_SERVER_PASSWORD`）会吊销该账号的长期浏览器会话。
- Host 的 DSH Web 被代理后仍保持原权限。能在 Host 本机 DSH Web 做的事，浏览器工作区也能做，包括上传、删除和终端等入口；远程访问不会扩大 Host 的 Harness 权限。

### 2.3 账号与 Host 的关系

链接由某台 Host 签发，但会话属于该 Host 所属的 Server 账号，因此能看到和删除该账号下的 Host。Host 用 DeepSeek 账号授权时绑定到 `deepseek:<平台 id>`；账号名称和平台身份仍由 DeepSeek 验证结果决定，不由浏览器声称。Host 的工作区、工具和权限始终由 Host 自己持有。

## 3. Server 桥接与信任边界

Server 为每个 `(账号, Host)` 维护一个隐藏的 `Remote Web` 客户端身份：

- 身份文件是数据文件旁的 `remote-web-identities.json`，权限 `0600`，保存 Server 侧 X25519 私钥；私钥不通过 HTTP 暴露。
- 该身份以 `managed: "remote-web"` 注册到账号的设备命名空间，普通设备列表会隐藏它，但 Host 仍能解析并校验它。
- Server 以这个身份与 Host 建立现有 Noise 加密通道；Server 0.6.6 起默认按 `LAN → P2P → TURN → Relay` 尝试 WebRTC，运行时不可用或失败时回退 Relay；浏览器只持有 Server 登录 Cookie。
- 浏览器请求由 Server BFF 转发到 Host；Host 插件通过 DSH 的 `webserver/entry-url` 事件取得本机 DSH Web 启动 token，在 Host 内换取 DSH 浏览器 Cookie，再以 loopback `Origin` 请求本机 DSH Web。Server 不接收 DSH 启动 token 或 Cookie。
- 转发到浏览器前，Host 会移除 DSH 响应的 `Set-Cookie`；浏览器 Cookie、Authorization、Origin、Referer 和 fetch 元数据不会作为上游身份凭据发往 Host。
- 0.6.5 起，Host 通过请求上下文和 DSH 已认证的 WebSocket Peer 区分隧道请求。浏览器选择 A 时，工作区 RPC 和流始终由 A 的本地 Gateway 处理，即使 A 的面板正连接 B。Relay 按账号、设备及连接角色清理链路。单次 RPC 超时只回收对应句柄。
- Server 按会话摘要跟踪活动 WebSocket。链接轮换、会话撤销、到期或再次兑换链接替换旧会话时，会关闭被替换会话在所有 Host 上的连接，其他会话保持在线。
- 0.6.5 的 Server 和 Host 通过 `remoteWeb.describe` 与 `ws.open` 协商 `framed`；Host 插件版本变化后 Server 重新探测该能力。双向按最多 1 MiB Base64 数据、256 个片段分批，使用 WebSocket 续帧保持原始文本或二进制消息边界。旧版对端继续使用原协议，超大消息仍受旧限制。每个进程为对应方向的待发送队列设置 128 MiB 总预算。线协议细节见 [protocol.md](protocol.md) 的 Remote Web DSH tunnel 一节。
- 浏览器 WebSocket 与 DSH Web WebSocket 双向转发，单条消息上限 32 MiB（早期 0.6.3 构建为 2 MiB，长会话的大帧会触发断线）；HTTP 响应 HTML 上限 8 MiB，响应体流式转发。浏览器请求的 `Accept-Encoding` 只对静态资源路径（`/plugins/`、`/assets/` 等）转发，Host 插件保留该编码，DSH Web 以 gzip 返回大型客户端插件包；文档 HTML 仍用 identity，便于 BFF 注入 PWA 与 Host 身份。
- Host 对 `/assets/`、`/plugins/` 的 GET 响应按最多 512 KiB 聚合，额外等待最多约 8 毫秒。其他动态响应继续流式读取。
- DSH 的客户端插件前端资源带 `Cache-Control: public, max-age=31536000, immutable` 与 `rev`。浏览器按 URL 缓存，第二次打开同一工作区不再下载约 11 MiB 的原始前端（gzip 后约 3 MiB）。
- Remote Web 页面里的 Remote 状态流不使用 Host 本机的 EventSource 路径：该页面被代理在 `/app/remote/<hostId>/` 下，Host 插件检测 `dsh-remote-host-id` 后改为通过 DSH 连接的 unary `status` 轮询，每 6 秒一次，页面隐藏时暂停，恢复可见后立即刷新，同一订阅最多一个请求在途；本地 DSH 页面仍使用 SSE。

### 3.1 顶部连接状态与 P2P 回退

- 浏览器工作区顶部显示与 DSH Client 相同的连接状态：`LAN`、`P2P`、`TURN`、`Relay`，以及连接中/重连中/离线。点击状态按钮可查看当前设备、线路、Host、连接编号、建立时间、控制通道状态、WebRTC candidate 与字节计数。状态栏位于顶部右侧，与 DSH Client 共用同一套布局，垂直中心与 DSH 原生标题和“后台任务”等控件对齐，并为这些右侧控件预留空间；只保留图标、标签、Host、模式和锁图标，锁图标的悬停/无障碍提示为“Server ↔ Host 加密”，完整说明在展开面板中。窄屏下依次隐藏前缀、Host、锁图标和模式文字，最窄时保留可点击的状态点。浏览器到 Server 是 HTTPS，Server 到 Host 才是端到端加密。
- 浏览器插件读取 `dsh-remote-link-status` meta 指向的 `GET /app/remote/<hostId>/__dsh_remote_link__`，每 4 秒轮询（页面隐藏时暂停，恢复可见后立即刷新），只读、不启动连接。端点返回 Server 到 Host 桥接链路的状态，不包含浏览器到 Server 的 HTTPS 细节。
- Server 桥使用 `AdaptiveTransport` 与 werift 加载 P2P；建链失败、Host 未声明 WebRTC、ICE/TURN 配置不可用或运行时加载失败时，本次连接直接使用 Relay。链路意外关闭后，桥先做一次 Relay 恢复；该恢复连接再断开或失败后，后续连接重新尝试自适应路径。桥在没有任何 HTTP 请求或 WebSocket 后空闲一分钟会被回收，下一次请求重新建链。工作区顶部显示重连状态，恢复后再重新建立原生 stream。
- 链路状态的 WebRTC 诊断读取最多等待 2 秒，超时先用基础统计；状态轮询超时后继续下一次轮询，页面回到前台时立即刷新。Host 插件在并发请求间共享一次 DSH Web 会话交换；遇到 401 时只对非流式 GET/HEAD 自动续期并重试一次，上传与写请求不会重放。
- 浏览器本身仍通过 HTTPS/WSS 连接 Server，不直接与 Host 建立 WebRTC。因此这里的 P2P 指的是 Server 到 Host 的桥接链路；DSH Client 的 P2P 则是 Client 到 Host 的链路。
- 要启用浏览器桥的 P2P，必须同时更新自部署 Server 与 Host 插件；只升级 npm 插件包不能改变 Server 的桥接配置。

因此信任边界是：

- **浏览器腿**由 Server 认证并加密（HTTPS + HttpOnly 会话 Cookie）。Server 是这段浏览器腿的受信终止点，能看到浏览器请求与 Host DSH Web 的明文。Host 的 DSH Web 流量在 Server 与 Host 之间仍受 Noise 加密保护，Relay 只转发密文。
- **DS 账号授权**：Host 登录时 grant 不离开 Host；Server 只验证 Host 提交的 grant 一次并立即丢弃，不保存、也不用于模型调用。浏览器始终拿不到 grant，也不存在网页 DeepSeek 登录回调。
- 浏览器工作区复用 Host 的 DSH Web 权限：能在 Host 本机 DSH Web 做的事，浏览器工作区同样能做，包括上传、删除和终端等 DSH 原生入口。远程访问不会扩大 Host 的 Harness 权限。

## 4. 文件上传

DSH 的文件/图片上传走 `POST /api/session/uploadFileBinary` 的原始流。Server BFF 对以下请求使用分块转发，而不是先读入内存：

- `Content-Length` 大于 1 MiB 的请求；
- 没有 `Content-Length` 的分块请求（浏览器 `ReadableStream` 上传常见）。

每个 `http.write` 帧最多 1 MiB；BFF 对已知长度的大文件按 512 KiB 聚合，未知长度请求随到随发，并以 90 秒 RPC 超时等待 Host 接受。写入结束后用 `http.head` 等 Host 的 DSH Web 响应头（Host 侧最多 60 秒），响应体仍由现有的 `http.read` 循环转发。小请求继续走单次 `http.open` 的缓冲路径。

Server 的 Node `requestTimeout` 为 10 分钟，足以覆盖持续上传；头超时为 30 秒。反向代理还必须允许请求体、关闭请求缓冲并给出足够长的读写超时，示例见下节。

## 5. 反向代理与部署要求

- `DSH_SERVER_PUBLIC_URL` 必须等于浏览器实际访问的 origin（例如 `https://sakakibara.ink:8443`）；Server 会拒绝 Origin 不匹配的请求。
- 必须使用 HTTPS 才能注册 Service Worker、显示安装入口和发送 Secure Cookie。
- `/ws/v1/connect` 需要 WebSocket Upgrade 和大于 75 秒的空闲超时。
- `/app/remote/` 还需要覆盖文件上传与 DSH WebSocket：

```nginx
# 可能与其他 location 共用；按实际证书和上游调整。
location /app/remote/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;

    # 浏览器工作区上传附件。
    client_max_body_size 256m;
    proxy_request_buffering off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```

`$connection_upgrade` 是反向代理常见的 `map $http_upgrade $connection_upgrade { default upgrade; '' close; }`。如果现有配置只处理 `/ws/v1/connect`，需要把 `/app/remote/` 一并覆盖。

## 6. PWA 会话与吊销

- Host 链接密钥：256 位本地随机值，`browser-access.key` 权限 `0600`；Server 只保存其 SHA-256 摘要。链接本身长期有效，但 Host 可以随时重新生成；删除 Host 或重新授权 Host 也会让它失效。
- 浏览器会话：30 天 TTL，只把摘要和来源 Host 写入 `state.json` 的 `webSessions`，Cookie 值不落盘。
- 打开链接时，Server 会清除当前浏览器持有的旧会话 Cookie，再签发新会话；同一链接可以重复使用，不会在服务端无限累积会话。
- 轮换摘要（重新生成链接、重新授权 Host）会删除该 Host 来源的全部浏览器会话；删除 Host 同样删除来源会话并断开连接。
- 账号密码变更（包括启动时重新应用 `DSH_SERVER_PASSWORD`）会删除该账号的长期浏览器会话，并清理该进程内的普通 Web 会话；其他账号不受影响。
- `POST /api/v1/auth/logout` 仍可服务测试和程序调用，会清除当前会话；页面不再提供退出登录入口。
- Service Worker 不缓存认证内容，因此会话失效或切换 Host 后不会残留旧页面的私有数据。

## 7. 调试

默认不输出 Remote Web 负载或凭据。排障时可显式开启：

- Server：`DSH_SERVER_REMOTE_WEB_DEBUG=1`，输出 `[remote-web]` 事件（按 Host 设备 ID 标记，只记录大小、计数和错误码）。
- Host 插件：`DSH_REMOTE_WEB_DEBUG=1`，输出 `[dsh-remote-web]` 事件（只记录端口、路径和帧大小/数量）。

不要在生产环境默认开启。日志和截图可能包含设备 ID 与 URL，提交问题前请自行脱敏。

## 8. 范围与已知限制

- Server 不实现上游站点中的完整自定义 Remote Web UI、Admin 或账号注册站点；它用各 Host 自己的 DSH Web 前端提供浏览器工作区。WebRTC signaling 与按连接授权的 STUN/TURN 配置已在 0.6.6 纳入。
- 浏览器工作区要求 Host 的 DSH Web 正在运行且 Host 在线；Host 的 DSH Web 不可用时显示诊断页。
- PWA 入口按账号统一为 `/app/remote/`，不再为每台 Host 生成独立安装入口。Host 页面仍保留 `/app/remote/<hostId>/` 路径，重定向和相对资源会保持该前缀。
- 浏览器工作区的 Service Worker 是 pass-through 的；不提供离线编辑和离线会话缓存。
- 浏览器端的 DSH Web 认证由 Host 内部换取；不要尝试在 Server 侧注入或缓存 DSH 启动 token。
- 浏览器工作区加载的是 Host 的完整 DSH Web 前端。DSH 0.4.0-rc.2 预加载两个客户端插件组合包（约 6.9 MB 与 4.2 MB 原始大小，gzip 后约 2.0 MB 与 1.0 MB）；它们不是会话历史。首次打开或 DSH/插件升级导致 `rev` 变化时需要重新下载，之后命中浏览器缓存。会话历史仍按页读取（每页最多 50 条并受 4 MiB 加密消息上限约束），不会随前端包大小增长。
