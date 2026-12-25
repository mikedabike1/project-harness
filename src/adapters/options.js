import { ValidationError } from '../validation.js';

export const ALLOWED_OPTION_FIELDS = ['assignee', 'team', 'iteration', 'status', 'priority'];

const WORK_ITEM_STATUSES = ['backlog', 'planned', 'in_progress', 'review', 'done'];
const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'done'];
const PRIORITY_VALUES = ['low', 'medium', 'high', 'critical'];

export function filterOptionsByQuery(items, query = '') {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (opt) =>
      opt.value.toLowerCase().includes(q) ||
      opt.label.toLowerCase().includes(q)
  );
}

export function getStaticStatusOptions(kind, query = '') {
  const list = kind === 'task' ? TASK_STATUSES : WORK_ITEM_STATUSES;
  return filterOptionsByQuery(
    list.map((value) => ({ value, label: value.replace('_', ' ') })),
    query
  );
}

export function getPriorityOptions(query = '') {
  return filterOptionsByQuery(
    PRIORITY_VALUES.map((value) => ({
      value,
      label: value.charAt(0).toUpperCase() + value.slice(1),
    })),
    query
  );
}

export function unsupportedOptionsFieldError(field) {
  return new ValidationError(
    `Unsupported options field "${field}". Allowed: ${ALLOWED_OPTION_FIELDS.join(', ')}.`,
    400,
    { field, validOptions: ALLOWED_OPTION_FIELDS }
  );
}
