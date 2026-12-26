import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createWorkItem,
  deleteWorkItem,
  fetchWorkspaceTree,
  updateWorkItem,
} from '../api/client';
import { reorderItems } from '../logic/workspace';
import type {
  AnyStatus,
  AnyWorkItem,
  ApiError,
  DrillLevel,
  ExpandedTileState,
  FilterState,
  SourceMetadata,
  TreeResponse,
  WorkItemKind,
} from '../types/domain';

const EMPTY_FILTERS: FilterState = {
  search: '',
  status: '',
  priority: '',
  iteration: '',
  assignee: '',
  team: '',
  label: '',
};

function readInitialNavState() {
  const params = new URLSearchParams(window.location.search);
  const feature = params.get('feature');
  const pbi = params.get('pbi');
  const item = params.get('item');
  let expanded: ExpandedTileState | null = null;
  if (item && item.includes(':')) {
    const [rawKind, ...rest] = item.split(':');
    const id = rest.join(':');
    if (['feature', 'pbi', 'task'].includes(rawKind) && id) {
      expanded = { kind: rawKind as WorkItemKind, id, stage: 'full' };
    }
  }
  const drillLevel: DrillLevel = feature && pbi ? 2 : feature ? 1 : 0;
  return {
    featureId: feature || null,
    pbiId: pbi || null,
    drillLevel,
    expanded,
  };
}

interface UseWorkspaceOptions {
  showToast: (message: string, isError?: boolean) => void;
}

export function useWorkspace({ showToast }: UseWorkspaceOptions) {
  const initialNav = useMemo(() => readInitialNavState(), []);
  const [tree, setTree] = useState<TreeResponse>({ features: [], standaloneTasks: [], stats: null });
  const [source, setSource] = useState<SourceMetadata | null>(null);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [drillLevel, setDrillLevel] = useState<DrillLevel>(initialNav.drillLevel);
  const [selectedFeatureId, setSelectedFeatureId] = useState<string | number | null>(
    initialNav.featureId
  );
  const [selectedPbiId, setSelectedPbiId] = useState<string | number | null>(initialNav.pbiId);
  const [expandedTile, setExpandedTile] = useState<ExpandedTileState | null>(initialNav.expanded);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (selectedFeatureId !== null && drillLevel >= 1) {
      params.set('feature', String(selectedFeatureId));
    } else {
      params.delete('feature');
    }
    if (selectedPbiId !== null && drillLevel >= 2) {
      params.set('pbi', String(selectedPbiId));
    } else {
      params.delete('pbi');
    }
    if (expandedTile) {
      params.set('item', `${expandedTile.kind}:${expandedTile.id}`);
    } else {
      params.delete('item');
    }
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState(null, '', nextUrl);
  }, [drillLevel, expandedTile, selectedFeatureId, selectedPbiId]);

  const [debouncedSearch, setDebouncedSearch] = useState(filters.search);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(filters.search);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  const effectiveFilters = useMemo(
    () => ({ ...filters, search: debouncedSearch }),
    [filters, debouncedSearch]
  );

  const refreshTree = useCallback(
    async (
      activeFilters: FilterState = effectiveFilters,
      { forceRefresh = false }: { forceRefresh?: boolean } = {}
    ) => {
      if (forceRefresh) setRefreshing(true);
      try {
        const data = await fetchWorkspaceTree(activeFilters, { refresh: forceRefresh });
        setTree(data);
        if (data.source) setSource(data.source);
        setLoadError(null);

        // Keep drill-in selection valid after deletes or filters
        setSelectedFeatureId((prevFeatId) => {
          if (prevFeatId === null) {
            setDrillLevel(0);
            setSelectedPbiId(null);
            return null;
          }
          const feat = data.features.find((f) => String(f.id) === String(prevFeatId));
          if (!feat) {
            setDrillLevel(0);
            setSelectedPbiId(null);
            return null;
          }
          setSelectedPbiId((prevPbiId) => {
            if (prevPbiId === null) return null;
            const pbi = feat.pbis.find((p) => String(p.id) === String(prevPbiId));
            if (!pbi) {
              setDrillLevel((lvl) => (lvl > 1 ? 1 : lvl));
              return null;
            }
            return prevPbiId;
          });
          return prevFeatId;
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load workspace.';
        setLoadError(msg);
      } finally {
        setLoading(false);
        if (forceRefresh) setRefreshing(false);
      }
    },
    [effectiveFilters]
  );

  useEffect(() => {
    void refreshTree(effectiveFilters);
  }, [effectiveFilters, refreshTree]);

  const updateFilter = useCallback(<K extends keyof FilterState>(key: K, value: FilterState[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);

  const clearFilters = useCallback(() => {
    setFilters(EMPTY_FILTERS);
  }, []);

  const hasFilters = useMemo(
    () =>
      Boolean(
        filters.search.trim() ||
          filters.status ||
          filters.priority ||
          filters.iteration ||
          filters.assignee ||
          filters.team ||
          filters.label
      ),
    [filters]
  );

  const drillIntoFeature = useCallback((featureId: number | string) => {
    setSelectedFeatureId(featureId);
    setSelectedPbiId(null);
    setExpandedTile(null);
    setDrillLevel(1);
  }, []);

  const drillIntoPbi = useCallback((pbiId: number | string) => {
    setSelectedPbiId(pbiId);
    setExpandedTile(null);
    setDrillLevel(2);
  }, []);

  const drillBackTo = useCallback((level: DrillLevel) => {
    setExpandedTile(null);
    setDrillLevel(level);
  }, []);

  const toggleTileExpanded = useCallback((kind: WorkItemKind, id: number | string) => {
    setExpandedTile((prev) => {
      if (prev && prev.kind === kind && String(prev.id) === String(id)) return null;
      return { kind, id, stage: 'summary' };
    });
  }, []);

  const expandTileToFull = useCallback(
    (kind: WorkItemKind, id: number | string, descriptionDraft?: string) => {
      setExpandedTile({ kind, id, stage: 'full', descriptionDraft });
    },
    []
  );

  const updateSummaryDraft = useCallback((descriptionDraft: string) => {
    setExpandedTile((prev) => (prev ? { ...prev, descriptionDraft } : prev));
  }, []);

  const collapseTile = useCallback(() => {
    setExpandedTile(null);
  }, []);

  const createItem = useCallback(
    async (kind: WorkItemKind, payload: Record<string, unknown>) => {
      await createWorkItem(kind, payload);
      showToast(`Created ${kind === 'pbi' ? 'PBI' : kind}.`);
      await refreshTree();
    },
    [refreshTree, showToast]
  );

  const updateItem = useCallback(
    async (kind: WorkItemKind, id: number | string, payload: Record<string, unknown>, label?: string) => {
      await updateWorkItem(kind, id, payload);
      showToast(`Updated ${label ?? kind}.`);
      await refreshTree();
    },
    [refreshTree, showToast]
  );

  const changeItemStatus = useCallback(
    async (kind: WorkItemKind, id: number | string, status: AnyStatus, keyLabel?: string) => {
      try {
        await updateWorkItem(kind, id, { status });
        showToast(`${keyLabel ?? kind} → ${status.replace('_', ' ')}`);
        await refreshTree();
      } catch (err) {
        const apiErr = err as ApiError;
        const validOptions = apiErr?.details?.validOptions ?? [];
        const baseMsg = err instanceof Error ? err.message : 'Status update failed.';
        const hint =
          validOptions.length > 0 && !baseMsg.includes(validOptions[0])
            ? ` Valid options: ${validOptions.join(', ')}`
            : '';
        showToast(`${baseMsg}${hint}`, true);
      }
    },
    [refreshTree, showToast]
  );

  const removeItem = useCallback(
    async (kind: WorkItemKind, item: AnyWorkItem) => {
      await deleteWorkItem(kind, item.id);
      showToast(`Deleted ${item.key}.`);
      setExpandedTile(null);
      await refreshTree();
    },
    [refreshTree, showToast]
  );

  const reorderWithinScope = useCallback(
    async (kind: WorkItemKind, scope: string, draggedId: string, targetId: string, dropAfter: boolean) => {
      let changed: Array<{ id: number | string; sort_order: number }> = [];

      setTree((prev) => {
        if (scope === 'features') {
          const result = reorderItems(prev.features, draggedId, targetId, dropAfter);
          if (!result) return prev;
          changed = result.changed;
          return { ...prev, features: result.nextItems };
        }
        if (scope === 'standalone-tasks') {
          const result = reorderItems(prev.standaloneTasks, draggedId, targetId, dropAfter);
          if (!result) return prev;
          changed = result.changed;
          return { ...prev, standaloneTasks: result.nextItems };
        }
        if (scope.startsWith('pbi:')) {
          const featureId = scope.slice(4);
          return {
            ...prev,
            features: prev.features.map((feat) => {
              if (String(feat.id) !== featureId) return feat;
              const result = reorderItems(feat.pbis, draggedId, targetId, dropAfter);
              if (!result) return feat;
              changed = result.changed;
              return { ...feat, pbis: result.nextItems };
            }),
          };
        }
        if (scope.startsWith('tasks:')) {
          const pbiId = scope.slice(6);
          return {
            ...prev,
            features: prev.features.map((feat) => ({
              ...feat,
              pbis: feat.pbis.map((pbi) => {
                if (String(pbi.id) !== pbiId) return pbi;
                const result = reorderItems(pbi.tasks, draggedId, targetId, dropAfter);
                if (!result) return pbi;
                changed = result.changed;
                return { ...pbi, tasks: result.nextItems };
              }),
            })),
          };
        }
        return prev;
      });

      if (changed.length > 0) {
        try {
          const rankPatch = dropAfter ? { rank_after: targetId } : { rank_before: targetId };
          await Promise.all(
            changed.map((entry) =>
              updateWorkItem(kind, entry.id, {
                sort_order: entry.sort_order,
                ...(String(entry.id) === String(draggedId) ? rankPatch : {}),
              })
            )
          );
          showToast('Reordered items.');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Reorder failed.', true);
          await refreshTree();
        }
      }
    },
    [refreshTree, showToast]
  );

  return {
    tree,
    source,
    filters,
    hasFilters,
    loading,
    refreshing,
    loadError,
    drillLevel,
    selectedFeatureId,
    selectedPbiId,
    expandedTile,
    updateFilter,
    clearFilters,
    refreshTree,
    drillIntoFeature,
    drillIntoPbi,
    drillBackTo,
    toggleTileExpanded,
    expandTileToFull,
    updateSummaryDraft,
    collapseTile,
    createItem,
    updateItem,
    changeItemStatus,
    removeItem,
    reorderWithinScope,
  };
}
