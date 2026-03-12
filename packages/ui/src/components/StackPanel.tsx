import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { LogEvent, LogLevel, SessionSummary, PanelConfig } from '@claudemonitor/types';
import { EventLog } from './EventLog.js';

const LEVELS: LogLevel[] = ['audit', 'all', 'tools', 'context', 'alerts'];

interface Props {
  panel: PanelConfig;
  sessions: SessionSummary[];
  events: LogEvent[];
  onLogLevelChange: (panelId: string, level: LogLevel) => void;
  onSessionChange: (panelId: string, sessionId: string | null) => void;
  onRemove: (panelId: string) => void;
}

export function StackPanel({ panel, sessions, events, onLogLevelChange, onSessionChange, onRemove }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: panel.id });
  const style = { transform: CSS.Transform.toString(transform), transition, flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column' as const, borderRight: '1px solid #222' };
  const session = sessions.find(s => s.sessionId === panel.sessionId);

  return (
    <div ref={setNodeRef} style={style} {...attributes}>
      <div style={{ padding: '3px 8px', background: '#161616', borderBottom: '1px solid #222', display: 'flex', alignItems: 'center', gap: 6, fontSize: '11px', cursor: 'grab' }} {...listeners}>
        <span style={{ flex: 1, color: session ? '#90ee90' : '#555', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {session ? session.workingDir.split('/').pop() : 'No session'}
        </span>
        <select
          value={panel.sessionId ?? ''}
          onChange={e => onSessionChange(panel.id, e.target.value || null)}
          onClick={e => e.stopPropagation()}
          style={{ background: '#111', color: '#aaa', border: '1px solid #333', fontSize: '10px', padding: '1px 4px' }}
        >
          <option value="">— select —</option>
          {sessions.map(s => <option key={s.sessionId} value={s.sessionId}>{s.workingDir.split('/').pop()}</option>)}
        </select>
        <select
          value={panel.logLevel}
          onChange={e => onLogLevelChange(panel.id, e.target.value as LogLevel)}
          onClick={e => e.stopPropagation()}
          style={{ background: '#111', color: '#7ec8e3', border: '1px solid #333', fontSize: '10px', padding: '1px 4px' }}
        >
          {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
        </select>
        <button onClick={() => onRemove(panel.id)} style={{ background: 'none', border: 'none', color: '#555', cursor: 'pointer', fontSize: '12px' }}>✕</button>
      </div>
      <EventLog events={events} logLevel={panel.logLevel} />
    </div>
  );
}
