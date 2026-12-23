# Compatibility

[中文](compatibility.zh.md) · [Changelog](../CHANGELOG.md)

Remote **0.6.2** was tested with two isolated Web profiles running [DSH 0.3.0-rc.5](https://github.com/deepseek-ai/deepseek-harness/tree/dsh-v0.3.0-rc.5). Use the same DSH and Remote versions on both peers when possible. A peer dependency range alone does not establish runtime compatibility.

| DSH generation | Remote behavior | Verification for 0.6.2 |
| --- | --- | --- |
| 0.3.0-rc.5 | Typert V3, paged session events, workspace scopes, authenticated WebServer routes | Bidirectional Web profiles via local Relay, Chromium sign-in and plugin settings, Linux Desktop account and device status |
| 0.2.x and 0.1.5–0.1.7 | Typert V3 with version-dependent history, file and gateway adapters | Compatibility tests only |
| 0.1.2 alpha.1–rc.1 | Legacy Typert session pages and event normalization | Legacy adapter tests only |
| 0.1.1-rc.2 | ApiProxy when exposed by the host | Legacy adapter retained |

The V3 label describes the Remote session capability, independent of DSH's on-disk V4 session header. A legacy Typert client cannot open a V3 host. The experimental business RPCs removed in Remote 0.4.1 remain unsupported. No general wire translation is provided between different DSH versions.

The [Linux Desktop rc.5](https://github.com/ffyfox/dsh-desktop-linux/releases/tag/v0.3.0rc5) check covered existing credentials, host presence, discovery and status events. Both Web tests used Relay, including automatic transport selection. This run did not verify direct connections, the final DSH 0.3.0 build, TUI, Android hardware, a real model provider or a live Codex App Server. See [development](development.md) for the test procedure and [Codex Remote](codex-remote.md) for its separate requirements.
