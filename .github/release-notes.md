## Remote 0.6.2 · DSH 0.3

本版已用官方 [DSH 0.3.0-rc.5](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.5) 验证。建议控制端和被控端一起升级。尚未验证 DSH 0.3.0 正式版。

- 适配新版插件管理器和会话事件接口，远程窗口可以加载分段历史记录，并继续接收会话更新。
- 修复插件详情页不显示 Remote 设置的问题。自动授权失败后可以直接重试。未保存授权时，空主机列表不再被当作已登录。
- 通过 DSH 的工作区服务定位会话目录，对工作目录变化后重新解析的文件路径再次校验。
- 恢复 Web 面板的实时状态推送。只有 DSH 所有者可以使用本机控制接口，撤销授权后状态流随即断开。
- 修复 Linux 桌面版启动时账号服务晚于 Remote 就绪导致的登录失败。打开 Remote 时会重新读取账号状态，过期设备可通过现有 DSH 会话重新授权。
- 区分新签发的 DeepSeek 授权和独立账号密码授权。退出 DSH 账号时，Remote 只清除对应的 DeepSeek 授权。旧凭据若只记录为账号授权，需重新登录一次才能建立关联。

### 升级 / Upgrade

```sh
dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.2
```

桌面版将命令中的 `--profile web` 换成 `--profile desktop`，并使用桌面版配套的 DSH CLI。安装后重启对应的 DSH 实例。离线分发可将命令中的包名和版本换为下载的插件包路径。浏览器扩展 ZIP 是独立的启动器，仍使用其原有的托管服务。

For Desktop, use its bundled CLI and replace `--profile web` with `--profile desktop`. Restart the affected DSH instance. To install the release archive, replace the package specifier with the local path to the downloaded tarball. The browser extension ZIP is a separate launcher for its existing hosted service.

### English

Tested with the official **DSH 0.3.0-rc.5** Web profile. Upgrade both peers together. The final DSH 0.3.0 release has not been verified.

- Updated plugin-manager integration, paged session events and observation endpoints.
- Restored Remote settings in the plugin manager. Failed automatic sign-in allows a retry. An empty host list without a local credential leaves the sign-in prompt visible.
- Resolved workspace roots through DSH and rechecked file paths after working-directory changes.
- Restored live Web status updates. Local controls require the DSH owner, and revocation closes the stream.
- Fixed sign-in on Linux Desktop when the DeepSeek account service starts after Remote. Opening Remote can now renew an expired device authorization using the existing DSH session.
- New DeepSeek credentials follow DSH sign-out. Independent password credentials remain valid. Older credentials recorded as account logins need one fresh DeepSeek sign-in to establish this link.

### 验证范围 / Verification

在 [Linux 桌面版 rc.5](https://github.com/ffyfox/dsh-desktop-linux/releases/tag/v0.3.0rc5) 上验证了原有登录、设备上线、主机列表和状态流。两个独立的 DSH Web 实例通过本机 Relay 双向打开工作区、创建会话、读取事件和文件，再切回本地。测试未调用模型。

Linux Desktop rc.5 retained the existing login and device identity. Host presence, device discovery and the status stream were verified. Two isolated DSH Web profiles connected in both directions through a local relay. Each opened a workspace, created a session, read events and a file, and switched back to local mode. No model calls were made.
