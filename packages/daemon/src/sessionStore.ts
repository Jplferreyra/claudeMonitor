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
