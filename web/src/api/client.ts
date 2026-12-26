import type {
  ApiError,
  CommentItem,
  FieldOption,
  FilterState,
  IssueLinkItem,
  TreeResponse,
  WorkItemKind,
} from '../types/domain';

export function endpointFor(kind: WorkItemKind, id: number | string | null = null): string {
  const base = kind === 'feature' ? '/api/features' : kind === 'pbi' ? '/api/pbis' : '/api/tasks';
  return id === null ? base : `${base}/${encodeURIComponent(String(id))}`;
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error ?? `Request failed (${res.status})`) as ApiError;
    err.status = res.status;
    err.details = data.details ?? null;
    throw err;
  }
  return data as T;
}

export async function fetchWorkspaceTree(
  filters: FilterState,
  { refresh = false }: { refresh?: boolean } = {}
): Promise<TreeResponse> {
  const params = new URLSearchParams();
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.status) params.set('status', filters.status);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.iteration) params.set('iteration', filters.iteration);
  if (filters.assignee) params.set('assignee', filters.assignee);
  if (filters.team) params.set('team', filters.team);
  if (filters.label) params.set('label', filters.label);
  if (refresh) params.set('refresh', '1');
  const query = params.toString();
  return apiRequest<TreeResponse>(`/api/tree${query ? `?${query}` : ''}`);
}

export async function fetchFieldOptions(
  field: string,
  query = '',
  { kind, id }: { kind?: WorkItemKind | string; id?: number | string } = {}
): Promise<FieldOption[]> {
  const params = new URLSearchParams({ field, q: query });
  if (kind) params.set('kind', String(kind));
  if (id !== undefined && id !== null && id !== '') params.set('id', String(id));
  const data = await apiRequest<{ options?: FieldOption[] }>(`/api/options?${params.toString()}`);
  return data.options ?? [];
}

export async function createWorkItem(kind: WorkItemKind, payload: Record<string, unknown>) {
  return apiRequest(endpointFor(kind), {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateWorkItem(
  kind: WorkItemKind,
  id: number | string,
  payload: Record<string, unknown>
) {
  return apiRequest(endpointFor(kind, id), {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteWorkItem(kind: WorkItemKind, id: number | string) {
  return apiRequest(endpointFor(kind, id), { method: 'DELETE' });
}

export async function fetchComments(
  kind: WorkItemKind,
  id: number | string
): Promise<CommentItem[]> {
  const data = await apiRequest<{ comments?: CommentItem[] }>(`${endpointFor(kind, id)}/comments`);
  return data.comments ?? [];
}

export async function addComment(
  kind: WorkItemKind,
  id: number | string,
  body: string
): Promise<CommentItem> {
  const data = await apiRequest<{ comment: CommentItem }>(`${endpointFor(kind, id)}/comments`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  });
  return data.comment;
}

export async function fetchIssueLinks(
  kind: WorkItemKind,
  id: number | string
): Promise<IssueLinkItem[]> {
  const data = await apiRequest<{ links?: IssueLinkItem[] }>(`${endpointFor(kind, id)}/links`);
  return data.links ?? [];
}

export async function addIssueLink(
  kind: WorkItemKind,
  id: number | string,
  payload: { targetKey: string; type: string }
): Promise<IssueLinkItem> {
  const data = await apiRequest<{ link: IssueLinkItem }>(`${endpointFor(kind, id)}/links`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.link;
}

export async function removeIssueLink(
  kind: WorkItemKind,
  id: number | string,
  linkId: string
): Promise<void> {
  await apiRequest(`${endpointFor(kind, id)}/links/${encodeURIComponent(linkId)}`, {
    method: 'DELETE',
  });
}
