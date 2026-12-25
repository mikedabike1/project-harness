import { statusOptionsForKind } from '../logic/constants';
import { formatPercent, formatUrgencyLabel } from '../logic/workspace';
import type { AnyStatus, AnyWorkItem, Priority, WorkItemKind } from '../types/domain';

interface StatusSelectProps {
  kind: WorkItemKind;
  value: AnyStatus;
  onChange: (nextStatus: AnyStatus) => void;
}

export function StatusSelect({ kind, value, onChange }: StatusSelectProps) {
  const options = statusOptionsForKind(kind);
  return (
    <select
      className={`status-select status-${value}`}
      value={value}
      aria-label="Status"
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        e.stopPropagation();
        onChange(e.target.value as AnyStatus);
      }}
    >
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export function UrgencyDot({ priority }: { priority: Priority }) {
  return (
    <span className={`priority-dot priority-${priority}`}>
      {formatUrgencyLabel(priority)}
    </span>
  );
}

export function ProgressBar({ done, total }: { done: number; total: number }) {
  const pct = formatPercent(done, total);
  return (
    <div className="progress-group" title={`${pct}% of tasks completed`}>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="progress-label">
        {done}/{total}
      </span>
    </div>
  );
}

interface WorkItemMetaPillsProps {
  item: AnyWorkItem;
  showTeam: boolean;
  showIteration: boolean;
  showAssignee: boolean;
}

export function WorkItemMetaPills({
  item,
  showTeam,
  showIteration,
  showAssignee,
}: WorkItemMetaPillsProps) {
  return (
    <>
      {showTeam && item.team && (
        <span className="meta-pill meta-pill-team" title="Team">
          {item.team}
        </span>
      )}
      {showIteration && item.iteration && (
        <span className="meta-pill meta-pill-iteration" title="Iteration / Sprint">
          {item.iteration}
        </span>
      )}
      {showAssignee && item.assignee && (
        <span className="meta-pill" title="Assignee">
          {item.assignee}
        </span>
      )}
    </>
  );
}

export function DragHandle() {
  return (
    <span className="drag-handle" title="Drag to reorder" aria-hidden="true">
      <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
        <circle cx="3.5" cy="3" r="1.25" />
        <circle cx="8.5" cy="3" r="1.25" />
        <circle cx="3.5" cy="8" r="1.25" />
        <circle cx="8.5" cy="8" r="1.25" />
        <circle cx="3.5" cy="13" r="1.25" />
        <circle cx="8.5" cy="13" r="1.25" />
      </svg>
    </span>
  );
}

export function ArrowRightIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

export function ArrowLeftIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

export function ChevronDownIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
