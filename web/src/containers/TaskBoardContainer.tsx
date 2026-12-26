import { useMemo, useState } from 'react';
import { ClaudeTerminalModal } from '../components/ClaudeTerminalModal';
import { TaskBoardView } from '../components/TaskBoardView';
import { buildDeleteWarning, collectAllTasksWithContext } from '../logic/workspace';
import type {
  AnyStatus,
  ClaudeSessionSummary,
  Feature,
  FieldOption,
  Task,
  TaskStatus,
  WorkItemKind,
} from '../types/domain';

interface TaskBoardContainerProps {
  features: Feature[];
  standaloneTasks: Task[];
  sessionsByTaskId: Record<string, ClaudeSessionSummary>;
  fieldOptions: Record<string, FieldOption[]>;
  onOptionQuery: (field: 'assignee' | 'team' | 'iteration', query: string) => void;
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
  onStartSession: (
    taskId: number | string,
    options?: { forceFresh?: boolean; stage?: TaskStatus }
  ) => Promise<ClaudeSessionSummary>;
  onStopSession: (taskId: number | string) => Promise<ClaudeSessionSummary | null>;
}

export function TaskBoardContainer({
  features,
  standaloneTasks,
  sessionsByTaskId,
  fieldOptions,
  onOptionQuery,
  onSaveItem,
  onStatusChange,
  onDeleteItem,
  onStartSession,
  onStopSession,
}: TaskBoardContainerProps) {
  const [modalState, setModalState] = useState<{
    taskId: string;
    initialTab: 'terminal' | 'details';
  } | null>(null);

  const tasks = useMemo(
    () => collectAllTasksWithContext(features, standaloneTasks),
    [features, standaloneTasks]
  );

  const selectedTask = useMemo(
    () =>
      modalState
        ? tasks.find((t) => String(t.id) === modalState.taskId) ?? null
        : null,
    [modalState, tasks]
  );

  return (
    <>
      <TaskBoardView
        tasks={tasks}
        sessionsByTaskId={sessionsByTaskId}
        onSelectTask={(task, initialTab = 'terminal') =>
          setModalState({ taskId: String(task.id), initialTab })
        }
        onStatusChange={(task, status) =>
          void onStatusChange('task', task.id, status, task.key)
        }
      />

      {selectedTask && modalState && (
        <ClaudeTerminalModal
          key={`${selectedTask.id}-${modalState.initialTab}`}
          task={selectedTask}
          session={sessionsByTaskId[String(selectedTask.id)]}
          initialTab={modalState.initialTab}
          features={features}
          fieldOptions={fieldOptions}
          onOptionQuery={onOptionQuery}
          onStatusChange={(status) =>
            void onStatusChange('task', selectedTask.id, status, selectedTask.key)
          }
          onSaveDetails={async (payload) => {
            await onSaveItem('task', selectedTask.id, payload, selectedTask.key);
          }}
          onDeleteTask={async () => {
            if (!window.confirm(buildDeleteWarning('task', selectedTask))) return;
            await onDeleteItem('task', selectedTask);
            setModalState(null);
          }}
          onStartSession={(opts) => onStartSession(selectedTask.id, opts)}
          onStopSession={() => onStopSession(selectedTask.id)}
          onClose={() => setModalState(null)}
        />
      )}
    </>
  );
}
