export type WorkItemKind = 'feature' | 'pbi' | 'task';

export type Priority = 'low' | 'medium' | 'high' | 'critical';

export type WorkItemStatus = 'backlog' | 'planned' | 'in_progress' | 'review' | 'done';
export type TaskStatus =
  | 'todo'
  | 'in_planning'
  | 'implementation'
  | 'ready_for_review'
  | 'blocked'
  | 'done';
export type AnyStatus = WorkItemStatus | TaskStatus;

export type ClaudeSessionState = 'running' | 'completed' | 'needs_input' | 'error' | 'stopped';

export interface ClaudeSessionSummary {
  taskId: string;
  taskKey: string;
  taskTitle: string;
  stage: TaskStatus;
  sessionName: string;
  state: ClaudeSessionState;
  reason: string;
  active: boolean;
  pid: number | null;
  exitCode: number | null;
  command: string;
  startedAt: string;
  updatedAt: string;
}

export interface ClaudeSessionSnapshot {
  session: ClaudeSessionSummary | null;
  buffer: string;
}

export type ViewMode = 'hierarchy' | 'board';
export type DrillLevel = 0 | 1 | 2;
export type ExpansionStage = 'summary' | 'full';

export interface BaseWorkItem {
  id: number | string;
  key: string;
  title: string;
  description: string;
  priority: Priority;
  assignee: string;
  team: string;
  iteration: string;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface Task extends BaseWorkItem {
  pbi_id: number | string | null;
  status: TaskStatus;
  estimate_hours: number | null;
}

export interface TaskWithContext extends Task {
  parentLabel: string;
}

export interface PbiMetrics {
  taskCount: number;
  taskDoneCount: number;
}

export interface Pbi extends BaseWorkItem {
  feature_id: number | string;
  status: WorkItemStatus;
  acceptance_criteria: string;
  story_points: number | null;
  tasks: Task[];
  metrics: PbiMetrics;
}

export interface FeatureMetrics {
  pbiCount: number;
  pbiDoneCount: number;
  taskCount: number;
  taskDoneCount: number;
  storyPoints: number;
}

export interface Feature extends BaseWorkItem {
  status: WorkItemStatus;
  target_date: string | null;
  pbis: Pbi[];
  metrics: FeatureMetrics;
}

export interface WorkspaceStats {
  features: { total: number; done: number; inProgress: number };
  pbis: { total: number; done: number; inProgress: number; storyPoints: number };
  tasks: { total: number; done: number; inProgress: number; blocked: number; standalone: number };
  iterations: string[];
  teams: string[];
}

export interface SourceMetadata {
  type: string;
  label?: string;
  database?: string;
  baseUrl?: string;
}

export interface TreeResponse {
  features: Feature[];
  standaloneTasks: Task[];
  stats: WorkspaceStats | null;
  source?: SourceMetadata;
}

export interface FilterState {
  search: string;
  status: string;
  priority: string;
  iteration: string;
}

export interface ExpandedTileState {
  kind: WorkItemKind;
  id: number | string;
  stage: ExpansionStage;
  descriptionDraft?: string;
}

export interface DrawerState {
  kind: WorkItemKind;
  mode: 'create' | 'edit';
  item?: Feature | Pbi | Task | null;
  defaults?: Record<string, string | number | null>;
}

export interface FieldOption {
  value: string;
  label: string;
  id?: string | number;
  meta?: string;
}

export interface ApiErrorDetails {
  field?: string;
  validOptions?: string[];
}

export interface ApiError extends Error {
  status?: number;
  details?: ApiErrorDetails | null;
}

export interface ToastItem {
  id: number;
  message: string;
  isError: boolean;
}

export interface DragPayload {
  kind: WorkItemKind;
  scope: string;
  id: string;
}

export type AnyWorkItem = Feature | Pbi | Task;
