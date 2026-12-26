import {
  FEATURE_STATUSES,
  PBI_STATUSES,
  PRIORITIES,
  TASK_STATUSES,
} from './config.js';

export class ValidationError extends Error {
  constructor(message, statusCode = 400, details = null) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function parseId(raw, label = 'ID') {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ValidationError(`Invalid ${label}: must be a positive integer.`);
  }
  return num;
}

export function parseRefId(raw, label = 'ID') {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new ValidationError(`Invalid ${label}: cannot be empty.`);
    }
    return trimmed;
  }
  throw new ValidationError(`Invalid ${label}.`);
}

function asTrimmedString(value, fieldName, { required = false, maxLength = 200 } = {}) {
  if (value === undefined || value === null) {
    if (required) throw new ValidationError(`${fieldName} is required.`);
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new ValidationError(`${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (required && !trimmed) {
    throw new ValidationError(`${fieldName} cannot be empty.`);
  }
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${fieldName} must be ${maxLength} characters or fewer.`);
  }
  return trimmed;
}

function asEnum(value, allowed, fieldName, fallback) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new ValidationError(
      `Invalid ${fieldName}: "${value}". Allowed values: ${allowed.join(', ')}.`
    );
  }
  return value;
}

function asOptionalInteger(value, fieldName, { min = 0, max = 1000 } = {}) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isInteger(num) || num < min || num > max) {
    throw new ValidationError(`${fieldName} must be an integer between ${min} and ${max}.`);
  }
  return num;
}

function asOptionalFloat(value, fieldName, { min = 0, max = 10000 } = {}) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) {
    throw new ValidationError(`${fieldName} must be a number between ${min} and ${max}.`);
  }
  return Math.round(num * 100) / 100;
}

function asOptionalDate(value, fieldName) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    throw new ValidationError(`${fieldName} must be a date in YYYY-MM-DD format.`);
  }
  return value.trim();
}

function applySharedFields(body, data, { maxLength = 120 } = {}) {
  const assignee = asTrimmedString(body.assignee, 'assignee', { maxLength });
  if (assignee !== undefined) data.assignee = assignee;

  const team = asTrimmedString(body.team, 'team', { maxLength });
  if (team !== undefined) data.team = team;

  const iteration = asTrimmedString(body.iteration, 'iteration', { maxLength });
  if (iteration !== undefined) data.iteration = iteration;

  const transitionId = asTrimmedString(body.transition_id, 'transition_id', { maxLength: 64 });
  if (transitionId !== undefined) data.transition_id = transitionId;

  const rankBefore = asTrimmedString(body.rank_before, 'rank_before', { maxLength: 64 });
  if (rankBefore !== undefined) data.rank_before = rankBefore;

  const rankAfter = asTrimmedString(body.rank_after, 'rank_after', { maxLength: 64 });
  if (rankAfter !== undefined) data.rank_after = rankAfter;

  if (body.labels !== undefined) {
    if (Array.isArray(body.labels)) {
      data.labels = body.labels
        .map((l) => String(l ?? '').trim())
        .filter(Boolean)
        .slice(0, 50);
    } else if (typeof body.labels === 'string') {
      data.labels = body.labels
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(0, 50);
    } else if (body.labels === null) {
      data.labels = [];
    } else {
      throw new ValidationError('labels must be an array of strings or comma-separated string.');
    }
  }
}

export function validateFeatureInput(body, { partial = false } = {}) {
  const data = {};
  const title = asTrimmedString(body.title, 'title', { required: !partial, maxLength: 180 });
  if (title !== undefined) data.title = title;

  const description = asTrimmedString(body.description, 'description', { maxLength: 4000 });
  if (description !== undefined) data.description = description;

  if (!partial || body.status !== undefined) {
    data.status = asEnum(body.status, FEATURE_STATUSES, 'status', partial ? undefined : 'backlog');
  }
  if (!partial || body.priority !== undefined) {
    data.priority = asEnum(body.priority, PRIORITIES, 'priority', partial ? undefined : 'medium');
  }

  applySharedFields(body, data);

  const targetDate = asOptionalDate(body.target_date, 'target_date');
  if (targetDate !== undefined) data.target_date = targetDate;

  const sortOrder = asOptionalInteger(body.sort_order, 'sort_order', { min: 0, max: 100000 });
  if (sortOrder !== undefined && sortOrder !== null) data.sort_order = sortOrder;

  return data;
}

export function validatePbiInput(body, { partial = false } = {}) {
  const data = {};
  if (!partial || body.feature_id !== undefined) {
    data.feature_id = parseRefId(body.feature_id, 'feature_id');
  }

  const title = asTrimmedString(body.title, 'title', { required: !partial, maxLength: 180 });
  if (title !== undefined) data.title = title;

  const description = asTrimmedString(body.description, 'description', { maxLength: 4000 });
  if (description !== undefined) data.description = description;

  const acceptanceCriteria = asTrimmedString(body.acceptance_criteria, 'acceptance_criteria', {
    maxLength: 4000,
  });
  if (acceptanceCriteria !== undefined) data.acceptance_criteria = acceptanceCriteria;

  if (!partial || body.status !== undefined) {
    data.status = asEnum(body.status, PBI_STATUSES, 'status', partial ? undefined : 'backlog');
  }
  if (!partial || body.priority !== undefined) {
    data.priority = asEnum(body.priority, PRIORITIES, 'priority', partial ? undefined : 'medium');
  }

  applySharedFields(body, data);

  const storyPoints = asOptionalInteger(body.story_points, 'story_points', { min: 0, max: 200 });
  if (storyPoints !== undefined) data.story_points = storyPoints;

  const sortOrder = asOptionalInteger(body.sort_order, 'sort_order', { min: 0, max: 100000 });
  if (sortOrder !== undefined && sortOrder !== null) data.sort_order = sortOrder;

  return data;
}

export function validateTaskInput(body, { partial = false } = {}) {
  const data = {};
  if (body.pbi_id !== undefined) {
    if (body.pbi_id === null || body.pbi_id === '') {
      data.pbi_id = null;
    } else {
      data.pbi_id = parseRefId(body.pbi_id, 'pbi_id');
    }
  } else if (!partial) {
    data.pbi_id = null;
  }

  const title = asTrimmedString(body.title, 'title', { required: !partial, maxLength: 180 });
  if (title !== undefined) data.title = title;

  const description = asTrimmedString(body.description, 'description', { maxLength: 4000 });
  if (description !== undefined) data.description = description;

  if (!partial || body.status !== undefined) {
    data.status = asEnum(body.status, TASK_STATUSES, 'status', partial ? undefined : 'todo');
  }
  if (!partial || body.priority !== undefined) {
    data.priority = asEnum(body.priority, PRIORITIES, 'priority', partial ? undefined : 'medium');
  }

  applySharedFields(body, data);

  const estimateHours = asOptionalFloat(body.estimate_hours, 'estimate_hours', {
    min: 0,
    max: 1000,
  });
  if (estimateHours !== undefined) data.estimate_hours = estimateHours;

  const sortOrder = asOptionalInteger(body.sort_order, 'sort_order', { min: 0, max: 100000 });
  if (sortOrder !== undefined && sortOrder !== null) data.sort_order = sortOrder;

  return data;
}
