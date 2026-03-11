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
- Each session has a scrollable, filterable event log
- Events sourced from two channels: CC hooks (real-time) + JSONL file watcher (history + message content)
- Sub-agents are listed under their parent session in the sidebar

### 2. Alert System
When any session needs user input, three simultaneous alerts fire (each independently toggleable):
- **OS desktop notification** — via `node-notifier`, works on Windows/macOS/Linux even if browser is in background
- **Sound** — via Web Audio API in the browser
- **Alert dialog** — in-browser modal with a direct link to the relevant session

Alert triggers:
| Hook event | Trigger condition | Alert message |
|---|---|---|
| `Notification` (permission_prompt) | Tool approval needed | "Session X needs tool approval" |
| `Notification` (idle_prompt) | Claude asked a question | "Session X is waiting for your answer" |
| `Stop` (end_turn) | Claude finished, awaiting next command | "Session X is done and waiting" |
| `Stop` (max_turns) | Hit turn limit | "Session X hit turn limit" |

---

## UI Layout

### Structure
```
┌─────────────────┬──────────────────────────────────────────┐
│   LEFT SIDEBAR  │           RIGHT AREA                     │
│                 │                                          │
│  Session list   │  ┌─ MAIN PANEL (focused session) ──────┐ │
│  - status       │  │  hideable · per-panel log level     │ │
│  - directory    │  └──────────────────────────────────────┘ │
│  - last event   │                                          │
│  - sub-agents   │  ┌─ STACK PANEL AREA ──────────────────┐ │
│  indented       │  │  drag-and-drop · resizable panels   │ │
│                 │  │  each panel: session + log level    │ │
│  ─────────────  │  └──────────────────────────────────────┘ │
│  Alert config   │                                          │
│  - OS notif ON  │                                          │
│  - Sound ON     │                                          │
│  - Dialog ON*   │                                          │
└─────────────────┴──────────────────────────────────────────┘
```

### Session status indicators
- `⏳ WAITING` (orange) — needs user input
- `⚡ WORKING` (green) — actively running
- `💤 IDLE` (grey) — finished, awaiting next command
- Sub-agents indented under parent, labelled `↳ sub of <parent>`

### Stack panels
- User can add/remove/reorder panels freely (drag-and-drop via `dnd-kit`)
- Each panel is independently assigned a session and a log level
- Panel layout persists in localStorage

---

## Log Levels

Ordered most → least verbose. Configurable per panel, persisted in localStorage.

| Level | Shows | Best for |
|---|---|---|
| **Audit** | Full verbatim CLI-equivalent: complete tool inputs/outputs, full assistant message text from JSONL | Main panel, deep debugging |
| **All** | All event types with summarized content (tool outputs truncated, agent messages first line only) | Default main panel view |
| **Tools** | tool_call + tool_result (truncated) + alert + stop | Stack panels for active sessions |
| **Context** | agent_message + user_message + alert + stop | Understanding what Claude is thinking |
| **Alerts** | alert + stop only | Background sessions you're not actively watching |

---

## Architecture

### Three layers

```
[Layer 1: Event Sources]
  CC Hooks  ──→  HTTP POST /hook  ──→  [Layer 2: Daemon]
  JSONL watcher  ─────────────────────→  [Layer 2: Daemon]

[Layer 2: Daemon — single Node.js process]
  hookHandler → sessionStore (ring buffer) → alertEngine
                                           → WebSocket hub

[Layer 3: Browser UI — React + Vite]
  WebSocket client → Zustand store → Layout + panels + alerts
```

### Data ingestion: hybrid
- **Hooks** (real-time): fire on every tool use and session state change. Used as the primary alert trigger and live activity feed.
- **File watcher** (history + content): watches `~/.claude/projects/**/*.jsonl`. Used to replay history on daemon start and to supply full message text (which hooks don't carry) for Audit level.

### Session store
- In-memory ring buffer per session, default cap: 500 events (configurable)
- Events are small structured objects — not full conversation text
- Full text stays in JSONL; Audit level reads it on demand
- No database. Daemon is stateless across restarts; history replayed from JSONL on reconnect.

### JSONL safety
- Append-only format — safe for concurrent reads
- Track last-read byte offset per file; only process complete lines (trailing `\n`)
- Incomplete last line (Claude mid-write) is skipped until next file-change event
- No locking needed (read-only observer)

### Event ordering
- All events carry `session_id` + `timestamp` from Claude Code
- Merge order (hooks + JSONL) determined by timestamp
- Deduplication by event ID when both sources report the same event

### Post-MVP notes (not in scope now)
- SQLite with WAL mode for persistent history and true concurrent-read safety
- Redis Streams for multi-machine / remote monitoring
- Additional notification channels: WhatsApp, Slack, wearables, email

---

## Tech Stack

### Daemon (`packages/daemon`)
| Package | Purpose |
|---|---|
| `express` | HTTP server for hook POSTs at `/hook` |
| `ws` | WebSocket hub — broadcasts events to browser |
| `chokidar` | Cross-platform file watcher for JSONL files |
| `node-notifier` | OS desktop notifications (Windows/macOS/Linux) |
| `tsx` | Run TypeScript directly in dev, no build step |

### UI (`packages/ui`)
| Package | Purpose |
|---|---|
| `react` + `vite` | Fast dev server, small production bundle |
| `zustand` | Lightweight state management |
| `dnd-kit` | Drag-and-drop for stackable panels |
| Web Notifications API | OS-level alerts (browser built-in) |
| Web Audio API | Sound alerts (browser built-in) |

### Monorepo
- npm workspaces
- Shared `types` package between daemon and UI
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
│   │       ├── alertEngine.ts    # Detects waiting states, emits alerts
│   │       ├── fileWatcher.ts    # chokidar + JSONL line reader
│   │       └── index.ts          # Entry point
│   └── ui/
│       └── src/
│           ├── components/
│           │   ├── Sidebar.tsx       # Session list + alert config
│           │   ├── MainPanel.tsx     # Focused session (hideable)
│           │   ├── StackPanel.tsx    # Single stackable panel
│           │   ├── PanelGrid.tsx     # Drag-and-drop container
│           │   ├── EventLog.tsx      # Filtered event list
│           │   └── AlertOverlay.tsx  # Dialog popup
│           ├── hooks/
│           │   └── useWebSocket.ts   # WS connection + reconnect
│           └── store/
│               └── sessions.ts       # Zustand session state
├── scripts/
│   ├── claudemonitor-hook.sh     # Installed to PATH on Linux/macOS
│   ├── claudemonitor-hook.ps1    # Installed to PATH on Windows
│   └── install-hooks.ts          # Patches ~/.claude/settings.json
└── package.json                  # Root — npm workspaces
```

---

## Hook Configuration

Installed once per machine by `npm run install-hooks`. Patches `~/.claude/settings.json`:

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

`claudemonitor-hook` reads stdin and POSTs to the daemon. **Silent fail if daemon is down** — zero impact on Claude Code sessions.

```sh
# Linux/macOS
#!/bin/sh
curl -sf -X POST http://localhost:40000/hook \
  -H "Content-Type: application/json" --data-binary @- || true
```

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

Daemon runs on `:40000` by default. In production, it serves the built React app as static files — single port, no second process.

---

## Cross-platform targets

Windows, macOS, Linux. All dependencies are cross-platform. Hook script has `.sh` (Linux/macOS) and `.ps1` (Windows) variants installed by `install-hooks`.
