const FEATURE_STATUSES = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'planned', label: 'Planned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'review', label: 'In Review' },
  { value: 'done', label: 'Done' },
];

const TASK_STATUSES = [
  { value: 'todo', label: 'To Do' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'done', label: 'Done' },
];

const PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];

const state = {
  view: 'hierarchy',
  source: null,
  tree: { features: [], standaloneTasks: [], stats: null },
  filters: { search: '', status: '', priority: '', iteration: '' },
  expandedFeatures: new Set(),
  expandedPbis: new Set(),
  initializedExpansion: false,
  drawer: null, // { kind, mode: 'create'|'edit', item, defaults }
};

const els = {
  sourceBadge: document.getElementById('source-badge'),
  statFeatures: document.getElementById('stat-features'),
  statPbis: document.getElementById('stat-pbis'),
  statTasks: document.getElementById('stat-tasks'),
  statPoints: document.getElementById('stat-points'),
  searchInput: document.getElementById('search-input'),
  statusFilter: document.getElementById('status-filter'),
  priorityFilter: document.getElementById('priority-filter'),
  iterationFilter: document.getElementById('iteration-filter'),
  clearFiltersBtn: document.getElementById('clear-filters-btn'),
  expandCollapseBtn: document.getElementById('expand-collapse-btn'),
  hierarchyView: document.getElementById('hierarchy-view'),
  boardView: document.getElementById('board-view'),
  viewHierarchyBtn: document.getElementById('view-hierarchy-btn'),
  viewBoardBtn: document.getElementById('view-board-btn'),
  newFeatureBtn: document.getElementById('new-feature-btn'),
  newPbiBtn: document.getElementById('new-pbi-btn'),
  newTaskBtn: document.getElementById('new-task-btn'),
  drawerBackdrop: document.getElementById('drawer-backdrop'),
  drawer: document.getElementById('editor-drawer'),
  drawerKindBadge: document.getElementById('drawer-kind-badge'),
  drawerTitle: document.getElementById('drawer-title'),
  drawerCloseBtn: document.getElementById('drawer-close-btn'),
  drawerCancelBtn: document.getElementById('drawer-cancel-btn'),
  drawerDeleteBtn: document.getElementById('drawer-delete-btn'),
  drawerError: document.getElementById('drawer-error'),
  editorForm: document.getElementById('editor-form'),
  editorFields: document.getElementById('editor-fields'),
  toastContainer: document.getElementById('toast-container'),
};

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(message, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  els.toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error ?? `Request failed (${res.status})`);
    err.status = res.status;
    err.details = data.details ?? null;
    throw err;
  }
  return data;
}

async function loadTree() {
  const params = new URLSearchParams();
  if (state.filters.search.trim()) params.set('search', state.filters.search.trim());
  if (state.filters.status) params.set('status', state.filters.status);
  if (state.filters.priority) params.set('priority', state.filters.priority);
  if (state.filters.iteration) params.set('iteration', state.filters.iteration);

  const query = params.toString();
  const data = await api(`/api/tree${query ? `?${query}` : ''}`);
  state.tree = data;
  if (data.source) {
    state.source = data.source;
  }

  if (!state.initializedExpansion) {
    for (const f of data.features) {
      state.expandedFeatures.add(String(f.id));
      for (const p of f.pbis) {
        state.expandedPbis.add(String(p.id));
      }
    }
    state.initializedExpansion = true;
  }

  render();
}

function renderStatusSelect(kind, id, currentStatus) {
  const list = kind === 'task' ? TASK_STATUSES : FEATURE_STATUSES;
  const options = list
    .map(
      (s) =>
        `<option value="${s.value}"${s.value === currentStatus ? ' selected' : ''}>${s.label}</option>`
    )
    .join('');
  return `<select class="status-select status-${esc(currentStatus)}" data-inline-status="${kind}" data-id="${esc(id)}" aria-label="Status">${options}</select>`;
}

function renderPriority(priority) {
  const label = priority.charAt(0).toUpperCase() + priority.slice(1);
  return `<span class="priority-dot priority-${esc(priority)}">${esc(label)}</span>`;
}

function renderWorkItemMeta(item) {
  const pills = [];
  if (item.team) {
    pills.push(`<span class="meta-pill meta-pill-team" title="Team">${esc(item.team)}</span>`);
  }
  if (item.iteration) {
    pills.push(
      `<span class="meta-pill meta-pill-iteration" title="Iteration / Sprint">${esc(item.iteration)}</span>`
    );
  }
  if (item.assignee) {
    pills.push(`<span class="meta-pill" title="Assignee">${esc(item.assignee)}</span>`);
  }
  return pills.join('');
}

function renderStats() {
  if (state.source) {
    els.sourceBadge.textContent = state.source.label ?? state.source.type;
    els.sourceBadge.className = `source-badge ${state.source.type ?? 'local'}`;
    els.sourceBadge.hidden = false;
  }

  const s = state.tree.stats;
  if (!s) return;
  els.statFeatures.textContent = `${s.features.done} / ${s.features.total}`;
  els.statPbis.textContent = `${s.pbis.done} / ${s.pbis.total}`;
  els.statTasks.textContent = `${s.tasks.done} / ${s.tasks.total}`;
  els.statPoints.textContent = `${s.pbis.storyPoints}`;

  // Sync dynamic iteration options
  const iterations = s.iterations ?? [];
  const currentIter = state.filters.iteration;
  const iterOptions = ['<option value="">All iterations</option>'].concat(
    iterations.map(
      (it) =>
        `<option value="${esc(it)}"${it === currentIter ? ' selected' : ''}>${esc(it)}</option>`
    )
  );
  els.iterationFilter.innerHTML = iterOptions.join('');

  const hasFilters = Boolean(
    state.filters.search.trim() ||
      state.filters.status ||
      state.filters.priority ||
      state.filters.iteration
  );
  els.clearFiltersBtn.hidden = !hasFilters;

  const allExpanded =
    state.tree.features.length > 0 &&
    state.tree.features.every((f) => state.expandedFeatures.has(String(f.id)));
  els.expandCollapseBtn.textContent = allExpanded ? 'Collapse all' : 'Expand all';
  els.expandCollapseBtn.hidden = state.view !== 'hierarchy';
}

function renderTaskRow(task, { standalone = false } = {}) {
  const isDone = task.status === 'done';
  return `
    <div class="task-row${standalone ? ' standalone' : ''}${isDone ? ' is-done' : ''}" data-task-id="${esc(task.id)}">
      <button type="button" class="task-check${isDone ? ' checked' : ''}" data-toggle-task="${esc(task.id)}" data-current-status="${esc(task.status)}" aria-label="${isDone ? 'Mark task as to do' : 'Mark task as done'}">
        ${isDone ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
      </button>
      <span class="key-badge key-task">${esc(task.key)}</span>
      <div class="row-main" data-edit-kind="task" data-edit-id="${esc(task.id)}">
        <span class="task-title">${esc(task.title)}</span>
      </div>
      <div class="row-meta">
        ${renderWorkItemMeta(task)}
        ${task.estimate_hours !== null && task.estimate_hours !== undefined ? `<span class="meta-pill">${task.estimate_hours}h</span>` : ''}
        ${renderPriority(task.priority)}
        ${renderStatusSelect('task', task.id, task.status)}
      </div>
    </div>
  `;
}

function renderHierarchy() {
  const { features, standaloneTasks } = state.tree;
  const hasFilters = Boolean(
    state.filters.search.trim() ||
      state.filters.status ||
      state.filters.priority ||
      state.filters.iteration
  );

  if (features.length === 0 && standaloneTasks.length === 0) {
    els.hierarchyView.innerHTML = `
      <div class="empty-state">
        <h2>${hasFilters ? 'No matching items' : 'No features yet'}</h2>
        <p>${hasFilters ? 'Try adjusting your search or filter criteria.' : 'Create your first Feature to start organizing PBIs and Tasks.'}</p>
        ${hasFilters ? '' : '<button type="button" class="btn btn-primary" data-empty-add-feature>+ Create Feature</button>'}
      </div>
    `;
    return;
  }

  const featureHtml = features
    .map((feature) => {
      const fId = String(feature.id);
      const isExpanded = hasFilters || state.expandedFeatures.has(fId);
      const taskTotal = feature.metrics.taskCount;
      const taskDone = feature.metrics.taskDoneCount;
      const pct = taskTotal > 0 ? Math.round((taskDone / taskTotal) * 100) : 0;

      const pbisHtml = isExpanded
        ? feature.pbis.length === 0
          ? `<div class="empty-children">
               <span>No PBIs under this feature yet.</span>
               <button type="button" class="btn btn-secondary btn-xs" data-add-pbi="${esc(feature.id)}">+ Add PBI</button>
             </div>`
          : `<div class="pbi-list">
              ${feature.pbis
                .map((pbi) => {
                  const pId = String(pbi.id);
                  const pbiExpanded = hasFilters || state.expandedPbis.has(pId);
                  const tasksHtml = pbiExpanded
                    ? pbi.tasks.length === 0
                      ? `<div class="empty-children task-empty">
                           <span>No tasks under this PBI yet.</span>
                           <button type="button" class="btn btn-ghost btn-xs" data-add-task="${esc(pbi.id)}">+ Add Task</button>
                         </div>`
                      : `<div class="task-list">${pbi.tasks.map((t) => renderTaskRow(t)).join('')}</div>`
                    : '';

                  return `
                    <div class="pbi-group">
                      <div class="pbi-row">
                        <button type="button" class="chevron-btn${pbiExpanded ? ' rotated' : ''}" data-toggle-pbi="${esc(pbi.id)}" aria-label="Toggle PBI">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
                        </button>
                        <span class="key-badge key-pbi">${esc(pbi.key)}</span>
                        <div class="row-main" data-edit-kind="pbi" data-edit-id="${esc(pbi.id)}">
                          <span class="pbi-title">${esc(pbi.title)}</span>
                          ${pbi.description ? `<span class="row-subtitle">${esc(pbi.description)}</span>` : ''}
                        </div>
                        <div class="row-meta">
                          ${renderWorkItemMeta(pbi)}
                          ${pbi.story_points !== null && pbi.story_points !== undefined ? `<span class="meta-pill">${pbi.story_points} pt</span>` : ''}
                          <span class="progress-label">${pbi.metrics.taskDoneCount}/${pbi.metrics.taskCount} tasks</span>
                          ${renderPriority(pbi.priority)}
                          ${renderStatusSelect('pbi', pbi.id, pbi.status)}
                          <button type="button" class="btn btn-ghost btn-xs" data-add-task="${esc(pbi.id)}">+ Task</button>
                        </div>
                      </div>
                      ${tasksHtml}
                    </div>
                  `;
                })
                .join('')}
            </div>`
        : '';

      return `
        <article class="feature-card${isExpanded ? ' expanded' : ''}">
          <div class="feature-row">
            <button type="button" class="chevron-btn${isExpanded ? ' rotated' : ''}" data-toggle-feature="${esc(feature.id)}" aria-label="Toggle feature">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
            </button>
            <span class="key-badge key-feature">${esc(feature.key)}</span>
            <div class="row-main" data-edit-kind="feature" data-edit-id="${esc(feature.id)}">
              <span class="feature-title">${esc(feature.title)}</span>
              ${feature.description ? `<span class="row-subtitle">${esc(feature.description)}</span>` : ''}
            </div>
            <div class="row-meta">
              ${renderWorkItemMeta(feature)}
              ${feature.target_date ? `<span class="meta-pill">${esc(feature.target_date)}</span>` : ''}
              <div class="progress-group" title="${pct}% of tasks completed">
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                <span class="progress-label">${taskDone}/${taskTotal}</span>
              </div>
              ${renderPriority(feature.priority)}
              ${renderStatusSelect('feature', feature.id, feature.status)}
              <button type="button" class="btn btn-secondary btn-xs" data-add-pbi="${esc(feature.id)}">+ PBI</button>
            </div>
          </div>
          ${pbisHtml}
        </article>
      `;
    })
    .join('');

  const standaloneHtml =
    standaloneTasks.length > 0
      ? `
        <section class="section-card">
          <div class="section-header">
            <h2 class="section-title">Standalone Tasks (${standaloneTasks.length})</h2>
            <button type="button" class="btn btn-ghost btn-xs" data-add-task="">+ Task</button>
          </div>
          ${standaloneTasks.map((t) => renderTaskRow(t, { standalone: true })).join('')}
        </section>
      `
      : '';

  els.hierarchyView.innerHTML = `<div class="feature-list">${featureHtml}</div>${standaloneHtml}`;
}

function collectAllTasksWithContext() {
  const result = [];
  for (const feature of state.tree.features) {
    for (const pbi of feature.pbis) {
      for (const task of pbi.tasks) {
        result.push({
          ...task,
          parentLabel: `${feature.key} / ${pbi.key} · ${pbi.title}`,
        });
      }
    }
  }
  for (const task of state.tree.standaloneTasks) {
    result.push({ ...task, parentLabel: 'Standalone task' });
  }
  return result;
}

function renderBoard() {
  const allTasks = collectAllTasksWithContext();
  const cols = TASK_STATUSES.map((statusMeta) => {
    const items = allTasks.filter((t) => t.status === statusMeta.value);
    const cards = items
      .map(
        (task) => `
          <div class="board-card" data-edit-kind="task" data-edit-id="${esc(task.id)}">
            <div class="board-card-top">
              <span class="key-badge key-task">${esc(task.key)}</span>
              ${renderPriority(task.priority)}
            </div>
            <div class="board-card-title">${esc(task.title)}</div>
            <div class="board-card-parent">${esc(task.parentLabel)}</div>
            <div class="board-card-bottom">
              <div>
                ${renderWorkItemMeta(task)}
                ${task.estimate_hours !== null && task.estimate_hours !== undefined ? `<span class="meta-pill">${task.estimate_hours}h</span>` : ''}
              </div>
              ${renderStatusSelect('task', task.id, task.status)}
            </div>
          </div>
        `
      )
      .join('');

    return `
      <div class="board-column">
        <div class="board-col-header">
          <h2 class="board-col-title">${statusMeta.label}</h2>
          <span class="board-col-count">${items.length}</span>
        </div>
        ${cards}
      </div>
    `;
  }).join('');

  els.boardView.innerHTML = `<div class="board-grid">${cols}</div>`;
}

function render() {
  renderStats();
  if (state.view === 'hierarchy') {
    els.hierarchyView.hidden = false;
    els.boardView.hidden = true;
    renderHierarchy();
  } else {
    els.hierarchyView.hidden = true;
    els.boardView.hidden = false;
    renderBoard();
  }
}

function findItem(kind, id) {
  const key = String(id);
  if (kind === 'feature') {
    return state.tree.features.find((f) => String(f.id) === key) ?? null;
  }
  if (kind === 'pbi') {
    for (const f of state.tree.features) {
      const p = f.pbis.find((x) => String(x.id) === key);
      if (p) return p;
    }
    return null;
  }
  if (kind === 'task') {
    for (const f of state.tree.features) {
      for (const p of f.pbis) {
        const t = p.tasks.find((x) => String(x.id) === key);
        if (t) return t;
      }
    }
    return state.tree.standaloneTasks.find((t) => String(t.id) === key) ?? null;
  }
  return null;
}

function clearDrawerError() {
  els.drawerError.hidden = true;
  els.drawerError.innerHTML = '';
}

function showDrawerError(err) {
  const validOptions = Array.isArray(err?.details?.validOptions) ? err.details.validOptions : [];
  const field = err?.details?.field ?? '';
  const chipsHtml =
    validOptions.length > 0 && field
      ? `<div class="option-chips">
           ${validOptions
             .map(
               (opt) =>
                 `<button type="button" class="option-chip" data-apply-option-field="${esc(field)}" data-apply-option-value="${esc(opt)}">${esc(opt)}</button>`
             )
             .join('')}
         </div>`
      : '';
  els.drawerError.innerHTML = `<div>${esc(err?.message ?? 'Save failed.')}</div>${chipsHtml}`;
  els.drawerError.hidden = false;
}

async function loadFieldOptions(field, query = '') {
  const listEl = document.getElementById(`opt-${field}`);
  if (!listEl) return;
  try {
    const params = new URLSearchParams({ field, q: query });
    const data = await api(`/api/options?${params.toString()}`);
    listEl.innerHTML = (data.options ?? [])
      .map(
        (opt) =>
          `<option value="${esc(opt.value)}">${esc(opt.meta ? `${opt.label} (${opt.meta})` : opt.label)}</option>`
      )
      .join('');
  } catch {
    // Keep typing responsive even if option lookup fails
  }
}

function openDrawer({ kind, mode, item = null, defaults = {} }) {
  state.drawer = { kind, mode, item, defaults };
  clearDrawerError();

  const kindLabel = kind === 'pbi' ? 'PBI' : kind.charAt(0).toUpperCase() + kind.slice(1);
  els.drawerKindBadge.textContent = mode === 'edit' && item?.key ? `${kindLabel} · ${item.key}` : kindLabel;
  els.drawerKindBadge.className = `kind-pill ${kind}`;
  els.drawerTitle.textContent = mode === 'edit' ? `Edit ${kindLabel}` : `New ${kindLabel}`;
  els.drawerDeleteBtn.hidden = mode !== 'edit';

  const v = (key, fallback = '') => (mode === 'edit' ? item?.[key] ?? fallback : defaults[key] ?? fallback);
  const statusList = kind === 'task' ? TASK_STATUSES : FEATURE_STATUSES;
  const defaultStatus = kind === 'task' ? 'todo' : 'backlog';

  const statusOptions = statusList
    .map(
      (s) =>
        `<option value="${s.value}"${s.value === v('status', defaultStatus) ? ' selected' : ''}>${s.label}</option>`
    )
    .join('');

  const priorityOptions = PRIORITIES.map(
    (p) =>
      `<option value="${p.value}"${p.value === v('priority', 'medium') ? ' selected' : ''}>${p.label}</option>`
  ).join('');

  let extraFields = '';

  if (kind === 'feature') {
    extraFields = `
      <div class="field">
        <label for="f-target-date">Target date</label>
        <input id="f-target-date" name="target_date" type="date" value="${esc(v('target_date'))}" />
      </div>
    `;
  } else if (kind === 'pbi') {
    const featureOptions = state.tree.features
      .map(
        (f) =>
          `<option value="${esc(f.id)}"${String(v('feature_id')) === String(f.id) ? ' selected' : ''}>${esc(f.key)} — ${esc(f.title)}</option>`
      )
      .join('');
    extraFields = `
      <div class="field">
        <label for="f-feature-id">Parent feature</label>
        <select id="f-feature-id" name="feature_id" required>
          ${featureOptions}
        </select>
      </div>
      <div class="field">
        <label for="f-acceptance">Acceptance criteria</label>
        <textarea id="f-acceptance" name="acceptance_criteria" placeholder="- Given ... when ... then ...">${esc(v('acceptance_criteria'))}</textarea>
      </div>
      <div class="field">
        <label for="f-story-points">Story points</label>
        <input id="f-story-points" name="story_points" type="number" min="0" max="200" step="1" value="${esc(v('story_points'))}" placeholder="e.g. 3" />
      </div>
    `;
  } else if (kind === 'task') {
    const pbiOptions = [
      `<option value=""${v('pbi_id') === '' || v('pbi_id') === null ? ' selected' : ''}>None (standalone task)</option>`,
    ];
    for (const f of state.tree.features) {
      for (const p of f.pbis) {
        pbiOptions.push(
          `<option value="${esc(p.id)}"${String(v('pbi_id')) === String(p.id) ? ' selected' : ''}>${esc(f.key)} / ${esc(p.key)} — ${esc(p.title)}</option>`
        );
      }
    }
    extraFields = `
      <div class="field">
        <label for="f-pbi-id">Parent PBI</label>
        <select id="f-pbi-id" name="pbi_id">
          ${pbiOptions.join('')}
        </select>
      </div>
      <div class="field">
        <label for="f-estimate">Estimate (hours)</label>
        <input id="f-estimate" name="estimate_hours" type="number" min="0" max="1000" step="0.5" value="${esc(v('estimate_hours'))}" placeholder="e.g. 2.5" />
      </div>
    `;
  }

  els.editorFields.innerHTML = `
    <div class="field">
      <label for="f-title">Title</label>
      <input id="f-title" name="title" type="text" required maxlength="180" value="${esc(v('title'))}" placeholder="Short, clear summary" />
    </div>
    <div class="field">
      <label for="f-description">Description</label>
      <textarea id="f-description" name="description" placeholder="Optional context or notes">${esc(v('description'))}</textarea>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="f-status">Status</label>
        <select id="f-status" name="status">${statusOptions}</select>
      </div>
      <div class="field">
        <label for="f-priority">Priority</label>
        <select id="f-priority" name="priority">${priorityOptions}</select>
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="f-assignee">Assignee</label>
        <input id="f-assignee" name="assignee" type="text" list="opt-assignee" data-option-field="assignee" autocomplete="off" maxlength="120" value="${esc(v('assignee'))}" placeholder="Search or enter..." />
        <datalist id="opt-assignee"></datalist>
      </div>
      <div class="field">
        <label for="f-team">Team</label>
        <input id="f-team" name="team" type="text" list="opt-team" data-option-field="team" autocomplete="off" maxlength="120" value="${esc(v('team'))}" placeholder="Search or enter..." />
        <datalist id="opt-team"></datalist>
      </div>
    </div>
    <div class="field">
      <label for="f-iteration">Iteration / Sprint</label>
      <input id="f-iteration" name="iteration" type="text" list="opt-iteration" data-option-field="iteration" autocomplete="off" maxlength="120" value="${esc(v('iteration'))}" placeholder="Search or enter..." />
      <datalist id="opt-iteration"></datalist>
    </div>
    ${extraFields}
  `;

  els.drawerBackdrop.hidden = false;
  els.drawer.classList.add('open');
  els.drawer.setAttribute('aria-hidden', 'false');
  document.getElementById('f-title')?.focus();

  void loadFieldOptions('assignee', '');
  void loadFieldOptions('team', '');
  void loadFieldOptions('iteration', '');
}

function closeDrawer() {
  state.drawer = null;
  clearDrawerError();
  els.drawer.classList.remove('open');
  els.drawer.setAttribute('aria-hidden', 'true');
  els.drawerBackdrop.hidden = true;
}

function endpointFor(kind, id = null) {
  const base = kind === 'feature' ? '/api/features' : kind === 'pbi' ? '/api/pbis' : '/api/tasks';
  return id === null ? base : `${base}/${encodeURIComponent(id)}`;
}

async function handleFormSubmit(event) {
  event.preventDefault();
  if (!state.drawer) return;
  clearDrawerError();

  const { kind, mode, item } = state.drawer;
  const fd = new FormData(els.editorForm);
  const payload = Object.fromEntries(fd.entries());

  if (kind === 'pbi') {
    payload.story_points = payload.story_points === '' ? null : Number(payload.story_points);
  }
  if (kind === 'task') {
    payload.pbi_id = payload.pbi_id === '' ? null : payload.pbi_id;
    payload.estimate_hours = payload.estimate_hours === '' ? null : Number(payload.estimate_hours);
  }
  if (kind === 'feature') {
    payload.target_date = payload.target_date === '' ? null : payload.target_date;
  }

  try {
    if (mode === 'create') {
      const res = await api(endpointFor(kind), {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (kind === 'feature' && res.feature?.id !== undefined) {
        state.expandedFeatures.add(String(res.feature.id));
      } else if (kind === 'pbi' && res.pbi?.id !== undefined) {
        state.expandedFeatures.add(String(res.pbi.feature_id));
        state.expandedPbis.add(String(res.pbi.id));
      } else if (kind === 'task' && res.task?.pbi_id) {
        state.expandedPbis.add(String(res.task.pbi_id));
      }
      showToast(`Created ${kind === 'pbi' ? 'PBI' : kind}.`);
    } else {
      await api(endpointFor(kind, item.id), {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      showToast(`Updated ${item.key ?? kind}.`);
    }
    closeDrawer();
    await loadTree();
  } catch (err) {
    showDrawerError(err);
    showToast(err.message, true);
  }
}

async function handleDelete() {
  if (!state.drawer || state.drawer.mode !== 'edit') return;
  const { kind, item } = state.drawer;
  const warning =
    kind === 'feature'
      ? `Delete ${item.key} ("${item.title}") and all of its PBIs and Tasks?`
      : kind === 'pbi'
        ? `Delete ${item.key} ("${item.title}") and all of its Tasks?`
        : `Delete ${item.key} ("${item.title}")?`;

  if (!window.confirm(warning)) return;

  try {
    await api(endpointFor(kind, item.id), { method: 'DELETE' });
    showToast(`Deleted ${item.key}.`);
    closeDrawer();
    await loadTree();
  } catch (err) {
    showDrawerError(err);
    showToast(err.message, true);
  }
}

// Event bindings
els.viewHierarchyBtn.addEventListener('click', () => {
  state.view = 'hierarchy';
  els.viewHierarchyBtn.classList.add('active');
  els.viewBoardBtn.classList.remove('active');
  render();
});

els.viewBoardBtn.addEventListener('click', () => {
  state.view = 'board';
  els.viewBoardBtn.classList.add('active');
  els.viewHierarchyBtn.classList.remove('active');
  render();
});

els.newFeatureBtn.addEventListener('click', () => {
  openDrawer({ kind: 'feature', mode: 'create' });
});

els.newPbiBtn.addEventListener('click', () => {
  if (state.tree.features.length === 0) {
    showToast('Create a Feature first before adding a PBI.', true);
    openDrawer({ kind: 'feature', mode: 'create' });
    return;
  }
  openDrawer({
    kind: 'pbi',
    mode: 'create',
    defaults: { feature_id: state.tree.features[0].id },
  });
});

els.newTaskBtn.addEventListener('click', () => {
  let defaultPbiId = '';
  for (const f of state.tree.features) {
    if (f.pbis.length > 0) {
      defaultPbiId = f.pbis[0].id;
      break;
    }
  }
  openDrawer({ kind: 'task', mode: 'create', defaults: { pbi_id: defaultPbiId } });
});

let searchTimer;
els.searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.filters.search = els.searchInput.value;
    loadTree().catch((err) => showToast(err.message, true));
  }, 150);
});

els.statusFilter.addEventListener('change', () => {
  state.filters.status = els.statusFilter.value;
  loadTree().catch((err) => showToast(err.message, true));
});

els.priorityFilter.addEventListener('change', () => {
  state.filters.priority = els.priorityFilter.value;
  loadTree().catch((err) => showToast(err.message, true));
});

els.iterationFilter.addEventListener('change', () => {
  state.filters.iteration = els.iterationFilter.value;
  loadTree().catch((err) => showToast(err.message, true));
});

els.clearFiltersBtn.addEventListener('click', () => {
  state.filters = { search: '', status: '', priority: '', iteration: '' };
  els.searchInput.value = '';
  els.statusFilter.value = '';
  els.priorityFilter.value = '';
  els.iterationFilter.value = '';
  loadTree().catch((err) => showToast(err.message, true));
});

els.expandCollapseBtn.addEventListener('click', () => {
  const allExpanded =
    state.tree.features.length > 0 &&
    state.tree.features.every((f) => state.expandedFeatures.has(String(f.id)));
  if (allExpanded) {
    state.expandedFeatures.clear();
    state.expandedPbis.clear();
  } else {
    for (const f of state.tree.features) {
      state.expandedFeatures.add(String(f.id));
      for (const p of f.pbis) {
        state.expandedPbis.add(String(p.id));
      }
    }
  }
  render();
});

els.drawerCloseBtn.addEventListener('click', closeDrawer);
els.drawerCancelBtn.addEventListener('click', closeDrawer);
els.drawerBackdrop.addEventListener('click', closeDrawer);
els.drawerDeleteBtn.addEventListener('click', handleDelete);
els.editorForm.addEventListener('submit', handleFormSubmit);

const optionTimers = {};
els.editorFields.addEventListener('input', (event) => {
  const input = event.target.closest('[data-option-field]');
  if (!input) return;
  const field = input.dataset.optionField;
  clearTimeout(optionTimers[field]);
  optionTimers[field] = setTimeout(() => {
    void loadFieldOptions(field, input.value.trim());
  }, 180);
});

els.drawerError.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-apply-option-field]');
  if (!chip) return;
  const field = chip.dataset.applyOptionField;
  const value = chip.dataset.applyOptionValue;
  const target = els.editorForm.elements[field];
  if (target) {
    target.value = value;
    target.focus();
  }
  clearDrawerError();
});

document.getElementById('main-content').addEventListener('click', async (event) => {
  const emptyAdd = event.target.closest('[data-empty-add-feature]');
  if (emptyAdd) {
    openDrawer({ kind: 'feature', mode: 'create' });
    return;
  }

  const toggleFeature = event.target.closest('[data-toggle-feature]');
  if (toggleFeature) {
    const id = String(toggleFeature.dataset.toggleFeature);
    if (state.expandedFeatures.has(id)) state.expandedFeatures.delete(id);
    else state.expandedFeatures.add(id);
    render();
    return;
  }

  const togglePbi = event.target.closest('[data-toggle-pbi]');
  if (togglePbi) {
    const id = String(togglePbi.dataset.togglePbi);
    if (state.expandedPbis.has(id)) state.expandedPbis.delete(id);
    else state.expandedPbis.add(id);
    render();
    return;
  }

  const addPbiBtn = event.target.closest('[data-add-pbi]');
  if (addPbiBtn) {
    openDrawer({
      kind: 'pbi',
      mode: 'create',
      defaults: { feature_id: addPbiBtn.dataset.addPbi },
    });
    return;
  }

  const addTaskBtn = event.target.closest('[data-add-task]');
  if (addTaskBtn) {
    openDrawer({
      kind: 'task',
      mode: 'create',
      defaults: { pbi_id: addTaskBtn.dataset.addTask },
    });
    return;
  }

  const toggleTask = event.target.closest('[data-toggle-task]');
  if (toggleTask) {
    const id = toggleTask.dataset.toggleTask;
    const nextStatus = toggleTask.dataset.currentStatus === 'done' ? 'todo' : 'done';
    try {
      await api(`/api/tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadTree();
    } catch (err) {
      showToast(err.message, true);
    }
    return;
  }

  if (event.target.closest('[data-inline-status]')) {
    return;
  }

  const editTarget = event.target.closest('[data-edit-kind]');
  if (editTarget) {
    const kind = editTarget.dataset.editKind;
    const item = findItem(kind, editTarget.dataset.editId);
    if (item) {
      openDrawer({ kind, mode: 'edit', item });
    }
  }
});

document.getElementById('main-content').addEventListener('change', async (event) => {
  const select = event.target.closest('[data-inline-status]');
  if (!select) return;
  const kind = select.dataset.inlineStatus;
  const id = select.dataset.id;
  const status = select.value;
  try {
    await api(endpointFor(kind, id), {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadTree();
  } catch (err) {
    showToast(err.message, true);
    await loadTree();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.drawer) {
    closeDrawer();
  } else if (
    event.key === '/' &&
    document.activeElement?.tagName !== 'INPUT' &&
    document.activeElement?.tagName !== 'TEXTAREA' &&
    document.activeElement?.tagName !== 'SELECT'
  ) {
    event.preventDefault();
    els.searchInput.focus();
  }
});

// Boot
loadTree().catch((err) => {
  els.hierarchyView.innerHTML = `<div class="empty-state"><h2>Failed to load workspace</h2><p>${esc(err.message)}</p></div>`;
});
