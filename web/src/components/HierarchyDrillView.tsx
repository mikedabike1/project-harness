import type { DragEvent, ReactNode } from 'react';
import type { AnyStatus, AnyWorkItem, DrillLevel, Feature, Pbi, Task, WorkItemKind } from '../types/domain';
import { DrillBackRail } from './DrillBackRail';
import { WorkItemTile } from './WorkItemTile';

interface DropTargetState {
  scope: string;
  id: string;
  position: 'before' | 'after';
}

interface HierarchyDrillViewProps {
  features: Feature[];
  standaloneTasks: Task[];
  hasFilters: boolean;
  drillLevel: DrillLevel;
  activeFeature: Feature | null;
  activePbi: Pbi | null;
  dragging: { kind: WorkItemKind; scope: string; id: string } | null;
  dropTarget: DropTargetState | null;
  isExpanded: (kind: WorkItemKind, id: number | string) => boolean;
  renderExpanded: (kind: WorkItemKind, item: AnyWorkItem) => ReactNode;
  onAddFeature: () => void;
  onAddPbi: (featureId: number | string) => void;
  onAddTask: (pbiId: number | string | null) => void;
  onDrillFeature: (featureId: number | string) => void;
  onDrillPbi: (pbiId: number | string) => void;
  onDrillBack: (level: DrillLevel) => void;
  onToggleExpand: (kind: WorkItemKind, id: number | string) => void;
  onStatusChange: (kind: WorkItemKind, item: AnyWorkItem, status: AnyStatus) => void;
  onToggleTaskDone: (task: Task) => void;
  onDragStart: (kind: WorkItemKind, scope: string, id: number | string, e: DragEvent<HTMLElement>) => void;
  onDragOver: (scope: string, id: number | string, e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onDrop: (scope: string, id: number | string, e: DragEvent<HTMLElement>) => void;
}

export function HierarchyDrillView({
  features,
  standaloneTasks,
  hasFilters,
  drillLevel,
  activeFeature,
  activePbi,
  dragging,
  dropTarget,
  isExpanded,
  renderExpanded,
  onAddFeature,
  onAddPbi,
  onAddTask,
  onDrillFeature,
  onDrillPbi,
  onDrillBack,
  onToggleExpand,
  onStatusChange,
  onToggleTaskDone,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDragEnd,
  onDrop,
}: HierarchyDrillViewProps) {
  const dropPosFor = (scope: string, id: number | string) =>
    dropTarget && dropTarget.scope === scope && dropTarget.id === String(id)
      ? dropTarget.position
      : null;

  const isDraggingItem = (scope: string, id: number | string) =>
    Boolean(dragging && dragging.scope === scope && dragging.id === String(id));

  const renderTask = (task: Task, scope: string, standalone = false) => {
    const expanded = isExpanded('task', task.id);
    return (
      <WorkItemTile
        key={task.id}
        kind="task"
        item={task}
        scope={scope}
        standalone={standalone}
        expanded={expanded}
        isDragging={isDraggingItem(scope, task.id)}
        dropPosition={dropPosFor(scope, task.id)}
        onToggleExpand={() => onToggleExpand('task', task.id)}
        onStatusChange={(status) => onStatusChange('task', task, status)}
        onToggleTaskDone={() => onToggleTaskDone(task)}
        onDragStart={(e) => onDragStart('task', scope, task.id, e)}
        onDragOver={(e) => onDragOver(scope, task.id, e)}
        onDragLeave={onDragLeave}
        onDragEnd={onDragEnd}
        onDrop={(e) => onDrop(scope, task.id, e)}
        expandedContent={expanded ? renderExpanded('task', task) : null}
      />
    );
  };

  return (
    <div className="drill-viewport">
      <div
        className="drill-track"
        style={{ transform: `translateX(-${drillLevel * 100}%)` }}
      >
        {/* Level 0: Features */}
        <section className="drill-panel" aria-label="Features">
          <div className="drill-header">
            <div className="drill-header-left">
              <div className="drill-title-group">
                <span className="drill-level-label">Level 1 of 3</span>
                <h2 className="drill-heading">Features</h2>
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-xs" onClick={onAddFeature}>
              + Feature
            </button>
          </div>

          {features.length === 0 ? (
            <div className="empty-state">
              <h2>{hasFilters ? 'No matching features' : 'No features yet'}</h2>
              <p>
                {hasFilters
                  ? 'Try adjusting your search or filter criteria.'
                  : 'Create your first Feature to start organizing PBIs and Tasks.'}
              </p>
              {!hasFilters && (
                <button type="button" className="btn btn-primary" onClick={onAddFeature}>
                  + Create Feature
                </button>
              )}
            </div>
          ) : (
            <div className="tile-list">
              {features.map((feature) => {
                const pbiCount = feature.pbis.length;
                const expanded = isExpanded('feature', feature.id);
                const scope = 'features';
                return (
                  <WorkItemTile
                    key={feature.id}
                    kind="feature"
                    item={feature}
                    scope={scope}
                    expanded={expanded}
                    isDragging={isDraggingItem(scope, feature.id)}
                    dropPosition={dropPosFor(scope, feature.id)}
                    progress={{
                      done: feature.metrics.taskDoneCount,
                      total: feature.metrics.taskCount,
                    }}
                    drillLabel={`${pbiCount} ${pbiCount === 1 ? 'PBI' : 'PBIs'}`}
                    drillAriaLabel={`View PBIs for ${feature.title}`}
                    onToggleExpand={() => onToggleExpand('feature', feature.id)}
                    onStatusChange={(status) => onStatusChange('feature', feature, status)}
                    onDrill={() => onDrillFeature(feature.id)}
                    onDragStart={(e) => onDragStart('feature', scope, feature.id, e)}
                    onDragOver={(e) => onDragOver(scope, feature.id, e)}
                    onDragLeave={onDragLeave}
                    onDragEnd={onDragEnd}
                    onDrop={(e) => onDrop(scope, feature.id, e)}
                    expandedContent={expanded ? renderExpanded('feature', feature) : null}
                  />
                );
              })}
            </div>
          )}

          {standaloneTasks.length > 0 && (
            <section className="section-card">
              <div className="section-header">
                <h2 className="section-title">Standalone Tasks ({standaloneTasks.length})</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => onAddTask(null)}
                >
                  + Task
                </button>
              </div>
              <div className="tile-list" style={{ padding: '10px' }}>
                {standaloneTasks.map((t) => renderTask(t, 'standalone-tasks', true))}
              </div>
            </section>
          )}
        </section>

        {/* Level 1: PBIs */}
        <section className="drill-panel" aria-label="PBIs">
          {!activeFeature ? (
            <>
              <div className="drill-header">
                <div className="drill-header-left">
                  <div className="drill-title-group">
                    <span className="drill-level-label">Level 2 of 3</span>
                    <h2 className="drill-heading">PBIs</h2>
                  </div>
                </div>
              </div>
              <div className="empty-state">
                <h2>Select a Feature</h2>
                <p>Choose a feature and click the arrow on its right side to view its PBIs.</p>
              </div>
            </>
          ) : (
            <>
              <div className="drill-header">
                <div className="drill-header-left">
                  <div className="drill-title-group">
                    <div className="drill-breadcrumbs">
                      <button
                        type="button"
                        className="crumb-btn"
                        onClick={() => onDrillBack(0)}
                      >
                        Features
                      </button>
                      <span className="crumb-sep">/</span>
                      <span className="crumb-current">{activeFeature.key}</span>
                    </div>
                    <h2 className="drill-heading">{activeFeature.title}</h2>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => onAddPbi(activeFeature.id)}
                >
                  + PBI
                </button>
              </div>

              <div className="drill-split">
                <DrillBackRail label="Back to Features" onClick={() => onDrillBack(0)} />
                <div className="drill-split-content">
                  {activeFeature.pbis.length === 0 ? (
                    <div className="empty-state">
                      <h2>No PBIs yet</h2>
                      <p>
                        Add a Product Backlog Item under {activeFeature.key} — {activeFeature.title}.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onAddPbi(activeFeature.id)}
                      >
                        + Add PBI
                      </button>
                    </div>
                  ) : (
                    <div className="tile-list">
                      {activeFeature.pbis.map((pbi) => {
                        const taskCount = pbi.tasks.length;
                        const expanded = isExpanded('pbi', pbi.id);
                        const scope = `pbi:${activeFeature.id}`;
                        return (
                          <WorkItemTile
                            key={pbi.id}
                            kind="pbi"
                            item={pbi}
                            scope={scope}
                            expanded={expanded}
                            isDragging={isDraggingItem(scope, pbi.id)}
                            dropPosition={dropPosFor(scope, pbi.id)}
                            progress={{ done: pbi.metrics.taskDoneCount, total: taskCount }}
                            drillLabel={`${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}`}
                            drillAriaLabel={`View tasks for ${pbi.title}`}
                            onToggleExpand={() => onToggleExpand('pbi', pbi.id)}
                            onStatusChange={(status) => onStatusChange('pbi', pbi, status)}
                            onDrill={() => onDrillPbi(pbi.id)}
                            onDragStart={(e) => onDragStart('pbi', scope, pbi.id, e)}
                            onDragOver={(e) => onDragOver(scope, pbi.id, e)}
                            onDragLeave={onDragLeave}
                            onDragEnd={onDragEnd}
                            onDrop={(e) => onDrop(scope, pbi.id, e)}
                            expandedContent={expanded ? renderExpanded('pbi', pbi) : null}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        {/* Level 2: Tasks */}
        <section className="drill-panel" aria-label="Tasks">
          {!activeFeature || !activePbi ? (
            <>
              <div className="drill-header">
                <div className="drill-header-left">
                  <div className="drill-title-group">
                    <span className="drill-level-label">Level 3 of 3</span>
                    <h2 className="drill-heading">Tasks</h2>
                  </div>
                </div>
              </div>
              <div className="empty-state">
                <h2>Select a PBI</h2>
                <p>Choose a PBI and click the arrow on its right side to view its Tasks.</p>
              </div>
            </>
          ) : (
            <>
              <div className="drill-header">
                <div className="drill-header-left">
                  <div className="drill-title-group">
                    <div className="drill-breadcrumbs">
                      <button
                        type="button"
                        className="crumb-btn"
                        onClick={() => onDrillBack(0)}
                      >
                        Features
                      </button>
                      <span className="crumb-sep">/</span>
                      <button
                        type="button"
                        className="crumb-btn"
                        onClick={() => onDrillBack(1)}
                      >
                        {activeFeature.key}
                      </button>
                      <span className="crumb-sep">/</span>
                      <span className="crumb-current">{activePbi.key}</span>
                    </div>
                    <h2 className="drill-heading">{activePbi.title}</h2>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  onClick={() => onAddTask(activePbi.id)}
                >
                  + Task
                </button>
              </div>

              <div className="drill-split">
                <DrillBackRail label="Back to PBIs" onClick={() => onDrillBack(1)} />
                <div className="drill-split-content">
                  {activePbi.tasks.length === 0 ? (
                    <div className="empty-state">
                      <h2>No tasks yet</h2>
                      <p>
                        Add a task under {activePbi.key} — {activePbi.title}.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onAddTask(activePbi.id)}
                      >
                        + Add Task
                      </button>
                    </div>
                  ) : (
                    <div className="tile-list">
                      {activePbi.tasks.map((t) => renderTask(t, `tasks:${activePbi.id}`))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
