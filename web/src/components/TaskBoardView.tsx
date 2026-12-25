import type { ReactNode } from 'react';
import { TASK_STATUSES } from '../logic/constants';
import type { AnyStatus, TaskWithContext } from '../types/domain';
import { StatusSelect, WorkItemMetaPills } from './MetaBadges';

interface TaskBoardViewProps {
  tasks: TaskWithContext[];
  isExpanded: (id: number | string) => boolean;
  renderExpanded: (task: TaskWithContext) => ReactNode;
  onToggleExpand: (id: number | string) => void;
  onStatusChange: (task: TaskWithContext, status: AnyStatus) => void;
}

export function TaskBoardView({
  tasks,
  isExpanded,
  renderExpanded,
  onToggleExpand,
  onStatusChange,
}: TaskBoardViewProps) {
  return (
    <div className="board-grid">
      {TASK_STATUSES.map((statusMeta) => {
        const items = tasks.filter((t) => t.status === statusMeta.value);
        return (
          <div key={statusMeta.value} className="board-column">
            <div className="board-col-header">
              <h2 className="board-col-title">{statusMeta.label}</h2>
              <span className="board-col-count">{items.length}</span>
            </div>
            {items.map((task) => {
              const expanded = isExpanded(task.id);
              return (
                <div
                  key={task.id}
                  className={`board-card${expanded ? ' expanded' : ''}`}
                  onClick={() => onToggleExpand(task.id)}
                >
                  <div className="board-card-top">
                    <span className="key-badge key-task">{task.key}</span>
                  </div>
                  <div className="board-card-title">{task.title}</div>
                  <div className="board-card-parent">{task.parentLabel}</div>
                  <div className="board-card-bottom">
                    <div>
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
                  {expanded && renderExpanded(task)}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
