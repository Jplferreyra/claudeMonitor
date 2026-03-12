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
