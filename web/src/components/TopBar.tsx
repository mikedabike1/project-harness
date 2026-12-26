import type { SourceMetadata, ViewMode, WorkItemKind } from '../types/domain';

interface TopBarProps {
  source: SourceMetadata | null;
  view: ViewMode;
  refreshing?: boolean;
  onRefresh?: () => void;
  onChangeView: (view: ViewMode) => void;
  onCreate: (kind: WorkItemKind) => void;
}

export function TopBar({
  source,
  view,
  refreshing = false,
  onRefresh,
  onChangeView,
  onCreate,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-brand">
        <div className="brand-mark" aria-hidden="true">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="3" width="7" height="7" rx="1.5" />
            <rect x="14" y="14" width="7" height="7" rx="1.5" />
            <path d="M6.5 10v7.5H14" />
          </svg>
        </div>
        <div>
          <div className="brand-title-row">
            <h1 className="brand-title">Project Harness</h1>
            {source && (
              <span className={`source-badge ${source.type ?? 'local'}`}>
                {source.label ?? source.type}
              </span>
            )}
          </div>
          <p className="brand-subtitle">Features &rarr; PBIs &rarr; Tasks</p>
        </div>
      </div>

      <nav className="view-switcher" aria-label="View switcher">
        <button
          type="button"
          className={`view-btn${view === 'hierarchy' ? ' active' : ''}`}
          onClick={() => onChangeView('hierarchy')}
        >
          Hierarchy
        </button>
        <button
          type="button"
          className={`view-btn${view === 'board' ? ' active' : ''}`}
          onClick={() => onChangeView('board')}
        >
          Task Board
        </button>
      </nav>

      <div className="topbar-actions">
        {onRefresh && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onRefresh}
            disabled={refreshing}
            title="Refresh from source of truth"
          >
            {refreshing ? 'Refreshing...' : '↻ Refresh'}
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={() => onCreate('task')}>
          + Task
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => onCreate('pbi')}>
          + PBI
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onCreate('feature')}>
          + Feature
        </button>
      </div>
    </header>
  );
}
