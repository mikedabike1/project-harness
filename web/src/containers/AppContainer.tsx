import { useCallback, useEffect, useRef, useState } from 'react';
import { ToastStack } from '../components/ToastStack';
import { Toolbar } from '../components/Toolbar';
import { TopBar } from '../components/TopBar';
import { useFieldOptions } from '../hooks/useFieldOptions';
import { useToasts } from '../hooks/useToasts';
import { useWorkspace } from '../hooks/useWorkspace';
import type { DrawerState, DrillLevel, ViewMode, WorkItemKind } from '../types/domain';
import { CreateDrawerContainer } from './CreateDrawerContainer';
import { HierarchyContainer } from './HierarchyContainer';
import { TaskBoardContainer } from './TaskBoardContainer';

export function AppContainer() {
  const [view, setView] = useState<ViewMode>(() => {
    const param = new URLSearchParams(window.location.search).get('view');
    return param === 'board' ? 'board' : 'hierarchy';
  });
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (view === 'board') params.set('view', 'board');
    else params.delete('view');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
  }, [view]);

  const { toasts, showToast } = useToasts();
  const { options: fieldOptions, loadOption } = useFieldOptions();
  const workspace = useWorkspace({ showToast });

  const openCreateDrawer = useCallback(
    (kind: WorkItemKind, defaults: Record<string, string | number | null> = {}) => {
      if (kind === 'pbi' && workspace.tree.features.length === 0) {
        showToast('Create a Feature first before adding a PBI.', true);
        return;
      }
      const resolvedDefaults = { ...defaults };
      if (kind === 'pbi' && !resolvedDefaults.feature_id) {
        resolvedDefaults.feature_id =
          workspace.selectedFeatureId ?? workspace.tree.features[0]?.id ?? null;
      }
      setDrawer({ kind, mode: 'create', defaults: resolvedDefaults });
    },
    [showToast, workspace.selectedFeatureId, workspace.tree.features]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (drawer) {
          setDrawer(null);
        } else if (workspace.expandedTile) {
          workspace.collapseTile();
        } else if (view === 'hierarchy' && workspace.drillLevel > 0) {
          workspace.drillBackTo((workspace.drillLevel - 1) as DrillLevel);
        }
      } else if (
        event.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT'
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawer, view, workspace]);

  return (
    <div className="app-shell">
      <TopBar
        source={workspace.source}
        view={view}
        refreshing={workspace.refreshing}
        onRefresh={() => void workspace.refreshTree(undefined, { forceRefresh: true })}
        onChangeView={setView}
        onCreate={(kind) => openCreateDrawer(kind)}
      />

      <Toolbar
        stats={workspace.tree.stats}
        filters={workspace.filters}
        hasFilters={workspace.hasFilters}
        searchInputRef={searchInputRef}
        onFilterChange={workspace.updateFilter}
        onClearFilters={workspace.clearFilters}
      />

      <main className="main-content" id="main-content">
        {workspace.loadError ? (
          <div className="empty-state">
            <h2>Failed to load workspace</h2>
            <p>{workspace.loadError}</p>
          </div>
        ) : workspace.loading ? (
          <div className="empty-state">
            <p>Loading workspace...</p>
          </div>
        ) : view === 'hierarchy' ? (
          <HierarchyContainer
            features={workspace.tree.features}
            standaloneTasks={workspace.tree.standaloneTasks}
            hasFilters={workspace.hasFilters}
            drillLevel={workspace.drillLevel}
            selectedFeatureId={workspace.selectedFeatureId}
            selectedPbiId={workspace.selectedPbiId}
            expandedTile={workspace.expandedTile}
            fieldOptions={fieldOptions}
            onOptionQuery={(field, q) => void loadOption(field, q)}
            onAddFeature={() => openCreateDrawer('feature')}
            onAddPbi={(featureId) => openCreateDrawer('pbi', { feature_id: featureId })}
            onAddTask={(pbiId) => openCreateDrawer('task', { pbi_id: pbiId })}
            onDrillFeature={workspace.drillIntoFeature}
            onDrillPbi={workspace.drillIntoPbi}
            onDrillBack={workspace.drillBackTo}
            onToggleExpand={workspace.toggleTileExpanded}
            onExpandToFull={workspace.expandTileToFull}
            onSummaryDraftChange={workspace.updateSummaryDraft}
            onCollapseTile={workspace.collapseTile}
            onSaveItem={workspace.updateItem}
            onStatusChange={workspace.changeItemStatus}
            onDeleteItem={workspace.removeItem}
            onReorder={workspace.reorderWithinScope}
          />
        ) : (
          <TaskBoardContainer
            features={workspace.tree.features}
            standaloneTasks={workspace.tree.standaloneTasks}
            expandedTile={workspace.expandedTile}
            fieldOptions={fieldOptions}
            onOptionQuery={(field, q) => void loadOption(field, q)}
            onToggleExpand={workspace.toggleTileExpanded}
            onExpandToFull={workspace.expandTileToFull}
            onSummaryDraftChange={workspace.updateSummaryDraft}
            onCollapseTile={workspace.collapseTile}
            onSaveItem={workspace.updateItem}
            onStatusChange={workspace.changeItemStatus}
            onDeleteItem={workspace.removeItem}
          />
        )}
      </main>

      <CreateDrawerContainer
        drawer={drawer}
        features={workspace.tree.features}
        fieldOptions={fieldOptions}
        onOptionQuery={(field, q) => void loadOption(field, q)}
        onCreate={workspace.createItem}
        onClose={() => setDrawer(null)}
        showToast={showToast}
      />

      <ToastStack toasts={toasts} />
    </div>
  );
}
