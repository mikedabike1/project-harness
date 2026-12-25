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
  drillLevel: 0, // 0: features, 1: pbis, 2: tasks
  selectedFeatureId: null,
  selectedPbiId: null,
  expandedTile: null, // { kind, id, stage: 'summary' | 'full', descriptionDraft?: string }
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

  // Keep drill-in selection valid after deletes or filters
  if (state.selectedFeatureId !== null) {
    const feat = state.tree.features.find((f) => String(f.id) === String(state.selectedFeatureId));
    if (!feat) {
      state.selectedFeatureId = null;
      state.selectedPbiId = null;
      state.drillLevel = 0;
    } else if (state.selectedPbiId !== null) {
      const pbi = feat.pbis.find((p) => String(p.id) === String(state.selectedPbiId));
      if (!pbi) {
        state.selectedPbiId = null;
        if (state.drillLevel > 1) state.drillLevel = 1;
      }
    }
  } else {
    state.drillLevel = 0;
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

function renderWorkItemMeta(item, { team = true, iteration = true, assignee = true } = {}) {
  const pills = [];
  if (team && item.team) {
    pills.push(`<span class="meta-pill meta-pill-team" title="Team">${esc(item.team)}</span>`);
  }
  if (iteration && item.iteration) {
    pills.push(
      `<span class="meta-pill meta-pill-iteration" title="Iteration / Sprint">${esc(item.iteration)}</span>`
    );
  }
  if (assignee && item.assignee) {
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
}

const ARROW_RIGHT_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

const ARROW_LEFT_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

function ensureDrillShell() {
  let track = els.hierarchyView.querySelector('.drill-track');
  if (!track) {
    els.hierarchyView.innerHTML = `
      <div class="drill-viewport">
        <div class="drill-track">
          <section class="drill-panel" id="drill-panel-features" aria-label="Features"></section>
          <section class="drill-panel" id="drill-panel-pbis" aria-label="PBIs"></section>
          <section class="drill-panel" id="drill-panel-tasks" aria-label="Tasks"></section>
        </div>
      </div>
    `;
    track = els.hierarchyView.querySelector('.drill-track');
  }
  return {
    track,
    featuresPanel: document.getElementById('drill-panel-features'),
    pbisPanel: document.getElementById('drill-panel-pbis'),
    tasksPanel: document.getElementById('drill-panel-tasks'),
  };
}

function isTileExpanded(kind, id) {
  return (
    state.expandedTile !== null &&
    state.expandedTile.kind === kind &&
    String(state.expandedTile.id) === String(id)
  );
}

function getTileStage(kind, id) {
  if (!isTileExpanded(kind, id)) return null;
  return state.expandedTile.stage ?? 'summary';
}

const CHEVRON_DOWN_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

function sizeTextarea(ta, { minHeight = 52, maxHeight = Infinity } = {}) {
  ta.style.height = 'auto';
  const needed = Math.max(minHeight, ta.scrollHeight);
  if (needed > maxHeight) {
    ta.style.height = `${maxHeight}px`;
    ta.style.overflowY = 'auto';
  } else {
    ta.style.height = `${needed}px`;
    ta.style.overflowY = 'hidden';
  }
}

function autoSizeTextareas(root = document) {
  const maxDescHeight = Math.floor(window.innerHeight * 0.75);
  for (const ta of root.querySelectorAll('[data-summary-textarea]')) {
    sizeTextarea(ta, { minHeight: 52, maxHeight: Infinity });
  }
  for (const ta of root.querySelectorAll('.inline-editor-form textarea[name="description"]')) {
    sizeTextarea(ta, { minHeight: 84, maxHeight: maxDescHeight });
  }
}

function renderInlineEditor(kind, item, { isBoard = false } = {}) {
  const stage = getTileStage(kind, item.id);
  const currentDesc =
    state.expandedTile?.descriptionDraft !== undefined
      ? state.expandedTile.descriptionDraft
      : item.description ?? '';

  if (stage === 'summary') {
    const isDirty = currentDesc !== (item.description ?? '');
    const inner = `
      <div class="tile-summary" data-inline-container>
        <form class="tile-summary-body" data-summary-form data-kind="${esc(kind)}" data-id="${esc(item.id)}">
          <textarea
            class="tile-summary-textarea"
            name="description"
            data-summary-textarea
            data-original-desc="${esc(item.description ?? '')}"
            placeholder="Add a description..."
            aria-label="Description"
          >${esc(currentDesc)}</textarea>
          <div class="tile-summary-actions" data-summary-actions${isDirty ? '' : ' hidden'}>
            <span class="tile-summary-status dirty">Unsaved changes</span>
            <button type="button" class="btn btn-secondary btn-xs" data-summary-revert>Revert</button>
            <button type="submit" class="btn btn-primary btn-xs">Save</button>
          </div>
        </form>
        <button type="button" class="tile-more-btn" data-inline-more data-kind="${esc(kind)}" data-id="${esc(item.id)}" aria-label="Show more details and fields">
          <span>More</span>
          ${CHEVRON_DOWN_ICON}
        </button>
      </div>
    `;
    return isBoard ? `<div class="board-card-detail" data-inline-container>${inner}</div>` : inner;
  }

  const wrapperClass = isBoard ? 'board-card-detail' : 'tile-detail';
  const draftItem =
    state.expandedTile?.descriptionDraft !== undefined
      ? { ...item, description: state.expandedTile.descriptionDraft }
      : item;
  const fieldsHtml = buildFieldsHtml({
    kind,
    mode: 'edit',
    item: draftItem,
    prefix: 'inline',
  });
  return `
    <div class="${wrapperClass}" data-inline-container>
      <form class="inline-editor-form" data-inline-form data-kind="${esc(kind)}" data-id="${esc(item.id)}">
        <div class="inline-error" data-inline-error role="alert" hidden></div>
        <div class="inline-editor-grid">
          ${fieldsHtml}
        </div>
        <div class="inline-footer">
          <button type="button" class="btn btn-danger btn-xs" data-inline-delete data-kind="${esc(kind)}" data-id="${esc(item.id)}">Delete</button>
          <div class="inline-footer-right">
            <button type="button" class="btn btn-secondary btn-xs" data-inline-cancel>Cancel</button>
            <button type="submit" class="btn btn-primary btn-xs">Save</button>
          </div>
        </div>
      </form>
    </div>
  `;
}

const DRAG_HANDLE_HTML = `<span class="drag-handle" title="Drag to reorder" aria-hidden="true">
  <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
    <circle cx="3.5" cy="3" r="1.25"/><circle cx="8.5" cy="3" r="1.25"/>
    <circle cx="3.5" cy="8" r="1.25"/><circle cx="8.5" cy="8" r="1.25"/>
    <circle cx="3.5" cy="13" r="1.25"/><circle cx="8.5" cy="13" r="1.25"/>
  </svg>
</span>`;

function firstSentence(text) {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^.*?[.!?](?=\s|$)/);
  return match ? match[0] : cleaned;
}

function renderTaskTile(task, { standalone = false } = {}) {
  const isDone = task.status === 'done';
  const expanded = isTileExpanded('task', task.id);
  const scope = standalone ? 'standalone-tasks' : `tasks:${task.pbi_id}`;
  const previewDesc = firstSentence(task.description);
  return `
    <article class="drill-tile${isDone ? ' is-done' : ''}${standalone ? ' standalone' : ''}${expanded ? ' expanded' : ''}" draggable="${!expanded}" data-drag-kind="task" data-drag-scope="${esc(scope)}" data-drag-id="${esc(task.id)}" data-task-id="${esc(task.id)}">
      <div class="tile-header-row">
        <div class="tile-body" data-edit-kind="task" data-edit-id="${esc(task.id)}" aria-expanded="${expanded}">
          <div class="tile-top-row">
            ${DRAG_HANDLE_HTML}
            <button type="button" class="task-check${isDone ? ' checked' : ''}" data-toggle-task="${esc(task.id)}" data-current-status="${esc(task.status)}" aria-label="${isDone ? 'Mark task as to do' : 'Mark task as done'}">
              ${isDone ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}
            </button>
            <div class="tile-main">
              <div class="tile-title-row">
                <span class="key-badge key-task">${esc(task.key)}</span>
                <span class="task-title">${esc(task.title)}</span>
              </div>
            </div>
          </div>
          <div class="tile-meta-row">
            <div class="row-meta">
              ${renderWorkItemMeta(task, { team: false, iteration: false, assignee: true })}
              ${task.estimate_hours !== null && task.estimate_hours !== undefined ? `<span class="meta-pill">${task.estimate_hours}h</span>` : ''}
              ${renderStatusSelect('task', task.id, task.status)}
            </div>
          </div>
          ${!expanded && previewDesc ? `<span class="tile-description">${esc(previewDesc)}</span>` : ''}
        </div>
      </div>
      ${expanded ? renderInlineEditor('task', task) : ''}
    </article>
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

  const { track, featuresPanel, pbisPanel, tasksPanel } = ensureDrillShell();

  // Level 0: Features
  const featuresHeader = `
    <div class="drill-header">
      <div class="drill-header-left">
        <div class="drill-title-group">
          <span class="drill-level-label">Level 1 of 3</span>
          <h2 class="drill-heading">Features</h2>
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-xs" data-empty-add-feature>+ Feature</button>
    </div>
  `;

  let featuresBody = '';
  if (features.length === 0) {
    featuresBody = `
      <div class="empty-state">
        <h2>${hasFilters ? 'No matching features' : 'No features yet'}</h2>
        <p>${hasFilters ? 'Try adjusting your search or filter criteria.' : 'Create your first Feature to start organizing PBIs and Tasks.'}</p>
        ${hasFilters ? '' : '<button type="button" class="btn btn-primary" data-empty-add-feature>+ Create Feature</button>'}
      </div>
    `;
  } else {
    featuresBody = `<div class="tile-list">${features
      .map((feature) => {
        const pbiCount = feature.pbis.length;
        const taskTotal = feature.metrics.taskCount;
        const taskDone = feature.metrics.taskDoneCount;
        const pct = taskTotal > 0 ? Math.round((taskDone / taskTotal) * 100) : 0;
        const pbiLabel = `${pbiCount} ${pbiCount === 1 ? 'PBI' : 'PBIs'}`;
        const expanded = isTileExpanded('feature', feature.id);
        const previewDesc = firstSentence(feature.description);

        return `
          <article class="drill-tile${expanded ? ' expanded' : ''}" draggable="${!expanded}" data-drag-kind="feature" data-drag-scope="features" data-drag-id="${esc(feature.id)}">
            <div class="tile-header-row">
              <div class="tile-body" data-edit-kind="feature" data-edit-id="${esc(feature.id)}" aria-expanded="${expanded}">
                <div class="tile-top-row">
                  ${DRAG_HANDLE_HTML}
                  <div class="tile-main">
                    <div class="tile-title-row">
                      <span class="key-badge key-feature">${esc(feature.key)}</span>
                      <span class="feature-title">${esc(feature.title)}</span>
                    </div>
                  </div>
                </div>
                <div class="tile-meta-row">
                  <div class="row-meta">
                    ${renderWorkItemMeta(feature, { team: true, iteration: false, assignee: false })}
                    ${feature.target_date ? `<span class="meta-pill">${esc(feature.target_date)}</span>` : ''}
                    <div class="progress-group" title="${pct}% of tasks completed">
                      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                      <span class="progress-label">${taskDone}/${taskTotal}</span>
                    </div>
                    ${renderStatusSelect('feature', feature.id, feature.status)}
                  </div>
                </div>
                ${!expanded && previewDesc ? `<span class="tile-description">${esc(previewDesc)}</span>` : ''}
              </div>
              <button type="button" class="tile-arrow-btn" data-drill-feature="${esc(feature.id)}" aria-label="View PBIs for ${esc(feature.title)}">
                <span class="tile-arrow-count">${esc(pbiLabel)}</span>
                ${ARROW_RIGHT_ICON}
              </button>
            </div>
            ${expanded ? renderInlineEditor('feature', feature) : ''}
          </article>
        `;
      })
      .join('')}</div>`;
  }

  const standaloneHtml =
    standaloneTasks.length > 0
      ? `
        <section class="section-card">
          <div class="section-header">
            <h2 class="section-title">Standalone Tasks (${standaloneTasks.length})</h2>
            <button type="button" class="btn btn-ghost btn-xs" data-add-task="">+ Task</button>
          </div>
          <div class="tile-list" style="padding:10px;">
            ${standaloneTasks.map((t) => renderTaskTile(t, { standalone: true })).join('')}
          </div>
        </section>
      `
      : '';

  featuresPanel.innerHTML = `${featuresHeader}${featuresBody}${standaloneHtml}`;

  // Level 1: PBIs for selected Feature
  const activeFeature =
    state.selectedFeatureId !== null
      ? features.find((f) => String(f.id) === String(state.selectedFeatureId)) ?? null
      : null;

  if (!activeFeature) {
    pbisPanel.innerHTML = `
      <div class="drill-header">
        <div class="drill-header-left">
          <div class="drill-title-group">
            <span class="drill-level-label">Level 2 of 3</span>
            <h2 class="drill-heading">PBIs</h2>
          </div>
        </div>
      </div>
      <div class="empty-state">
        <h2>Select a Feature</h2>
        <p>Choose a feature and click the arrow on its right side to view its PBIs.</p>
      </div>
    `;
  } else {
    const pbisBody =
      activeFeature.pbis.length === 0
        ? `
          <div class="empty-state">
            <h2>No PBIs yet</h2>
            <p>Add a Product Backlog Item under ${esc(activeFeature.key)} — ${esc(activeFeature.title)}.</p>
            <button type="button" class="btn btn-primary" data-add-pbi="${esc(activeFeature.id)}">+ Add PBI</button>
          </div>
        `
        : `<div class="tile-list">${activeFeature.pbis
            .map((pbi) => {
              const taskCount = pbi.tasks.length;
              const taskDone = pbi.metrics.taskDoneCount;
              const pct = taskCount > 0 ? Math.round((taskDone / taskCount) * 100) : 0;
              const taskLabel = `${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}`;
              const expanded = isTileExpanded('pbi', pbi.id);
              const previewDesc = firstSentence(pbi.description);

              return `
                <article class="drill-tile${expanded ? ' expanded' : ''}" draggable="${!expanded}" data-drag-kind="pbi" data-drag-scope="pbi:${esc(activeFeature.id)}" data-drag-id="${esc(pbi.id)}">
                  <div class="tile-header-row">
                    <div class="tile-body" data-edit-kind="pbi" data-edit-id="${esc(pbi.id)}" aria-expanded="${expanded}">
                      <div class="tile-top-row">
                        ${DRAG_HANDLE_HTML}
                        <div class="tile-main">
                          <div class="tile-title-row">
                            <span class="key-badge key-pbi">${esc(pbi.key)}</span>
                            <span class="pbi-title">${esc(pbi.title)}</span>
                          </div>
                        </div>
                      </div>
                      <div class="tile-meta-row">
                        <div class="row-meta">
                          ${renderWorkItemMeta(pbi, { team: false, iteration: true, assignee: true })}
                          ${pbi.story_points !== null && pbi.story_points !== undefined ? `<span class="meta-pill">${pbi.story_points} pt</span>` : ''}
                          <div class="progress-group" title="${pct}% of tasks completed">
                            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                            <span class="progress-label">${taskDone}/${taskCount}</span>
                          </div>
                          ${renderPriority(pbi.priority)}
                          ${renderStatusSelect('pbi', pbi.id, pbi.status)}
                        </div>
                      </div>
                      ${!expanded && previewDesc ? `<span class="tile-description">${esc(previewDesc)}</span>` : ''}
                    </div>
                    <button type="button" class="tile-arrow-btn" data-drill-pbi="${esc(pbi.id)}" aria-label="View tasks for ${esc(pbi.title)}">
                      <span class="tile-arrow-count">${esc(taskLabel)}</span>
                      ${ARROW_RIGHT_ICON}
                    </button>
                  </div>
                  ${expanded ? renderInlineEditor('pbi', pbi) : ''}
                </article>
              `;
            })
            .join('')}</div>`;

    pbisPanel.innerHTML = `
      <div class="drill-header">
        <div class="drill-header-left">
          <div class="drill-title-group">
            <div class="drill-breadcrumbs">
              <button type="button" class="crumb-btn" data-drill-back="0">Features</button>
              <span class="crumb-sep">/</span>
              <span class="crumb-current">${esc(activeFeature.key)}</span>
            </div>
            <h2 class="drill-heading">${esc(activeFeature.title)}</h2>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-xs" data-add-pbi="${esc(activeFeature.id)}">+ PBI</button>
      </div>
      <div class="drill-split">
        <button type="button" class="drill-side-back" data-drill-back="0" aria-label="Back to Features" title="Back to Features">
          ${ARROW_LEFT_ICON}
        </button>
        <div class="drill-split-content">
          ${pbisBody}
        </div>
      </div>
    `;
  }

  // Level 2: Tasks for selected PBI
  const activePbi =
    activeFeature && state.selectedPbiId !== null
      ? activeFeature.pbis.find((p) => String(p.id) === String(state.selectedPbiId)) ?? null
      : null;

  if (!activeFeature || !activePbi) {
    tasksPanel.innerHTML = `
      <div class="drill-header">
        <div class="drill-header-left">
          <div class="drill-title-group">
            <span class="drill-level-label">Level 3 of 3</span>
            <h2 class="drill-heading">Tasks</h2>
          </div>
        </div>
      </div>
      <div class="empty-state">
        <h2>Select a PBI</h2>
        <p>Choose a PBI and click the arrow on its right side to view its Tasks.</p>
      </div>
    `;
  } else {
    const tasksBody =
      activePbi.tasks.length === 0
        ? `
          <div class="empty-state">
            <h2>No tasks yet</h2>
            <p>Add a task under ${esc(activePbi.key)} — ${esc(activePbi.title)}.</p>
            <button type="button" class="btn btn-primary" data-add-task="${esc(activePbi.id)}">+ Add Task</button>
          </div>
        `
        : `<div class="tile-list">${activePbi.tasks.map((t) => renderTaskTile(t)).join('')}</div>`;

    tasksPanel.innerHTML = `
      <div class="drill-header">
        <div class="drill-header-left">
          <div class="drill-title-group">
            <div class="drill-breadcrumbs">
              <button type="button" class="crumb-btn" data-drill-back="0">Features</button>
              <span class="crumb-sep">/</span>
              <button type="button" class="crumb-btn" data-drill-back="1">${esc(activeFeature.key)}</button>
              <span class="crumb-sep">/</span>
              <span class="crumb-current">${esc(activePbi.key)}</span>
            </div>
            <h2 class="drill-heading">${esc(activePbi.title)}</h2>
          </div>
        </div>
        <button type="button" class="btn btn-primary btn-xs" data-add-task="${esc(activePbi.id)}">+ Task</button>
      </div>
      <div class="drill-split">
        <button type="button" class="drill-side-back" data-drill-back="1" aria-label="Back to PBIs" title="Back to PBIs">
          ${ARROW_LEFT_ICON}
        </button>
        <div class="drill-split-content">
          ${tasksBody}
        </div>
      </div>
    `;
  }

  // Slide horizontally to active drill level
  track.style.transform = `translateX(-${state.drillLevel * 100}%)`;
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
      .map((task) => {
        const expanded = isTileExpanded('task', task.id);
        return `
          <div class="board-card${expanded ? ' expanded' : ''}" data-edit-kind="task" data-edit-id="${esc(task.id)}">
            <div class="board-card-top">
              <span class="key-badge key-task">${esc(task.key)}</span>
            </div>
            <div class="board-card-title">${esc(task.title)}</div>
            <div class="board-card-parent">${esc(task.parentLabel)}</div>
            <div class="board-card-bottom">
              <div>
                ${renderWorkItemMeta(task, { team: false, iteration: false, assignee: true })}
                ${task.estimate_hours !== null && task.estimate_hours !== undefined ? `<span class="meta-pill">${task.estimate_hours}h</span>` : ''}
              </div>
              ${renderStatusSelect('task', task.id, task.status)}
            </div>
            ${expanded ? renderInlineEditor('task', task, { isBoard: true }) : ''}
          </div>
        `;
      })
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
  autoSizeTextareas(document.getElementById('main-content'));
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

async function loadFieldOptions(field, query = '', listId = `opt-${field}`) {
  const listEl = document.getElementById(listId);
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

function buildFieldsHtml({ kind, mode, item = null, defaults = {}, prefix = 'drawer' }) {
  const v = (key, fallback = '') => (mode === 'edit' ? item?.[key] ?? fallback : defaults[key] ?? fallback);
  const statusList = kind === 'task' ? TASK_STATUSES : FEATURE_STATUSES;
  const defaultStatus = kind === 'task' ? 'todo' : 'backlog';
  const idFor = (name) => `${prefix}-${name}`;
  const optPrefix = prefix === 'drawer' ? 'opt' : `${prefix}-opt`;
  const isInline = prefix !== 'drawer';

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
        <label for="${idFor('target-date')}">Target date</label>
        <input id="${idFor('target-date')}" name="target_date" type="date" value="${esc(v('target_date'))}" />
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
        <label for="${idFor('feature-id')}">Parent feature</label>
        <select id="${idFor('feature-id')}" name="feature_id" required>
          ${featureOptions}
        </select>
      </div>
      <div class="field">
        <label for="${idFor('story-points')}">Story points</label>
        <input id="${idFor('story-points')}" name="story_points" type="number" min="0" max="200" step="1" value="${esc(v('story_points'))}" placeholder="e.g. 3" />
      </div>
      <div class="field${isInline ? ' field-full' : ''}">
        <label for="${idFor('acceptance')}">Acceptance criteria</label>
        <textarea id="${idFor('acceptance')}" name="acceptance_criteria" placeholder="- Given ... when ... then ...">${esc(v('acceptance_criteria'))}</textarea>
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
        <label for="${idFor('pbi-id')}">Parent PBI</label>
        <select id="${idFor('pbi-id')}" name="pbi_id">
          ${pbiOptions.join('')}
        </select>
      </div>
      <div class="field">
        <label for="${idFor('estimate')}">Estimate (hours)</label>
        <input id="${idFor('estimate')}" name="estimate_hours" type="number" min="0" max="1000" step="0.5" value="${esc(v('estimate_hours'))}" placeholder="e.g. 2.5" />
      </div>
    `;
  }

  if (isInline) {
    return `
      <div class="field field-full">
        <label for="${idFor('title')}">Title</label>
        <input id="${idFor('title')}" name="title" type="text" required maxlength="180" value="${esc(v('title'))}" placeholder="Short, clear summary" />
      </div>
      <div class="field field-full">
        <label for="${idFor('description')}">Description</label>
        <textarea id="${idFor('description')}" name="description" placeholder="Optional context or notes">${esc(v('description'))}</textarea>
      </div>
      <div class="field">
        <label for="${idFor('status')}">Status</label>
        <select id="${idFor('status')}" name="status">${statusOptions}</select>
      </div>
      <div class="field">
        <label for="${idFor('priority')}">Urgency</label>
        <select id="${idFor('priority')}" name="priority">${priorityOptions}</select>
      </div>
      <div class="field">
        <label for="${idFor('assignee')}">Assignee</label>
        <input id="${idFor('assignee')}" name="assignee" type="text" list="${optPrefix}-assignee" data-option-field="assignee" data-option-list="${optPrefix}-assignee" autocomplete="off" maxlength="120" value="${esc(v('assignee'))}" placeholder="Search or enter..." />
        <datalist id="${optPrefix}-assignee"></datalist>
      </div>
      <div class="field">
        <label for="${idFor('team')}">Team</label>
        <input id="${idFor('team')}" name="team" type="text" list="${optPrefix}-team" data-option-field="team" data-option-list="${optPrefix}-team" autocomplete="off" maxlength="120" value="${esc(v('team'))}" placeholder="Search or enter..." />
        <datalist id="${optPrefix}-team"></datalist>
      </div>
      <div class="field">
        <label for="${idFor('iteration')}">Iteration / Sprint</label>
        <input id="${idFor('iteration')}" name="iteration" type="text" list="${optPrefix}-iteration" data-option-field="iteration" data-option-list="${optPrefix}-iteration" autocomplete="off" maxlength="120" value="${esc(v('iteration'))}" placeholder="Search or enter..." />
        <datalist id="${optPrefix}-iteration"></datalist>
      </div>
      ${extraFields}
    `;
  }

  return `
    <div class="field">
      <label for="${idFor('title')}">Title</label>
      <input id="${idFor('title')}" name="title" type="text" required maxlength="180" value="${esc(v('title'))}" placeholder="Short, clear summary" />
    </div>
    <div class="field">
      <label for="${idFor('description')}">Description</label>
      <textarea id="${idFor('description')}" name="description" placeholder="Optional context or notes">${esc(v('description'))}</textarea>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="${idFor('status')}">Status</label>
        <select id="${idFor('status')}" name="status">${statusOptions}</select>
      </div>
      <div class="field">
        <label for="${idFor('priority')}">Urgency</label>
        <select id="${idFor('priority')}" name="priority">${priorityOptions}</select>
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="${idFor('assignee')}">Assignee</label>
        <input id="${idFor('assignee')}" name="assignee" type="text" list="${optPrefix}-assignee" data-option-field="assignee" data-option-list="${optPrefix}-assignee" autocomplete="off" maxlength="120" value="${esc(v('assignee'))}" placeholder="Search or enter..." />
        <datalist id="${optPrefix}-assignee"></datalist>
      </div>
      <div class="field">
        <label for="${idFor('team')}">Team</label>
        <input id="${idFor('team')}" name="team" type="text" list="${optPrefix}-team" data-option-field="team" data-option-list="${optPrefix}-team" autocomplete="off" maxlength="120" value="${esc(v('team'))}" placeholder="Search or enter..." />
        <datalist id="${optPrefix}-team"></datalist>
      </div>
    </div>
    <div class="field">
      <label for="${idFor('iteration')}">Iteration / Sprint</label>
      <input id="${idFor('iteration')}" name="iteration" type="text" list="${optPrefix}-iteration" data-option-field="iteration" data-option-list="${optPrefix}-iteration" autocomplete="off" maxlength="120" value="${esc(v('iteration'))}" placeholder="Search or enter..." />
      <datalist id="${optPrefix}-iteration"></datalist>
    </div>
    ${extraFields}
  `;
}

function openDrawer({ kind, mode, item = null, defaults = {} }) {
  state.drawer = { kind, mode, item, defaults };
  clearDrawerError();

  const kindLabel = kind === 'pbi' ? 'PBI' : kind.charAt(0).toUpperCase() + kind.slice(1);
  els.drawerKindBadge.textContent = mode === 'edit' && item?.key ? `${kindLabel} · ${item.key}` : kindLabel;
  els.drawerKindBadge.className = `kind-pill ${kind}`;
  els.drawerTitle.textContent = mode === 'edit' ? `Edit ${kindLabel}` : `New ${kindLabel}`;
  els.drawerDeleteBtn.hidden = mode !== 'edit';

  els.editorFields.innerHTML = buildFieldsHtml({ kind, mode, item, defaults, prefix: 'drawer' });

  els.drawerBackdrop.hidden = false;
  els.drawer.classList.add('open');
  els.drawer.setAttribute('aria-hidden', 'false');
  document.getElementById('drawer-title')?.focus();

  void loadFieldOptions('assignee', '', 'opt-assignee');
  void loadFieldOptions('team', '', 'opt-team');
  void loadFieldOptions('iteration', '', 'opt-iteration');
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

  const drillFeature = event.target.closest('[data-drill-feature]');
  if (drillFeature) {
    state.selectedFeatureId = String(drillFeature.dataset.drillFeature);
    state.selectedPbiId = null;
    state.expandedTile = null;
    state.drillLevel = 1;
    render();
    return;
  }

  const drillPbi = event.target.closest('[data-drill-pbi]');
  if (drillPbi) {
    state.selectedPbiId = String(drillPbi.dataset.drillPbi);
    state.expandedTile = null;
    state.drillLevel = 2;
    render();
    return;
  }

  const drillBack = event.target.closest('[data-drill-back]');
  if (drillBack) {
    const targetLevel = Number(drillBack.dataset.drillBack);
    state.expandedTile = null;
    if (targetLevel <= 0) {
      state.drillLevel = 0;
      state.selectedPbiId = null;
    } else if (targetLevel === 1) {
      state.drillLevel = 1;
    }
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

  const inlineMore = event.target.closest('[data-inline-more]');
  if (inlineMore) {
    const kind = inlineMore.dataset.kind;
    const id = String(inlineMore.dataset.id);
    const summaryTa = inlineMore.closest('[data-inline-container]')?.querySelector('[data-summary-textarea]');
    const draft = summaryTa ? summaryTa.value : undefined;
    state.expandedTile = { kind, id, stage: 'full', descriptionDraft: draft };
    render();
    void loadFieldOptions('assignee', '', 'inline-opt-assignee');
    void loadFieldOptions('team', '', 'inline-opt-team');
    void loadFieldOptions('iteration', '', 'inline-opt-iteration');
    return;
  }

  const summaryRevert = event.target.closest('[data-summary-revert]');
  if (summaryRevert) {
    const form = summaryRevert.closest('[data-summary-form]');
    const ta = form?.querySelector('[data-summary-textarea]');
    if (ta) {
      ta.value = ta.dataset.originalDesc ?? '';
      if (state.expandedTile) delete state.expandedTile.descriptionDraft;
      autoSizeTextareas(form);
    }
    const actions = form?.querySelector('[data-summary-actions]');
    if (actions) actions.hidden = true;
    return;
  }

  const inlineCancel = event.target.closest('[data-inline-cancel]');
  if (inlineCancel) {
    state.expandedTile = null;
    render();
    return;
  }

  const inlineChip = event.target.closest('[data-apply-option-field]');
  if (inlineChip) {
    const form = inlineChip.closest('[data-inline-form]');
    if (form) {
      const field = inlineChip.dataset.applyOptionField;
      const value = inlineChip.dataset.applyOptionValue;
      const target = form.elements[field];
      if (target) {
        target.value = value;
        target.focus();
      }
      const errEl = form.querySelector('[data-inline-error]');
      if (errEl) {
        errEl.hidden = true;
        errEl.innerHTML = '';
      }
    }
    return;
  }

  const inlineDelete = event.target.closest('[data-inline-delete]');
  if (inlineDelete) {
    const kind = inlineDelete.dataset.kind;
    const item = findItem(kind, inlineDelete.dataset.id);
    if (!item) return;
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
      state.expandedTile = null;
      await loadTree();
    } catch (err) {
      showToast(err.message, true);
    }
    return;
  }

  if (event.target.closest('[data-inline-status]') || event.target.closest('[data-inline-container]')) {
    return;
  }

  const editTarget = event.target.closest('[data-edit-kind]');
  if (editTarget) {
    const kind = editTarget.dataset.editKind;
    const id = String(editTarget.dataset.editId);
    const alreadyExpanded = isTileExpanded(kind, id);
    state.expandedTile = alreadyExpanded ? null : { kind, id, stage: 'summary' };
    render();
  }
});

document.getElementById('main-content').addEventListener('submit', async (event) => {
  const summaryForm = event.target.closest('[data-summary-form]');
  if (summaryForm) {
    event.preventDefault();
    const kind = summaryForm.dataset.kind;
    const id = summaryForm.dataset.id;
    const item = findItem(kind, id);
    const ta = summaryForm.querySelector('[data-summary-textarea]');
    const description = ta ? ta.value : '';
    try {
      await api(endpointFor(kind, id), {
        method: 'PATCH',
        body: JSON.stringify({ description }),
      });
      if (state.expandedTile) delete state.expandedTile.descriptionDraft;
      showToast(`Saved description for ${item?.key ?? kind}.`);
      await loadTree();
    } catch (err) {
      showToast(err.message, true);
    }
    return;
  }

  const form = event.target.closest('[data-inline-form]');
  if (!form) return;
  event.preventDefault();

  const kind = form.dataset.kind;
  const id = form.dataset.id;
  const item = findItem(kind, id);
  const errEl = form.querySelector('[data-inline-error]');
  if (errEl) {
    errEl.hidden = true;
    errEl.innerHTML = '';
  }

  const fd = new FormData(form);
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
    await api(endpointFor(kind, id), {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    showToast(`Updated ${item?.key ?? kind}.`);
    state.expandedTile = null;
    await loadTree();
  } catch (err) {
    if (errEl) {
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
      errEl.innerHTML = `<div>${esc(err?.message ?? 'Save failed.')}</div>${chipsHtml}`;
      errEl.hidden = false;
    }
    showToast(err.message, true);
  }
});

const inlineOptionTimers = {};
document.getElementById('main-content').addEventListener('input', (event) => {
  const summaryTa = event.target.closest('[data-summary-textarea]');
  if (summaryTa) {
    sizeTextarea(summaryTa, { minHeight: 52, maxHeight: Infinity });
    if (state.expandedTile) {
      state.expandedTile.descriptionDraft = summaryTa.value;
    }
    const actions = summaryTa.closest('[data-summary-form]')?.querySelector('[data-summary-actions]');
    if (actions) {
      actions.hidden = summaryTa.value === (summaryTa.dataset.originalDesc ?? '');
    }
    return;
  }

  const inlineDescTa = event.target.closest('.inline-editor-form textarea[name="description"]');
  if (inlineDescTa) {
    sizeTextarea(inlineDescTa, { minHeight: 84, maxHeight: Math.floor(window.innerHeight * 0.75) });
    return;
  }

  const input = event.target.closest('[data-option-field]');
  if (!input) return;
  const field = input.dataset.optionField;
  const listId = input.dataset.optionList || `inline-opt-${field}`;
  clearTimeout(inlineOptionTimers[field]);
  inlineOptionTimers[field] = setTimeout(() => {
    void loadFieldOptions(field, input.value.trim(), listId);
  }, 180);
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
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    const summaryTa = event.target.closest?.('[data-summary-textarea]');
    if (summaryTa) {
      event.preventDefault();
      summaryTa.closest('[data-summary-form]')?.requestSubmit();
      return;
    }
  }
  if (event.key === 'Escape') {
    if (state.drawer) {
      closeDrawer();
    } else if (state.expandedTile) {
      state.expandedTile = null;
      render();
    } else if (state.view === 'hierarchy' && state.drillLevel > 0) {
      state.drillLevel -= 1;
      render();
    }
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

// Drag-and-drop reordering for Features, PBIs, Tasks, and Standalone Tasks
let dragState = null; // { kind, scope, id }

function getListForScope(scope) {
  if (scope === 'features') return state.tree.features;
  if (scope === 'standalone-tasks') return state.tree.standaloneTasks;
  if (scope.startsWith('pbi:')) {
    const featureId = scope.slice(4);
    const feat = state.tree.features.find((f) => String(f.id) === featureId);
    return feat ? feat.pbis : null;
  }
  if (scope.startsWith('tasks:')) {
    const pbiId = scope.slice(6);
    for (const feat of state.tree.features) {
      const pbi = feat.pbis.find((p) => String(p.id) === pbiId);
      if (pbi) return pbi.tasks;
    }
  }
  return null;
}

function clearDragIndicators() {
  for (const el of document.querySelectorAll('.drill-tile.is-dragging, .drill-tile.drop-before, .drill-tile.drop-after')) {
    el.classList.remove('is-dragging', 'drop-before', 'drop-after');
  }
}

const mainContentEl = document.getElementById('main-content');

mainContentEl.addEventListener('dragstart', (event) => {
  const tile = event.target.closest('.drill-tile[draggable="true"]');
  if (!tile) return;
  dragState = {
    kind: tile.dataset.dragKind,
    scope: tile.dataset.dragScope,
    id: tile.dataset.dragId,
  };
  tile.classList.add('is-dragging');
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', `${dragState.kind}:${dragState.id}`);
  }
});

mainContentEl.addEventListener('dragover', (event) => {
  if (!dragState) return;
  const tile = event.target.closest('.drill-tile[data-drag-scope]');
  if (!tile || tile.dataset.dragScope !== dragState.scope || tile.dataset.dragId === dragState.id) {
    return;
  }
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  for (const el of document.querySelectorAll('.drill-tile.drop-before, .drill-tile.drop-after')) {
    if (el !== tile) el.classList.remove('drop-before', 'drop-after');
  }
  const rect = tile.getBoundingClientRect();
  const after = event.clientY > rect.top + rect.height / 2;
  tile.classList.toggle('drop-before', !after);
  tile.classList.toggle('drop-after', after);
});

mainContentEl.addEventListener('dragleave', (event) => {
  const tile = event.target.closest('.drill-tile');
  if (!tile) return;
  if (!tile.contains(event.relatedTarget)) {
    tile.classList.remove('drop-before', 'drop-after');
  }
});

mainContentEl.addEventListener('dragend', () => {
  dragState = null;
  clearDragIndicators();
});

mainContentEl.addEventListener('drop', async (event) => {
  if (!dragState) return;
  const targetTile = event.target.closest('.drill-tile[data-drag-scope]');
  const current = dragState;
  dragState = null;
  clearDragIndicators();

  if (!targetTile || targetTile.dataset.dragScope !== current.scope || targetTile.dataset.dragId === current.id) {
    return;
  }
  event.preventDefault();

  const list = getListForScope(current.scope);
  if (!list) return;

  const fromIdx = list.findIndex((item) => String(item.id) === String(current.id));
  const targetIdx = list.findIndex((item) => String(item.id) === String(targetTile.dataset.dragId));
  if (fromIdx === -1 || targetIdx === -1) return;

  const rect = targetTile.getBoundingClientRect();
  const dropAfter = event.clientY > rect.top + rect.height / 2;

  const [moved] = list.splice(fromIdx, 1);
  let insertIdx = list.findIndex((item) => String(item.id) === String(targetTile.dataset.dragId));
  if (dropAfter) insertIdx += 1;
  list.splice(insertIdx, 0, moved);

  const updates = [];
  list.forEach((item, index) => {
    if (item.sort_order !== index) {
      item.sort_order = index;
      updates.push(
        api(endpointFor(current.kind, item.id), {
          method: 'PATCH',
          body: JSON.stringify({ sort_order: index }),
        })
      );
    }
  });

  render();

  if (updates.length > 0) {
    try {
      await Promise.all(updates);
      showToast('Reordered items.');
    } catch (err) {
      showToast(err.message, true);
      await loadTree();
    }
  }
});

window.addEventListener('resize', () => {
  autoSizeTextareas(document.getElementById('main-content'));
});

// Boot
loadTree().catch((err) => {
  els.hierarchyView.innerHTML = `<div class="empty-state"><h2>Failed to load workspace</h2><p>${esc(err.message)}</p></div>`;
});
