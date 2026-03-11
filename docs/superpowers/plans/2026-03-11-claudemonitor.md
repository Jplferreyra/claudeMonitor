# claudeMonitor Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local web dashboard + Node.js daemon that tracks multiple Claude Code sessions in real time and alerts the user when any session needs input.

**Architecture:** A Node.js daemon receives events from Claude Code hooks (HTTP POST) and watches `~/.claude/projects/**/*.jsonl` for session history. It maintains an in-memory ring buffer per session and broadcasts events to the browser via WebSocket. The React UI renders session summaries in a sidebar and user-configurable stack panels with 5 log levels.

**Tech Stack:** Node.js + TypeScript, Express, ws, chokidar, node-notifier, React, Vite, Zustand, dnd-kit, vitest

---

## File Map

```
claudeMonitor/
├── package.json                        # root: npm workspaces, dev scripts
├── tsconfig.base.json                  # shared TS config extended by packages
├── .gitignore
├── packages/
│   ├── types/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/index.ts               # ALL shared types: events, log levels, config schema, WS messages
│   ├── daemon/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts               # entry point: reads config, starts server, starts fileWatcher
│   │       ├── config.ts              # port (CLAUDE_MONITOR_PORT env), ring buffer size
│   │       ├── server.ts              # Express app + WS hub: POST /hook, GET /api/session/:id/messages, serves UI static
│   │       ├── hookHandler.ts         # parses raw hook POST body → typed HookEvent | null
│   │       ├── sessionStore.ts        # ring buffer map, session state machine (WORKING/IDLE/WAITING)
│   │       ├── alertEngine.ts         # observes store events, fires node-notifier per alert config
│   │       └── fileWatcher.ts         # chokidar watcher, JSONL line reader, byte offset tracker
│   │   └── tests/
│   │       ├── hookHandler.test.ts
│   │       ├── sessionStore.test.ts
│   │       ├── alertEngine.test.ts
│   │       └── fileWatcher.test.ts
│   └── ui/
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts             # proxy /api and /ws to daemon in dev
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── App.tsx                # root layout: Sidebar + PanelGrid + AlertOverlay + ReconnectBanner
│           ├── components/
│           │   ├── Sidebar.tsx        # session list summaries + alert config toggles
│           │   ├── PanelGrid.tsx      # dnd-kit DndContext + SortableContext container
│           │   ├── StackPanel.tsx     # single panel: header (session selector + log level) + EventLog
│           │   ├── EventLog.tsx       # renders filtered event list for one session at one log level
│           │   ├── AlertOverlay.tsx   # modal shown on alert; links to session panel
│           │   └── ReconnectBanner.tsx # top banner shown while WS is disconnected
│           ├── hooks/
│           │   └── useWebSocket.ts    # WS lifecycle: connect, exponential backoff, session:sync on reconnect
│           ├── store/
│           │   └── sessions.ts        # Zustand: sessions map, alertConfig, stackPanels layout
│           ├── audio/
│           │   └── alertSound.ts      # Web Audio API: plays a short tone
│           └── tests/
│               ├── EventLog.test.tsx
│               ├── Sidebar.test.tsx
│               ├── sessions.test.ts
│               └── useWebSocket.test.ts
├── scripts/
│   ├── claudemonitor-hook.sh          # template: literal port injected at install
│   ├── claudemonitor-hook.ps1         # Windows variant
│   └── install-hooks.ts              # patches ~/.claude/settings.json, installs hook scripts to PATH
```

---

## Chunk 1: Monorepo Scaffold + Shared Types

### Task 1: Root monorepo setup

**Files:**
- Create: `package.json`
- Create: `tsconfig.base.json`
- Create: `.gitignore`

- [ ] **Step 1: Create root package.json**

```json
{
  "name": "claudemonitor",
  "private": true,
  "workspaces": ["packages/*"],
  "scripts": {
    "dev": "npm run dev --workspace=packages/daemon & npm run dev --workspace=packages/ui",
    "build": "npm run build --workspace=packages/types && npm run build --workspace=packages/daemon && npm run build --workspace=packages/ui",
    "start": "npm run start --workspace=packages/daemon",
    "install-hooks": "tsx scripts/install-hooks.ts",
    "test": "npm run test --workspaces --if-present"
  },
  "devDependencies": {
    "typescript": "^5.4.0",
    "tsx": "^4.7.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.base.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  }
}
```

- [ ] **Step 3: Create .gitignore**

```
node_modules/
dist/
.superpowers/
*.js.map
```

- [ ] **Step 4: Commit**

```bash
git add package.json tsconfig.base.json .gitignore
git commit -m "chore: root monorepo scaffold"
```

---

### Task 2: Shared types package

**Files:**
- Create: `packages/types/package.json`
- Create: `packages/types/tsconfig.json`
- Create: `packages/types/src/index.ts`

- [ ] **Step 1: Create packages/types/package.json**

```json
{
  "name": "@claudemonitor/types",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "import": "./dist/index.js",
      "types": "./dist/index.d.ts"
    }
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch"
  },
  "devDependencies": {
    "typescript": "^5.4.0"
  }
}
```

- [ ] **Step 2: Create packages/types/tsconfig.json**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create packages/types/src/index.ts**

```typescript
// ── Session state ──────────────────────────────────────────────────────────

export type SessionStatus = 'working' | 'idle' | 'waiting';

export interface SessionSummary {
  sessionId: string;
  parentSessionId: string | null;
  workingDir: string;
  status: SessionStatus;
  lastEventSummary: string;
  updatedAt: number; // ms timestamp
}

// ── Hook events (raw from CC) ──────────────────────────────────────────────

export type HookEventName =
  | 'PreToolUse'
  | 'PostToolUse'
  | 'Stop'
  | 'Notification';

export interface PreToolUsePayload {
  hook_event_name: 'PreToolUse';
  session_id: string;
  tool_name: string;
  tool_input: Record<string, unknown>;
}

export interface PostToolUsePayload {
  hook_event_name: 'PostToolUse';
  session_id: string;
  tool_name: string;
  tool_input: Record<string, unknown>;
  tool_response: Record<string, unknown>;
}

export interface StopPayload {
  hook_event_name: 'Stop';
  session_id: string;
  stop_reason: 'end_turn' | 'max_turns' | 'tool_use';
}

export interface NotificationPayload {
  hook_event_name: 'Notification';
  session_id: string;
  notification_type: 'permission_prompt' | 'idle_prompt';
  message: string;
}

export type HookPayload =
  | PreToolUsePayload
  | PostToolUsePayload
  | StopPayload
  | NotificationPayload;

// ── Internal session events (stored in ring buffer) ────────────────────────

export type LogEventType =
  | 'tool_call'
  | 'tool_result'
  | 'alert'
  | 'stop'
  | 'agent_message'
  | 'user_message';

export interface LogEvent {
  id: string;           // `${sessionId}-${timestamp}-${counter}`
  sessionId: string;
  type: LogEventType;
  timestamp: number;    // ms
  summary: string;      // always present: truncated single-line description
  fullContent?: string; // only populated for Audit-level reads
  toolName?: string;
  alertType?: 'permission_prompt' | 'idle_prompt' | 'end_turn' | 'max_turns';
  stopReason?: StopPayload['stop_reason'];
}

// ── Log levels ─────────────────────────────────────────────────────────────

export type LogLevel = 'audit' | 'all' | 'tools' | 'context' | 'alerts';

export const LOG_LEVEL_FILTER: Record<LogLevel, LogEventType[]> = {
  audit:   ['tool_call', 'tool_result', 'alert', 'stop', 'agent_message', 'user_message'],
  all:     ['tool_call', 'tool_result', 'alert', 'stop', 'agent_message', 'user_message'],
  tools:   ['tool_call', 'tool_result', 'alert', 'stop'],
  context: ['agent_message', 'user_message', 'alert', 'stop'],
  alerts:  ['alert', 'stop'],
};

// ── Alert config ───────────────────────────────────────────────────────────

export interface AlertConfig {
  osNotification: boolean;
  sound: boolean;
  dialog: boolean;
}

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  osNotification: true,
  sound: true,
  dialog: true,
};

// ── WebSocket message protocol ─────────────────────────────────────────────

export type WsMessageType =
  | 'event'           // daemon → browser: new log event
  | 'session_update'  // daemon → browser: session summary changed
  | 'alert'           // daemon → browser: alert fired
  | 'session:sync'    // browser → daemon: request sync for known sessions
  | 'session:sync:reply' // daemon → browser: bulk events for known sessions
  | 'config:update';  // browser → daemon: alert config changed

export interface WsEventMessage {
  type: 'event';
  event: LogEvent;
}

export interface WsSessionUpdateMessage {
  type: 'session_update';
  session: SessionSummary;
}

export interface WsAlertMessage {
  type: 'alert';
  sessionId: string;
  alertType: LogEvent['alertType'];
  message: string;
}

export interface WsSyncMessage {
  type: 'session:sync';
  knownSessionIds: string[];
}

export interface WsSyncReplyMessage {
  type: 'session:sync:reply';
  sessions: SessionSummary[];
  recentEvents: Record<string, LogEvent[]>; // sessionId → last N events
}

export interface WsConfigUpdateMessage {
  type: 'config:update';
  config: AlertConfig;
}

export type WsMessage =
  | WsEventMessage
  | WsSessionUpdateMessage
  | WsAlertMessage
  | WsSyncMessage
  | WsSyncReplyMessage
  | WsConfigUpdateMessage;

// ── Stack panel layout ─────────────────────────────────────────────────────

export interface PanelConfig {
  id: string;
  sessionId: string | null; // null = unassigned
  logLevel: LogLevel;
}
```

- [ ] **Step 4: Build types**

```bash
cd packages/types && npm install && npm run build
```

Expected: `packages/types/dist/index.js` and `packages/types/dist/index.d.ts` created.

- [ ] **Step 5: Commit**

```bash
git add packages/types/
git commit -m "feat: shared types package"
```

---

## Chunk 2: Daemon Core

### Task 3: Daemon package scaffold + config

**Files:**
- Create: `packages/daemon/package.json`
- Create: `packages/daemon/tsconfig.json`
- Create: `packages/daemon/src/config.ts`

- [ ] **Step 1: Create packages/daemon/package.json**

```json
{
  "name": "@claudemonitor/daemon",
  "version": "0.1.0",
  "type": "module",
  "main": "./dist/index.js",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "test": "vitest run"
  },
  "dependencies": {
    "@claudemonitor/types": "*",
    "express": "^4.19.0",
    "ws": "^8.17.0",
    "chokidar": "^3.6.0",
    "node-notifier": "^10.0.1"
  },
  "devDependencies": {
    "@types/express": "^4.17.21",
    "@types/ws": "^8.5.10",
    "@types/node-notifier": "^8.0.5",
    "@types/node": "^20.0.0",
    "typescript": "^5.4.0",
    "tsx": "^4.7.0",
    "vitest": "^1.4.0"
  }
}
```

- [ ] **Step 2: Create packages/daemon/tsconfig.json**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create packages/daemon/src/config.ts**

```typescript
export const config = {
  port: parseInt(process.env.CLAUDE_MONITOR_PORT ?? '40000', 10),
  ringBufferSize: parseInt(process.env.CLAUDE_MONITOR_BUFFER ?? '500', 10),
  claudeProjectsDir: process.env.CLAUDE_PROJECTS_DIR
    ?? `${process.env.HOME ?? process.env.USERPROFILE}/.claude/projects`,
  syncReplayCount: 50,
} as const;
```

- [ ] **Step 4: Install daemon dependencies**

```bash
cd packages/daemon && npm install
```

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/
git commit -m "chore: daemon package scaffold and config"
```

---

### Task 4: hookHandler — parse hook payloads

**Files:**
- Create: `packages/daemon/src/hookHandler.ts`
- Create: `packages/daemon/tests/hookHandler.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/daemon/tests/hookHandler.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { parseHookPayload } from '../src/hookHandler.js';

describe('parseHookPayload', () => {
  it('parses PreToolUse', () => {
    const raw = JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 's1',
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
    });
    const result = parseHookPayload(raw);
    expect(result?.hook_event_name).toBe('PreToolUse');
  });

  it('parses PostToolUse', () => {
    const raw = JSON.stringify({
      hook_event_name: 'PostToolUse',
      session_id: 's1',
      tool_name: 'Edit',
      tool_input: { path: 'a.ts' },
      tool_response: { result: 'ok' },
    });
    const result = parseHookPayload(raw);
    expect(result?.hook_event_name).toBe('PostToolUse');
  });

  it('parses Stop', () => {
    const raw = JSON.stringify({
      hook_event_name: 'Stop',
      session_id: 's1',
      stop_reason: 'end_turn',
    });
    const result = parseHookPayload(raw);
    expect(result?.hook_event_name).toBe('Stop');
  });

  it('parses Notification', () => {
    const raw = JSON.stringify({
      hook_event_name: 'Notification',
      session_id: 's1',
      notification_type: 'permission_prompt',
      message: 'Overwrite file?',
    });
    const result = parseHookPayload(raw);
    expect(result?.hook_event_name).toBe('Notification');
  });

  it('returns null for unknown event name', () => {
    const raw = JSON.stringify({ hook_event_name: 'Unknown', session_id: 's1' });
    expect(parseHookPayload(raw)).toBeNull();
  });

  it('returns null for malformed JSON', () => {
    expect(parseHookPayload('not json')).toBeNull();
  });

  it('returns null when session_id is missing', () => {
    const raw = JSON.stringify({ hook_event_name: 'Stop', stop_reason: 'end_turn' });
    expect(parseHookPayload(raw)).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/daemon && npm test -- tests/hookHandler.test.ts
```

Expected: FAIL — `parseHookPayload` not found.

- [ ] **Step 3: Implement hookHandler.ts**

Create `packages/daemon/src/hookHandler.ts`:

```typescript
import type { HookPayload } from '@claudemonitor/types';

const KNOWN_EVENTS = new Set([
  'PreToolUse', 'PostToolUse', 'Stop', 'Notification',
]);

export function parseHookPayload(raw: string): HookPayload | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.hook_event_name !== 'string' ||
      typeof parsed.session_id !== 'string' ||
      !KNOWN_EVENTS.has(parsed.hook_event_name)
    ) {
      return null;
    }
    return parsed as unknown as HookPayload;
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/daemon && npm test -- tests/hookHandler.test.ts
```

Expected: 7 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/hookHandler.ts packages/daemon/tests/hookHandler.test.ts
git commit -m "feat: hookHandler parses CC hook payloads"
```

---

### Task 5: sessionStore — ring buffer and state machine

**Files:**
- Create: `packages/daemon/src/sessionStore.ts`
- Create: `packages/daemon/tests/sessionStore.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/daemon/tests/sessionStore.test.ts`:

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { SessionStore } from '../src/sessionStore.js';

describe('SessionStore', () => {
  let store: SessionStore;

  beforeEach(() => { store = new SessionStore(5); }); // small cap for tests

  it('creates a new session on first event', () => {
    store.addEvent('s1', {
      type: 'tool_call', summary: 'Bash: ls', timestamp: 1000, toolName: 'Bash',
    });
    expect(store.getSession('s1')).toBeDefined();
  });

  it('ring buffer evicts oldest when over cap', () => {
    for (let i = 0; i < 7; i++) {
      store.addEvent('s1', { type: 'tool_call', summary: `cmd ${i}`, timestamp: i });
    }
    const events = store.getEvents('s1');
    expect(events).toHaveLength(5);
    expect(events[0].summary).toBe('cmd 2'); // oldest 2 evicted
  });

  it('status transitions: undefined → working on tool_call', () => {
    store.addEvent('s1', { type: 'tool_call', summary: 'x', timestamp: 1 });
    expect(store.getSession('s1')?.status).toBe('working');
  });

  it('status transitions: working → idle on stop', () => {
    store.addEvent('s1', { type: 'tool_call', summary: 'x', timestamp: 1 });
    store.addEvent('s1', { type: 'stop', summary: 'done', timestamp: 2, stopReason: 'end_turn' });
    expect(store.getSession('s1')?.status).toBe('idle');
  });

  it('status transitions: idle → working on next tool_call', () => {
    store.addEvent('s1', { type: 'stop', summary: 'done', timestamp: 1, stopReason: 'end_turn' });
    store.addEvent('s1', { type: 'tool_call', summary: 'x', timestamp: 2 });
    expect(store.getSession('s1')?.status).toBe('working');
  });

  it('status transitions: working → waiting on alert', () => {
    store.addEvent('s1', { type: 'tool_call', summary: 'x', timestamp: 1 });
    store.addEvent('s1', { type: 'alert', summary: 'Approval needed', timestamp: 2, alertType: 'permission_prompt' });
    expect(store.getSession('s1')?.status).toBe('waiting');
  });

  it('getAllSessions returns all sessions', () => {
    store.addEvent('s1', { type: 'tool_call', summary: 'x', timestamp: 1 });
    store.addEvent('s2', { type: 'tool_call', summary: 'y', timestamp: 2 });
    expect(store.getAllSessions()).toHaveLength(2);
  });

  it('assigns parent session id', () => {
    store.setParent('s2', 's1');
    expect(store.getSession('s2')?.parentSessionId).toBe('s1');
  });
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/daemon && npm test -- tests/sessionStore.test.ts
```

Expected: FAIL — `SessionStore` not found.

- [ ] **Step 3: Implement sessionStore.ts**

Create `packages/daemon/src/sessionStore.ts`:

```typescript
import { randomUUID } from 'crypto';
import type { LogEvent, LogEventType, SessionStatus, SessionSummary } from '@claudemonitor/types';

type PartialEvent = Omit<LogEvent, 'id' | 'sessionId'>;

interface SessionState {
  summary: SessionSummary;
  buffer: LogEvent[];
  filePath?: string; // absolute path to the JSONL file on disk
}

export class SessionStore {
  private sessions = new Map<string, SessionState>();
  private counter = 0;

  constructor(private readonly cap: number) {}

  addEvent(sessionId: string, partial: PartialEvent): LogEvent {
    if (!this.sessions.has(sessionId)) {
      this.sessions.set(sessionId, {
        summary: {
          sessionId,
          parentSessionId: null,
          workingDir: '',
          status: 'idle',
          lastEventSummary: '',
          updatedAt: partial.timestamp,
        },
        buffer: [],
      });
    }

    const event: LogEvent = {
      ...partial,
      id: `${sessionId}-${partial.timestamp}-${++this.counter}`,
      sessionId,
    };

    const state = this.sessions.get(sessionId)!;
    state.buffer.push(event);
    if (state.buffer.length > this.cap) {
      state.buffer.shift();
    }

    state.summary.status = this.nextStatus(state.summary.status, event.type);
    state.summary.lastEventSummary = event.summary;
    state.summary.updatedAt = event.timestamp;

    return event;
  }

  setParent(sessionId: string, parentSessionId: string): void {
    const state = this.sessions.get(sessionId);
    if (state) {
      state.summary.parentSessionId = parentSessionId;
    } else {
      this.sessions.set(sessionId, {
        summary: {
          sessionId,
          parentSessionId,
          workingDir: '',
          status: 'idle',
          lastEventSummary: '',
          updatedAt: Date.now(),
        },
        buffer: [],
      });
    }
  }

  setWorkingDir(sessionId: string, workingDir: string): void {
    const state = this.sessions.get(sessionId);
    if (state) state.summary.workingDir = workingDir;
  }

  setFilePath(sessionId: string, filePath: string): void {
    const state = this.sessions.get(sessionId);
    if (state) { state.filePath = filePath; return; }
    this.sessions.set(sessionId, {
      summary: { sessionId, parentSessionId: null, workingDir: '', status: 'idle', lastEventSummary: '', updatedAt: Date.now() },
      buffer: [],
      filePath,
    });
  }

  getFilePath(sessionId: string): string | undefined {
    return this.sessions.get(sessionId)?.filePath;
  }

  getSession(sessionId: string): SessionSummary | undefined {
    return this.sessions.get(sessionId)?.summary;
  }

  getEvents(sessionId: string): LogEvent[] {
    return this.sessions.get(sessionId)?.buffer ?? [];
  }

  getAllSessions(): SessionSummary[] {
    return [...this.sessions.values()].map(s => s.summary);
  }

  private nextStatus(current: SessionStatus, eventType: LogEventType): SessionStatus {
    if (eventType === 'tool_call') return 'working';
    if (eventType === 'alert') return 'waiting';
    if (eventType === 'stop') return 'idle';
    return current;
  }
}
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/daemon && npm test -- tests/sessionStore.test.ts
```

Expected: 8 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/sessionStore.ts packages/daemon/tests/sessionStore.test.ts
git commit -m "feat: SessionStore ring buffer and state machine"
```

---

### Task 6: alertEngine — alert detection and dispatch

**Files:**
- Create: `packages/daemon/src/alertEngine.ts`
- Create: `packages/daemon/tests/alertEngine.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/daemon/tests/alertEngine.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AlertEngine } from '../src/alertEngine.js';
import type { AlertConfig, LogEvent } from '@claudemonitor/types';
import { DEFAULT_ALERT_CONFIG } from '@claudemonitor/types';

const makeEvent = (overrides: Partial<LogEvent>): LogEvent => ({
  id: 'e1', sessionId: 's1', type: 'stop', summary: 'done',
  timestamp: Date.now(), ...overrides,
});

describe('AlertEngine', () => {
  let notifySpy: ReturnType<typeof vi.fn>;
  let engine: AlertEngine;

  beforeEach(() => {
    notifySpy = vi.fn();
    engine = new AlertEngine(notifySpy);
    engine.updateConfig(DEFAULT_ALERT_CONFIG);
  });

  it('fires alert on Notification permission_prompt', () => {
    engine.onEvent(makeEvent({ type: 'alert', alertType: 'permission_prompt', sessionId: 's1' }));
    expect(notifySpy).toHaveBeenCalledOnce();
  });

  it('fires alert on Notification idle_prompt', () => {
    engine.onEvent(makeEvent({ type: 'alert', alertType: 'idle_prompt', sessionId: 's1' }));
    expect(notifySpy).toHaveBeenCalledOnce();
  });

  it('fires alert on Stop end_turn (WORKING → IDLE first transition)', () => {
    engine.onEvent(makeEvent({ type: 'tool_call', sessionId: 's1' }));
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 's1' }));
    expect(notifySpy).toHaveBeenCalledOnce();
  });

  it('suppresses second Stop end_turn in same idle period', () => {
    engine.onEvent(makeEvent({ type: 'tool_call', sessionId: 's1' }));
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 's1' }));
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 's1' }));
    expect(notifySpy).toHaveBeenCalledOnce();
  });

  it('resets idle period on PreToolUse (tool_call event)', () => {
    engine.onEvent(makeEvent({ type: 'tool_call', sessionId: 's1' }));
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 's1' }));
    engine.onEvent(makeEvent({ type: 'tool_call', sessionId: 's1' })); // reset
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 's1' })); // fires again
    expect(notifySpy).toHaveBeenCalledTimes(2);
  });

  it('cold-start: fires alert on end_turn for never-seen session', () => {
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 'new' }));
    expect(notifySpy).toHaveBeenCalledOnce();
  });

  it('fires alert on Stop max_turns', () => {
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'max_turns', sessionId: 's1' }));
    expect(notifySpy).toHaveBeenCalledOnce();
  });

  it('does not call notifier when osNotification is OFF', () => {
    engine.updateConfig({ ...DEFAULT_ALERT_CONFIG, osNotification: false });
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 's2' }));
    expect(notifySpy).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/daemon && npm test -- tests/alertEngine.test.ts
```

Expected: FAIL — `AlertEngine` not found.

- [ ] **Step 3: Implement alertEngine.ts**

Create `packages/daemon/src/alertEngine.ts`:

```typescript
import type { AlertConfig, LogEvent } from '@claudemonitor/types';
import { DEFAULT_ALERT_CONFIG } from '@claudemonitor/types';

type NotifyFn = (sessionId: string, message: string, alertType?: LogEvent['alertType']) => void;

export class AlertEngine {
  private config: AlertConfig = DEFAULT_ALERT_CONFIG;
  // tracks sessions that have already fired an end_turn alert in the current idle period
  // absence = never seen in working state (cold-start) OR idle period was reset
  private firedInIdlePeriod = new Set<string>(); // sessionId

  constructor(private readonly notify: NotifyFn) {}

  updateConfig(config: AlertConfig): void {
    this.config = config;
  }

  onEvent(event: LogEvent): void {
    const { sessionId, type, alertType, stopReason } = event;

    if (type === 'tool_call') {
      this.firedInIdlePeriod.delete(sessionId); // reset idle period on next working event
      return;
    }

    if (type === 'alert') {
      const msg = alertType === 'permission_prompt'
        ? `Session ${sessionId} needs tool approval`
        : `Session ${sessionId} is waiting for your answer`;
      this.fire(sessionId, msg, alertType);
      return;
    }

    if (type === 'stop') {
      if (stopReason === 'max_turns') {
        this.fire(sessionId, `Session ${sessionId} hit turn limit`, 'max_turns');
        return;
      }
      if (stopReason === 'end_turn') {
        if (!this.firedInIdlePeriod.has(sessionId)) {
          this.firedInIdlePeriod.add(sessionId);
          this.fire(sessionId, `Session ${sessionId} is done and waiting`, 'end_turn');
        }
      }
    }
  }

  private fire(sessionId: string, message: string, alertType?: LogEvent['alertType']): void {
    if (this.config.osNotification) {
      this.notify(sessionId, message, alertType);
    }
  }
}
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/daemon && npm test -- tests/alertEngine.test.ts
```

Expected: 8 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/alertEngine.ts packages/daemon/tests/alertEngine.test.ts
git commit -m "feat: AlertEngine detects waiting states and fires alerts"
```

---

## Chunk 3: File Watcher + Server + Entry Point

### Task 7: fileWatcher — JSONL line reader

**Files:**
- Create: `packages/daemon/src/fileWatcher.ts`
- Create: `packages/daemon/tests/fileWatcher.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/daemon/tests/fileWatcher.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { parseJsonlLines } from '../src/fileWatcher.js';

describe('parseJsonlLines', () => {
  it('parses complete lines and returns new offset', () => {
    const content = '{"a":1}\n{"b":2}\n';
    const { lines, newOffset } = parseJsonlLines(content, 0);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ a: 1 });
    expect(newOffset).toBe(content.length);
  });

  it('skips incomplete last line (no trailing newline)', () => {
    const content = '{"a":1}\n{"b":2}';
    const { lines, newOffset } = parseJsonlLines(content, 0);
    expect(lines).toHaveLength(1);
    expect(newOffset).toBe('{"a":1}\n'.length);
  });

  it('resumes from byte offset', () => {
    const content = '{"a":1}\n{"b":2}\n';
    const offset = '{"a":1}\n'.length;
    const { lines, newOffset } = parseJsonlLines(content, offset);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({ b: 2 });
    expect(newOffset).toBe(content.length);
  });

  it('returns empty when no new complete lines', () => {
    const { lines } = parseJsonlLines('{"a":1}', 0);
    expect(lines).toHaveLength(0);
  });

  it('silently skips malformed JSON lines', () => {
    const content = 'bad json\n{"a":1}\n';
    const { lines } = parseJsonlLines(content, 0);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toEqual({ a: 1 });
  });
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/daemon && npm test -- tests/fileWatcher.test.ts
```

Expected: FAIL — `parseJsonlLines` not found.

- [ ] **Step 3: Implement fileWatcher.ts**

Create `packages/daemon/src/fileWatcher.ts`:

```typescript
import fs from 'fs';
import path from 'path';
import chokidar from 'chokidar';
import { SessionStore } from './sessionStore.js';
import { config } from './config.js';

export interface ParseResult {
  lines: unknown[];
  newOffset: number;
}

/** Pure function: parses complete JSONL lines from a string starting at byteOffset */
export function parseJsonlLines(content: string, byteOffset: number): ParseResult {
  const slice = content.slice(byteOffset);
  const lastNewline = slice.lastIndexOf('\n');
  if (lastNewline === -1) return { lines: [], newOffset: byteOffset };

  const complete = slice.slice(0, lastNewline);
  const newOffset = byteOffset + lastNewline + 1;

  const lines: unknown[] = [];
  for (const line of complete.split('\n')) {
    if (!line.trim()) continue;
    try {
      lines.push(JSON.parse(line));
    } catch {
      // skip malformed lines
    }
  }
  return { lines, newOffset };
}

/** Reads a session's JSONL file from byte 0 and returns all parsed lines */
export function readFullJsonl(filePath: string): unknown[] {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return parseJsonlLines(content, 0).lines;
  } catch {
    return [];
  }
}

/** Starts chokidar watcher and feeds new JSONL lines into the store */
export function startFileWatcher(store: SessionStore): void {
  const offsets = new Map<string, number>();

  const handleFile = (filePath: string) => {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const offset = offsets.get(filePath) ?? 0;
      const { lines, newOffset } = parseJsonlLines(content, offset);
      offsets.set(filePath, newOffset);

      const sessionId = path.basename(filePath, '.jsonl');
      // track the full file path so the Audit HTTP endpoint can read it
      store.setFilePath(sessionId, filePath);

      for (const line of lines as Record<string, unknown>[]) {
        // Extract parent session id from first metadata line if present
        if (line.type === 'meta' && typeof line.parentSessionId === 'string') {
          store.setParent(sessionId, line.parentSessionId);
        }
        if (line.type === 'meta' && typeof line.cwd === 'string') {
          store.setWorkingDir(sessionId, line.cwd);
        }
        if (line.type === 'user' && typeof line.content === 'string') {
          store.addEvent(sessionId, {
            type: 'user_message',
            summary: line.content.slice(0, 120),
            fullContent: line.content as string,
            timestamp: typeof line.ts === 'number' ? line.ts : Date.now(),
          });
        }
        if (line.type === 'assistant' && typeof line.content === 'string') {
          store.addEvent(sessionId, {
            type: 'agent_message',
            summary: (line.content as string).split('\n')[0].slice(0, 120),
            fullContent: line.content as string,
            timestamp: typeof line.ts === 'number' ? line.ts : Date.now(),
          });
        }
      }
    } catch {
      // file read errors are transient; ignore
    }
  };

  chokidar
    .watch(`${config.claudeProjectsDir}/**/*.jsonl`, { ignoreInitial: false })
    .on('add', handleFile)
    .on('change', handleFile);
}
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/daemon && npm test -- tests/fileWatcher.test.ts
```

Expected: 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/daemon/src/fileWatcher.ts packages/daemon/tests/fileWatcher.test.ts
git commit -m "feat: fileWatcher JSONL line reader with byte offset tracking"
```

---

### Task 8: server.ts — Express + WebSocket hub

**Files:**
- Create: `packages/daemon/src/server.ts`

- [ ] **Step 1: Create packages/daemon/src/server.ts**

```typescript
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseHookPayload } from './hookHandler.js';
import { SessionStore } from './sessionStore.js';
import { AlertEngine } from './alertEngine.js';
import { readFullJsonl } from './fileWatcher.js';
import { config } from './config.js';
import notifier from 'node-notifier';
import type {
  HookPayload, LogEvent, WsMessage, WsConfigUpdateMessage, WsSyncMessage,
  AlertConfig,
} from '@claudemonitor/types';
import { DEFAULT_ALERT_CONFIG } from '@claudemonitor/types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(store: SessionStore) {
  const app = express();
  const httpServer = createServer(app);
  const wss = new WebSocketServer({ server: httpServer });

  let alertConfig: AlertConfig = DEFAULT_ALERT_CONFIG;

  // node-notifier fires on the daemon side; alertType is forwarded to browser
  const alertEngine = new AlertEngine((sessionId, message, alertType) => {
    notifier.notify({ title: 'claudeMonitor', message }); // config already checked by AlertEngine.fire()
    broadcast({ type: 'alert', sessionId, alertType, message });
  });

  function broadcast(msg: WsMessage) {
    const payload = JSON.stringify(msg);
    wss.clients.forEach(client => {
      if (client.readyState === WebSocket.OPEN) client.send(payload);
    });
  }

  // ── Hook ingestion ────────────────────────────────────────────────────────

  app.use(express.json({ limit: '1mb' }));

  app.post('/hook', (req, res) => {
    const payload = parseHookPayload(JSON.stringify(req.body));
    if (!payload) { res.sendStatus(400); return; }

    const event = hookPayloadToEvent(payload);
    if (event) {
      store.addEvent(payload.session_id, event);
      alertEngine.onEvent({ ...event, sessionId: payload.session_id, id: '' });
      broadcast({ type: 'event', event: store.getEvents(payload.session_id).at(-1)! });
      broadcast({ type: 'session_update', session: store.getSession(payload.session_id)! });
    }
    res.sendStatus(200);
  });

  // ── Audit-level full JSONL read ───────────────────────────────────────────

  app.get('/api/session/:sessionId/messages', (req, res) => {
    const { sessionId } = req.params;
    // filePath is tracked by fileWatcher when it discovers the session file
    const filePath = store.getFilePath(sessionId);
    if (!filePath) { res.json([]); return; }
    const lines = readFullJsonl(filePath);
    res.json(lines);
  });

  // ── WebSocket hub ─────────────────────────────────────────────────────────

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as WsMessage;

        if (msg.type === 'config:update') {
          alertConfig = (msg as WsConfigUpdateMessage).config;
          alertEngine.updateConfig(alertConfig);
        }

        if (msg.type === 'session:sync') {
          const syncMsg = msg as WsSyncMessage;
          const sessions = store.getAllSessions();
          const recentEvents: Record<string, LogEvent[]> = {};
          for (const s of sessions) {
            recentEvents[s.sessionId] = store.getEvents(s.sessionId)
              .slice(-config.syncReplayCount);
          }
          const reply: WsMessage = {
            type: 'session:sync:reply',
            sessions,
            recentEvents,
          };
          ws.send(JSON.stringify(reply));
        }
      } catch { /* ignore malformed WS messages */ }
    });
  });

  // ── Static UI serving (production) ───────────────────────────────────────

  const uiDist = path.resolve(__dirname, '../../ui/dist');
  app.use(express.static(uiDist));
  app.get('*', (_req, res) => res.sendFile(path.join(uiDist, 'index.html')));

  return httpServer;
}

function hookPayloadToEvent(payload: HookPayload): Omit<LogEvent, 'id' | 'sessionId'> | null {
  const ts = Date.now();
  switch (payload.hook_event_name) {
    case 'PreToolUse':
      return { type: 'tool_call', summary: `${payload.tool_name}: ${summarizeInput(payload.tool_input)}`, timestamp: ts, toolName: payload.tool_name };
    case 'PostToolUse':
      return { type: 'tool_result', summary: `${payload.tool_name} ✓`, timestamp: ts, toolName: payload.tool_name };
    case 'Stop':
      return { type: 'stop', summary: `Stopped: ${payload.stop_reason}`, timestamp: ts, stopReason: payload.stop_reason };
    case 'Notification':
      return { type: 'alert', summary: payload.message, timestamp: ts, alertType: payload.notification_type };
    default:
      return null;
  }
}

function summarizeInput(input: Record<string, unknown>): string {
  const val = input.command ?? input.path ?? input.file_path ?? Object.values(input)[0] ?? '';
  return String(val).slice(0, 80);
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/daemon/src/server.ts
git commit -m "feat: Express + WebSocket server with hook ingestion"
```

---

### Task 9: Daemon entry point

**Files:**
- Create: `packages/daemon/src/index.ts`

- [ ] **Step 1: Create packages/daemon/src/index.ts**

```typescript
import { SessionStore } from './sessionStore.js';
import { createApp } from './server.js';
import { startFileWatcher } from './fileWatcher.js';
import { config } from './config.js';

const store = new SessionStore(config.ringBufferSize);

startFileWatcher(store);

const server = createApp(store);
server.listen(config.port, () => {
  console.log(`claudeMonitor daemon running on http://localhost:${config.port}`);
});
```

- [ ] **Step 2: Verify daemon starts**

```bash
cd packages/daemon && npm run dev
```

Expected: `claudeMonitor daemon running on http://localhost:40000`

Kill with Ctrl+C.

- [ ] **Step 3: Commit**

```bash
git add packages/daemon/src/index.ts
git commit -m "feat: daemon entry point"
```

---

## Chunk 4: Hook Scripts + Install

### Task 10: Hook scripts

**Files:**
- Create: `scripts/claudemonitor-hook.sh`
- Create: `scripts/claudemonitor-hook.ps1`

- [ ] **Step 1: Create scripts/claudemonitor-hook.sh**

```sh
#!/bin/sh
# claudemonitor-hook — port is baked in at install time
curl -sf -X POST http://localhost:__PORT__/hook \
  -H "Content-Type: application/json" --data-binary @- || true
```

- [ ] **Step 2: Create scripts/claudemonitor-hook.ps1**

```powershell
# claudemonitor-hook — port is baked in at install time
$body = $input | Out-String
try {
  Invoke-RestMethod -Uri "http://localhost:__PORT__/hook" `
    -Method POST -Body $body -ContentType "application/json"
} catch {}
```

- [ ] **Step 3: Commit**

```bash
git add scripts/claudemonitor-hook.sh scripts/claudemonitor-hook.ps1
git commit -m "feat: hook script templates (port injected at install)"
```

---

### Task 11: install-hooks.ts

**Files:**
- Create: `scripts/install-hooks.ts`

- [ ] **Step 1: Create scripts/install-hooks.ts**

```typescript
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync } from 'child_process';

const PORT = process.env.CLAUDE_MONITOR_PORT ?? '40000';
const SETTINGS_PATH = path.join(os.homedir(), '.claude', 'settings.json');
const HOOK_COMMAND = 'claudemonitor-hook';
const IS_WINDOWS = process.platform === 'win32';

// ── 1. Patch ~/.claude/settings.json ─────────────────────────────────────

let settings: Record<string, unknown> = {};
if (fs.existsSync(SETTINGS_PATH)) {
  settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
}

const hooks = (settings.hooks ?? {}) as Record<string, unknown[]>;
const HOOK_EVENTS = ['PreToolUse', 'PostToolUse', 'Stop', 'Notification'];
const HOOK_ENTRY = { type: 'command', command: HOOK_COMMAND };

for (const event of HOOK_EVENTS) {
  if (!hooks[event]) hooks[event] = [];
  const existing = hooks[event] as Array<Record<string, unknown>>;
  // idempotent: skip if already present
  const alreadyPresent = existing.some(e =>
    Array.isArray(e.hooks) &&
    (e.hooks as Array<Record<string, unknown>>).some(h => h.command === HOOK_COMMAND)
  );
  if (!alreadyPresent) {
    const matcher = event === 'PreToolUse' || event === 'PostToolUse'
      ? { matcher: '*', hooks: [HOOK_ENTRY] }
      : { hooks: [HOOK_ENTRY] };
    existing.push(matcher);
  }
}

settings.hooks = hooks;
fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2));
console.log(`✓ Patched ${SETTINGS_PATH}`);

// ── 2. Install hook script to PATH ───────────────────────────────────────

const scriptDir = path.join(os.homedir(), '.local', 'bin');
fs.mkdirSync(scriptDir, { recursive: true });

if (IS_WINDOWS) {
  const src = path.resolve('scripts/claudemonitor-hook.ps1');
  const dest = path.join(scriptDir, 'claudemonitor-hook.ps1');
  const content = fs.readFileSync(src, 'utf8').replace('__PORT__', PORT);
  fs.writeFileSync(dest, content);
  console.log(`✓ Installed ${dest}`);
} else {
  const src = path.resolve('scripts/claudemonitor-hook.sh');
  const dest = path.join(scriptDir, HOOK_COMMAND);
  const content = fs.readFileSync(src, 'utf8').replace('__PORT__', PORT);
  fs.writeFileSync(dest, content, { mode: 0o755 });
  console.log(`✓ Installed ${dest}`);
}

console.log(`\nclaudeMonitor hooks installed. Start the daemon with: npm start`);
```

- [ ] **Step 2: Test install-hooks manually**

```bash
npm run install-hooks
```

Expected output:
```
✓ Patched /home/<user>/.claude/settings.json
✓ Installed /home/<user>/.local/bin/claudemonitor-hook
claudeMonitor hooks installed. Start the daemon with: npm start
```

Verify `~/.claude/settings.json` contains the new hook entries and existing entries are preserved.

- [ ] **Step 3: Run install-hooks a second time — verify idempotence**

```bash
npm run install-hooks
```

Expected: same output, no duplicate entries in `settings.json`.

- [ ] **Step 4: Commit**

```bash
git add scripts/install-hooks.ts
git commit -m "feat: install-hooks patches ~/.claude/settings.json idempotently"
```

---

## Chunk 5: UI Foundation

### Task 12: UI package scaffold + Vite config

**Files:**
- Create: `packages/ui/package.json`
- Create: `packages/ui/tsconfig.json`
- Create: `packages/ui/vite.config.ts`
- Create: `packages/ui/index.html`
- Create: `packages/ui/src/main.tsx`

- [ ] **Step 1: Create packages/ui/package.json**

```json
{
  "name": "@claudemonitor/ui",
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "test": "vitest run"
  },
  "dependencies": {
    "@claudemonitor/types": "*",
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "zustand": "^4.5.0",
    "@dnd-kit/core": "^6.1.0",
    "@dnd-kit/sortable": "^8.0.0"
  },
  "devDependencies": {
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@vitejs/plugin-react": "^4.2.0",
    "typescript": "^5.4.0",
    "vite": "^5.2.0",
    "vitest": "^1.4.0",
    "@testing-library/react": "^15.0.0",
    "@testing-library/jest-dom": "^6.4.0",
    "jsdom": "^24.0.0"
  }
}
```

- [ ] **Step 2: Create packages/ui/tsconfig.json**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "outDir": "./dist",
    "noEmit": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3: Create packages/ui/vite.config.ts**

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/tests/setup.ts'],
  },
  server: {
    proxy: {
      '/api': 'http://localhost:40000',
      '/ws': { target: 'ws://localhost:40000', ws: true },
    },
  },
});
```

- [ ] **Step 4: Create packages/ui/index.html**

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>claudeMonitor</title>
  </head>
  <body style="margin:0;background:#0d0d0d;color:#e6edf3;font-family:monospace">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 5: Create packages/ui/src/main.tsx**

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.js';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```

- [ ] **Step 6: Create packages/ui/src/tests/setup.ts**

```typescript
import '@testing-library/jest-dom';
```

- [ ] **Step 7: Install UI dependencies**

```bash
cd packages/ui && npm install
```

- [ ] **Step 8: Commit**

```bash
git add packages/ui/
git commit -m "chore: UI package scaffold with Vite and React"
```

---

### Task 13: Zustand store

**Files:**
- Create: `packages/ui/src/store/sessions.ts`
- Create: `packages/ui/src/tests/sessions.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/ui/src/tests/sessions.test.ts`:

```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { useSessionStore } from '../store/sessions.js';

describe('useSessionStore', () => {
  beforeEach(() => useSessionStore.getState().reset());

  it('adds a session on session_update', () => {
    useSessionStore.getState().handleWsMessage({
      type: 'session_update',
      session: { sessionId: 's1', parentSessionId: null, workingDir: '~/proj', status: 'working', lastEventSummary: 'x', updatedAt: 1 },
    });
    expect(useSessionStore.getState().sessions['s1']).toBeDefined();
  });

  it('appends an event on event message', () => {
    useSessionStore.getState().handleWsMessage({
      type: 'event',
      event: { id: 'e1', sessionId: 's1', type: 'tool_call', summary: 'Bash: ls', timestamp: 1 },
    });
    expect(useSessionStore.getState().events['s1']).toHaveLength(1);
  });

  it('sets pendingAlert on alert message', () => {
    useSessionStore.getState().handleWsMessage({
      type: 'alert', sessionId: 's1', alertType: 'permission_prompt', message: 'Approve?',
    });
    expect(useSessionStore.getState().pendingAlert).not.toBeNull();
  });

  it('dismisses alert', () => {
    useSessionStore.getState().handleWsMessage({
      type: 'alert', sessionId: 's1', alertType: 'permission_prompt', message: 'Approve?',
    });
    useSessionStore.getState().dismissAlert();
    expect(useSessionStore.getState().pendingAlert).toBeNull();
  });

  it('updates alertConfig', () => {
    useSessionStore.getState().setAlertConfig({ osNotification: false, sound: false, dialog: false });
    expect(useSessionStore.getState().alertConfig.osNotification).toBe(false);
  });

  it('populates sessions on session:sync:reply', () => {
    useSessionStore.getState().handleWsMessage({
      type: 'session:sync:reply',
      sessions: [{ sessionId: 's1', parentSessionId: null, workingDir: '~', status: 'idle', lastEventSummary: '', updatedAt: 1 }],
      recentEvents: { s1: [{ id: 'e1', sessionId: 's1', type: 'tool_call', summary: 'x', timestamp: 1 }] },
    });
    expect(useSessionStore.getState().sessions['s1']).toBeDefined();
    expect(useSessionStore.getState().events['s1']).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/ui && npm test -- src/tests/sessions.test.ts
```

Expected: FAIL — `useSessionStore` not found.

- [ ] **Step 3: Implement store/sessions.ts**

Create `packages/ui/src/store/sessions.ts`:

```typescript
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  SessionSummary, LogEvent, AlertConfig, PanelConfig, WsMessage,
} from '@claudemonitor/types';
import { DEFAULT_ALERT_CONFIG } from '@claudemonitor/types';

interface PendingAlert {
  sessionId: string;
  message: string;
}

interface SessionState {
  sessions: Record<string, SessionSummary>;
  events: Record<string, LogEvent[]>;
  pendingAlert: PendingAlert | null;
  alertConfig: AlertConfig;
  stackPanels: PanelConfig[];
  connected: boolean;

  handleWsMessage: (msg: WsMessage) => void;
  dismissAlert: () => void;
  setAlertConfig: (config: AlertConfig) => void;
  setStackPanels: (panels: PanelConfig[]) => void;
  setConnected: (v: boolean) => void;
  reset: () => void;
}

const INITIAL: Pick<SessionState, 'sessions' | 'events' | 'pendingAlert' | 'connected'> = {
  sessions: {},
  events: {},
  pendingAlert: null,
  connected: false,
};

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      ...INITIAL,
      alertConfig: DEFAULT_ALERT_CONFIG,
      stackPanels: [],

      handleWsMessage: (msg) => set((state) => {
        switch (msg.type) {
          case 'session_update':
            return { sessions: { ...state.sessions, [msg.session.sessionId]: msg.session } };
          case 'event': {
            const existing = state.events[msg.event.sessionId] ?? [];
            return { events: { ...state.events, [msg.event.sessionId]: [...existing, msg.event] } };
          }
          case 'alert':
            return { pendingAlert: { sessionId: msg.sessionId, message: msg.message } };
          case 'session:sync:reply': {
            const sessions = { ...state.sessions };
            const events = { ...state.events };
            for (const s of msg.sessions) sessions[s.sessionId] = s;
            for (const [id, evts] of Object.entries(msg.recentEvents)) events[id] = evts;
            return { sessions, events };
          }
          default:
            return {};
        }
      }),

      dismissAlert: () => set({ pendingAlert: null }),
      setAlertConfig: (alertConfig) => set({ alertConfig }),
      setStackPanels: (stackPanels) => set({ stackPanels }),
      setConnected: (connected) => set({ connected }),
      reset: () => set({ ...INITIAL, alertConfig: DEFAULT_ALERT_CONFIG, stackPanels: [] }),
    }),
    {
      // Use a custom storage implementation so alertConfig and stackPanels
      // are stored under their spec-defined localStorage keys separately
      name: 'claudemonitor:_unused', // required by persist but not used
      storage: {
        getItem: () => {
          const alertConfig = localStorage.getItem('claudemonitor:alertConfig');
          const stackPanels = localStorage.getItem('claudemonitor:stackPanels');
          return {
            state: {
              alertConfig: alertConfig ? JSON.parse(alertConfig) : DEFAULT_ALERT_CONFIG,
              stackPanels: stackPanels ? JSON.parse(stackPanels) : [],
            },
          };
        },
        setItem: (_: string, value: { state: { alertConfig: AlertConfig; stackPanels: PanelConfig[] } }) => {
          localStorage.setItem('claudemonitor:alertConfig', JSON.stringify(value.state.alertConfig));
          localStorage.setItem('claudemonitor:stackPanels', JSON.stringify(value.state.stackPanels));
        },
        removeItem: () => {
          localStorage.removeItem('claudemonitor:alertConfig');
          localStorage.removeItem('claudemonitor:stackPanels');
        },
      },
      partialize: (s) => ({
        alertConfig: s.alertConfig,
        stackPanels: s.stackPanels,
      }),
    }
  )
);
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/ui && npm test -- src/tests/sessions.test.ts
```

Expected: 6 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/ui/src/store/sessions.ts packages/ui/src/tests/sessions.test.ts
git commit -m "feat: Zustand session store with WS message handler"
```

---

### Task 14: useWebSocket hook

**Files:**
- Create: `packages/ui/src/hooks/useWebSocket.ts`
- Create: `packages/ui/src/tests/useWebSocket.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/ui/src/tests/useWebSocket.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { computeBackoff } from '../hooks/useWebSocket.js';

describe('computeBackoff', () => {
  it('starts at 1000ms', () => expect(computeBackoff(0)).toBe(1000));
  it('doubles each attempt', () => expect(computeBackoff(1)).toBe(2000));
  it('caps at 30000ms', () => expect(computeBackoff(10)).toBe(30000));
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/ui && npm test -- src/tests/useWebSocket.test.ts
```

- [ ] **Step 3: Implement useWebSocket.ts**

Create `packages/ui/src/hooks/useWebSocket.ts`:

```typescript
import { useEffect, useRef } from 'react';
import { useSessionStore } from '../store/sessions.js';
import type { WsSyncMessage } from '@claudemonitor/types';

export function computeBackoff(attempt: number): number {
  return Math.min(1000 * Math.pow(2, attempt), 30000);
}

export function useWebSocket() {
  const handleWsMessage = useSessionStore(s => s.handleWsMessage);
  const alertConfig = useSessionStore(s => s.alertConfig);
  const setConnected = useSessionStore(s => s.setConnected);
  const attemptRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Use a ref for sessions so onopen always reads the current value, not the stale closure
  const sessionsRef = useRef(useSessionStore.getState().sessions);
  useEffect(() => {
    return useSessionStore.subscribe(s => { sessionsRef.current = s.sessions; });
  }, []);

  useEffect(() => {
    function connect() {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
        setConnected(true);
        // send session:sync with current known session IDs (via ref, not stale closure)
        const syncMsg: WsSyncMessage = {
          type: 'session:sync',
          knownSessionIds: Object.keys(sessionsRef.current),
        };
        ws.send(JSON.stringify(syncMsg));
        // send current alert config to daemon
        ws.send(JSON.stringify({ type: 'config:update', config: alertConfig }));
      };

      ws.onmessage = (e) => {
        try {
          handleWsMessage(JSON.parse(e.data));
        } catch { /* ignore */ }
      };

      ws.onclose = () => {
        setConnected(false);
        const delay = computeBackoff(attemptRef.current++);
        timerRef.current = setTimeout(connect, delay);
      };
    }

    connect();
    return () => {
      wsRef.current?.close();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // re-send config to daemon whenever alertConfig changes
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'config:update', config: alertConfig }));
    }
  }, [alertConfig]);
}
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/ui && npm test -- src/tests/useWebSocket.test.ts
```

Expected: 3 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/ui/src/hooks/useWebSocket.ts packages/ui/src/tests/useWebSocket.test.ts
git commit -m "feat: useWebSocket hook with exponential backoff reconnect"
```

---

## Chunk 6: UI Components

### Task 15: alertSound utility

**Files:**
- Create: `packages/ui/src/audio/alertSound.ts`

- [ ] **Step 1: Create packages/ui/src/audio/alertSound.ts**

```typescript
let ctx: AudioContext | null = null;

export function playAlertSound(): void {
  try {
    ctx ??= new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    gain.gain.setValueAtTime(0.3, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.4);
  } catch { /* AudioContext may not be available in all environments */ }
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/ui/src/audio/alertSound.ts
git commit -m "feat: Web Audio API alert sound"
```

---

### Task 16: EventLog component

**Files:**
- Create: `packages/ui/src/components/EventLog.tsx`
- Create: `packages/ui/src/tests/EventLog.test.tsx`

- [ ] **Step 1: Write failing tests**

Create `packages/ui/src/tests/EventLog.test.tsx`:

```typescript
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { EventLog } from '../components/EventLog.js';
import type { LogEvent } from '@claudemonitor/types';

const events: LogEvent[] = [
  { id: '1', sessionId: 's1', type: 'tool_call', summary: 'Bash: ls', timestamp: 1 },
  { id: '2', sessionId: 's1', type: 'agent_message', summary: 'I will now...', timestamp: 2 },
  { id: '3', sessionId: 's1', type: 'alert', summary: 'Approval needed', timestamp: 3, alertType: 'permission_prompt' },
];

describe('EventLog', () => {
  it('shows all events at "all" level', () => {
    render(<EventLog events={events} logLevel="all" />);
    expect(screen.getByText('Bash: ls')).toBeInTheDocument();
    expect(screen.getByText('I will now...')).toBeInTheDocument();
    expect(screen.getByText('Approval needed')).toBeInTheDocument();
  });

  it('hides agent_message at "tools" level', () => {
    render(<EventLog events={events} logLevel="tools" />);
    expect(screen.queryByText('I will now...')).not.toBeInTheDocument();
    expect(screen.getByText('Bash: ls')).toBeInTheDocument();
  });

  it('shows only agent_message and alert at "context" level', () => {
    render(<EventLog events={events} logLevel="context" />);
    expect(screen.queryByText('Bash: ls')).not.toBeInTheDocument();
    expect(screen.getByText('I will now...')).toBeInTheDocument();
  });

  it('shows only alert at "alerts" level', () => {
    render(<EventLog events={events} logLevel="alerts" />);
    expect(screen.queryByText('Bash: ls')).not.toBeInTheDocument();
    expect(screen.queryByText('I will now...')).not.toBeInTheDocument();
    expect(screen.getByText('Approval needed')).toBeInTheDocument();
  });

  it('shows empty state message when no events match', () => {
    render(<EventLog events={[]} logLevel="all" />);
    expect(screen.getByText(/no events/i)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/ui && npm test -- src/tests/EventLog.test.tsx
```

- [ ] **Step 3: Implement EventLog.tsx**

Create `packages/ui/src/components/EventLog.tsx`:

```tsx
import React from 'react';
import type { LogEvent, LogLevel } from '@claudemonitor/types';
import { LOG_LEVEL_FILTER } from '@claudemonitor/types';

const TYPE_ICON: Record<string, string> = {
  tool_call: '🔧', tool_result: '✅', alert: '⏳',
  stop: '🏁', agent_message: '🤖', user_message: '👤',
};

const TYPE_COLOR: Record<string, string> = {
  alert: '#f4a261', stop: '#90ee90', tool_call: '#7ec8e3',
  tool_result: '#aaa', agent_message: '#ccc', user_message: '#888',
};

interface Props {
  events: LogEvent[];
  logLevel: LogLevel;
}

export function EventLog({ events, logLevel }: Props) {
  const allowed = new Set(LOG_LEVEL_FILTER[logLevel]);
  const filtered = events.filter(e => allowed.has(e.type));

  if (!filtered.length) {
    return (
      <div style={{ padding: '12px', color: '#555', fontSize: '11px' }}>
        No events to display
      </div>
    );
  }

  return (
    <div style={{ overflowY: 'auto', flex: 1, padding: '6px 10px', fontSize: '11px', fontFamily: 'monospace' }}>
      {filtered.map(event => (
        <div key={event.id} style={{ marginBottom: '3px', color: TYPE_COLOR[event.type] ?? '#aaa' }}>
          <span style={{ color: '#555', marginRight: '6px' }}>
            {new Date(event.timestamp).toLocaleTimeString()}
          </span>
          <span style={{ marginRight: '4px' }}>{TYPE_ICON[event.type] ?? '•'}</span>
          <span>{event.summary}</span>
        </div>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/ui && npm test -- src/tests/EventLog.test.tsx
```

Expected: 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/ui/src/components/EventLog.tsx packages/ui/src/tests/EventLog.test.tsx
git commit -m "feat: EventLog component with log level filtering"
```

---

### Task 17: Sidebar component

**Files:**
- Create: `packages/ui/src/components/Sidebar.tsx`
- Create: `packages/ui/src/tests/Sidebar.test.tsx`

- [ ] **Step 1: Write failing tests**

Create `packages/ui/src/tests/Sidebar.test.tsx`:

```typescript
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Sidebar } from '../components/Sidebar.js';
import type { SessionSummary, AlertConfig } from '@claudemonitor/types';
import { DEFAULT_ALERT_CONFIG } from '@claudemonitor/types';

const sessions: SessionSummary[] = [
  { sessionId: 's1', parentSessionId: null, workingDir: '~/projects/api', status: 'waiting', lastEventSummary: 'Approve?', updatedAt: 1 },
  { sessionId: 's2', parentSessionId: 's1', workingDir: '~/projects/ui', status: 'working', lastEventSummary: 'Bash: ls', updatedAt: 2 },
];

describe('Sidebar', () => {
  it('renders session working directories', () => {
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={vi.fn()} />);
    expect(screen.getByText('api')).toBeInTheDocument();
  });

  it('shows WAITING status for waiting session', () => {
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={vi.fn()} />);
    expect(screen.getByText(/waiting/i)).toBeInTheDocument();
  });

  it('indents sub-agents under parent', () => {
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={vi.fn()} />);
    expect(screen.getByText(/sub of/i)).toBeInTheDocument();
  });

  it('calls onSessionClick when session is clicked', () => {
    const onSessionClick = vi.fn();
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={onSessionClick} />);
    fireEvent.click(screen.getByText('api'));
    expect(onSessionClick).toHaveBeenCalledWith('s1');
  });

  it('calls onAlertConfigChange when toggle clicked', () => {
    const onAlertConfigChange = vi.fn();
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={onAlertConfigChange} onSessionClick={vi.fn()} />);
    fireEvent.click(screen.getByLabelText(/os notification/i));
    expect(onAlertConfigChange).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests — verify they fail**

```bash
cd packages/ui && npm test -- src/tests/Sidebar.test.tsx
```

- [ ] **Step 3: Implement Sidebar.tsx**

Create `packages/ui/src/components/Sidebar.tsx`:

```tsx
import React from 'react';
import type { SessionSummary, AlertConfig } from '@claudemonitor/types';

const STATUS_COLOR = { waiting: '#f4a261', working: '#90ee90', idle: '#666' };
const STATUS_LABEL = { waiting: '⏳ WAITING', working: '⚡ WORKING', idle: '💤 IDLE' };

interface Props {
  sessions: SessionSummary[];
  alertConfig: AlertConfig;
  onAlertConfigChange: (config: AlertConfig) => void;
  onSessionClick: (sessionId: string) => void;
}

export function Sidebar({ sessions, alertConfig, onAlertConfigChange, onSessionClick }: Props) {
  const roots = sessions.filter(s => !s.parentSessionId);
  const children = (parentId: string) => sessions.filter(s => s.parentSessionId === parentId);
  const baseName = (dir: string) => dir.split('/').pop() ?? dir;
  const parentName = (parentId: string) => baseName(sessions.find(s => s.sessionId === parentId)?.workingDir ?? parentId.slice(0, 8));

  const renderSession = (s: SessionSummary, indent = 0) => (
    <div key={s.sessionId}>
      <div
        onClick={() => onSessionClick(s.sessionId)}
        style={{
          padding: `6px ${8 + indent * 12}px`,
          cursor: 'pointer',
          borderLeft: `2px solid ${STATUS_COLOR[s.status]}`,
          background: '#111',
        }}
      >
        <div style={{ color: STATUS_COLOR[s.status], fontSize: '11px' }}>
          {indent > 0 && <span style={{ color: '#555', marginRight: 4 }}>↳ sub of {parentName(s.parentSessionId!)}</span>}
          {baseName(s.workingDir)}
        </div>
        <div style={{ color: STATUS_COLOR[s.status], fontSize: '10px' }}>{STATUS_LABEL[s.status]}</div>
        <div style={{ color: '#555', fontSize: '10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {s.lastEventSummary}
        </div>
      </div>
      {children(s.sessionId).map(c => renderSession(c, indent + 1))}
    </div>
  );

  const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) => (
    <label aria-label={label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#888', marginBottom: 3, cursor: 'pointer' }}>
      {label}
      <input type="checkbox" checked={checked} onChange={onChange} style={{ marginLeft: 8 }} />
    </label>
  );

  return (
    <div style={{ width: 180, borderRight: '1px solid #222', display: 'flex', flexDirection: 'column', background: '#0d0d0d', flexShrink: 0 }}>
      <div style={{ padding: '8px', borderBottom: '1px solid #222', color: '#7ec8e3', fontSize: '12px', fontWeight: 'bold' }}>Sessions</div>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {roots.length === 0 && <div style={{ padding: '12px', color: '#555', fontSize: '11px' }}>No active sessions</div>}
        {roots.map(s => renderSession(s))}
      </div>
      <div style={{ borderTop: '1px solid #222', padding: '8px' }}>
        <div style={{ color: '#aaa', fontSize: '10px', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>Alerts</div>
        <Toggle label="OS notification" checked={alertConfig.osNotification} onChange={() => onAlertConfigChange({ ...alertConfig, osNotification: !alertConfig.osNotification })} />
        <Toggle label="Sound" checked={alertConfig.sound} onChange={() => onAlertConfigChange({ ...alertConfig, sound: !alertConfig.sound })} />
        <Toggle label="Dialog (browser-only)" checked={alertConfig.dialog} onChange={() => onAlertConfigChange({ ...alertConfig, dialog: !alertConfig.dialog })} />
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run tests — verify they pass**

```bash
cd packages/ui && npm test -- src/tests/Sidebar.test.tsx
```

Expected: 5 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/ui/src/components/Sidebar.tsx packages/ui/src/tests/Sidebar.test.tsx
git commit -m "feat: Sidebar with session summaries and alert config toggles"
```

---

### Task 18: StackPanel and PanelGrid components

**Files:**
- Create: `packages/ui/src/components/StackPanel.tsx`
- Create: `packages/ui/src/components/PanelGrid.tsx`

- [ ] **Step 1: Create StackPanel.tsx**

```tsx
import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { LogEvent, LogLevel, SessionSummary, PanelConfig } from '@claudemonitor/types';
import { EventLog } from './EventLog.js';

const LEVELS: LogLevel[] = ['audit', 'all', 'tools', 'context', 'alerts'];

interface Props {
  panel: PanelConfig;
  sessions: SessionSummary[];
  events: LogEvent[];
  onLogLevelChange: (panelId: string, level: LogLevel) => void;
  onSessionChange: (panelId: string, sessionId: string | null) => void;
  onRemove: (panelId: string) => void;
}

export function StackPanel({ panel, sessions, events, onLogLevelChange, onSessionChange, onRemove }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: panel.id });
  const style = { transform: CSS.Transform.toString(transform), transition, flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column' as const, borderRight: '1px solid #222' };
  const session = sessions.find(s => s.sessionId === panel.sessionId);

  return (
    <div ref={setNodeRef} style={style} {...attributes}>
      <div style={{ padding: '3px 8px', background: '#161616', borderBottom: '1px solid #222', display: 'flex', alignItems: 'center', gap: 6, fontSize: '11px', cursor: 'grab' }} {...listeners}>
        <span style={{ flex: 1, color: session ? '#90ee90' : '#555', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {session ? session.workingDir.split('/').pop() : 'No session'}
        </span>
        <select
          value={panel.sessionId ?? ''}
          onChange={e => onSessionChange(panel.id, e.target.value || null)}
          onClick={e => e.stopPropagation()}
          style={{ background: '#111', color: '#aaa', border: '1px solid #333', fontSize: '10px', padding: '1px 4px' }}
        >
          <option value="">— select —</option>
          {sessions.map(s => <option key={s.sessionId} value={s.sessionId}>{s.workingDir.split('/').pop()}</option>)}
        </select>
        <select
          value={panel.logLevel}
          onChange={e => onLogLevelChange(panel.id, e.target.value as LogLevel)}
          onClick={e => e.stopPropagation()}
          style={{ background: '#111', color: '#7ec8e3', border: '1px solid #333', fontSize: '10px', padding: '1px 4px' }}
        >
          {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
        </select>
        <button onClick={() => onRemove(panel.id)} style={{ background: 'none', border: 'none', color: '#555', cursor: 'pointer', fontSize: '12px' }}>✕</button>
      </div>
      <EventLog events={events} logLevel={panel.logLevel} />
    </div>
  );
}
```

- [ ] **Step 2: Create PanelGrid.tsx**

```tsx
import React from 'react';
import { DndContext, closestCenter, DragEndEvent } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import type { PanelConfig, LogEvent, SessionSummary } from '@claudemonitor/types';
import { StackPanel } from './StackPanel.js';

interface Props {
  panels: PanelConfig[];
  sessions: SessionSummary[];
  events: Record<string, LogEvent[]>;
  onPanelsChange: (panels: PanelConfig[]) => void;
}

export function PanelGrid({ panels, sessions, events, onPanelsChange }: Props) {
  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = panels.findIndex(p => p.id === active.id);
    const newIndex = panels.findIndex(p => p.id === over.id);
    onPanelsChange(arrayMove(panels, oldIndex, newIndex));
  };

  const updatePanel = (id: string, update: Partial<PanelConfig>) =>
    onPanelsChange(panels.map(p => p.id === id ? { ...p, ...update } : p));

  const removePanel = (id: string) =>
    onPanelsChange(panels.filter(p => p.id !== id));

  const addPanel = () =>
    onPanelsChange([...panels, { id: crypto.randomUUID(), sessionId: null, logLevel: 'all' }]);

  if (panels.length === 0) {
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#555', fontSize: '12px', gap: 12 }}>
        <span>No panels open. Click a session in the sidebar to add one.</span>
        <button onClick={addPanel} style={{ background: '#1a1a2e', border: '1px solid #333', color: '#7ec8e3', padding: '6px 16px', cursor: 'pointer', borderRadius: 4 }}>+ Add panel</button>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div style={{ padding: '4px 10px', background: '#141414', borderBottom: '1px solid #222', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', color: '#555' }}>
        <span>Multi-session view <span style={{ color: '#333' }}>(drag to reorder)</span></span>
        <button onClick={addPanel} style={{ background: 'none', border: 'none', color: '#7ec8e3', cursor: 'pointer', fontSize: '11px' }}>+ Add panel</button>
      </div>
      <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={panels.map(p => p.id)} strategy={horizontalListSortingStrategy}>
          <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
            {panels.map(panel => (
              <StackPanel
                key={panel.id}
                panel={panel}
                sessions={sessions}
                events={events[panel.sessionId ?? ''] ?? []}
                onLogLevelChange={(id, level) => updatePanel(id, { logLevel: level })}
                onSessionChange={(id, sessionId) => updatePanel(id, { sessionId })}
                onRemove={removePanel}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add packages/ui/src/components/StackPanel.tsx packages/ui/src/components/PanelGrid.tsx
git commit -m "feat: StackPanel and PanelGrid with drag-and-drop"
```

---

## Chunk 7: Alerts + App Shell + Integration

### Task 19: AlertOverlay and ReconnectBanner

**Files:**
- Create: `packages/ui/src/components/AlertOverlay.tsx`
- Create: `packages/ui/src/components/ReconnectBanner.tsx`

- [ ] **Step 1: Create AlertOverlay.tsx**

```tsx
import React, { useEffect } from 'react';
import { playAlertSound } from '../audio/alertSound.js';

interface Props {
  sessionId: string;
  message: string;
  soundEnabled: boolean;
  onDismiss: () => void;
  onFocus: (sessionId: string) => void;
}

export function AlertOverlay({ sessionId, message, soundEnabled, onDismiss, onFocus }: Props) {
  // Play sound once on mount only
  useEffect(() => {
    if (soundEnabled) playAlertSound();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#1a1a2e', border: '1px solid #f4a261', borderRadius: 8, padding: '24px 32px', maxWidth: 400, textAlign: 'center', fontFamily: 'monospace' }}>
        <div style={{ fontSize: '24px', marginBottom: 12 }}>⏳</div>
        <div style={{ color: '#f4a261', fontWeight: 'bold', marginBottom: 8 }}>Attention needed</div>
        <div style={{ color: '#aaa', fontSize: '13px', marginBottom: 20 }}>{message}</div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button
            onClick={() => { onFocus(sessionId); onDismiss(); }}
            style={{ background: '#f4a261', color: '#000', border: 'none', padding: '8px 20px', cursor: 'pointer', borderRadius: 4, fontWeight: 'bold' }}
          >
            Go to session
          </button>
          <button
            onClick={onDismiss}
            style={{ background: '#333', color: '#aaa', border: 'none', padding: '8px 20px', cursor: 'pointer', borderRadius: 4 }}
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create ReconnectBanner.tsx**

```tsx
import React from 'react';

export function ReconnectBanner() {
  return (
    <div style={{ background: '#2a1500', borderBottom: '1px solid #f4a261', padding: '6px 16px', fontSize: '11px', color: '#f4a261', fontFamily: 'monospace', textAlign: 'center' }}>
      ⚠ Reconnecting to daemon...
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add packages/ui/src/components/AlertOverlay.tsx packages/ui/src/components/ReconnectBanner.tsx
git commit -m "feat: AlertOverlay modal and ReconnectBanner"
```

---

### Task 20: App.tsx — root layout wiring

**Files:**
- Create: `packages/ui/src/App.tsx`

- [ ] **Step 1: Create packages/ui/src/App.tsx**

```tsx
import React, { useCallback } from 'react';
import { Sidebar } from './components/Sidebar.js';
import { PanelGrid } from './components/PanelGrid.js';
import { AlertOverlay } from './components/AlertOverlay.js';
import { ReconnectBanner } from './components/ReconnectBanner.js';
import { useWebSocket } from './hooks/useWebSocket.js';
import { useSessionStore } from './store/sessions.js';

export default function App() {
  useWebSocket();

  const sessions = useSessionStore(s => Object.values(s.sessions));
  const events = useSessionStore(s => s.events);
  const alertConfig = useSessionStore(s => s.alertConfig);
  const stackPanels = useSessionStore(s => s.stackPanels);
  const pendingAlert = useSessionStore(s => s.pendingAlert);
  const connected = useSessionStore(s => s.connected);
  const setAlertConfig = useSessionStore(s => s.setAlertConfig);
  const setStackPanels = useSessionStore(s => s.setStackPanels);
  const dismissAlert = useSessionStore(s => s.dismissAlert);

  const handleSessionClick = useCallback((sessionId: string) => {
    // Add a panel for this session if not already open
    setStackPanels([
      ...stackPanels,
      { id: crypto.randomUUID(), sessionId, logLevel: 'all' },
    ]);
  }, [stackPanels, setStackPanels]);

  const handleFocusSession = useCallback((sessionId: string) => {
    const existing = stackPanels.find(p => p.sessionId === sessionId);
    if (!existing) {
      handleSessionClick(sessionId);
    }
  }, [stackPanels, handleSessionClick]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      {!connected && <ReconnectBanner />}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <Sidebar
          sessions={sessions}
          alertConfig={alertConfig}
          onAlertConfigChange={setAlertConfig}
          onSessionClick={handleSessionClick}
        />
        <PanelGrid
          panels={stackPanels}
          sessions={sessions}
          events={events}
          onPanelsChange={setStackPanels}
        />
      </div>
      {pendingAlert && alertConfig.dialog && (
        <AlertOverlay
          sessionId={pendingAlert.sessionId}
          message={pendingAlert.message}
          soundEnabled={alertConfig.sound}
          onDismiss={dismissAlert}
          onFocus={handleFocusSession}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 2: Build UI and verify no TypeScript errors**

```bash
cd packages/ui && npm run build
```

Expected: build completes with no errors. `dist/` created.

- [ ] **Step 3: Commit**

```bash
git add packages/ui/src/App.tsx
git commit -m "feat: App root layout wiring all components together"
```

---

### Task 21: Run all tests

- [ ] **Step 1: Run all tests from root**

```bash
npm test
```

Expected: all tests in `packages/daemon` and `packages/ui` pass.

- [ ] **Step 2: Fix any failing tests before proceeding**

---

### Task 22: End-to-end smoke test

- [ ] **Step 1: Start the daemon**

```bash
npm run dev
```

Wait for `claudeMonitor daemon running on http://localhost:40000`.

- [ ] **Step 2: Open the UI**

Open `http://localhost:40000` (or the Vite dev server URL printed in terminal) in your browser.

Expected: claudeMonitor UI loads, "No active sessions" shown in sidebar, "No panels open" shown in stack area.

- [ ] **Step 3: Send a test hook event**

```bash
echo '{"hook_event_name":"PreToolUse","session_id":"test-session","tool_name":"Bash","tool_input":{"command":"ls"}}' \
  | curl -s -X POST http://localhost:40000/hook \
    -H "Content-Type: application/json" --data-binary @-
```

Expected: `test-session` appears in the sidebar as `⚡ WORKING`.

- [ ] **Step 4: Send a Stop event and verify alert**

```bash
echo '{"hook_event_name":"Stop","session_id":"test-session","stop_reason":"end_turn"}' \
  | curl -s -X POST http://localhost:40000/hook \
    -H "Content-Type: application/json" --data-binary @-
```

Expected: OS desktop notification fires, alert dialog appears in browser, session status changes to `💤 IDLE`.

- [ ] **Step 5: Commit**

```bash
git add packages/ scripts/ package.json tsconfig.base.json .gitignore
git commit -m "feat: claudeMonitor MVP complete"
```
