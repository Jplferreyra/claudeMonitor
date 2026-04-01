import React, { useCallback, useEffect, useRef } from 'react';
import { Sidebar } from './components/Sidebar.js';
import { PanelGrid } from './components/PanelGrid.js';
import { AlertOverlay } from './components/AlertOverlay.js';
import { ReconnectBanner } from './components/ReconnectBanner.js';
import { useWebSocket } from './hooks/useWebSocket.js';
import { useSessionStore } from './store/sessions.js';
import { playAlertSound, initAudioContext } from './audio/alertSound.js';

export default function App() {
  useWebSocket();

  const sessions = useSessionStore(s => Object.values(s.sessions));
  const events = useSessionStore(s => s.events);
  const alertConfig = useSessionStore(s => s.alertConfig);
  const stackPanels = useSessionStore(s => s.stackPanels);
  const pendingAlert = useSessionStore(s => s.pendingAlert);
  const connected = useSessionStore(s => s.connected);
  const setAlertConfig = useSessionStore(s => s.setAlertConfig);
  const setStackPanels = useSessionStore(s => s.setStackPanels);
  const dismissAlert = useSessionStore(s => s.dismissAlert);

  useEffect(() => {
    const handler = () => { initAudioContext(); document.removeEventListener('click', handler); };
    document.addEventListener('click', handler);
    return () => document.removeEventListener('click', handler);
  }, []);

  const prevAlertRef = useRef(pendingAlert);
  useEffect(() => {
    if (pendingAlert && pendingAlert !== prevAlertRef.current && alertConfig.sound) {
      playAlertSound();
    }
    prevAlertRef.current = pendingAlert;
  }, [pendingAlert, alertConfig.sound]);

  const handleSessionClick = useCallback((sessionId: string) => {
    // Add a panel for this session if not already open
    setStackPanels([
      ...stackPanels,
      { id: crypto.randomUUID(), sessionId, logLevel: 'all' },
    ]);
  }, [stackPanels, setStackPanels]);

  const handleFocusSession = useCallback((sessionId: string) => {
    const existing = stackPanels.find(p => p.sessionId === sessionId);
    if (!existing) {
      handleSessionClick(sessionId);
    }
  }, [stackPanels, handleSessionClick]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      {!connected && <ReconnectBanner />}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        <Sidebar
          sessions={sessions}
          alertConfig={alertConfig}
          onAlertConfigChange={setAlertConfig}
          onSessionClick={handleSessionClick}
        />
        <PanelGrid
          panels={stackPanels}
          sessions={sessions}
          events={events}
          onPanelsChange={setStackPanels}
        />
      </div>
      {pendingAlert && alertConfig.dialog && (
        <AlertOverlay
          sessionId={pendingAlert.sessionId}
          message={pendingAlert.message}
          onDismiss={dismissAlert}
          onFocus={handleFocusSession}
        />
      )}
    </div>
  );
}
