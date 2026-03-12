import React from 'react';
import type { SessionSummary, AlertConfig } from '@claudemonitor/types';

const STATUS_COLOR = { waiting: '#f4a261', working: '#90ee90', idle: '#666' };
const STATUS_LABEL = { waiting: '⏳ WAITING', working: '⚡ WORKING', idle: '💤 IDLE' };

interface Props {
  sessions: SessionSummary[];
  alertConfig: AlertConfig;
  onAlertConfigChange: (config: AlertConfig) => void;
  onSessionClick: (sessionId: string) => void;
}

export function Sidebar({ sessions, alertConfig, onAlertConfigChange, onSessionClick }: Props) {
  const roots = sessions.filter(s => !s.parentSessionId);
  const children = (parentId: string) => sessions.filter(s => s.parentSessionId === parentId);
  const baseName = (dir: string) => dir.split('/').pop() ?? dir;
  const parentName = (parentId: string) => baseName(sessions.find(s => s.sessionId === parentId)?.workingDir ?? parentId.slice(0, 8));

  const renderSession = (s: SessionSummary, indent = 0) => (
    <div key={s.sessionId}>
      <div
        onClick={() => onSessionClick(s.sessionId)}
        style={{
          padding: `6px ${8 + indent * 12}px`,
          cursor: 'pointer',
          borderLeft: `2px solid ${STATUS_COLOR[s.status]}`,
          background: '#111',
        }}
      >
        <div style={{ color: STATUS_COLOR[s.status], fontSize: '11px' }}>
          {indent > 0 && <span style={{ color: '#555', marginRight: 4 }}>↳ sub of {parentName(s.parentSessionId!)}</span>}
          {baseName(s.workingDir)}
        </div>
        <div style={{ color: STATUS_COLOR[s.status], fontSize: '10px' }}>{STATUS_LABEL[s.status]}</div>
        <div style={{ color: '#555', fontSize: '10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {s.lastEventSummary}
        </div>
      </div>
      {children(s.sessionId).map(c => renderSession(c, indent + 1))}
    </div>
  );

  const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) => (
    <label aria-label={label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#888', marginBottom: 3, cursor: 'pointer' }}>
      {label}
      <input type="checkbox" checked={checked} onChange={onChange} style={{ marginLeft: 8 }} />
    </label>
  );

  return (
    <div style={{ width: 180, borderRight: '1px solid #222', display: 'flex', flexDirection: 'column', background: '#0d0d0d', flexShrink: 0 }}>
      <div style={{ padding: '8px', borderBottom: '1px solid #222', color: '#7ec8e3', fontSize: '12px', fontWeight: 'bold' }}>Sessions</div>
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {roots.length === 0 && <div style={{ padding: '12px', color: '#555', fontSize: '11px' }}>No active sessions</div>}
        {roots.map(s => renderSession(s))}
      </div>
      <div style={{ borderTop: '1px solid #222', padding: '8px' }}>
        <div style={{ color: '#aaa', fontSize: '10px', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>Alerts</div>
        <Toggle label="OS notification" checked={alertConfig.osNotification} onChange={() => onAlertConfigChange({ ...alertConfig, osNotification: !alertConfig.osNotification })} />
        <Toggle label="Sound" checked={alertConfig.sound} onChange={() => onAlertConfigChange({ ...alertConfig, sound: !alertConfig.sound })} />
        <Toggle label="Dialog (browser-only)" checked={alertConfig.dialog} onChange={() => onAlertConfigChange({ ...alertConfig, dialog: !alertConfig.dialog })} />
      </div>
    </div>
  );
}
