import type { AnyStatus, Priority, TaskStatus, WorkItemKind, WorkItemStatus } from '../types/domain';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

export const WORK_ITEM_STATUSES: SelectOption<WorkItemStatus>[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'review', label: 'In Review' },
  { value: 'done', label: 'Done' },
];

export const TASK_STATUSES: SelectOption<TaskStatus>[] = [
  { value: 'todo', label: 'To Do' },
  { value: 'in_planning', label: 'In Planning' },
  { value: 'implementation', label: 'Implementation' },
  { value: 'ready_for_review', label: 'Ready for Review' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'done', label: 'Done' },
];

export const CLAUDE_STAGE_STATUSES: TaskStatus[] = [
  'in_planning',
  'implementation',
  'ready_for_review',
];

export function isClaudeStageStatus(status: AnyStatus | string): status is TaskStatus {
  return (CLAUDE_STAGE_STATUSES as string[]).includes(status);
}

export const ALL_FILTER_STATUSES: SelectOption[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'planned', label: 'Planned' },
  { value: 'todo', label: 'To Do' },
  { value: 'in_planning', label: 'In Planning' },
  { value: 'implementation', label: 'Implementation' },
  { value: 'ready_for_review', label: 'Ready for Review' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'review', label: 'In Review' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'done', label: 'Done' },
];

export const URGENCY_OPTIONS: SelectOption<Priority>[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];

export function statusOptionsForKind(kind: WorkItemKind): SelectOption[] {
  return kind === 'task' ? TASK_STATUSES : WORK_ITEM_STATUSES;
}

export function kindDisplayName(kind: WorkItemKind): string {
  return kind === 'pbi' ? 'PBI' : kind.charAt(0).toUpperCase() + kind.slice(1);
}
