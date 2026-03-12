import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { EventLog } from '../components/EventLog.js';
import type { LogEvent } from '@claudemonitor/types';

const events: LogEvent[] = [
  { id: '1', sessionId: 's1', type: 'tool_call', summary: 'Bash: ls', timestamp: 1 },
  { id: '2', sessionId: 's1', type: 'agent_message', summary: 'I will now...', timestamp: 2 },
  { id: '3', sessionId: 's1', type: 'alert', summary: 'Approval needed', timestamp: 3, alertType: 'permission_prompt' },
];

describe('EventLog', () => {
  it('shows all events at "all" level', () => {
    render(<EventLog events={events} logLevel="all" />);
    expect(screen.getByText('Bash: ls')).toBeInTheDocument();
    expect(screen.getByText('I will now...')).toBeInTheDocument();
    expect(screen.getByText('Approval needed')).toBeInTheDocument();
  });

  it('hides agent_message at "tools" level', () => {
    render(<EventLog events={events} logLevel="tools" />);
    expect(screen.queryByText('I will now...')).not.toBeInTheDocument();
    expect(screen.getByText('Bash: ls')).toBeInTheDocument();
  });

  it('shows only agent_message and alert at "context" level', () => {
    render(<EventLog events={events} logLevel="context" />);
    expect(screen.queryByText('Bash: ls')).not.toBeInTheDocument();
    expect(screen.getByText('I will now...')).toBeInTheDocument();
  });

  it('shows only alert at "alerts" level', () => {
    render(<EventLog events={events} logLevel="alerts" />);
    expect(screen.queryByText('Bash: ls')).not.toBeInTheDocument();
    expect(screen.queryByText('I will now...')).not.toBeInTheDocument();
    expect(screen.getByText('Approval needed')).toBeInTheDocument();
  });

  it('shows empty state message when no events match', () => {
    render(<EventLog events={[]} logLevel="all" />);
    expect(screen.getByText(/no events/i)).toBeInTheDocument();
  });
});
