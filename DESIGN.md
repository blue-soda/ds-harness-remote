# DSH Remote Design System

## Intent

The user is checking a long-running agent from a phone in a dim train carriage, or from another computer, while the work stays on a powerful Host. Information must be legible, controls must be deliberate, and connectivity must never be ambiguous. The browser workspace deliberately reuses the Host's DeepSeek Harness Web UI, so the product does not maintain a second conversation design system.

## Surfaces

- **DSH Remote Plugin panel** — Host selection, connection progress, the account-level browser workspace link and QR, and the existing Remote settings. It uses the running DSH theme tokens and must match the surrounding DSH shell.
- **Server account page** — the Host picker, the install entry, and the service address. It uses the reduced self-hosted Ant Design shell and the Server's light/dark tokens.
- **Browser workspace** — the Host's own DSH Web UI, served through `/app/remote/<hostId>/`. Its typography, density, status colors, and navigation remain DSH's. The entry page only adds the installable-app manifest and a pass-through service worker.
- **DSH Desktop and VS Code clients** — the native Harness UI with the plugin's connection controls.

## Browser Workspace Entry

The account page must make the next action obvious: choose an online Host, or install the app first. It shows the current account, the server address, and for each Host its name, platform, plugin and Harness versions, presence, and control state. An offline or control-disabled Host is not presented as available. The Host picker polls the same account-scoped device list as the plugin so stale presence is not shown indefinitely.

The plugin's browser-workspace card shows a QR and the same one-time URL as text. The link is single-use and short-lived; it must never be placed in the page URL query, a log, or persistent storage. A copy action is required because QR scanning is not always available. Regenerating the link replaces the displayed code and states the resulting expiry.

## Install and Session State

The account-level app is installed once per browser profile and opens `/app/remote/`. After installation, switching Hosts stays inside the installed app; each Host's content is served from the same origin under the account path. The pass-through worker must not cache authenticated workspace content. A server-restart-safe browser session is required so visiting the app later does not require re-scanning the Host QR; the current session lasts 30 days. The Server's ordinary login form remains available as a fallback.

## Connection Truth

Offline Hosts, an unavailable Host DSH Web UI, a missing Host plugin feature, and a failed encrypted bridge are distinct states with distinct recovery actions. Never render a generic blank page for a Host the user explicitly selected. A Host that is online but has no DSH Web UI explains that the Host must be upgraded or its DSH Web UI started. A Host that is offline returns to the picker when it reconnects.

## Accessibility

Target WCAG 2.2 AA. Keep visible focus, keyboard operation, screen-reader names, non-color status cues, readable contrast, touch targets suitable for mobile use, and reduced-motion preferences. The QR image must have a meaningful text alternative and an adjacent URL. Install controls must remain usable with the browser's own install menu when `beforeinstallprompt` is unavailable (for example, iOS Safari).

## Voice

Use short, concrete labels: “Open workspace”, “Install app”, “Refresh link”, “Host is offline”. Explain failures in user terms and include a recovery step. Never expose raw `undefined`, HTTP status text, or implementation exception messages as the primary copy. Do not claim that Remote grants broader access than the Host's Harness permissions.
