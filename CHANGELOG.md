# Changelog

## 0.6.6 - 2027-01-01

- Make P2P actually usable end to end. The self-hosted Server now enables WebRTC signaling by default, negotiates the intersection of Client-requested, Server-supported and Host-advertised transports, forwards offers/answers/ICE only for links that negotiated a non-Relay path, and returns ICE/TURN configuration only to the two participants of that link. Older Clients that advertise only Relay keep the earlier relay-only behavior.
- Add `DSH_SERVER_WEBRTC=off`, `DSH_SERVER_STUN_URLS`, `DSH_SERVER_TURN_URLS`, `DSH_SERVER_TURN_USERNAME`, `DSH_SERVER_TURN_CREDENTIAL` and `DSH_SERVER_WEBRTC_FALLBACK_TIMEOUT_MS`. The default STUN list is Google and Cloudflare; TURN is enabled only when a `turn:`/`turns:` URL is configured.
- `connect.accepted` now carries `transports` and `availableTransports` hints from the Server. The Client skips WebRTC when the link accepted only Relay, never negotiates with a Host that did not advertise the capability, and keeps an already-established Relay fallback instead of tearing it down only to rebuild the same Relay link. A TURN attempt runs only when the link actually negotiated TURN.
- The Server's browser bridge now uses the same adaptive transport as a DSH Client instead of forcing Relay. Failure to load werift, negotiate WebRTC or fetch ICE configuration falls back to Relay; after an unexpected bridge close, recovery uses Relay first and P2P is retried on the next fresh connection.
- Show connection status at the top of the browser workspace: mode (`LAN`/`P2P`/`TURN`/`Relay`/reconnecting/offline), Host, route details, WebRTC diagnostics and byte counts. The Server injects a `dsh-remote-link-status` meta and serves a read-only status endpoint, so the browser workspace follows the same status semantics as a DSH Client. The browser still reaches the Server over HTTPS/WSS; P2P applies to the Server-to-Host bridge and the DSH Client-to-Host link.
- Unify the DSH Client and browser-workspace connection status bars in one compact, right-anchored layout. Each shows the monitor icon, Client/workspace label, Host, mode and a lock icon whose tooltip explains the encryption; the right inset reserves DSH's native session-panel / background-job controls. Narrow screens drop the label, Host, lock and finally the mode text, leaving a clickable status dot at phone widths. The bar shares the native header controls' vertical centre at every width. The full explanation remains in the details panel.
- Limit Relay recovery to one attempt and reclaim unused browser bridges after one minute. Bound status reads and refresh on foreground resume. Both headers hide stale routes during reconnection.
- Share DSH Web session exchanges across concurrent requests. Renew expired sessions on HTTP 401 and retry only non-streaming GET/HEAD requests once.
- Upgrade both the self-hosted Server and the Host plugin to enable P2P. The npm package contains only the plugin.

## 0.6.5 - 2027-01-01

- Pin browser and PWA RPCs and streams to the selected Host's local workspace. Preserve incoming links when that device leaves client mode.
- Close active browser sockets on session revocation, expiry, or when a Host link is redeemed again, including connections to other Hosts. Isolate individual RPC timeouts from the shared bridge.
- Negotiate bidirectional WebSocket fragmentation, re-negotiate it when a Host's plugin version changes, batch ordered messages, and apply queue backpressure and process limits. Upgrade both Server and Host for the 32 MiB message path.
- Coalesce static asset reads and known-length streaming uploads up to 512 KiB. Pause status polling in hidden pages and prevent stale or overlapping reads.

## 0.6.4 - 2027-01-01

- Harden browser-workspace transport: raise the Server and Host WebSocket frame limit from 2 MiB to 32 MiB, give the Host Remote Web socket a 64 MiB / 65536-message backlog with 1 MiB read batches and a 10-minute idle timeout, and log WebSocket close causes under `remote-web.ws.closed`. The 1 MiB read batch keeps each Host RPC response under the 4 MiB secure-channel limit and prevents `RESPONSE_TOO_LARGE` reconnect loops.
- Speed up the first browser-workspace load by forwarding `Accept-Encoding` for static DSH asset paths and letting the Host compress the large DSH client bundles with gzip; immutable HTTP caching keeps later opens from downloading them again.
- Improve the installed PWA: show a Host-link form when its separate storage has no session, allow public PWA document navigations carrying `Sec-Fetch-Site: cross-site` while keeping cross-site APIs and key redemption forbidden, and use the unary Remote status RPC behind the proxy.
- Align PWA icons with the current DSH artwork: use transparent full-bleed icons for desktop and Android (`?v=20261231-6`) and remove the `maskable` entry so Android/Edge does not paint transparent areas black or crop the artwork.
- Retain DSH 0.4.0-rc.2 compatibility from 0.6.3. The full two-instance compatibility smoke was not re-run for this patch; production browser-workspace/PWA checks, the plugin build and the full unit suite (917 passed / 3 skipped) passed.
- Bump the plugin and npm package version to 0.6.4.

## 0.6.3 - 2026-12-31

- Add the account-level **browser workspace** PWA at `/app/remote/`, including a Host manager, installable manifest, pass-through service worker and per-Host DSH Web proxy. A Host authorized to an account generates a 256-bit workspace key locally, registers only its SHA-256 digest with the Server, and exposes a long-lived link and QR code in the URL fragment. Opening the link creates a 30-day HttpOnly session; the link can be reopened without asking the Host for a new one.
- Keep the browser workspace entry behind a compact button in the Host's Remote panel, with the complete link, QR code, copy/open actions and one-click regeneration in a dialog. The dialog's copy, open and regenerate buttons share one fixed size, and regenerating rotates the Host key and revokes every browser session opened from the old link.
- Manage Hosts from `/app/remote/`: delete a Host to remove it from the account, disconnect it immediately and revoke browser sessions opened from its link. The page no longer has a logout button, and `/app/login` redirects to `/app/remote/`.
- In a browser workspace, the Host Remote panel now shows “Connected to <Host> Host” and hides the Host picker, link button and other-Host entry points. The Server stamps `dsh-remote-host-id` and `dsh-remote-host-name` into proxied DSH HTML for that context.
- Redesign `/` and `/app/remote/` in an ICME 2027-inspired style: bundled Overpass type, navy and teal palette, pale-blue hero card, inset rounded navy product panel, white icon cards and a deep-navy footer; light/dark themes, mobile layout and the removal of the original-author credit are kept. The landing product screenshot is regenerated from the new Host manager. The header GitHub label is optically centered with Overpass metric overrides, and the Host manager and access-required titles are reduced to 32px.
- Remove the human web login: the DeepSeek-assisted web flow, password and QR login UI, `/app/login` page and `/app/remote/` logout control are gone. Production mounts only the Host's DeepSeek authorization endpoint; account-password, registration-code and OAuth endpoints remain only as test/interoperability scaffolding.
- Add the Host-side DSH Web tunnel (`remoteWeb.describe` and `remoteWeb.call`). The Host exchanges its local DSH launch token for a DSH Web cookie inside the Host process, injects a loopback Origin, strips `Set-Cookie` and carries HTTP and WebSocket frames. The Server keeps one hidden `Remote Web` identity per `(account, Host)` with owner-only permissions and proxies the Host UI through its BFF.
- Stream DSH uploads through the bridge. `http.open` accepts `stream: true`, followed by `http.write`, `http.end` and `http.head`; the Server forwards bodies larger than 1 MiB or of unknown length without buffering them and raises its Node request timeout to ten minutes. The two-instance smoke test uploads 2 MB attachments through the browser bridge with known and chunked lengths.
- Preserve the configured device name during Remote settings updates and Host authorization instead of overwriting it with the OS hostname, treat a `null` `ws` send callback as success, and revoke an account's long-lived browser sessions when the account password changes.
- Remove the Android client, its CI and release jobs, Android screenshots and Android-only documentation. Mobile use is now the browser PWA; the VS Code client remains.
- Add gated `DSH_SERVER_REMOTE_WEB_DEBUG` and `DSH_REMOTE_WEB_DEBUG` diagnostics. They log event names, sizes and errors without payloads, links or credentials.
- Update the READMEs and documentation for the long-lived Host link, Host deletion, the browser-workspace Remote state, the redesigned UI, 0.6.3 verification and reverse-proxy upload requirements.

## 0.6.2 - 2026-12-30

- Target DSH 0.3.0-rc.5 with the current plugin manager, session event pages and observation calls. Keep the Remote V3 capability separate from the on-disk session format.
- Support DSH 0.4.0-rc.2. Workspace-file calls use the new absolute `location` targets (older peers' relative paths are translated), workspace environments, `workspace/checkResources`, `session/searchStream`, `session/resumeQueue` and `workspace/archiveAllSessions` are forwarded, and CodeX virtual Workspaces project the environment fields the 0.4 client requires.
- Register Remote settings under the installed package name for both the bundle and the plugin row.
- Keep the sign-in button available after a failed automatic authorization. Check the local credential before treating an empty device list as a signed-in account.
- Resolve workspace roots through the native scope service and validate the final path after applying live working-directory changes.
- Restore authenticated Web status streams on the peer-based WebServer. Restrict controls to the owner and disconnect revoked subscribers.
- Resolve the optional DSH account service at the time of the request. Linux Desktop can start Remote before the account service becomes available.
- Record new DeepSeek sign-ins separately from password authorizations so DSH sign-out only releases linked credentials. Existing ambiguous account credentials retain their previous classification.
- Preserve standby retry delays and Codex visibility when editing settings. Accept HTTP on IPv6 loopback.
- Include localization resources in the browser extension archive and publish the same plugin tarball that accompanies the GitHub release.

## 0.6.1 - 2026-12-01

- A long-offline Remote device now re-authorizes instead of staying stuck on "正在登录…". `hasStoredAuthorization()` previously returned true whenever `server-credentials.json` existed, even after its refresh token had expired; reconciliation therefore believed the device was still authorized and never started a new sign-in. It now requires `refreshTokenExpiresAt > Date.now()`, so an expired credential is treated as absent and DSH's DeepSeek session can authorize the device again.
- The Remote exit link remains hidden after the final fallback (shipped in 0.6.0), and the mobile portal/alignment fixes remain current.
- No wire-format change. Upgrade: `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.1`.

## 0.6.0 - 2026-11-12

- Native workspace reads are now proven inside the Session workspace before they reach DSH. The Remote bridge rejects client-controlled absolute paths, `..` traversal, symlinked ancestors and symlinked targets, re-checks the canonical target with `realpath`, caps `workspaceFiles/readAll` at 4 MiB and rewrites the locator to a workspace-relative path. `workspaceFiles/list` is guarded the same way. This closes the class of Host file reads that could escape the workspace through a native `workspaceFiles/*` call; a Session whose cwd no longer exists keeps the old Host error path instead of being misclassified.
- First-use identity creation is serialized with an exclusive `.identity.lock` under the Remote storage directory. Two DSH starts (or two identity stores in one process) can no longer both observe "no device.json", generate different key pairs and leave the Host with a public key that does not match its private key. A crashed lock older than one minute is reclaimed; a live lock waits up to 30 seconds.
- Codex releases its Host-side writer lease when App Server reports a terminal `thread/status/changed` (`idle`, `failed`, `interrupted`, ...), not only on `turn/completed`. The same transition declines approvals that belonged to the finished Thread. A failed or interrupted turn no longer leaves the next Remote Prompt reporting `CODEX_TURN_OWNED` / `CODEX_THREAD_BUSY` as "occupied"; Codex's own active-writer lock is still respected when the Host Codex app is genuinely writing.
- Windows Codex discovery now returns every installed build under `%LOCALAPPDATA%\OpenAI\Codex\bin` (newest first) instead of only the newest one, so a broken newest build falls through to the previous Codex desktop build before the bare `codex` command.
- The Remote card's Codex button now reads **Codex设置** (English: **Codex Settings**), matching the settings panel it opens.
- The Remote dialog now renders through `ReactDOM.createPortal` into `document.body`. New DSH mobile shells put the sidebar inside a transformed drawer, which made the backdrop's `position: fixed` relative to that drawer instead of the viewport; the page was squeezed into the left navigation column. Portaling escapes the transformed ancestor while falling back to inline rendering when `react-dom` or `document.body` is unavailable.
- The Host section headings share one 24px line box, so **主机**, **允许控制设备**, the control switch, **Codex设置** and **{n} 台已连接** sit on the same vertical centre instead of drifting by their different font line heights. In portrait (<=620px) the heading becomes a stretched column, so the connected count still reaches the right edge instead of staying next to Codex设置.
- The sidebar **退出** link is only shown while the Client is remote or still reconnecting. After the reconnect ladder gives up and the view has fallen back to local, the header is already gone and the stale exit control now disappears with it.
- No wire-format change. Upgrade: `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.6.0`.

## 0.5.9 - 2026-11-07

- DSH 0.2.2's background-job panel works over Remote. 0.2.2 introduced the `job/list` and `job/follow` streams plus the `job/kill` call, but the Host's fixed Remote allowlist still stopped at the 0.2.0 endpoint set. The client therefore forwarded the job endpoints, received `METHOD_NOT_ALLOWED`, served `job/list` locally (one warning per call), and could not open the `job/follow` stream. All three job endpoints are now forwarded to the Host gateway, so the roster, live output and human kill work through Remote; the local fallback is no longer used for them when the Host supports them.
- 0.2.2 local-shell namespaces stay local. `account/*`, `web/*`, `remoteAccess/*` and `schedule/*` describe the Client itself, but the switch asked the Host first; the Host correctly refused them and the client logged a local-fallback warning for each call. They are now in the local-only set, so they never reach the remote carrier and the warning spam is gone.
- A Host Workspace whose directory was deleted still opens from the Client. DSH keeps a registered Workspace usable after its directory disappears, but `workspace/create` canonicalizes the path first and fails with `ENOENT`; the Client could see the Workspace in the Host list but not open it. On that specific failure the Host bridge now reads the Host's workspace baseline and returns the existing row by lexical path, so the Client opens the same Workspace the Host itself can open.
- Low-value debug output is gone from the release path: the per-stream `harness remote stream opened` line, the inspector-ready lines and the default per-page client cache `console.info` calls were removed. The optional cache stats file remains opt-in behind `DSH_CODEX_HISTORY_STATS=1`; the meaningful Host history `debug` lines stay.
- Upgrade: `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.5.9`.

## 0.5.8 - 2026-11-07

- Codex history uses the same first-paint policy as DS. The 200-message clamp and the legacy `thread/read` fallback are gone; an opening or older page starts at the shared 50/30/20/12/6/3/1 ladder and is measured against the same secure budget. The Host indexes turn ids and event counts from the summary listing (no full items), then loads full items **tail-first**: a first open of a real 136-turn thread loads only 25 tail turns (50-message page, about 464 KB) rather than every turn, and older pages extend backwards from the oldest loaded turn. Before answering an older page the Host counts the messages still available before `beforeSeq` and loads more turns until the requested page can be filled; a click at a window boundary therefore returns 50 messages instead of a 2-message remainder. Seqs stay contiguous: the summary index records each turn's event count and a window projects from the absolute start of its oldest loaded turn, so the client journal never sees a gap between turns. A per-Thread window cache (16 Threads, five-minute metadata freshness) serves later opens and appends only turns newer than the cached newest; a rewrite or eviction rebuilds once. Logs: `codex history index/tail/older/page/cache hit/appended` with turn counts, chosen size and byte count.
- Codex Sessions reuse their last history page in the client for 60 seconds (up to 24 pages per Codex workspace, cleared by a live frame or a new turn), so switching back to a Session does not re-fetch the same page from the Host. The Host's per-Thread window cache still keeps app-server reads from repeating; together they mirror DS's Session cache on the history path.
- The optional `codex-history-cache-stats.json` diagnostics file is **off by default**. Set `DSH_CODEX_HISTORY_STATS=1` in the client environment before starting the client to write cache metadata under `$DSH_HOME` (default `~/.dsh`); it contains `hits`/`misses` and per-page thread/age/record/cursor/seq fields, never message text. The switch only affects this debug file; it does not disable the history cache.
- The npm README and install pins are updated to 0.5.8, including the Codex tail-first history behavior and the diagnostics switch.
- Upgrade: `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.5.8`.

## 0.5.7 - 2026-11-02

- History pages are clamped to one 50/30/20/12/6/3/1 ladder, for the opening snapshot and for older pages alike. 0.5.6 capped every Remote history page at 50 messages; a later build let ordinary Sessions ask for 500 and used 120/80 as intermediate steps, but a 500-message page (and even the 120-message first frame, about 2.9 MB) made the first paint slow on every Session, and during the transfer the client's session list briefly fell back to untitled rows. The Host now takes at most 50 messages per page, measures the encoded form after attachment tagging, and steps down only when it would not fit one secure message. It remembers the window that last fit per session, so a dense session pays one probe and later reads start where it ended. `session/follow` cannot be retried after the stream is open, so its opening snapshot is pulled, measured and, if oversized, closed and reopened with a smaller window before the client is told the stream opened; the accepted first frame is published once and the live tail follows. A page that does not fit even at one message fails just that page or stream with `RESPONSE_TOO_LARGE`.
- Files open again for Sessions that changed their working directory. DSH resolves a `workspaceFiles` path against the Session's **header** cwd, so after a mid-run `working-directory/change` a relative link (or a deliverable path built from the old root) pointed at a directory that did not hold the file, and only that Session's documents failed to open. The Host now reads the Session's live `workingDirectory` projection, re-roots the requested path from the header root onto it before dispatch (a relative path gains the changed prefix; an absolute path under the header is rebased), and falls back to the original path when the re-rooted stat/read misses, so files created before the change still open. No filesystem search is involved, and older Hosts without the session service keep the client's path unchanged.
- Codex Projects keep every Session whose directory is spelled with a different case. The virtual Workspace grouping compared a Thread's cwd with the Project root literally, but Codex records the same Windows directory as `C:\Workspace\OpenCOOD` for some Threads and as the Project's `C:\Workspace\opencood` for others; 7 of the 19 opencood Threads were dropped, so the client showed 12. The comparison is case-insensitive on Windows again, a Session's reported cwd is rebased onto the Project root's spelling (keeping any subdirectory) in the virtual Workspace and in the native `thread/list` rows, and the virtual Workspace now answers `thread/list` from that same catalog instead of proxying Codex's page, so a client that renders the native row list sees the same Sessions.
- Codex Threads outside every Project are grouped into a **默认工作区** Workspace instead of being dropped. The Codex app lists those rows (sessions in `C:\Workspace\deepseek-harness`, `Documents\Codex\...`, temporary folders), but the authority filter kept only Threads under a Project, so the client could never reach them. With `codex.showUnprojectedSessions` (default on) the Host lists them, allows reading/resuming them, and the virtual Workspace gives them one stable `codex-workspace:default` group whose path is the first Session's own directory; setting the switch to `false` restores the project-only surface.
- History loads again for the official DSH client. Its RPC sends positional arguments whose params wrap the request (`{ args: [{ request: {...} }] }`), and the page-size ladder rewrote the outer level, leaving `maxMessages` beside the wrapper. The Host's Typert descriptor rejected that (`args fields do not match the descriptor`) as an internal error, so every Session failed with `gateway/internal` and "history failed to load" - for unary pages and for the `session/follow` opening snapshot. The window is now rewritten inside the innermost request, whichever wrapper arrived (`args` array, `args` object, `request`, or the request itself), and the per-session window cache is keyed on the session address rather than the whole request. A failed stream open now logs the Host's message instead of only its code.
- A refused credential no longer turns into an endless reconnect. The Server refuses a hello with close code 4001 and names the refusal in the close reason (`AUTH_INVALID`, `TOKEN_EXPIRED`, `DEVICE_REVOKED`, `CONTROL_DISABLED`, ...). The Host ignored that reason, classified every 4001 as a retryable connection failure, and kept presenting the same invalidated token every thirty seconds - one real Host did so for four hours and stayed offline until the process restarted, ending only when a fresh launch re-read its credentials. Known refusal codes in the close reason are now honoured: terminal ones stop the loop (and `AUTH_INVALID`/`DEVICE_REVOKED` clear the stored authorization so the automatic re-authorization can run), `CONTROL_DISABLED` stops until the control switch is turned back on, and an unknown reason still retries as before.
- Signing in no longer stays on "Signing in..." forever. The panel's settings poll reconciles DSH's DeepSeek account with this device's authorization, and every poll started a new exchange - a duplicated reconcile call made it two per poll. A card whose exchange had already succeeded kept being given another one, so the signing-in flag was re-armed before it could clear, and each attempt re-registered the device (rotating its tokens). At most one exchange runs at a time now, and the duplicated call is gone.
- A slow control frame can no longer make a healthy Host look offline and then block its own reconnect. Every Server control frame, including the heartbeat `ping`, was handled through one serialized queue, and the socket's close path waited for that same queue without a deadline. One slow handler in front of the queue - a device lookup, a TURN credential fetch - therefore starved the heartbeat until the Server marked the device offline (45 s peer timeout), and then kept the run task pending, so `stop()`/`resume()` queued behind it and the device stayed offline until the process restarted. Heartbeats are now answered immediately, outside the queue, and the close path drains in-flight frames for at most five seconds before reconnecting anyway.
- Upgrade: `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.5.7`.

## 0.5.6 - 2026-10-30

- Codex Sessions are identified by the real thread id again. One Codex thread can own several rollout files - a re-send, a fork, or a segment written by a later resume - and `thread/list` reports each file as its own row under the same thread id. 0.5.5 published those rows under `<id>~<createdAt>~<n>`, so the `~` travelled back as the public Session id: the id parser rejected it (`CODEX_SESSION_INVALID` for the session's files and terminal) and a history read no longer matched the Session it was asked for, which is why a full DSH client could not open those conversations. The rows are not addressable branches: `thread/resume` and `thread/fork` refuse a superseded rollout path ("cannot resume paginated thread ... with stale path ... omit path and resume by thread id"), and `thread/read` / `thread/turns/list` have no path argument at all. `thread/list` now reports each thread once, keeping the freshest row (matched `threads.rollout_path` for every duplicated thread in a real Codex 0.165 store: 45 rows, 0 mismatches), and the wire identity is `codex:<threadId>` again.
- A Client that cached a key from 0.5.5 keeps working: the Host resolves `<threadId>~<createdAt>~<n>` to the real thread id at every entry a client key takes - history parameters, stream open, and the workspace-file and terminal scopes - and the client catalog resolves it too.
- 0.5.5 cannot be re-published under the same number (npm keeps an unpublished version unusable for 24 hours), so this is 0.5.6. Upgrade: `dsh plugin --profile web add -w @blue-soda/dsh-remote@0.5.6`.

## 0.5.5 - 2026-10-29

- DSH and the remote plugin sign in and out together again (user decision, 2026-10-29). Signing in to DSH's DeepSeek account now authorizes this device on the Server without a click, and signing out of DSH signs the plugin out, which also disconnects; the reverse direction (the plugin's own sign-in and sign-out touching DSH's DeepSeek session) was already in place. The "only authorize a sign-in the user started" gate is gone: the Server still confirms the grant with the platform and matches the account by platform id, and with account creation enabled a DSH account the Server has never seen becomes a new account - the trade the user accepted. Reconciliation runs from the settings view the panel already polls, throttled to once per ten seconds, and never turns a failure into an error: being signed out stays a state.
## 0.5.4 - 2026-10-20

- A displaced connection is a standby instead of a dead end. When another instance takes this device identity over, the Server closes the older socket with `4003` and the plugin used to log "another instance is using this Host identity" and stop reconnecting for good - so after the winning instance went away the device stayed offline, with no indication why (two Android clients saw a Desktop offline for a day that way). The displaced side now logs that it is standing by and retries every five minutes (`reconnect.replacedRetryMs`, default `300000`), taking over as soon as the other instance leaves. The interval is deliberately longer than the Server heartbeat's 40-65 s reap window, so two live instances cannot displace each other in a loop. Authentication failures still stop retries, and replacing this peer's own transport is still ignored.

## 0.5.3 - 2026-10-18

- Works on dsh 0.2.1-rc.2 again. That release appended the calling peer to the gateway carrier dispatcher (`remoteRequest(endpoint, payload, signal, peer)`) and `assertPeerLive` reads `peer.signal`, while the switch forwarded only the first three arguments - so every call through it threw `Cannot read properties of undefined (reading 'signal')`. That took the Cordis inventory and the workspace list down with it and left the page as a bare shell (`reading the Cordis inventory failed`). Arguments are passed through untouched now, which keeps older gateways working too.
- Reclaims a credential-refresh lock whose owner is gone, instead of leaving it behind forever. The lock is a directory that no longer recorded who held it and was never taken over, so a process killed mid-refresh - routine on a phone, where the app is backgrounded or swept away - left the plugin answering `SERVER_CREDENTIALS_BUSY` on every later sign-in and telling the user to delete a file they could not reach. The lock now writes `owner.json` (`pid`, `at`), and a contender reclaims it when that pid no longer exists (one atomic `rename`, so only one contender wins); a lock with no owner is reclaimed after ten minutes. A **live** owner is still never preempted, including one that is merely suspended - liveness is what is checked now, which is exactly what the old unconditional rule was protecting.

## 0.5.2 - 2026-10-14

- Centres the Remote status pill on narrow screens and lines it up with the header. Below 760px the pill was anchored 88px from the right - where the harness has already collapsed its own row - so it sat visibly off-centre, and that branch's border and padding grew a rule declared as `height:28px` to 36px while `top:12px` stayed put, which dropped the text's centre line 4px below the "open sidebar" button. The pill is centred on the viewport now, and both branches keep the same 28px outer height so the text rides the header's own centre line. Wide screens are unchanged.

## 0.5.1 - 2026-10-14

- Signs in only through the browser authorization the user just completed. The DeepSeek sign-in used to accept whatever platform session DSH happened to hold and authorize with it silently, so a new device landed in whichever account DSH was signed into - and on a Server that creates an account for an identity it has never seen, that meant a brand-new, *empty* account: the panel showed an empty Host list and the only way back to the user's own account was to sign out and in again. The endpoint now starts the browser flow unless the user asked for this sign-in, and accepts the grant DSH holds once they have (re-authorizing as the same account hands back the same grant, and refusing it would only loop the user through the browser).
- Treats being signed out as a state rather than an error. Device discovery reports the authorization failure instead of answering with an empty list - that empty answer was what made a fresh device open on an empty Host list instead of its sign-in button - and the panel answers it silently: the button, no error text.
- Turns Codex off by default. Carrying another agent's workspaces is something the user opts into, not something that quietly starts a second process (`codex app-server`), probes an account against the platform and retries every minute on a machine that never asked for it. An install that switched Codex on keeps it on: the plugin's switch writes the home-level `cordis.patch.yml`, which is applied after the bundle's patch.
- Documents the behaviour above where an implementer will look for it (recovery stages, the control switch, browse-is-not-a-session, the Codex gate) and brings the design, protocol and release documents back in line with the implementation.

## 0.5.0 - 2026-10-14

- Rebuilds session recovery around one ladder for every kind of loss, and around the session actually being restored: the target is a device, a workspace kind and a directory, so a Codex session comes back as a Codex workspace instead of that Host's Harness workspace, and a Codex project is matched by its root rather than by an id the peer may rebuild.
- Keeps the view untouched through the quick window - at most two attempts inside ten seconds, both forced over the Relay path - falls back to the local shell at the ten-second mark, then hands over to a bounded schedule of 5, 10, 20, 30, 30, 30, 30 seconds. When that runs out the recovery stops for good and the header stops advertising a reconnect instead of retrying forever; a boot restore reuses the same schedule with one extra immediate attempt.
- Treats the user's own choice as authoritative. A recovery that lands after the user cancelled it, or after they opened another workspace, has its result discarded and the local shell restored, so work the user asked for earlier cannot overrule the answer they gave since.
- Adds `codex.app.capability`. The Host states Codex availability only when it really changes - Codex switched off, or its App Server lost - and never when Codex merely starts or is replaced. The client decides what an unavailable Codex means, so switching Codex on can no longer be read as a lost session, and switching it off no longer disturbs a Harness session, terminal or preview on the same connection.
- Gives the Codex domain a generation counter and serializes its launches. A launch that outlives the switch that retired it can no longer mark a switched-off domain available, which is what made the next "switch on" look like a lost session.
- Reports the first (platform-preferred) candidate's failure when every Codex App Server candidate fails, keeps the upstream error code (`upstreamCode`) instead of collapsing every upstream failure into one message, and raises the start budget to 90 seconds so the 60-second account probe cannot be mistaken for a timeout. An unreachable account no longer reads as a missing binary, and a blocked VPN or proxy is visible in the status code.
- Keeps one identity per device: `role` exists only on a connection, "can be controlled" is the control switch alone, and a Host with control off is still listed (marked offline) rather than hidden.
- Adds `scripts/remote-e2e.mts`, a scripted end-to-end matrix (21 scenarios, 138 checks) over two session kinds, three ways to lose them and three recovery stages, plus browsing, cancellation, restart-restore and the Codex negative cases.

## 0.4.29 - 2026-10-06

- Retries the Windows `EPERM` raised while replacing a state file. `rename` there is `MoveFileEx(MOVEFILE_REPLACE_EXISTING)`, which fails while another handle holds the destination without `FILE_SHARE_DELETE` - antivirus and indexer scans, Explorer previews, backup agents, or a second process writing the same directory. Node always opens with `FILE_SHARE_DELETE` itself, so the holder is outside this process and the next attempt succeeds. Every state file (`trusted-peers.json`, `server-credentials.json`, `device.*`) now shares one writer that retries `EPERM`, `EBUSY` and `EACCES` with backoff and removes the temporary files a crashed write left behind. A retry does not make concurrent writers safe: keep parallel Hosts on separate `DSH_HOME` values.
- Points the Android section at our own client (`blue-soda/deepseek-harness-android-app`) instead of describing the upstream APK, and drops a usage paragraph the Android feature section already covered.
## 0.4.28 - 2026-10-06

- Publishes this fork as `@blue-soda/dsh-remote`. The npm name `ds-harness-remote` belongs to the upstream author, so it could not be published here and using it would have been ambiguous. The Cordis instance id, the plugin's exported name, its settings namespace and the CLI command name stay `ds-harness-remote`, so existing profiles, device authorization and settings keep working; only the dependency key and the profile's `dsh.profile.bundles` entry change. The upstream project is credited in `contributors`, in the MIT notice it keeps verbatim in `LICENSE`, and in a fork notice at the top of the READMEs.
- Signs in with the DeepSeek account DSH already uses: the Remote card starts the official browser authorization, the Server verifies the grant against the platform and discards it, and the same DeepSeek user always lands in the same account.
- Points the bundled Remote Server address at this project's own Server — in the profile patch as well as in the code — because a patch value overrides the fallback, and an install otherwise kept the upstream address no matter what the code said.
- Chooses the sign-in panel from the credentials already stored on this machine, so a signed-out install no longer shows an empty Host list and a "checking connection" line while a network round trip fails.
- Waits for the authorization page instead of requiring a second click: the account service returns before the platform answers, so the pending address is polled and opened as soon as it exists.
- Signs out of the borrowed DSH DeepSeek account too, and warns before doing it rather than explaining afterwards, because the old notice outlived the state it described.
- Reduces the remote-access switch to pausing the connection: it keeps the authorization and the device identity and survives a restart, so a user who only wants to stop being reachable no longer pays with a re-authorization.
- Keeps a route back to the local shell when a remote Host drops. The automatic fallback to local mode removed it together with every control gated on remote mode, which left signing out as the only way back.
- Keeps the device identity across sign-out, so signing in again reuses the same device instead of registering a new one. An account holds at most 256 devices and the limit only counts new identities, so the previous behaviour could exhaust an account.
- Documents what sign-out does and does not do: the device stays in the account, its previous tokens stay valid until the next sign-in, and removing a device is an operator action on the Server's state file.
- Adds regression coverage for the DeepSeek verifier and its per-grant binding, the local-authorization answer, the sign-out paths and the pause/resume endpoint.
- Finds the Codex app-server that the ChatGPT desktop app bundles on Windows (`%LOCALAPPDATA%\OpenAI\Codex\bin\<hash>\codex.exe`, newest by modification time) and shows the discovered path as a read-only field, so the setting no longer has to be typed by hand and the discovery result is not printed twice.
- Compares Codex workspace paths case-insensitively on Windows. Codex reports a thread's directory in whatever spelling it holds — a lowercased drive letter, a project renamed after its thread was created — so a literal comparison declared a thread's own directory to be outside the authority built from it and rejected every thread with `CODEX_THREAD_NOT_ALLOWED`.
- Fills in the projection fields DSH declares. `WorkspaceBaseline` carries `pinnedSessionIds`, which the client reads directly, and `SessionProjectionHints` is a discriminated union whose `kind` the client switches on exhaustively; omitting either threw inside the client and took the whole session list down with it.
- Accepts every field the App Server declares in the `codex.app.call` policy — `originators` and `sectionId` on `thread/list`, `clientUserMessageId` on `turn/steer`, and the empty name that `thread/name/set` uses to clear one — and names the method and offending fields when it refuses a call, instead of answering with an unexplained "The CodeX call parameters are invalid.".
- Falls back to answering locally when the peer does not implement a routed endpoint, or when the connection drops mid-call, and only routes to a remote target while its session is connected. A remote-mode boot still issues RPCs that only the local shell can answer; a business error still propagates.
- Fixes the Desktop failing to start whenever a remote Codex workspace was open. Selecting the virtual Harness as the Codex target made it answer every `/api` endpoint while it only owns the Codex domain, so the Desktop's own bootstrap — which asks the local server for `settings/describe` before its window starts — received `method-not-found`, read that as a failed RPC, and reported the whole application as unavailable until the user restarted into local mode. Endpoints outside the Codex domain are answered by the local shell that owns the window, while the remote workspace's files and terminal keep coming from the remote Host.
- Clamps the requested history page to the Host's call-policy limit on both paths that ask for one. The native UI requests a far larger page, and forwarding it was refused with `dsh/sessionHistory → maxMessages: too_big`, which failed the whole session-history load.
- Adds regression coverage for the call policy, the projection kind in the session payloads, the endpoint delegation, the history page clamp and the Windows Codex path comparison.

## 0.4.27 - 2026-09-30

- Fixes Harness version discovery for globally installed DSH CLI symlinks, so Hosts running `dsh 0.2.0-rc.2` report their Harness version again.
- Keeps the DeepSeek Harness 0.2.0 Desktop shell lookup and its version-gated workspace compatibility paths intact.
- Isolates development-service preview HTTP/WebSocket resources per Client and closes connections immediately when their ports are revoked, without affecting other allowed previews.
- Adds regression coverage for npm CLI symlinks and the `0.2.0-rc.2` Session V3 profile.
- Advances the Android app to `0.4.27` (`versionCode 38`) alongside the Plugin release.

## 0.4.26 - 2026-09-30

- Improves the Android conversation composer and adds more actions to the conversation menu.
- Adds transport heartbeat diagnostics and Noise IK golden-vector coverage for easier connection troubleshooting and protocol maintenance.
- Fixes the Windows uninstall path when optional plugins are missing, and keeps the committed Host bundle aligned with the merged release state.
- Advances the Android app to `0.4.26` (`versionCode 37`) alongside the Plugin release.

## 0.4.25 - 2026-09-29

- Desktop Remote Web and Android now merge multiple reasoning and plan segments from the same assistant turn into one default-collapsed analysis section. The answer remains visible, and tapping the section expands the complete reasoning.
- Both clients preserve tool activity rows while grouping Harness turns and CodeX turns consistently by their native turn identifiers.
- Advances the Android app to `0.4.25` (`versionCode 36`) alongside the Plugin release.

## 0.4.24 - 2026-09-29

- Fixes Harness version detection on the DeepSeek Harness 0.2.0 Desktop shell. When the running entrypoint is `@deepseek-ai/dsh-desktop-host` inside `app.asar`, the Host now resolves the `@deepseek-ai/dsh` package through the entrypoint's module scope instead of relying on the ancestor chain only, so it reports `harnessVersion` again.
- Restores the version-gated workspace compatibility paths on 0.2.0 Hosts, fixing the Remote Web file-change subscription and byte-range reads (legacy `workspaceFiles/changes` root-path injection, `workspaceFiles/readBytes` range nesting under `options`, and the 0.2 default-Workspace request shape).
- Advances the Android app to `0.4.24` (`versionCode 35`) alongside the Plugin release.

## 0.4.23 - 2026-09-29

- Upgrades the official DeepSeek Harness development baseline to `dsh-v0.2.0-rc.1` and publishes peer ranges for the new `0.2.0-rc.1` package line.
- Keeps Session V3 selection and the 0.1.7 workspace payload adaptations correct on `0.2.0-rc.1`, including command attachments and byte-range reads.
- Extends the authenticated fixed allowlist for the 0.2.0 native UI (`session/projections`, workspace application lookup, default workspace initialization, and session pinning).
- Advances the Android app to `0.4.23` (`versionCode 34`) alongside the Plugin release.

## 0.4.22 - 2026-09-28

- Fixes the latest Typert Remote provider-directory request by preserving the required plain-object `args` payload.
- Tightens the Typert gateway request type to match the current Remote contract and adds regression coverage for empty provider-directory calls.
- Advances the Android app to `0.4.22` (`versionCode 33`) alongside the Plugin release.

## 0.4.21 - 2026-09-28

- Updates Remote Web model configuration compatibility for DeepSeek Harness 0.1.7; the provider-directory payload regression in that release is fixed in 0.4.22.
- Adds one-time Host registration installers and the `ds-harness-remote register <server-token>` CLI command; the token installers enable the Host terminal setting for the registered service.

## 0.4.20 - 2026-09-27

- Restores the Remote settings page's sign-out action in both clean and unsaved states.
- Shows the local Host name and device ID in Remote settings.
- Includes localized package metadata for the DSH plugin manager.

## 0.4.19 - 2026-09-27

- Refreshes the published npm package README and release metadata to match the repository's current 0.4.18 feature set, compatibility range, self-hosted Server scope, and installation commands.

## 0.4.18 - 2026-09-26

- Primarily improves compatibility with DeepSeek Harness `0.1.7-rc.1`: the plugin handles the Volatile settings entry, updated Typert stream-open signature, workspace file change/read payloads, and the new byte response shape while retaining the `0.1.6` settings path.
- Keeps the legacy `0.1.6-alpha.2` Host path working, including onboarding acknowledgement handling when the older settings registry rejects the new welcome field.
- Thanks to [HuanLinOTO](https://github.com/HuanLinOTO) for the `0.1.7-rc.1` compatibility work and the accompanying fixes.

## 0.4.17 - 2026-09-22

- Fixes the CodeX workspace terminal in Remote sessions. The Host now answers the official `terminal/*` contract for `codex:<threadId>` scopes: `environment` carries `scrollback`, `shells` uses `{path,args,name}`, `list`/`create`/snapshot/state carry the full `WebTerminalInfo` with `controllerId`, mutations resolve to void, `retain` acknowledges with `retained`, and `follow` opens with a snapshot followed by `sequence + 1` output. The shell starts through the Host `subprocess` service (PTY) when available and falls back to a plain pipe otherwise; recovery screens replay a bounded output journal.
- Routes CodeX virtual Harness file and terminal requests from Desktop clients through the authenticated Host carrier, so remote CodeX sessions can use the Host workspace files and terminal APIs.
- Collapses the Host list on the Remote page while a Host is connecting, so the progress panel is on screen, and limits the list to five rows with internal scrolling.

## 0.4.16

- Restores the Remote settings card border and rounded corners in Harness 0.1.6, adds inner spacing, and limits the card width.

## 0.4.15

- Adds the native workspace file tree and read-only previews for Harness `0.1.6-alpha.2`.
- Adds remote terminals and development-service previews, enabled locally on the Host with settings that apply immediately. Previews currently require Desktop or a browser connected to a local Harness.
- Adds a single-account self-hosted relay with Docker deployment files, plus refreshed landing, login, and device-status pages. Remote Web conversations are not included.
- Adds macOS/Linux and Windows Host installation scripts and a downloadable Chrome/Edge extension ZIP.
- Fixes Host authorization recovery and repeated connection replacement between instances (#70).
- Switches Desktop Host status to live updates, reducing polling.

## 0.4.14

- Adds configurable ACP (Agent Client Protocol) IDE backends. The Plugin carries a
  backend-neutral `AcpGateway` plus a stdio JSON-RPC adapter, exposes the
  `agent.acp.v1` capability with bounded prompt and update limits, and lets the
  Remote settings surface enable, add, and probe backends (Codex, Cursor, Kimi,
  or a custom command). ACP is enabled by default but gated on an availability
  check, so a missing CLI reports `not installed` instead of failing the Host.
- Shows Host-side connected Clients in the Remote host picker as a
  `{count} connected` pill next to Refresh, with a dropdown that lists the peers
  and their platform, instead of a standalone settings card.
- Adds experimental DeepSeek Harness `dsh-v0.1.6-alpha.1` support to the Plugin
  and its Host/Remote carriers. `0.1.6` builds report patch `6`, so they already
  select the established v0.1.5 Session V3 Typert Remote Gateway profile and need
  no additional wire-format adapter or version branch.
- Extends the DSH peer dependency matrix to `>=0.1.5-alpha.1` and drops the
  `0.1.5-rc.1` upper bound, so the `0.1.6` line resolves as supported instead of
  being rejected by peer validation. The range is intentionally left open-ended.
- Moves the Plugin development, type-check, and test baseline to
  `@deepseek-ai/dsh-*@0.1.6-alpha.1`.
- Verifies the Web → Host main path against a standalone
  `dsh-v0.1.6-alpha.1` instance running the local Plugin build. Cross-machine,
  CodeX, Android, VS Code, and WebRTC coverage on `0.1.6` is outside this
  verification set and stays tracked in `TODO.md`.
- Selects the command attachment field by Host version, so `dsh-commands` 0.1.2
  (`images`) and the newer attachment field both round-trip image prompts.
- Publishes the `harnessCapabilities` constant from protocol §17, documents the
  control extensions, marks `webrtcEnabled` as an implementation extension, and
  adds the `HARNESS_VERSION_INCOMPATIBLE` and `RESPONSE_TOO_LARGE` error codes.
- Android: opens on the device list titled `DSH Remote` instead of connecting to
  the remembered Host on launch (`resolveAutoConnectDevice` is kept but no longer
  routed), adds per-host workspace favorites shown as home-screen links that
  connect and open the workspace's latest conversation, falls back to the three
  most recently visited workspaces while Favorites is empty, shows the device and
  transport as the workspaces header with back navigation, and aligns assistant
  activity, reasoning, and answer text on one left edge.
- Android: offers the conversation quick actions (review changes, commit,
  review screenshot) in Harness conversations as well as CodeX ones, stops icon
  buttons from painting solid black interiors in the light theme (the plus showed
  up as a filled black circle) with the create buttons now using the accent tint,
  and keeps the remembered workspace collapse when a home-screen shortcut opens
  the list.
- Advances the Plugin, VS Code extension, and Android app to `0.4.14`
  (`versionCode 31`).

## 0.4.13

- Registers the Remote loopback control route directly on the DSH web server
  when available, preserving the same request rejection checks while restoring
  `/ds-harness-remote/*` control calls on newer Desktop hosts.
- Advertises legacy ApiProxy capabilities alongside Session V3 when the Host has
  both carriers, so older Remote Web clients can still select the rc.2 path.
- Lets Session V3 Desktop clients open legacy v0.1.2 Typert Remote Hosts by
  normalizing legacy session pages, follow snapshots, event names, message
  sources, replacement ranges, and history gaps at the Remote boundary.
- Keeps legacy Typert clients fail-closed against Session V3 Hosts and permits
  Codex-only Hosts to pass feature probing without requiring a Harness carrier.
- Advances the Plugin, VS Code extension, and Android app to `0.4.13` (`versionCode 30`).

## 0.4.12

- Upgrades the DeepSeek Harness `dsh-v0.1.5` compatibility baseline from
  `alpha.1` to `rc.1` across the Plugin, Android, and VS Code Typert clients.
- Extends the DSH peer dependency matrix to `0.1.5-rc.1` while retaining the
  existing Session V3 capability and mixed-generation rejection behavior.
- Normalizes released Remote sessions that still report the retired `code`
  agent preset to `ptc` in the Plugin adapter, Android app, and shared
  Typert Remote client so old sessions resume on `dsh-v0.1.5-rc.1` without
  patching Harness itself.
- Advances the Plugin and Android app to `0.4.12` (`versionCode 29`).

## 0.4.11

- Adds experimental DeepSeek Harness `dsh-v0.1.5-alpha.1` support across the
  Desktop Plugin, Android, and VS Code Typert clients.
- Advertises Session V3 Hosts with `harness.remote.v3` and rejects Desktop
  v0.1.2/V3 mixed connections before switching targets or mutating a Workspace.
- Updates the CodeX native projection for Session V3 headers, replacement ranges,
  assistant settlement streams, and strict event validation while retaining the
  `dsh-v0.1.2-alpha.1`–`rc.1` path.
- Narrows DSH peer dependency ranges to versions covered by the compatibility
  matrix and advances the Plugin and Android app to `0.4.11` (`versionCode 28`).

## 0.4.10

- Fixes Web and Desktop Codex approval controls to show Host-confirmed policy,
  require Host confirmation for changes, and preserve the current Thread policy
  when sending prompts or forking.
- Remembers the selected DSH or CodeX workspace tab per Host on Android and
  removes the redundant permission hint below the chat composer.
- Shows one active Desktop transport probe at a time, progressing from the LAN
  cue to P2P during direct negotiation and retaining the actual selected route.
- Aligns Account Authorization schemas and credential validation across the
  Plugin, Android, Browser, and VS Code clients, with shared protocol fixtures
  also consumed by Android tests.
- Advances the Plugin and Android app to `0.4.10` (`versionCode 27`).

## 0.4.9

- Refines the Desktop Remote workspace chooser with selected Host and version
  details in the header, direct Host switching, compact three-item DSH and
  CodeX lists, centered expand actions, backend-specific icons, and
  double-click opening without nested list scrollbars.
- Drives Desktop connection feedback from the Host runtime's real transport
  phases and selected route, and removes the extra simulated workspace-opening
  progress stage before handing control to the native Harness UI.
- Adds DSH and CodeX workspace tabs plus name/path search on Android, and opens
  the first conversation immediately after creating a workspace.
- Advances the Plugin and Android app to `0.4.9` (`versionCode 26`).

## 0.4.8

- Reworks Android workspace creation into one `New workspace` flow. When Codex
  is available, the creation sheet lets users choose DSH or Codex as the
  workspace type before selecting the Host directory.
- Improves Android reply feedback with a visible generating state before the
  first streamed item, activity indicators for active reasoning and running
  tools, and an animated streaming cursor.
- Advances the Plugin and Android app to `0.4.8` (`versionCode 25`).

## 0.4.5

- Fixes a `v0.4.4` Desktop startup regression where the Remote browser client
  could poll `/ds-harness-remote/status` before the local Connection service had
  registered the plugin control route, producing frequent HTTP 405 transport
  failures after upgrade. Desktop activation now waits for Connection again
  while dsh-TUI keeps its connection-less Host startup path.

## 0.4.4

- Fixes Codex permission inheritance so existing Threads can keep the App Server's
  persisted approval and sandbox settings, while explicit Android or Desktop
  permission changes still update the remote Thread before the next turn.
- Restores Android reopen and reconnect handling for active Codex turns by
  preserving `activeTurnId` in paged history and allowing the same trusted phone
  to interrupt a recovered in-flight turn after the connection is replaced.
- Hardens Codex Workspace authority by preferring `project/list`, falling back to
  exact `thread/list.cwd` roots only when needed, and validating descendant
  Workspaces with lexical and `realpath` containment.
- Adds the native dsh-TUI `/remote` flow, including default Host startup when no
  browser connection exists, CLI entrypoints, Tab completion, and refreshed user
  docs for GitHub installation.
- Advances the Plugin and Android app to `0.4.4` (`versionCode 24`).

## 0.4.3

- Adds the default-on Codex Remote domain with a settings toggle to the existing encrypted Plugin channel,
  with a fixed App Server allowlist, `project/list`-backed virtual Workspaces plus exact
  `thread/list.cwd` fallback when no projects are available, real descendant Workspace creation
  guarded by lexical and `realpath` containment, paged
  Thread history, live turn projection, prompts, interrupt, and approvals.
- Reuses the native DSH Workspace, Session, conversation, tool, permission, and
  approval surfaces for the Desktop in-memory projection without writing Codex
  data into DSH stores or logs.
- Extends Android with the same `codex.app.*` capability, including project and
  Thread navigation, paged history, model/reasoning controls, image prompts,
  interrupt, and one-time approvals.
- Preserves CodeX message images through the Desktop virtual Session projection
  and Android chat/history projection so safe PNG, JPEG, WebP, and GIF data
  images render in Remote.
- Adds Protocol v1 conformance fixtures and enforces bounded Control, Relay,
  WebRTC, and encrypted transport frames before payload decoding.
- Advances the Plugin and Android app to `0.4.3` (`versionCode 23`).

## 0.4.2

- Adds DeepSeek Harness `dsh-v0.1.2-alpha.2` compatibility while retaining the
  `dsh-v0.1.2-alpha.1` Typert Remote and `dsh-v0.1.1-rc.2` ApiProxy paths.
- Stops importing the `settingsNamespace` helper removed by Harness alpha.2;
  Settings registration now uses a literal that remains type-compatible with
  rc.2 and alpha.1.
- Preserves alpha.2 `RemoteError` identity across the encrypted Desktop stream
  bridge so Host failure codes are not collapsed to `gateway/internal` by the
  local Harness mux.
- Moves the compatibility build matrix to the alpha.2 Gateway, Client, Settings,
  locale, sidebar, slot, and settings UI packages and adds a Bundle regression
  check for the removed Settings export.
- Corrects prerelease peer ranges so strict npm resolution accepts both the
  claimed `0.1.1-rc.2` and `0.1.2-alpha.x` package families, without asking
  alpha installs to resolve the retired rc.2-only ApiProxy package.
- Advances the Plugin and Android app to `0.4.2` (`versionCode 22`).

## 0.4.1

- Replaces the withdrawn `v0.4.0` Release and tag so the alpha.1 Remote Client,
  Host support, and follow-up transport fixes ship as one supported version.
- Adds DeepSeek Harness `dsh-v0.1.2-alpha.1` Desktop support through the
  official Typert Remote Gateway carrier while retaining the
  `dsh-v0.1.1-rc.2` ApiProxy path.
- Adds encrypted Host capability discovery, alpha unary/stream/event routing,
  bounded large-envelope transfers, and a fixed fail-closed endpoint allowlist.
- Keeps an rc.2 Client compatible with older rc.2 Hosts through the legacy
  capability fallback, while rejecting mixed alpha.1/rc.2 Desktop generations
  before native UI switching or Workspace mutation.
- Fixes Host transport selection ordering so `transport.selected` cannot race
  the Noise handshake and bind the two peers to different WebRTC/Relay paths.
- Restores native `@roamhq/wrtc` loading from pnpm-linked DSH profiles on
  Windows, macOS, and Linux, with additional connection diagnostics.
- Correctly identifies private, address-hidden `host`/`prflx` candidate pairs
  as LAN while retaining public peer-reflexive paths as P2P.
- Keeps alpha.1 `dynamicCordisRunner/*` calls local instead of forwarding local
  UI/runtime loading to the selected Host.
- Refreshes Android connection progress, selected-route highlighting, compiled
  workspace verification, and client version metadata.
- Advances the Plugin and Android app to `0.4.1` (`versionCode 21`).

## 0.3.36

- Replaces `v0.3.35`; the previous Release and tag were withdrawn so recent
  connection-progress, login, Android, and remote File Viewer updates ship
  together.
- Fixes desktop and Android Remote connection progress so direct-path probing
  shows `LAN -> P2P` and finishes with the actual selected transport.
- Fixes the plugin QR login completion race and adds a refresh action for
  desktop Remote Hosts.
- Raises remote File Viewer Save As to 1 GiB on LAN/P2P while keeping TURN,
  Relay, disconnected, and unknown routes at 100 MiB.
- Refreshes Android connection transport labels and advances the Plugin and
  Android app to `0.3.36` (`versionCode 19`).

## 0.3.35

- Fixes desktop Remote connection progress so it only shows the first active
  probe group. Automatic connections now show `LAN -> P2P` while probing direct
  paths and finish with the actual selected transport, such as `Using P2P`,
  instead of advancing to TURN on a timer.
- Applies the same progress-route fix to the Android connection screen while
  keeping the full transport preference order for real negotiation and Host
  control-plane metadata.
- Advances the Plugin and Android app to `0.3.35` (`versionCode 18`).

## 0.3.34

- Fixes DSH Desktop startup after upgrading from legacy `dsh-remote` installs
  by moving the browser locale namespace to the canonical
  `ds-harness-remote` id.
- Adds startup migration for legacy loader entries named `dsh-remote` or
  `@dsh-remote/plugin`, disabling them once the canonical plugin is running.
- Adds a client singleton guard so duplicate loader entries cannot register
  duplicate browser contributions in one window.
- Advances the Plugin and Android app to `0.3.34` (`versionCode 17`).

## 0.3.33

- Uses an isolated native WebRTC helper under Electron so DSH Desktop can use
  the native Node RTC backend without loading the addon inside the signed app
  process.
- Prefers direct ICE before TURN/Relay and keeps selected candidate-pair
  telemetry in the desktop connection details.
- Fixes desktop Remote progress so the final route reflects the actual
  connected transport, such as `P2P`, instead of always ending on Relay.
- Advances the Plugin to `0.3.33`; Android remains at `0.3.32`
  (`versionCode 16`).

## 0.3.32

- Keeps the desktop Remote Host list showing the Harness version by sending
  `harnessVersion` during Host device registration as well as the control
  `hello` frame.
- Moves the Remote account sign-out action next to the current device name in
  the desktop Remote workspace window.
- Unifies the DSH plugin package, Cordis instance, settings namespace, and
  client module ids on `ds-harness-remote`.
- Advances the Plugin and Android app to `0.3.32` (`versionCode 16`).

## 0.3.31

- Shows the Remote Client connection probe order during Host connection, including LAN, P2P, TURN, and Relay steps in the desktop progress UI.
- Adds the preferred transport order to the desktop connection details panel with localized labels.
- Shows the same probe order on Android connection progress and device connection information screens.
- Gates remote File Viewer browser-side Save As by route: LAN, P2P, and TURN are allowed, while Relay and disconnected routes stay disabled.
- Advances the Plugin and Android app to `0.3.31` (`versionCode 15`).

## 0.3.30

- Lets authenticated Remote clients configure every settings namespace
  currently registered by the Host through the official Harness ApiProxy,
  including plugin settings and global credential references.
- Keeps configuration writes bounded and fail-closed: unknown namespaces are
  rejected, credential values remain write-only, and Host-local
  `settings.openDocument` stays unavailable remotely.
- Adds remote model-provider configuration and draft endpoint discovery while
  sanitizing discovery failures so submitted keys and endpoints cannot be
  echoed back through adapter errors.
- Adds a lightweight Chrome/Edge MV3 launcher that exchanges existing Web
  authorization for isolated Browser credentials, lists online Hosts, and
  opens the selected Host in Remote Web.
- Hardens VS Code disconnect and sign-out state, including serialized auth
  transitions and revocation with the latest rotated device credentials.
- Makes pull-request file inspection fail closed and limits Android APK builds
  to relevant changes.
- Advances the Plugin and Android app to `0.3.30` (`versionCode 14`).

## 0.3.29

- Keeps the Android conversation smooth while a reply streams: scrolling now
  follows streaming text at a throttled, non-animated cadence, and memoized
  chat rows stop unchanged messages from re-rendering on every delta, so back
  navigation and the keyboard stay responsive during long replies.
- Makes the Android workspace folder picker scrollable so deep project
  directories can be browsed, and removes the workspace subtitle for a
  cleaner header.
- Shows the Harness and plugin versions next to each Android device row
  (platform + DSH version + plugin version) and shortens the Windows label to
  `Win`.
- Advances the Android app to `0.3.29` (`versionCode 13`).

## 0.3.28

- Redesigns the Android device flow with a dedicated connection-progress page,
  clearer device/workspace navigation, a refreshed startup screen, and separate
  More, Settings, and About destinations.
- Adds in-app update checks with APK download/install handoff and progress
  feedback from the Android More screen.
- Renders reasoning as a compact, collapsed disclosure while it streams and
  after completion, tightens tool activity spacing, and fixes composer sizing
  when the Android keyboard opens or closes.
- Adds an offline refresh action to the conversation header. It reconnects the
  secure channel, reloads the current session baseline, and resumes in place
  without leaving the conversation.
- Aligns the Android app version with the GitHub Release at `0.3.28` while
  advancing its Android install sequence to `versionCode 12`, so in-app update
  comparisons remain accurate.

## 0.3.27

- Adds English and Simplified Chinese Android interfaces with a persistent
  in-app language selector and an option to follow Android's current locale.
- Localizes Android screens, status labels, dates, validation, and client-side
  connection errors, and declares both locales to Android's native app settings.
- Adds current Android device-list and image-prompt screenshots.
- Updates the Android app to `0.3.11` (`versionCode 11`).

`v0.3.27` supersedes `v0.3.26`; the previous Release and tag were withdrawn so
the Android localization and preceding fixes ship in one consolidated release.

## 0.3.26

- Adds an Android About & Updates section with the installed app/build version,
  the full open-source repository URL, and the latest GitHub Release URL.
- Keeps plugin-injected instructions and other model-facing context out of the
  Android transcript by requiring the authoritative human `source.kind = user`
  marker for both historical and live `user/message` events.
- Updates the Android app to `0.3.10` (`versionCode 10`).

`0.3.25` was withdrawn before `0.3.26` because
Android could display plugin-injected model context as user conversation rows.

## 0.3.25

- Adds Android photo-picker image prompts with previews, Host-projected image
  limit checks, and bounded ApiProxy transfer for large encrypted requests.
- Keeps image-only prompts visible in Android chat history and preserves local
  previews while the native user event reconciles.
- Splits the Android adaptive icon into a transparent foreground mark and a
  system-masked background, removing the nested border on launcher icons.

## 0.3.24

- Adapts the Remote ApiProxy bridge to DeepSeek Harness `dsh-v0.1.1-rc.2`
  image prompts and Host-side image preprocessing / Files API reuse.
- Allows the native read-only `session.attachment` lookup so sent and
  historical session images can render on the Remote Client.
- Adds bounded, ordered, per-connection chunk transport for large native
  ApiProxy requests and responses without raising the 4 MiB secure-message
  limit or exposing a separate upload/filesystem API.

## 0.3.23

- Adds progress details while the DSH Client connects to a remote Host and
  opens a remote workspace.
- Verifies installation and plugin loading against DeepSeek Harness
  `dsh-v0.1.1-rc.1`.
- Updates local DSH development peers to `0.1.1-rc.1` while keeping the
  published peer range compatible with older DSH builds.

## 0.3.22

- Adds provider-aware GitHub and Zhihu QR sign-in while keeping password
  sign-in available.
- Uses version tags as GitHub Release titles.

## 0.3.21

- Opens the workspace selected in the Remote picker instead of leaving the
  local workspace active.
- Includes the latest Android connection and chat stability fixes and
  deterministic client RPC termination errors.

## 0.3.19

- Namespaces the plugin's loopback Web RPC route as `/ds-harness-remote` so it can run
  alongside Remote Web UI plugins that own the public `/remote` route.

## 0.3.18

- Restores compatibility with legacy `0.3.15` Hosts: Remote workspaces and
  sessions continue to load, while the unsupported remote command catalog
  degrades to an empty compatibility catalog.
- Enables remote file viewing only when the selected Host version supports
  `fileviewer.read.v1`; legacy and unknown Hosts keep the provider disabled.
- Adds bounded, read-only remote file preview through `dsh-file-viewer` for
  compatible Hosts. Writes, uploads, execution, and `openExternal` remain
  unavailable.
- Adds detailed LAN/P2P/TURN/Relay connection-path diagnostics to the Remote
  header.

`0.3.17` was withdrawn because its Client could forward `commands.list` and
register the remote file provider against older Hosts without a compatibility
fallback.
