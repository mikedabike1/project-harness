import type { DragEvent, ReactNode } from 'react';
import { firstSentence } from '../logic/workspace';
import type { AnyStatus, AnyWorkItem, WorkItemKind } from '../types/domain';
import { ArrowRightIcon, DragHandle, ProgressBar, StatusSelect, UrgencyDot, WorkItemMetaPills } from './MetaBadges';

interface WorkItemTileProps {
  kind: WorkItemKind;
  item: AnyWorkItem;
  scope: string;
  expanded: boolean;
  standalone?: boolean;
  isDragging?: boolean;
  dropPosition?: 'before' | 'after' | null;
  drillLabel?: string;
  drillAriaLabel?: string;
  progress?: { done: number; total: number };
  onToggleExpand: () => void;
  onStatusChange: (status: AnyStatus) => void;
  onDrill?: () => void;
  onToggleTaskDone?: () => void;
  onDragStart?: (e: DragEvent<HTMLElement>) => void;
  onDragOver?: (e: DragEvent<HTMLElement>) => void;
  onDragLeave?: (e: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
  onDrop?: (e: DragEvent<HTMLElement>) => void;
  expandedContent?: ReactNode;
}

export function WorkItemTile({
  kind,
  item,
  scope,
  expanded,
  standalone = false,
  isDragging = false,
  dropPosition = null,
  drillLabel,
  drillAriaLabel,
  progress,
  onToggleExpand,
  onStatusChange,
  onDrill,
  onToggleTaskDone,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDragEnd,
  onDrop,
  expandedContent,
}: WorkItemTileProps) {
  const isDone = kind === 'task' && item.status === 'done';
  const previewDesc = firstSentence(item.description);

  const classes = [
    'drill-tile',
    isDone ? 'is-done' : '',
    standalone ? 'standalone' : '',
    expanded ? 'expanded' : '',
    isDragging ? 'is-dragging' : '',
    dropPosition === 'before' ? 'drop-before' : '',
    dropPosition === 'after' ? 'drop-after' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const titleClass =
    kind === 'feature' ? 'feature-title' : kind === 'pbi' ? 'pbi-title' : 'task-title';

  return (
    <article
      className={classes}
      draggable={!expanded}
      data-drag-kind={kind}
      data-drag-scope={scope}
      data-drag-id={String(item.id)}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDragEnd={onDragEnd}
      onDrop={onDrop}
    >
      <div className="tile-header-row">
        <div
          className="tile-body"
          aria-expanded={expanded}
          onClick={onToggleExpand}
        >
          <div className="tile-top-row">
            <DragHandle />
            {kind === 'task' && onToggleTaskDone && (
              <button
                type="button"
                className={`task-check${isDone ? ' checked' : ''}`}
                aria-label={isDone ? 'Mark task as to do' : 'Mark task as done'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleTaskDone();
                }}
              >
                {isDone && (
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                )}
              </button>
            )}
            <div className="tile-main">
              <div className="tile-title-row">
                <span className={`key-badge key-${kind}`} title={item.issue_type || undefined}>
                  {item.key}
                </span>
                {item.issue_type &&
                  !['epic', 'story', 'sub-task', 'feature', 'pbi', 'task'].includes(
                    item.issue_type.toLowerCase()
                  ) && <span className="meta-pill">{item.issue_type}</span>}
                {item.external_url && (
                  <a
                    className="external-link-badge"
                    href={item.external_url}
                    target="_blank"
                    rel="noreferrer"
                    title="Open in source system"
                    onClick={(e) => e.stopPropagation()}
                  >
                    ↗
                  </a>
                )}
                <span className={titleClass}>{item.title}</span>
              </div>
            </div>
          </div>

          <div className="tile-meta-row">
            <div className="row-meta">
              <WorkItemMetaPills
                item={item}
                showTeam={kind === 'feature'}
                showIteration={kind === 'pbi'}
                showAssignee={kind === 'pbi' || kind === 'task'}
              />
              {kind === 'feature' && 'target_date' in item && item.target_date && (
                <span className="meta-pill">{item.target_date}</span>
              )}
              {kind === 'pbi' &&
                'story_points' in item &&
                item.story_points !== null &&
                item.story_points !== undefined && (
                  <span className="meta-pill">{item.story_points} pt</span>
                )}
              {kind === 'task' &&
                'estimate_hours' in item &&
                item.estimate_hours !== null &&
                item.estimate_hours !== undefined && (
                  <span className="meta-pill">{item.estimate_hours}h</span>
                )}
              {progress && <ProgressBar done={progress.done} total={progress.total} />}
              {kind === 'pbi' && <UrgencyDot priority={item.priority} />}
              <StatusSelect kind={kind} value={item.status} onChange={onStatusChange} />
            </div>
          </div>

          {!expanded && previewDesc && <span className="tile-description">{previewDesc}</span>}
        </div>

        {onDrill && drillLabel && (
          <button
            type="button"
            className="tile-arrow-btn"
            aria-label={drillAriaLabel ?? drillLabel}
            onClick={onDrill}
          >
            <span className="tile-arrow-count">{drillLabel}</span>
            <ArrowRightIcon />
          </button>
        )}
      </div>

      {expanded && expandedContent}
    </article>
  );
}
