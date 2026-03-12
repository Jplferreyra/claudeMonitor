import React from 'react';
import { DndContext, closestCenter, DragEndEvent } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import type { PanelConfig, LogEvent, SessionSummary } from '@claudemonitor/types';
import { StackPanel } from './StackPanel.js';

interface Props {
  panels: PanelConfig[];
  sessions: SessionSummary[];
  events: Record<string, LogEvent[]>;
  onPanelsChange: (panels: PanelConfig[]) => void;
}

export function PanelGrid({ panels, sessions, events, onPanelsChange }: Props) {
  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = panels.findIndex(p => p.id === active.id);
    const newIndex = panels.findIndex(p => p.id === over.id);
    onPanelsChange(arrayMove(panels, oldIndex, newIndex));
  };

  const updatePanel = (id: string, update: Partial<PanelConfig>) =>
    onPanelsChange(panels.map(p => p.id === id ? { ...p, ...update } : p));

  const removePanel = (id: string) =>
    onPanelsChange(panels.filter(p => p.id !== id));

  const addPanel = () =>
    onPanelsChange([...panels, { id: crypto.randomUUID(), sessionId: null, logLevel: 'all' }]);

  if (panels.length === 0) {
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#555', fontSize: '12px', gap: 12 }}>
        <span>No panels open. Click a session in the sidebar to add one.</span>
        <button onClick={addPanel} style={{ background: '#1a1a2e', border: '1px solid #333', color: '#7ec8e3', padding: '6px 16px', cursor: 'pointer', borderRadius: 4 }}>+ Add panel</button>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
      <div style={{ padding: '4px 10px', background: '#141414', borderBottom: '1px solid #222', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', color: '#555' }}>
        <span>Multi-session view <span style={{ color: '#333' }}>(drag to reorder)</span></span>
        <button onClick={addPanel} style={{ background: 'none', border: 'none', color: '#7ec8e3', cursor: 'pointer', fontSize: '11px' }}>+ Add panel</button>
      </div>
      <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={panels.map(p => p.id)} strategy={horizontalListSortingStrategy}>
          <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
            {panels.map(panel => (
              <StackPanel
                key={panel.id}
                panel={panel}
                sessions={sessions}
                events={events[panel.sessionId ?? ''] ?? []}
                onLogLevelChange={(id, level) => updatePanel(id, { logLevel: level })}
                onSessionChange={(id, sessionId) => updatePanel(id, { sessionId })}
                onRemove={removePanel}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}
