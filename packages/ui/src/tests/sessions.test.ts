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
