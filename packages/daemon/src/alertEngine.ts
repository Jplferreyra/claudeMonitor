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
    this.notify(sessionId, message, alertType);
  }

  get currentConfig(): AlertConfig {
    return this.config;
  }
}
