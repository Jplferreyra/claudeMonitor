import React from 'react';

export function ReconnectBanner() {
  return (
    <div style={{ background: '#2a1500', borderBottom: '1px solid #f4a261', padding: '6px 16px', fontSize: '11px', color: '#f4a261', fontFamily: 'monospace', textAlign: 'center' }}>
      ⚠ Reconnecting to daemon...
    </div>
  );
}
