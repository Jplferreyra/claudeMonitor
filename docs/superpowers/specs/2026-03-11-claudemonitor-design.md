# claudeMonitor — Design Spec

**Date:** 2026-03-11
**Status:** Approved

---

## Overview

claudeMonitor is a lightweight local hub for tracking multiple Claude Code (CC) sessions in real time. It solves two problems:

1. **Visibility** — see what every open CC session is doing, at a glance, across multiple sessions and sub-agents simultaneously.
2. **Alerting** — immediately notify the user when any session needs attention (tool approval, question, idle, or done).

It is explicitly **not** a stats tracker. Token usage and cost monitoring are out of scope.

---

## Core Features (MVP)

### 1. Session Log Tracker
- Tracks all active CC sessions and their sub-agents in real time
- Each session has a scrollable, filterable event log shown in stack panels
- Events sourced from two channels: CC hooks (real-time) + JSONL file watcher (history + message content)
- Sub-agents are listed under their parent session in the sidebar

### 2. Alert System
When any session needs user input, three simultaneous alerts fire (each independently toggleable):
- **OS desktop notification** — fired by the **daemon** via `node-notifier` (works even if browser is closed). The browser does **not** additionally fire `Web Notifications API` — `node-notifier` covers this for all platforms.
- **Sound** — fired by the **browser** via Web Audio API (only when tab is open)
- **Alert dialog** — in-browser modal with a direct link to the relevant session (browser-only; only fires when tab is open)

The toggle state for all three channels is stored in the browser (Zustand + localStorage under key `claudemonitor:alertConfig`) and sent to the daemon via a WebSocket `config:update` message on every change. The daemon applies the current config before firing `node-notifier`; if the browser has never connected, all channels default to ON.

Alert triggers:
| Hook event | `notification_type` / `stop_reason` | Trigger condition | Alert message |
|---|---|---|---|
| `Notification` | `permission_prompt` | Tool approval needed | "Session X needs tool approval" |
| `Notification` | `idle_prompt` | Claude asked a question | "Session X is waiting for your answer" |
| `Stop` | `end_turn` | First transition WORKING→IDLE | "Session X is done and waiting" |
| `Stop` | `max_turns` | Hit turn limit | "Session X hit turn limit" |

**`Stop (end_turn)` deduplication:** alert fires only on the first `end_turn` event after a session transitions from `WORKING` to `IDLE`. Subsequent `end_turn` events within the same idle period are suppressed. The idle period resets when a new `PreToolUse` event arrives for that session.

**Cold-start rule:** if a `Stop (end_turn)` arrives for a session the daemon has never seen in `WORKING` state (e.g., daemon started mid-session), the alert fires — assume the session was working and is now done.

---

## Hook Payloads

`hookHandler.ts` must parse the following CC-emitted JSON structures from stdin:

```jsonc
// PreToolUse / PostToolUse
{
  "hook_event_name": "PreToolUse" | "PostToolUse",
  "session_id": "abc-123",
  "tool_name": "Bash" | "Edit" | "Read" | ...,
  "tool_input": { /* tool-specific */ },
  "tool_response": { /* PostToolUse only */ }
}

// Stop
{
  "hook_event_name": "Stop",
  "session_id": "abc-123",
  "stop_reason": "end_turn" | "max_turns" | "tool_use"
}

// Notification
{
  "hook_event_name": "Notification",
  "session_id": "abc-123",
  "notification_type": "permission_prompt" | "idle_prompt",
  "message": "Human-readable description of what needs attention"
}
```

`alertEngine.ts` reads `notification_type` and `stop_reason` to determine which alert to fire.

---

## Sub-agent Parent Linkage

Claude Code identifies sub-agents via a `parent_session_id` field on the hook payload when a session is spawned as a subagent. `hookHandler.ts` uses this field to build the parent→child map in `sessionStore.ts`.

If `parent_session_id` is absent, the session is treated as a root. If CC does not emit this field, the JSONL file for each session contains a `parentSessionId` field in its metadata header line (first line of the file); `fileWatcher.ts` reads this on session discovery as a fallback.

Sub-agents are displayed in the sidebar as `↳ sub of <name>` where `<name>` is the parent session's working directory basename (e.g., `api` for `~/projects/api`), falling back to the first 8 characters of the parent's `session_id`.

---

## UI Layout

### Structure
```
┌─────────────────┬──────────────────────────────────────────┐
│   LEFT SIDEBAR  │           STACK PANEL AREA               │
│                 │                                          │
│  Session list   │  drag-and-drop panels, each showing      │
│  (summaries)    │  one session at a configurable log level  │
│                 │                                          │
│  ─────────────  │  ┌──────────┐ ┌──────────┐ ┌──────────┐  │
│  Alert config   │  │session-1 │ │session-2 │ │ agent-1a │  │
│                 │  │ Tools ▾  │ │  All  ▾  │ │ Alerts ▾ │  │
└─────────────────┴──┴──────────┴─┴──────────┴─┴──────────┴──┘
```

### Sidebar — session summary entries
Each session in the sidebar shows:
- Status indicator: `⏳ WAITING` (orange) / `⚡ WORKING` (green) / `💤 IDLE` (grey)
- Working directory (basename, e.g., `~/projects/api`)
- Last event summary: last tool called, last message snippet, or idle duration
- Sub-agents indented below parent, labelled `↳ sub of <parent-basename>`

Clicking a session in the sidebar adds it to the stack panel area (or focuses an existing panel for that session).

### Alert config section (bottom of sidebar)
- OS notification: ON/OFF toggle
- Sound: ON/OFF toggle
- Alert dialog: ON/OFF toggle (labelled "browser-only")
- Changes persist to localStorage under key `claudemonitor:alertConfig` and are synced to the daemon via `config:update` WebSocket message

### Stack panels
- User can add/remove/reorder panels freely (drag-and-drop via `dnd-kit`)
- Each panel is independently assigned a session and a log level via a selector in the panel header
- Empty state (no panels, or first launch with no localStorage entry): renders a placeholder — "No panels open. Click a session in the sidebar to add one."
- Panel layout (order, assigned sessions, log levels) persists in localStorage under key `claudemonitor:stackPanels`

---

## Log Levels

Ordered most → least verbose. Configurable per panel via inline selector in panel header. Persisted as part of `claudemonitor:stackPanels`.

| Level | Shows | Best for |
|---|---|---|
| **Audit** | Full verbatim CLI-equivalent: complete tool inputs/outputs, full assistant message text | Deep debugging |
| **All** | All event types with summarized content (tool outputs truncated, agent messages first line only) | Default view |
| **Tools** | tool_call + tool_result (truncated) + alert + stop | Active sessions overview |
| **Context** | agent_message + user_message + alert + stop | Understanding what Claude is thinking |
| **Alerts** | alert + stop only | Background sessions |

### Audit level data flow
Full message content is not stored in the daemon's ring buffer. When a panel switches to Audit level, the browser sends `GET /api/session/:sessionId/messages` to the daemon. The daemon reads the full JSONL file for that session **from byte 0** and returns the complete message array as JSON. The `fileWatcher.ts` byte offset is used only for incremental live updates — the HTTP endpoint always performs a full read for history. Subsequent new messages at Audit level are streamed via the existing WebSocket channel with full content included in the payload (daemon checks active Audit subscriptions before truncating).

---

## Architecture

### Three layers

```
[Layer 1: Event Sources]
  CC Hooks  ──→  HTTP POST /hook  ──→  [Layer 2: Daemon]
  JSONL watcher  ─────────────────────→  [Layer 2: Daemon]

[Layer 2: Daemon — single Node.js process]
  hookHandler → sessionStore (ring buffer) → alertEngine → node-notifier
                                           → WebSocket hub
  fileWatcher → sessionStore
  HTTP GET /api/session/:id/messages → JSONL full read (byte 0)

[Layer 3: Browser UI — React + Vite]
  WebSocket client → Zustand store → Sidebar + stack panels + alert overlay
  HTTP GET /api/session/:id/messages (Audit level only)
```

### Data ingestion: hybrid
- **Hooks** (real-time): fire on every tool use and session state change. Primary alert trigger and live activity feed.
- **File watcher** (history + content): watches `~/.claude/projects/**/*.jsonl`. Replays history on daemon start; supplies full message text for Audit level via HTTP endpoint.

### Source separation
Hooks and JSONL carry different data with minimal overlap:
- Hooks carry structured tool events (`PreToolUse`, `PostToolUse`, `Stop`, `Notification`) — no conversation text
- JSONL carries conversation messages (`user`, `assistant`) and session metadata

Deduplication key for the rare overlap: `(session_id, tool_name, timestamp_ms)` composite — if a tool event from JSONL matches an in-ring-buffer hook event within a 100ms window, the hook version is kept and the JSONL duplicate is dropped.

### Session store
- In-memory ring buffer per session, default cap: 500 events (configurable)
- Events are small structured objects — not full conversation text
- Full text stays in JSONL; Audit level fetches it via HTTP on demand
- No database. Daemon is stateless across restarts; history replayed from JSONL on reconnect.

### JSONL safety
- Append-only format — safe for concurrent reads
- Track last-read byte offset per file; only process complete lines (trailing `\n`)
- Incomplete last line (Claude mid-write) is skipped until next file-change event
- No locking needed (read-only observer)

### WebSocket reconnect behaviour
- Browser uses exponential backoff: 1s → 2s → 4s → 8s → max 30s
- While disconnected: UI shows a persistent `⚠ Reconnecting...` banner; session list and last-known state are preserved (not cleared)
- On reconnect: browser sends `session:sync` with its known session IDs; daemon replies with the current ring buffer contents for each session (the daemon process stays running during browser reconnects, so ring buffer is intact). JSONL replay is only triggered when the **daemon itself** restarts, not on browser reconnect.
- Hook events that fired while the browser was disconnected are already in the ring buffer and are sent on `session:sync` response.

### Post-MVP notes (not in scope now)
- SQLite with WAL mode for persistent history and true concurrent-read safety
- Redis Streams for multi-machine / remote monitoring
- Additional notification channels: WhatsApp, Slack, wearables, email

---

## Tech Stack

### Daemon (`packages/daemon`)
| Package | Purpose |
|---|---|
| `express` | HTTP server for hook POSTs at `/hook` and Audit reads at `/api/session/:id/messages` |
| `ws` | WebSocket hub — broadcasts events to browser, receives `config:update` messages |
| `chokidar` | Cross-platform file watcher for JSONL files |
| `node-notifier` | OS desktop notifications (Windows/macOS/Linux) |
| `tsx` | Run TypeScript directly in dev, no build step |

### UI (`packages/ui`)
| Package | Purpose |
|---|---|
| `react` + `vite` | Fast dev server, small production bundle |
| `zustand` | Lightweight state management (session state + alert config) |
| `dnd-kit` | Drag-and-drop for stackable panels |
| Web Audio API | Sound alerts (browser built-in) |

### Monorepo
- npm workspaces
- Shared `types` package between daemon and UI (event shapes, log levels, config schema)
- `vitest` for unit tests, `prettier` + `eslint` for linting

---

## Project Structure

```
claudeMonitor/
├── packages/
│   ├── daemon/
│   │   └── src/
│   │       ├── server.ts         # Express HTTP + WebSocket hub
│   │       ├── hookHandler.ts    # Parses incoming hook POSTs
│   │       ├── sessionStore.ts   # In-memory ring buffer per session
│   │       ├── alertEngine.ts    # Detects waiting states, fires node-notifier
│   │       ├── fileWatcher.ts    # chokidar + JSONL line reader
│   │       └── index.ts          # Entry point
│   ├── ui/
│   │   └── src/
│   │       ├── components/
│   │       │   ├── Sidebar.tsx       # Session summaries + alert config
│   │       │   ├── StackPanel.tsx    # Single stackable session panel
│   │       │   ├── PanelGrid.tsx     # Drag-and-drop panel container
│   │       │   ├── EventLog.tsx      # Filtered event list (log levels)
│   │       │   └── AlertOverlay.tsx  # Dialog popup alert
│   │       ├── hooks/
│   │       │   └── useWebSocket.ts   # WS connection + reconnect with backoff
│   │       └── store/
│   │           └── sessions.ts       # Zustand: session state + alert config
│   └── types/
│       └── src/
│           └── index.ts          # Shared event types, log level enum, config schema
├── scripts/
│   ├── claudemonitor-hook.sh     # Installed to PATH on Linux/macOS
│   ├── claudemonitor-hook.ps1    # Installed to PATH on Windows
│   └── install-hooks.ts          # Patches ~/.claude/settings.json
└── package.json                  # Root — npm workspaces
```

---

## Hook Configuration

Installed once per machine by `npm run install-hooks`. Patches `~/.claude/settings.json` by **merging** into the existing `hooks` block — appends to each event type's array, never overwrites. If `claudemonitor-hook` is already present for an event type, it is skipped (idempotent). Existing hook entries from other tools are preserved.

```json
{
  "hooks": {
    "PreToolUse":   [{ "matcher": "*", "hooks": [{ "type": "command", "command": "claudemonitor-hook" }] }],
    "PostToolUse":  [{ "matcher": "*", "hooks": [{ "type": "command", "command": "claudemonitor-hook" }] }],
    "Stop":         [{ "hooks": [{ "type": "command", "command": "claudemonitor-hook" }] }],
    "Notification": [{ "hooks": [{ "type": "command", "command": "claudemonitor-hook" }] }]
  }
}
```

`claudemonitor-hook` reads stdin and POSTs to the daemon. **Silent fail if daemon is down** — zero impact on Claude Code sessions. The port number is written literally into the script at install time (not a shell variable).

```sh
# Linux/macOS — port baked in at install time (example: 40000)
#!/bin/sh
curl -sf -X POST http://localhost:40000/hook \
  -H "Content-Type: application/json" --data-binary @- || true
```

```powershell
# Windows (.ps1) — port baked in at install time (example: 40000)
$body = $input | Out-String
try {
  Invoke-RestMethod -Uri "http://localhost:40000/hook" `
    -Method POST -Body $body -ContentType "application/json"
} catch {}
```

---

## Port Configuration

Default port: `40000`. Overridable via `CLAUDE_MONITOR_PORT` environment variable. `install-hooks.ts` reads this variable at install time and writes the resolved port as a literal value into both hook scripts. To change the port after install, update `CLAUDE_MONITOR_PORT` and re-run `npm run install-hooks`.

---

## Running

```sh
# Install once — patches ~/.claude/settings.json, installs hook script to PATH
npm run install-hooks

# Development — daemon + UI dev server with hot reload
npm run dev

# Production — builds UI, daemon serves it as static files
npm run build && npm start
```

Daemon runs on `:40000` by default (configurable via `CLAUDE_MONITOR_PORT`). In production, it serves the built React app as static files — single port, no second process.

---

## Cross-platform targets

Windows, macOS, Linux. All dependencies are cross-platform. Hook script has `.sh` (Linux/macOS) and `.ps1` (Windows) variants installed by `install-hooks`.
