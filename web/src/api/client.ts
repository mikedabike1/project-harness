import type {
  ApiError,
  ClaudeSessionSnapshot,
  ClaudeSessionSummary,
  FieldOption,
  FilterState,
  TaskStatus,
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

export async function fetchWorkspaceTree(filters: FilterState): Promise<TreeResponse> {
  const params = new URLSearchParams();
  if (filters.search.trim()) params.set('search', filters.search.trim());
  if (filters.status) params.set('status', filters.status);
  if (filters.priority) params.set('priority', filters.priority);
  if (filters.iteration) params.set('iteration', filters.iteration);
  const query = params.toString();
  return apiRequest<TreeResponse>(`/api/tree${query ? `?${query}` : ''}`);
}

export async function fetchFieldOptions(field: string, query = ''): Promise<FieldOption[]> {
  const params = new URLSearchParams({ field, q: query });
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

export async function fetchClaudeSessions(): Promise<ClaudeSessionSummary[]> {
  const data = await apiRequest<{ sessions?: ClaudeSessionSummary[] }>('/api/claude/sessions');
  return data.sessions ?? [];
}

export async function fetchClaudeSessionSnapshot(
  taskId: number | string
): Promise<ClaudeSessionSnapshot> {
  return apiRequest<ClaudeSessionSnapshot>(
    `/api/claude/sessions/${encodeURIComponent(String(taskId))}`
  );
}

export async function startClaudeSession(
  taskId: number | string,
  options: { forceFresh?: boolean; stage?: TaskStatus } = {}
): Promise<ClaudeSessionSummary> {
  const data = await apiRequest<{ session: ClaudeSessionSummary }>(
    `/api/claude/sessions/${encodeURIComponent(String(taskId))}/start`,
    {
      method: 'POST',
      body: JSON.stringify(options),
    }
  );
  return data.session;
}

export async function sendClaudeInput(taskId: number | string, data: string): Promise<void> {
  await apiRequest(`/api/claude/sessions/${encodeURIComponent(String(taskId))}/input`, {
    method: 'POST',
    body: JSON.stringify({ data }),
  });
}

export async function resizeClaudeSession(
  taskId: number | string,
  cols: number,
  rows: number
): Promise<void> {
  await apiRequest(`/api/claude/sessions/${encodeURIComponent(String(taskId))}/resize`, {
    method: 'POST',
    body: JSON.stringify({ cols, rows }),
  });
}

export async function stopClaudeSession(
  taskId: number | string
): Promise<ClaudeSessionSummary | null> {
  const data = await apiRequest<{ session: ClaudeSessionSummary | null }>(
    `/api/claude/sessions/${encodeURIComponent(String(taskId))}/stop`,
    { method: 'POST' }
  );
  return data.session;
}
