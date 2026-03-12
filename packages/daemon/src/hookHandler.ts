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
