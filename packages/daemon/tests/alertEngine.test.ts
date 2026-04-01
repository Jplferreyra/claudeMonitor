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

  it('always calls notify callback regardless of osNotification (caller decides OS notification)', () => {
    engine.updateConfig({ ...DEFAULT_ALERT_CONFIG, osNotification: false });
    engine.onEvent(makeEvent({ type: 'stop', stopReason: 'end_turn', sessionId: 's2' }));
    expect(notifySpy).toHaveBeenCalledOnce();
  });
});
