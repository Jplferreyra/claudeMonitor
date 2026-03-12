import { useEffect, useRef } from 'react';
import { useSessionStore } from '../store/sessions.js';
import type { WsSyncMessage } from '@claudemonitor/types';

export function computeBackoff(attempt: number): number {
  return Math.min(1000 * Math.pow(2, attempt), 30000);
}

export function useWebSocket() {
  const handleWsMessage = useSessionStore(s => s.handleWsMessage);
  const alertConfig = useSessionStore(s => s.alertConfig);
  const setConnected = useSessionStore(s => s.setConnected);
  const attemptRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Use a ref for sessions so onopen always reads the current value, not the stale closure
  const sessionsRef = useRef(useSessionStore.getState().sessions);
  useEffect(() => {
    return useSessionStore.subscribe(s => { sessionsRef.current = s.sessions; });
  }, []);

  useEffect(() => {
    function connect() {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
        setConnected(true);
        // send session:sync with current known session IDs (via ref, not stale closure)
        const syncMsg: WsSyncMessage = {
          type: 'session:sync',
          knownSessionIds: Object.keys(sessionsRef.current),
        };
        ws.send(JSON.stringify(syncMsg));
        // send current alert config to daemon
        ws.send(JSON.stringify({ type: 'config:update', config: alertConfig }));
      };

      ws.onmessage = (e) => {
        try {
          handleWsMessage(JSON.parse(e.data));
        } catch { /* ignore */ }
      };

      ws.onclose = () => {
        setConnected(false);
        const delay = computeBackoff(attemptRef.current++);
        timerRef.current = setTimeout(connect, delay);
      };
    }

    connect();
    return () => {
      wsRef.current?.close();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // re-send config to daemon whenever alertConfig changes
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'config:update', config: alertConfig }));
    }
  }, [alertConfig]);
}
