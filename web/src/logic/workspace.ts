import type { Feature, TaskWithContext, WorkItemKind, AnyWorkItem } from '../types/domain';

export function firstSentence(text: string | null | undefined): string {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^.*?[.!?](?=\s|$)/);
  return match ? match[0] : cleaned;
}

export function formatPercent(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}

export function formatUrgencyLabel(priority: string): string {
  return priority ? priority.charAt(0).toUpperCase() + priority.slice(1) : '';
}

export function collectAllTasksWithContext(
  features: Feature[],
  standaloneTasks: {
    id: number | string;
    key: string;
    title: string;
    description: string;
    priority: Feature['priority'];
    assignee: string;
    team: string;
    iteration: string;
    sort_order: number;
    pbi_id: number | string | null;
    status: 'todo' | 'in_progress' | 'blocked' | 'done';
    estimate_hours: number | null;
  }[]
): TaskWithContext[] {
  const result: TaskWithContext[] = [];
  for (const feature of features) {
    for (const pbi of feature.pbis) {
      for (const task of pbi.tasks) {
        result.push({
          ...task,
          parentLabel: `${feature.key} / ${pbi.key} · ${pbi.title}`,
        });
      }
    }
  }
  for (const task of standaloneTasks) {
    result.push({ ...task, parentLabel: 'Standalone task' });
  }
  return result;
}

export function buildDeleteWarning(kind: WorkItemKind, item: AnyWorkItem): string {
  if (kind === 'feature') {
    return `Delete ${item.key} ("${item.title}") and all of its PBIs and Tasks?`;
  }
  if (kind === 'pbi') {
    return `Delete ${item.key} ("${item.title}") and all of its Tasks?`;
  }
  return `Delete ${item.key} ("${item.title}")?`;
}

export function normalizeWorkItemPayload(
  kind: WorkItemKind,
  raw: Record<string, string>
): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...raw };
  if (kind === 'pbi') {
    payload.story_points = raw.story_points === '' ? null : Number(raw.story_points);
  }
  if (kind === 'task') {
    payload.pbi_id = raw.pbi_id === '' ? null : raw.pbi_id;
    payload.estimate_hours = raw.estimate_hours === '' ? null : Number(raw.estimate_hours);
  }
  if (kind === 'feature') {
    payload.target_date = raw.target_date === '' ? null : raw.target_date;
  }
  if (raw.labels !== undefined) {
    payload.labels = raw.labels
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);
  }
  return payload;
}

export function reorderItems<T extends { id: number | string; sort_order: number }>(
  items: T[],
  draggedId: string,
  targetId: string,
  dropAfter: boolean
): { nextItems: T[]; changed: Array<{ id: number | string; sort_order: number }> } | null {
  const fromIdx = items.findIndex((item) => String(item.id) === String(draggedId));
  const targetIdx = items.findIndex((item) => String(item.id) === String(targetId));
  if (fromIdx === -1 || targetIdx === -1 || fromIdx === targetIdx && !dropAfter) return null;

  const next = [...items];
  const [moved] = next.splice(fromIdx, 1);
  let insertIdx = next.findIndex((item) => String(item.id) === String(targetId));
  if (dropAfter) insertIdx += 1;
  next.splice(insertIdx, 0, moved);

  const changed: Array<{ id: number | string; sort_order: number }> = [];
  const nextItems = next.map((item, index) => {
    if (item.sort_order !== index) {
      changed.push({ id: item.id, sort_order: index });
      return { ...item, sort_order: index };
    }
    return item;
  });

  return { nextItems, changed };
}
