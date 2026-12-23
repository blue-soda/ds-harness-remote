<p align="center">
  <img src="docs/logo.svg" alt="DeepSeek Harness Remote" width="600">
</p>

<p align="center">
  <strong>English</strong>
  &nbsp;·&nbsp;
  <a href="README.zh.md">中文</a>
  &nbsp;·&nbsp;
  <a href="docs/README.md">Documentation</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/blue-soda/ds-harness-remote/releases">Releases</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/liguobao/ds-harness-remote/issues/20">iOS</a>
</p>

<p align="center">
  <a href="apps/server/README.md">Self-hosting</a>
  &nbsp;·&nbsp;
  <a href="https://www.npmjs.com/package/@blue-soda/dsh-remote">npm</a>
  &nbsp;·&nbsp;
  <a href="https://dshfind.com/zh/plugins/blue-soda/ds-harness-remote?ref=badge"><img src="https://dshfind.com/api/badge/blue-soda/ds-harness-remote?metric=downloads&amp;lang=zh" alt="dshfind downloads" width="137" height="20" align="absmiddle"></a>
</p>

> **This is a fork.** It continues [liguobao/ds-harness-remote](https://github.com/liguobao/ds-harness-remote)
> (MIT) and is published as [`@blue-soda/dsh-remote`](https://www.npmjs.com/package/@blue-soda/dsh-remote).
> The original project and its contributors are credited in [LICENSE](LICENSE) and `contributors`.
>
> What this fork adds:
>
> - **Multi-account self-hosted Server**: devices and tokens are isolated per account, with DeepSeek platform sign-in and a WeChat OAuth entry.
> - **Remote Codex that actually works on Windows**: workspace authority compares paths case-insensitively, and the `codex.exe` bundled with the ChatGPT desktop app is discovered automatically - browsing projects, loading history and chatting all work **without running that app**.
> - **Real failures fixed**: opening a remote Codex workspace no longer makes the native window unusable, session history loads again, call fields the App Server declares are no longer refused, and the momentary Windows `EPERM` on state-file writes is retried.
> - **Experience work**: sign-out keeps only the navigation-bar entry and also leaves the borrowed DeepSeek account while keeping the device identity (so it costs no account device slot); returning from the background reconnects automatically; the settings card toggles the Codex connection and confirms or overrides the binary path.
> - **Published to npm** as `@blue-soda/dsh-remote`, while the plugin instance id, settings namespace and CLI command name stay unchanged, so **existing installs, device authorization and settings need no migration**.

## Connect once. Ready whenever you are.

Continue using your DeepSeek Harness instance from a phone, computer, or browser.

Return to the same Harness session from whichever device is with you. Harness keeps running on your work computer, with the same workspaces, tools, and project setup. Remote is simply another window into that environment.

The DeepSeek Harness desktop edition is supported. When installing manually, use this pinned
plugin version through DSH's plugin manager:

`@blue-soda/dsh-remote@0.6.2`

## Features

- Continue active sessions and review their latest progress from another device
- Send new instructions, change direction, and use image prompts with [compatible Harness versions](docs/compatibility.md)
- Answer questions and permission requests from clients with live conversation controls
- Support the DeepSeek Harness desktop edition with pinned Remote plugin releases
- Open workspaces from another authorized computer on the same account
- Reuse the native Harness interface instead of maintaining a separate desktop conversation UI
- Run a terminal-only [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI) profile as a Host and authorize it with a GitHub QR code
- The Harness Host does not need a public listening port. Connect securely from anywhere with internet access over a bidirectional end-to-end encrypted channel
- Native workspace files, read-only previews, terminal access, and authorized local development-service previews are available through the Harness sidebar.
- 0.6.2 supports the DSH `0.3.0-rc.5` plugin manager, session events and workspace file API.
- 0.6.1 treats expired Remote credentials as unauthorized, so a long-offline device re-authorizes through the logged-in DSH session instead of staying on "正在登录…".
- 0.6.0 confines native workspace-file reads to the workspace and fixes the mobile Remote dialog and stale exit control.

## Install

### DeepSeek Harness Desktop support

Remote supports the DeepSeek Harness desktop edition. Use this pinned plugin version through the
command-line installation below:

`@blue-soda/dsh-remote@0.6.2`

### dsh-TUI Host

For terminal Host setup with [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI), see the
[dsh-TUI Remote guide](docs/dsh-tui.md).

### Command-line installation

Add the exact package version through DSH's plugin manager for the `web` profile:

```sh
dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.2
```

`-w` targets the profile's own workspace root. It is required on pnpm below 11, which
otherwise refuses the add with `ERR_PNPM_ADDING_TO_ROOT`.

Restart Harness after installation.

Do not install this package directly with npm. Only `dsh plugin` updates the selected profile and
adds the bundle's configuration layer.

### Android client

This repository's Android app comes from the upstream Remote repository. We maintain our own build as
[**blue-soda/deepseek-harness-android-app**](https://github.com/blue-soda/deepseek-harness-android-app/tree/master):
an APK that runs DSH locally on Android and already bundles the Remote plugin.

Tap **Prompts** beside the composer's `+` button to open the saved prompt list, then tap a prompt to send it. Edit prompts in the same panel. Files, Terminal, and Trajectory remain under `+` → **Tool access**.

### Automated installation (background service)

Install Remote Host as a background service. For service management, login, directory settings,
and uninstallation, see the [installation guide](docs/installation.md).

macOS / Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/blue-soda/ds-harness-remote/main/scripts/install.sh | bash
```

Windows PowerShell (run as administrator):

```powershell
$installer = "$env:TEMP\install.ps1"
Invoke-WebRequest -UseBasicParsing https://raw.githubusercontent.com/blue-soda/ds-harness-remote/main/scripts/install.ps1 -OutFile $installer
& $installer
```

## Quick start

1. Open **Remote** from the Harness sidebar.
2. Sign in from the Remote card with your **DeepSeek account**: this fork's plugin offers only that method, and the GitHub/Zhihu QR and account-password entries are gone from the modal (their server-side implementations remain).
3. The Host starts with control of the current computer enabled. Remote terminal access is also enabled by default; you can turn it off in the detailed Remote settings.
4. On another device, open the DeepSeek Harness desktop edition or the Android client and sign in to the same account.
5. Select the online Host, then choose an existing workspace or browse remote directories to open one.

The plugin ships `https://sakakibara.ink:8443` as its default Server. To run your own multi-account
Server, see the [self-hosted Server](apps/server/README.md); its Web page offers sign-in and device status.

## Self-hosted Server

Run the optional single-process, Relay-only Server in [`apps/server`](apps/server/README.md). It **supports multiple accounts**: devices and tokens are namespaced per account and stay invisible across them. `DSH_SERVER_ACCOUNT`/`DSH_SERVER_PASSWORD` configure a **seed account**; other accounts survive restarts. Account creation is **off by default** - enable it with `DSH_SERVER_REGISTRATION_CODE`, or sign in with a DeepSeek platform account (`DSH_SERVER_DEEPSEEK_LOGIN=on`) or a QR provider (`DSH_SERVER_OAUTH_PROVIDER=github|wechat`); `DSH_SERVER_PASSWORD_LOGIN=off` disables password login. The Web page currently offers login and device status only. Point both Host and Client at your Server URL and sign in to the same account; device credentials survive restarts. It is Relay-only: no Remote Web session UI, Admin or WebRTC/TURN. See [`apps/server/README.md`](apps/server/README.md) for the full configuration.

## Screenshots

### Desktop

The current computer starts with **Allow control of this device** enabled and is available
as a Host.

On another computer, select an online Host and open one of its workspaces.

<p align="center">
  <img src="docs/images/host-list.png" alt="Remote workspace picker listing online Hosts" width="900">
</p>

The workspace opens in the native Harness interface, with the active Host and encrypted
connection status shown in the header.

<p align="center">
  <img src="docs/images/remote.png" alt="A Harness conversation running through an encrypted remote connection" width="900">
</p>

## How it works

```text
DSH Desktop / Remote Web / Android
  ↔ authenticated, end-to-end encrypted channel
Remote Plugin on the Host
  ↔ supported Harness or optional Codex workspace support
Harness sessions/workspaces or Codex projects
```

The Harness Host does not need a public listening port. You can connect from
anywhere with internet access, and Remote communicates over a bidirectional end-to-end encrypted channel.
It switches the client to the selected Host's native Harness API, so the original workspace,
tools, and permission flow remain on that computer. Every settings namespace currently
registered by the Host can also be configured remotely through the official Harness settings
API. Credential values remain write-only, and Host-local document/open actions are never exposed.

## Reconnecting, switches, and what stays put

Every way a session can be lost takes the same path: the link is dropped, the Host turns **Allow
control of this device** off, the Host switches Codex off, or the peer stops answering (a frozen
machine). Recovery always runs in three stages:

1. **A ten-second window** with at most two attempts, both forced over the Relay path, while the view
   stays exactly as it is - no workspace switch, no reload. The header shows a **reconnecting**
   indicator naming the session it is putting back, and you can cancel it there.
2. **At the ten-second mark** the client falls back to its own local shell, so you are never left
   staring at a frozen remote view.
3. **A bounded schedule** - 5, 10, 20, then 30 seconds, seven attempts in total - puts the *same*
   session back and then stops for good. When it runs out the indicator goes away and you stay local;
   you can reconnect by hand whenever you like.

Recovery restores the session you were in, identified by device, workspace kind and directory: a
Codex session comes back as a Codex workspace, never as that Host's Harness workspace. Your own
choice decides: if a recovery lands after you cancelled it or opened another workspace, its result is
discarded and you stay where you put yourself.

Browsing a Host's workspaces is not a session - it neither occupies a remote session nor arms a
reconnect.

**Allow control of this device** only decides whether this computer can be *controlled*: turning it
off registers that with the Server, drops the Host link immediately, and makes the Server refuse new
Host connections from this device. It does not sign the device out, does not rotate its identity, and
does not stop you from controlling other devices from it. A device with control off is still listed,
marked offline.

## Experimental Codex workspaces

Remote can also show Codex projects from an authorized Host. Pick one from the normal workspace
chooser and continue in the existing Harness or Android interface; there is no separate Codex screen
to learn. The Desktop chooser and Android workspace page can also add a Host directory to the Codex
project catalog without importing it into Harness storage.

Codex Remote is meant as a convenience layer for your own devices. It supports text prompts, image
prompts where available, model and permission controls, interrupt, and approvals. It is still
published as experimental while compatibility work continues; a lost Codex session recovers along
exactly the same path as a Harness session (see [Reconnecting, switches, and what stays
put](#reconnecting-switches-and-what-stays-put)).

Web and Desktop approval controls show the Host-confirmed mode for the selected Codex session.
If it has not been reported, they indicate that Host settings are inherited. Changing the mode
requires Host confirmation; sending a prompt preserves the session's current policy.

Codex is off by default: turn it on in the DeepSeek Remote settings card (the switch applies immediately,
without restarting DSH). When the Host
has the ChatGPT desktop app installed, the Plugin finds the `codex.exe` it bundles and talks to
`codex app-server` directly, so **the desktop app does not need to be running** to browse Codex
projects, load their history and chat. Advanced configuration and implementation notes live in
[Codex Remote technical notes](docs/codex-remote.md).

Long Codex histories load tail-first: the Host indexes turn ids without full items, loads the
newest turns first, and the client reuses its last page for 60 seconds. The optional
`codex-history-cache-stats.json` diagnostics file is **off by default**; set
`DSH_CODEX_HISTORY_STATS=1` in the client environment before starting the client to enable it.
It contains cache metadata only, never message text.

Turning Codex off on the Host is a capability change, not a link drop: it is announced once as
`codex.app.capability`, and it never disturbs a Harness session, terminal, or preview on the same
connection. Only an *unavailable* Codex while you are watching one of that Host's Codex sessions
counts as losing a session; Codex becoming available again never counts as a loss - a session still
waiting to be restored is put back by the retry schedule.

`account/read` is a gate for the whole domain: if the Host's Codex account cannot be refreshed
(signed out, region-blocked, or the machine's VPN/proxy is off), Codex disappears from the settings
card and its workspaces cannot be opened. A blocked network shows up as `CODEX_REQUEST_TIMEOUT` or an
upstream error code such as `-32603`; the domain retries every 60 seconds and returns to ready on its
own once the network is back.

## End-to-end encryption

Harness business traffic is encrypted on the Client and decrypted only by the selected Host using
the fixed `Noise_IK_25519_ChaChaPoly_SHA256` suite. Account membership and locally pinned device
identity keys must both authorize a connection. The service can route connections and observe
network metadata, but it cannot read session messages, prompts, tool output, workspace paths, or
remote file contents. See [End-to-end encryption](docs/end-to-end-encryption.md) for the handshake,
key lifecycle, visible metadata, replay protection, and security limits.

## Network and transport

The Host opens outbound connections only; it does not listen on a public port or require router
port forwarding. Remote negotiates `LAN -> P2P -> TURN -> Relay`, falling back to the encrypted
WebSocket Relay when WebRTC is unavailable or cannot connect. Every path carries the same Noise
ciphertext and keeps the same Host/Client identity boundary. See [Network and transport](docs/network.md)
for the topology, control and data planes, NAT behavior, fallback, reconnect semantics, and current
validation status.

## Security

- Session traffic is end-to-end encrypted. The service relays ciphertext without storing session plaintext or device private keys.
- Server membership and the Host's locally pinned peer identity must both authorize a connection.
- Interactive terminals use the Host-local `terminal.enabled` switch (on by default). They run as the Host user, independently of Agent approvals. General tool RPC and remote desktop remain unavailable.
- The workspace picker lists folders only and returns bounded, read-only directory metadata.
- Remote file preview cannot write, delete, upload, execute, or open a path in an external application.
- Codex Remote is optional, can be disabled, and follows the same encrypted Host permission boundary as the rest of Remote.
- Removing a device revokes its credentials, membership, and active Remote connections.

## Documentation

- [Plugin guide](packages/plugin/README.md)
- [dsh-TUI Remote guide](docs/dsh-tui.md)
- [Codex Remote technical notes](docs/codex-remote.md)
- [Documentation index](docs/README.md)
- [End-to-end encryption](docs/end-to-end-encryption.md)
- [Network and transport](docs/network.md)
- [Remote Protocol](docs/protocol.md)
- [Development status and roadmap](TODO.md)
- Remote compatibility details are maintained in [the compatibility guide](docs/compatibility.md).

## Links

- Friendly link: [dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI) — Remote integration is available; see the [dsh-TUI Remote guide](docs/dsh-tui.md).
- Friendly link: [LINUX DO](https://linux.do/)
- Friendly link: [Cyber Liu Kanshan](https://kanshan.r2049.cn/)

## Star History

<a href="https://www.star-history.com/?repos=liguobao%2Fds-harness-remote&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=blue-soda/ds-harness-remote&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=blue-soda/ds-harness-remote&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=blue-soda/ds-harness-remote&type=date&legend=top-left" />
 </picture>
</a>

## Project status and trademarks

This is an independent community project and is not an official DeepSeek product.
DeepSeek and related names and marks belong to their respective owners.

## License

[MIT](packages/plugin/LICENSE)
