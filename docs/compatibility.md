# Compatibility

[中文](compatibility.zh.md) · [Changelog](../CHANGELOG.md)

Remote **0.6.6** passed local two-profile tests on **0.4.0-rc.2** and **0.3.0-rc.5**, with both automatic and forced-Relay runs. In automatic mode the DSH Client and the Server's browser bridge negotiated a real LAN/P2P WebRTC path, and the browser workspace header reported `P2P`; forced Relay reported `Relay`. Rotating a link still closed the old browser WebSocket and revoked its HTTP access. Upgrade both the self-hosted Server and the Host plugin to enable P2P; the npm plugin package alone cannot change the Server's bridge. The table below records the earlier baseline.

Remote **0.6.5** passed local two-profile tests on the same Harness versions. With Host A's panel connected to B, the browser read A's own workspace file and kept its socket when A returned to local mode. Rotating A's link closed the old connection. That release did not enable P2P.

Remote **0.6.3** was tested with two isolated Web profiles running DSH **0.4.0-rc.2**. The [DSH 0.3.0-rc.5](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.5) support retained from 0.6.2 was not re-run in this round. Use the same DSH and Remote versions on both peers when possible. A peer dependency range alone does not establish runtime compatibility.

Remote **0.6.4** keeps the same DSH compatibility baseline and ships browser-workspace/PWA stability fixes. The two-instance run below was performed on 0.6.3 and was not repeated for 0.6.4; the 0.6.4 patch passed production browser-workspace/PWA checks and the full unit suite.

| DSH generation | Remote behavior | Verification for 0.6.3 |
| --- | --- | --- |
| 0.4.0-rc.2 | Typert V3, absolute workspace-file locations, workspace environments and resource checks, streamed session search, authenticated WebServer routes, DSH Web tunnel | Bidirectional Web profiles via forced Relay; Chromium plugin authorization/settings and the compact browser-workspace link; account Host manager, PWA install assets, Host removal, proxied DSH Web UI, WebSocket stream and 2 MB upload; workspace/session/events/file/environment/search/archive checks |
| 0.3.0-rc.5 | Typert V3, paged session events, workspace scopes, authenticated WebServer routes | Retained from 0.6.2 (bidirectional Web profiles, Chromium sign-in/settings, Linux Desktop account and device status); not re-run for 0.6.3 |
| 0.2.x and 0.1.5–0.1.7 | Typert V3 with version-dependent history, file and gateway adapters | Compatibility tests only |
| 0.1.2 alpha.1–rc.1 | Legacy Typert session pages and event normalization | Legacy adapter tests only |
| 0.1.1-rc.2 | ApiProxy when exposed by the host | Legacy adapter retained |

The V3 label describes the Remote session capability, independent of DSH's on-disk V4 session header. A legacy Typert client cannot open a V3 host. The experimental business RPCs removed in Remote 0.4.1 remain unsupported. No general wire translation is provided between different DSH versions.

The 0.6.3 run used the released DSH 0.4.0-rc.2 CLI with a fresh test home and the packed 0.6.3 plugin. Both peers loaded the plugin, signed in to a local Relay-only Server and exchanged a Workspace, Session, Session events, a native workspace file, a Workspace environment check and replacement, a streamed Session search and archive-all, then returned to local mode. A Host then exposed its long-lived browser workspace link and QR code; Chromium redeemed it, showed the account Host manager, Service Worker and PWA manifest, uploaded **2 MB** attachments through the proxied DSH Web (length-known and chunked), opened a proxied DSH WebSocket stream, loaded the selected Host's own DSH Web UI, verified the connected-Host-only Remote state, and removed that Host to confirm the browser session was revoked. The [Linux Desktop rc.5](https://github.com/ffyfox/dsh-desktop-linux/releases/tag/v0.3.0rc5) result remains from the earlier round. These runs did not verify direct connections, the final DSH 0.4.0 build, TUI, a real model provider or a live Codex App Server. The Android client was removed in 0.6.3; mobile use is the browser PWA. See [development](development.md) for the test procedure, [browser workspace](browser-workspace.md) for its trust boundary, and [Codex Remote](codex-remote.md) for its separate requirements.
