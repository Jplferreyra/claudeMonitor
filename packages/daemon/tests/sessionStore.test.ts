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
