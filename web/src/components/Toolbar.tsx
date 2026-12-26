import type { RefObject } from 'react';
import { ALL_FILTER_STATUSES, URGENCY_OPTIONS } from '../logic/constants';
import type { FilterState, WorkspaceStats } from '../types/domain';

interface ToolbarProps {
  stats: WorkspaceStats | null;
  filters: FilterState;
  hasFilters: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onFilterChange: <K extends keyof FilterState>(key: K, value: FilterState[K]) => void;
  onClearFilters: () => void;
}

export function Toolbar({
  stats,
  filters,
  hasFilters,
  searchInputRef,
  onFilterChange,
  onClearFilters,
}: ToolbarProps) {
  const iterations = stats?.iterations ?? [];
  const teams = stats?.teams ?? [];
  const assignees = stats?.assignees ?? [];
  const labels = stats?.labels ?? [];

  return (
    <section className="toolbar" aria-label="Filters and summary">
      <div className="summary-strip">
        <div className="summary-item">
          <span className="summary-label">Features</span>
          <span className="summary-value">
            {stats ? `${stats.features.done} / ${stats.features.total}` : '0'}
          </span>
        </div>
        <div className="summary-divider" aria-hidden="true" />
        <div className="summary-item">
          <span className="summary-label">PBIs</span>
          <span className="summary-value">
            {stats ? `${stats.pbis.done} / ${stats.pbis.total}` : '0'}
          </span>
        </div>
        <div className="summary-divider" aria-hidden="true" />
        <div className="summary-item">
          <span className="summary-label">Tasks</span>
          <span className="summary-value">
            {stats ? `${stats.tasks.done} / ${stats.tasks.total}` : '0 / 0'}
          </span>
        </div>
        <div className="summary-divider" aria-hidden="true" />
        <div className="summary-item">
          <span className="summary-label">Points</span>
          <span className="summary-value">{stats ? stats.pbis.storyPoints : 0}</span>
        </div>
      </div>

      <div className="filter-controls">
        <div className="search-box">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={searchInputRef}
            type="search"
            value={filters.search}
            onChange={(e) => onFilterChange('search', e.target.value)}
            placeholder="Search key, title, assignee... (/)"
            aria-label="Search work items"
          />
        </div>

        <select
          className="filter-select"
          value={filters.status}
          onChange={(e) => onFilterChange('status', e.target.value)}
          aria-label="Filter by status"
        >
          <option value="">All statuses</option>
          {ALL_FILTER_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filters.priority}
          onChange={(e) => onFilterChange('priority', e.target.value)}
          aria-label="Filter by urgency"
        >
          <option value="">All urgencies</option>
          {URGENCY_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filters.iteration}
          onChange={(e) => onFilterChange('iteration', e.target.value)}
          aria-label="Filter by iteration"
        >
          <option value="">All iterations</option>
          {iterations.map((it) => (
            <option key={it} value={it}>
              {it}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filters.assignee}
          onChange={(e) => onFilterChange('assignee', e.target.value)}
          aria-label="Filter by assignee"
        >
          <option value="">All assignees</option>
          {assignees.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filters.team}
          onChange={(e) => onFilterChange('team', e.target.value)}
          aria-label="Filter by team"
        >
          <option value="">All teams</option>
          {teams.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <select
          className="filter-select"
          value={filters.label}
          onChange={(e) => onFilterChange('label', e.target.value)}
          aria-label="Filter by label"
        >
          <option value="">All labels</option>
          {labels.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>

        {hasFilters && (
          <button type="button" className="btn btn-ghost" onClick={onClearFilters}>
            Clear
          </button>
        )}
      </div>
    </section>
  );
}
