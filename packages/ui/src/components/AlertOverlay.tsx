import React, { useEffect } from 'react';
import { playAlertSound } from '../audio/alertSound.js';

interface Props {
  sessionId: string;
  message: string;
  soundEnabled: boolean;
  onDismiss: () => void;
  onFocus: (sessionId: string) => void;
}

export function AlertOverlay({ sessionId, message, soundEnabled, onDismiss, onFocus }: Props) {
  // Play sound once on mount only
  useEffect(() => {
    if (soundEnabled) playAlertSound();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: '#1a1a2e', border: '1px solid #f4a261', borderRadius: 8, padding: '24px 32px', maxWidth: 400, textAlign: 'center', fontFamily: 'monospace' }}>
        <div style={{ fontSize: '24px', marginBottom: 12 }}>⏳</div>
        <div style={{ color: '#f4a261', fontWeight: 'bold', marginBottom: 8 }}>Attention needed</div>
        <div style={{ color: '#aaa', fontSize: '13px', marginBottom: 20 }}>{message}</div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button
            onClick={() => { onFocus(sessionId); onDismiss(); }}
            style={{ background: '#f4a261', color: '#000', border: 'none', padding: '8px 20px', cursor: 'pointer', borderRadius: 4, fontWeight: 'bold' }}
          >
            Go to session
          </button>
          <button
            onClick={onDismiss}
            style={{ background: '#333', color: '#aaa', border: 'none', padding: '8px 20px', cursor: 'pointer', borderRadius: 4 }}
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}
