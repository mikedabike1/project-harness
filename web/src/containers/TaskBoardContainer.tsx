import { useMemo } from 'react';
import { InlineFullEditor } from '../components/InlineFullEditor';
import { InlineSummaryEditor } from '../components/InlineSummaryEditor';
import { TaskBoardView } from '../components/TaskBoardView';
import { buildDeleteWarning, collectAllTasksWithContext } from '../logic/workspace';
import type {
  AnyStatus,
  ExpandedTileState,
  Feature,
  FieldOption,
  Task,
  TaskWithContext,
  WorkItemKind,
} from '../types/domain';

interface TaskBoardContainerProps {
  features: Feature[];
  standaloneTasks: Task[];
  expandedTile: ExpandedTileState | null;
  fieldOptions: Record<string, FieldOption[]>;
  onOptionQuery: (field: 'assignee' | 'team' | 'iteration', query: string) => void;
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
  onDeleteItem: (kind: WorkItemKind, item: Task) => Promise<void>;
}

export function TaskBoardContainer({
  features,
  standaloneTasks,
  expandedTile,
  fieldOptions,
  onOptionQuery,
  onToggleExpand,
  onExpandToFull,
  onSummaryDraftChange,
  onCollapseTile,
  onSaveItem,
  onStatusChange,
  onDeleteItem,
}: TaskBoardContainerProps) {
  const tasks = useMemo(
    () => collectAllTasksWithContext(features, standaloneTasks),
    [features, standaloneTasks]
  );

  const isExpanded = (id: number | string) =>
    expandedTile !== null && expandedTile.kind === 'task' && String(expandedTile.id) === String(id);

  const renderExpanded = (task: TaskWithContext) => {
    const stage = expandedTile?.stage ?? 'summary';
    if (stage === 'summary') {
      return (
        <InlineSummaryEditor
          originalDescription={task.description ?? ''}
          draftDescription={expandedTile?.descriptionDraft}
          isBoard
          onDraftChange={onSummaryDraftChange}
          onSaveDescription={async (description) => {
            await onSaveItem('task', task.id, { description }, task.key);
            onSummaryDraftChange(description);
          }}
          onExpandMore={(draft) => onExpandToFull('task', task.id, draft)}
        />
      );
    }

    return (
      <InlineFullEditor
        kind="task"
        item={task}
        initialDescription={expandedTile?.descriptionDraft}
        features={features}
        fieldOptions={fieldOptions}
        isBoard
        onOptionQuery={onOptionQuery}
        onSave={async (payload) => {
          await onSaveItem('task', task.id, payload, task.key);
          onCollapseTile();
        }}
        onDelete={async () => {
          if (!window.confirm(buildDeleteWarning('task', task))) return;
          await onDeleteItem('task', task);
        }}
        onCancel={onCollapseTile}
      />
    );
  };

  return (
    <TaskBoardView
      tasks={tasks}
      isExpanded={isExpanded}
      renderExpanded={renderExpanded}
      onToggleExpand={(id) => onToggleExpand('task', id)}
      onStatusChange={(task, status) => void onStatusChange('task', task.id, status, task.key)}
    />
  );
}
