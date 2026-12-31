# Product

## Register

product

## Users

Developers who run DeepSeek Harness on more than one workstation or server and want the native Harness UI on a phone, a browser, a desktop, or VS Code, with optional, explicitly enabled terminal and development-service preview access.

## Product Purpose

DSH Remote is an end-to-end encrypted remote control surface for DeepSeek Harness. The Plugin exposes the current machine as a Host and always adds a Remote workspace entry for controlling other owned Hosts; there is no Client mode switch.

Desktop and VS Code clients choose an owned Host and one of its working directories locally, then continue in the native Harness UI while API calls execute on that Host. Harness and the workspace remain on the selected Host; sessions are never migrated or merged.

The browser workspace is account-level. A Host that is already authorized to the account exposes a long-lived browser workspace link and QR code backed by a 256-bit key it keeps locally; the Server stores only the SHA-256 digest. Opening the link creates a long-lived browser session. The installed PWA opens `/app/remote/`, lists every Host in the account, and loads the selected Host's own DeepSeek Harness frontend through the encrypted Relay. The DeepSeek token never reaches the browser, and the Host's Harness frontend is not reimplemented in the Server.

The Server has no human web login. A Host authorizes with the DeepSeek account DSH is already using, and a browser enters only through a Host-issued link. A Host can regenerate its key to revoke old browser sessions; an account can delete a Host to disconnect it and revoke its sessions. The design and trust boundary are documented in [browser-workspace.md](docs/browser-workspace.md).

## Repository Boundary

This repository implements the dual-role Harness Plugin, its browser client face, the shared protocol/crypto/transport packages, mock interoperability tools, and a self-hosted multi-account Relay Server in `apps/server` with JSON-file persistence, isolating devices and tokens per account. The Server also provides the account-level browser workspace Host picker, installable PWA, per-Host DSH Web proxy, and Host-managed browser links.

The former Android client was removed in 0.6.3; mobile use is the browser PWA. The upstream custom Remote Web site, Admin backend, Server database and migrations remain outside this repository. The browser workspace reuses each Host's own DSH Web UI rather than that custom site.

The Server design and Remote Protocol remain first-class specifications in `docs/server.md` and `docs/protocol.md`. The self-hosted Server implementation is documented in `apps/server/README.md`.

## Brand Personality

Quiet, precise, trustworthy. The interface should feel familiar to users of Codex, ChatGPT, Linear, and GitHub Mobile: focused on the current task, clear about connection and security state, and free of decorative ceremony.

## Anti-references

Do not resemble a traditional infrastructure admin console, a marketing landing page, a remote desktop, or a terminal. Avoid dashboard card grids, oversized metrics, excessive status colors, decorative gradients, novelty controls, and security claims that hide platform limitations.

## Design Principles

1. Put the active conversation first; navigation and connection detail support it.
2. Make permission decisions explicit, contextual, and impossible to confuse with ordinary chat actions.
3. Show connection truth plainly, including offline, relay, degraded, and platform-security states.
4. Preserve familiar client patterns so the interface disappears into the developer's workflow.
5. Keep remote authority within Harness permissions and never imply that Remote grants broader access.
6. Prefer the Host's native DSH UI over a second conversation interface; the browser workspace adds entry and connection controls, not a replacement chat client.

## Accessibility & Inclusion

Target WCAG 2.2 AA. Support complete keyboard navigation, visible focus, screen-reader names, non-color status cues, readable contrast, touch targets suitable for mobile use, and reduced-motion preferences. Error and connection states must use plain language rather than raw protocol or server failures. QR codes must always be accompanied by a copyable link, and the browser workspace must remain usable without installing the PWA.
