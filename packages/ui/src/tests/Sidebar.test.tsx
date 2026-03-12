import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { Sidebar } from '../components/Sidebar.js';
import type { SessionSummary, AlertConfig } from '@claudemonitor/types';
import { DEFAULT_ALERT_CONFIG } from '@claudemonitor/types';

const sessions: SessionSummary[] = [
  { sessionId: 's1', parentSessionId: null, workingDir: '~/projects/api', status: 'waiting', lastEventSummary: 'Approve?', updatedAt: 1 },
  { sessionId: 's2', parentSessionId: 's1', workingDir: '~/projects/ui', status: 'working', lastEventSummary: 'Bash: ls', updatedAt: 2 },
];

describe('Sidebar', () => {
  it('renders session working directories', () => {
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={vi.fn()} />);
    expect(screen.getByText('api')).toBeInTheDocument();
  });

  it('shows WAITING status for waiting session', () => {
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={vi.fn()} />);
    expect(screen.getByText(/waiting/i)).toBeInTheDocument();
  });

  it('indents sub-agents under parent', () => {
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={vi.fn()} />);
    expect(screen.getByText(/sub of/i)).toBeInTheDocument();
  });

  it('calls onSessionClick when session is clicked', () => {
    const onSessionClick = vi.fn();
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={vi.fn()} onSessionClick={onSessionClick} />);
    fireEvent.click(screen.getByText('api'));
    expect(onSessionClick).toHaveBeenCalledWith('s1');
  });

  it('calls onAlertConfigChange when toggle clicked', () => {
    const onAlertConfigChange = vi.fn();
    render(<Sidebar sessions={sessions} alertConfig={DEFAULT_ALERT_CONFIG} onAlertConfigChange={onAlertConfigChange} onSessionClick={vi.fn()} />);
    const checkbox = screen.getAllByRole('checkbox')[0];
    fireEvent.click(checkbox);
    expect(onAlertConfigChange).toHaveBeenCalled();
  });
});
