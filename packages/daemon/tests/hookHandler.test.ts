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
