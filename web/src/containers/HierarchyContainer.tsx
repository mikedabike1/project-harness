import { useState, type DragEvent } from 'react';
import { HierarchyDrillView } from '../components/HierarchyDrillView';
import { InlineFullEditor } from '../components/InlineFullEditor';
import { InlineSummaryEditor } from '../components/InlineSummaryEditor';
import { buildDeleteWarning } from '../logic/workspace';
import type {
  AnyStatus,
  AnyWorkItem,
  DrillLevel,
  ExpandedTileState,
  Feature,
  FieldOption,
  Task,
  WorkItemKind,
} from '../types/domain';

interface HierarchyContainerProps {
  features: Feature[];
  standaloneTasks: Task[];
  hasFilters: boolean;
  drillLevel: DrillLevel;
  selectedFeatureId: string | number | null;
  selectedPbiId: string | number | null;
  expandedTile: ExpandedTileState | null;
  fieldOptions: Record<string, FieldOption[]>;
  onOptionQuery: (field: 'assignee' | 'team' | 'iteration', query: string) => void;
  onAddFeature: () => void;
  onAddPbi: (featureId: number | string) => void;
  onAddTask: (pbiId: number | string | null) => void;
  onDrillFeature: (featureId: number | string) => void;
  onDrillPbi: (pbiId: number | string) => void;
  onDrillBack: (level: DrillLevel) => void;
  onToggleExpand: (kind: WorkItemKind, id: number | string) => void;
  onExpandToFull: (kind: WorkItemKind, id: number | string, draft?: string) => void;
  onSummaryDraftChange: (draft: string) => void;
  onCollapseTile: () => void;
  onSaveItem: (
    kind: WorkItemKind,
    id: number | string,
    payload: Record<string, unknown>,
    label?: string
  ) => Promise<void>;
  onStatusChange: (
    kind: WorkItemKind,
    id: number | string,
    status: AnyStatus,
    keyLabel?: string
  ) => Promise<void>;
  onDeleteItem: (kind: WorkItemKind, item: AnyWorkItem) => Promise<void>;
  onReorder: (
    kind: WorkItemKind,
    scope: string,
    draggedId: string,
    targetId: string,
    dropAfter: boolean
  ) => Promise<void>;
}

export function HierarchyContainer({
  features,
  standaloneTasks,
  hasFilters,
  drillLevel,
  selectedFeatureId,
  selectedPbiId,
  expandedTile,
  fieldOptions,
  onOptionQuery,
  onAddFeature,
  onAddPbi,
  onAddTask,
  onDrillFeature,
  onDrillPbi,
  onDrillBack,
  onToggleExpand,
  onExpandToFull,
  onSummaryDraftChange,
  onCollapseTile,
  onSaveItem,
  onStatusChange,
  onDeleteItem,
  onReorder,
}: HierarchyContainerProps) {
  const [dragging, setDragging] = useState<{ kind: WorkItemKind; scope: string; id: string } | null>(
    null
  );
  const [dropTarget, setDropTarget] = useState<{
    scope: string;
    id: string;
    position: 'before' | 'after';
  } | null>(null);

  const activeFeature =
    selectedFeatureId !== null
      ? features.find((f) => String(f.id) === String(selectedFeatureId)) ?? null
      : null;

  const activePbi =
    activeFeature && selectedPbiId !== null
      ? activeFeature.pbis.find((p) => String(p.id) === String(selectedPbiId)) ?? null
      : null;

  const isExpanded = (kind: WorkItemKind, id: number | string) =>
    expandedTile !== null && expandedTile.kind === kind && String(expandedTile.id) === String(id);

  const handleDragStart = (
    kind: WorkItemKind,
    scope: string,
    id: number | string,
    event: DragEvent<HTMLElement>
  ) => {
    setDragging({ kind, scope, id: String(id) });
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', `${kind}:${id}`);
    }
  };

  const handleDragOver = (
    scope: string,
    id: number | string,
    event: DragEvent<HTMLElement>
  ) => {
    if (!dragging || dragging.scope !== scope || dragging.id === String(id)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
    setDropTarget((prev) =>
      prev && prev.scope === scope && prev.id === String(id) && prev.position === position
        ? prev
        : { scope, id: String(id), position }
    );
  };

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDropTarget(null);
    }
  };

  const handleDragEnd = () => {
    setDragging(null);
    setDropTarget(null);
  };

  const handleDrop = (
    scope: string,
    id: number | string,
    event: DragEvent<HTMLElement>
  ) => {
    if (!dragging || dragging.scope !== scope || dragging.id === String(id)) {
      handleDragEnd();
      return;
    }
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const dropAfter = event.clientY > rect.top + rect.height / 2;
    const current = dragging;
    handleDragEnd();
    void onReorder(current.kind, scope, current.id, String(id), dropAfter);
  };

  const handleDelete = async (kind: WorkItemKind, item: AnyWorkItem) => {
    if (!window.confirm(buildDeleteWarning(kind, item))) return;
    await onDeleteItem(kind, item);
  };

  const renderExpanded = (kind: WorkItemKind, item: AnyWorkItem) => {
    const stage = expandedTile?.stage ?? 'summary';
    if (stage === 'summary') {
      return (
        <InlineSummaryEditor
          originalDescription={item.description ?? ''}
          draftDescription={expandedTile?.descriptionDraft}
          onDraftChange={onSummaryDraftChange}
          onSaveDescription={async (description) => {
            await onSaveItem(kind, item.id, { description }, item.key);
            onSummaryDraftChange(description);
          }}
          onExpandMore={(draft) => onExpandToFull(kind, item.id, draft)}
        />
      );
    }

    return (
      <InlineFullEditor
        kind={kind}
        item={item}
        initialDescription={expandedTile?.descriptionDraft}
        features={features}
        fieldOptions={fieldOptions}
        onOptionQuery={onOptionQuery}
        onSave={async (payload) => {
          await onSaveItem(kind, item.id, payload, item.key);
          onCollapseTile();
        }}
        onDelete={() => handleDelete(kind, item)}
        onCancel={onCollapseTile}
      />
    );
  };

  return (
    <HierarchyDrillView
      features={features}
      standaloneTasks={standaloneTasks}
      hasFilters={hasFilters}
      drillLevel={drillLevel}
      activeFeature={activeFeature}
      activePbi={activePbi}
      dragging={dragging}
      dropTarget={dropTarget}
      isExpanded={isExpanded}
      renderExpanded={renderExpanded}
      onAddFeature={onAddFeature}
      onAddPbi={onAddPbi}
      onAddTask={onAddTask}
      onDrillFeature={onDrillFeature}
      onDrillPbi={onDrillPbi}
      onDrillBack={onDrillBack}
      onToggleExpand={onToggleExpand}
      onStatusChange={(kind, item, status) => void onStatusChange(kind, item.id, status, item.key)}
      onToggleTaskDone={(task) =>
        void onStatusChange('task', task.id, task.status === 'done' ? 'todo' : 'done', task.key)
      }
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDragEnd={handleDragEnd}
      onDrop={handleDrop}
    />
  );
}
