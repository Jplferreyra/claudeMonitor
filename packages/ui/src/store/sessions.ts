import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  SessionSummary, LogEvent, AlertConfig, PanelConfig, WsMessage,
} from '@claudemonitor/types';
import { DEFAULT_ALERT_CONFIG } from '@claudemonitor/types';

interface PendingAlert {
  sessionId: string;
  message: string;
}

interface SessionState {
  sessions: Record<string, SessionSummary>;
  events: Record<string, LogEvent[]>;
  pendingAlert: PendingAlert | null;
  alertConfig: AlertConfig;
  stackPanels: PanelConfig[];
  connected: boolean;

  handleWsMessage: (msg: WsMessage) => void;
  dismissAlert: () => void;
  setAlertConfig: (config: AlertConfig) => void;
  setStackPanels: (panels: PanelConfig[]) => void;
  setConnected: (v: boolean) => void;
  reset: () => void;
}

const INITIAL: Pick<SessionState, 'sessions' | 'events' | 'pendingAlert' | 'connected'> = {
  sessions: {},
  events: {},
  pendingAlert: null,
  connected: false,
};

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      ...INITIAL,
      alertConfig: DEFAULT_ALERT_CONFIG,
      stackPanels: [],

      handleWsMessage: (msg) => set((state) => {
        switch (msg.type) {
          case 'session_update':
            return { sessions: { ...state.sessions, [msg.session.sessionId]: msg.session } };
          case 'event': {
            const existing = state.events[msg.event.sessionId] ?? [];
            return { events: { ...state.events, [msg.event.sessionId]: [...existing, msg.event] } };
          }
          case 'alert':
            return { pendingAlert: { sessionId: msg.sessionId, message: msg.message } };
          case 'session:sync:reply': {
            const sessions = { ...state.sessions };
            const events = { ...state.events };
            for (const s of msg.sessions) sessions[s.sessionId] = s;
            for (const [id, evts] of Object.entries(msg.recentEvents)) events[id] = evts;
            return { sessions, events };
          }
          default:
            return {};
        }
      }),

      dismissAlert: () => set({ pendingAlert: null }),
      setAlertConfig: (alertConfig) => set({ alertConfig }),
      setStackPanels: (stackPanels) => set({ stackPanels }),
      setConnected: (connected) => set({ connected }),
      reset: () => set({ ...INITIAL, alertConfig: DEFAULT_ALERT_CONFIG, stackPanels: [] }),
    }),
    {
      // Use a custom storage implementation so alertConfig and stackPanels
      // are stored under their spec-defined localStorage keys separately
      name: 'claudemonitor:_unused', // required by persist but not used
      storage: {
        getItem: () => {
          const alertConfig = localStorage.getItem('claudemonitor:alertConfig');
          const stackPanels = localStorage.getItem('claudemonitor:stackPanels');
          return {
            state: {
              alertConfig: alertConfig ? JSON.parse(alertConfig) : DEFAULT_ALERT_CONFIG,
              stackPanels: stackPanels ? JSON.parse(stackPanels) : [],
            },
          };
        },
        setItem: (_: string, value: { state: { alertConfig: AlertConfig; stackPanels: PanelConfig[] } }) => {
          localStorage.setItem('claudemonitor:alertConfig', JSON.stringify(value.state.alertConfig));
          localStorage.setItem('claudemonitor:stackPanels', JSON.stringify(value.state.stackPanels));
        },
        removeItem: () => {
          localStorage.removeItem('claudemonitor:alertConfig');
          localStorage.removeItem('claudemonitor:stackPanels');
        },
      },
      partialize: (s) => ({
        alertConfig: s.alertConfig,
        stackPanels: s.stackPanels,
      }),
    }
  )
);
