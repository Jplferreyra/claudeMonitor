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
