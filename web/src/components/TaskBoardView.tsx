import { useState, type DragEvent } from 'react';
import { isClaudeStageStatus, TASK_STATUSES } from '../logic/constants';
import type {
  AnyStatus,
  ClaudeSessionSummary,
  TaskStatus,
  TaskWithContext,
} from '../types/domain';
import { StatusSelect, WorkItemMetaPills } from './MetaBadges';

interface TaskBoardViewProps {
  tasks: TaskWithContext[];
  sessionsByTaskId: Record<string, ClaudeSessionSummary>;
  onSelectTask: (task: TaskWithContext, initialTab?: 'terminal' | 'details') => void;
  onStatusChange: (task: TaskWithContext, status: AnyStatus) => void;
}

function cardHighlightClass(
  task: TaskWithContext,
  session: ClaudeSessionSummary | undefined
): string {
  if (!session || !isClaudeStageStatus(task.status)) return '';
  switch (session.state) {
    case 'completed':
      return ' session-completed';
    case 'needs_input':
      return ' session-needs-input';
    case 'error':
      return ' session-error';
    case 'running':
      return ' session-running';
    default:
      return '';
  }
}

function sessionStatusLabel(session: ClaudeSessionSummary): string {
  switch (session.state) {
    case 'completed':
      return 'Completed';
    case 'needs_input':
      return 'Needs Feedback / Permission';
    case 'error':
      return 'Session Error';
    case 'running':
      return 'Claude Running';
    default:
      return 'Session Idle';
  }
}

export function TaskBoardView({
  tasks,
  sessionsByTaskId,
  onSelectTask,
  onStatusChange,
}: TaskBoardViewProps) {
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<TaskStatus | null>(null);

  const handleDragStart = (task: TaskWithContext, event: DragEvent<HTMLDivElement>) => {
    const id = String(task.id);
    setDraggedTaskId(id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
    }
  };

  const handleDragEnd = () => {
    setDraggedTaskId(null);
    setDropColumn(null);
  };

  const handleColumnDragOver = (status: TaskStatus, event: DragEvent<HTMLDivElement>) => {
    if (!draggedTaskId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (dropColumn !== status) setDropColumn(status);
  };

  const handleColumnDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDropColumn(null);
    }
  };

  const handleColumnDrop = (targetStatus: TaskStatus, event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const idFromTransfer = event.dataTransfer?.getData('text/plain') || draggedTaskId;
    setDraggedTaskId(null);
    setDropColumn(null);
    if (!idFromTransfer) return;
    const task = tasks.find((t) => String(t.id) === String(idFromTransfer));
    if (task && task.status !== targetStatus) {
      onStatusChange(task, targetStatus);
    }
  };

  return (
    <div className="board-scroll-wrap">
      <div className="board-grid">
        {TASK_STATUSES.map((statusMeta) => {
          const items = tasks.filter((t) => t.status === statusMeta.value);
          const isClaudeCol = isClaudeStageStatus(statusMeta.value);
          const isDropTarget = dropColumn === statusMeta.value;

          return (
            <div
              key={statusMeta.value}
              className={`board-column${isClaudeCol ? ' claude-stage-column' : ''}${
                isDropTarget ? ' drop-active' : ''
              }`}
              data-column-status={statusMeta.value}
              onDragOver={(e) => handleColumnDragOver(statusMeta.value, e)}
              onDragLeave={handleColumnDragLeave}
              onDrop={(e) => handleColumnDrop(statusMeta.value, e)}
            >
              <div className="board-col-header">
                <div className="board-col-heading">
                  <h2 className="board-col-title">{statusMeta.label}</h2>
                  {isClaudeCol && (
                    <span
                      className="claude-col-badge"
                      title="Moving a task here starts a local Claude Code session"
                    >
                      Claude
                    </span>
                  )}
                </div>
                <span className="board-col-count">{items.length}</span>
              </div>

              {items.map((task) => {
                const session = sessionsByTaskId[String(task.id)];
                const highlight = cardHighlightClass(task, session);
                const isDragging = draggedTaskId === String(task.id);
                const opensTerminal = isClaudeStageStatus(task.status) || Boolean(session);

                return (
                  <div
                    key={task.id}
                    draggable
                    data-task-key={task.key}
                    data-session-state={session?.state ?? 'none'}
                    className={`board-card${highlight}${isDragging ? ' is-dragging' : ''}`}
                    onDragStart={(e) => handleDragStart(task, e)}
                    onDragEnd={handleDragEnd}
                    onClick={() => onSelectTask(task, opensTerminal ? 'terminal' : 'details')}
                  >
                    <div className="board-card-top">
                      <span className="key-badge key-task">{task.key}</span>
                      <div className="board-card-top-right">
                        {isClaudeStageStatus(task.status) && session && (
                          <span
                            className={`session-pill session-pill-${session.state}`}
                            title={session.reason || sessionStatusLabel(session)}
                          >
                            <span className="session-dot" aria-hidden="true" />
                            {sessionStatusLabel(session)}
                          </span>
                        )}
                        <button
                          type="button"
                          className="card-edit-btn"
                          title="Edit ticket details"
                          aria-label={`Edit details for ${task.key}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTask(task, 'details');
                          }}
                        >
                          ✎
                        </button>
                      </div>
                    </div>

                    <div className="board-card-title">{task.title}</div>
                    <div className="board-card-parent">{task.parentLabel}</div>

                    {isClaudeStageStatus(task.status) && session?.reason && (
                      <div className="board-card-session-note">{session.reason}</div>
                    )}

                    <div className="board-card-bottom">
                      <div className="board-card-pills">
                        <WorkItemMetaPills
                          item={task}
                          showTeam={false}
                          showIteration={false}
                          showAssignee
                        />
                        {task.estimate_hours !== null && task.estimate_hours !== undefined && (
                          <span className="meta-pill">{task.estimate_hours}h</span>
                        )}
                      </div>
                      <StatusSelect
                        kind="task"
                        value={task.status}
                        onChange={(status) => onStatusChange(task, status)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
