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
    if (alertEngine.currentConfig.osNotification) {
      notifier.notify({ title: 'claudeMonitor', message });
    }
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
