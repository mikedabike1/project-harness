import { useRef } from 'react';
import { useAutoSizeTextarea } from '../hooks/useAutoSizeTextarea';
import { statusOptionsForKind, URGENCY_OPTIONS } from '../logic/constants';
import type { Feature, FieldOption, WorkItemKind } from '../types/domain';

interface WorkItemFieldsProps {
  kind: WorkItemKind;
  values: Record<string, string>;
  features: Feature[];
  fieldOptions: Record<string, FieldOption[]>;
  liveStatusOptions?: FieldOption[];
  prefix: string;
  inlineLayout?: boolean;
  onChange: (name: string, value: string) => void;
  onOptionQuery?: (field: 'assignee' | 'team' | 'iteration', query: string) => void;
}

export function WorkItemFields({
  kind,
  values,
  features,
  fieldOptions,
  liveStatusOptions,
  prefix,
  inlineLayout = false,
  onChange,
  onOptionQuery,
}: WorkItemFieldsProps) {
  const descRef = useRef<HTMLTextAreaElement | null>(null);
  useAutoSizeTextarea(descRef, values.description ?? '', {
    minHeight: 84,
    maxViewportFraction: 0.75,
  });

  const staticStatuses = statusOptionsForKind(kind);
  const hasLiveTransitions = Array.isArray(liveStatusOptions) && liveStatusOptions.length > 0;
  const statuses: Array<{ value: string; label: string }> = hasLiveTransitions
    ? [
        ...(staticStatuses.find((s) => s.value === values.status)
          ? [{ value: values.status, label: `${staticStatuses.find((s) => s.value === values.status)!.label} (current)` }]
          : []),
        ...liveStatusOptions.map((opt) => ({
          value: `transition:${opt.id ?? opt.value}`,
          label: opt.meta ? `${opt.label} → ${opt.value}` : opt.label,
        })),
      ]
    : staticStatuses;
  const idFor = (name: string) => `${prefix}-${name}`;
  const optPrefix = `${prefix}-opt`;
  const fullClass = inlineLayout ? 'field field-full' : 'field';

  const renderDatalist = (field: 'assignee' | 'team' | 'iteration') => (
    <datalist id={`${optPrefix}-${field}`}>
      {(fieldOptions[field] ?? []).map((opt) => (
        <option key={`${opt.value}-${opt.id ?? ''}`} value={opt.value}>
          {opt.meta ? `${opt.label} (${opt.meta})` : opt.label}
        </option>
      ))}
    </datalist>
  );

  const renderAutocompleteInput = (field: 'assignee' | 'team' | 'iteration', label: string) => (
    <div className="field">
      <label htmlFor={idFor(field)}>{label}</label>
      <input
        id={idFor(field)}
        name={field}
        type="text"
        list={`${optPrefix}-${field}`}
        autoComplete="off"
        maxLength={120}
        value={values[field] ?? ''}
        onChange={(e) => {
          onChange(field, e.target.value);
          onOptionQuery?.(field, e.target.value);
        }}
        placeholder="Search or enter..."
      />
      {renderDatalist(field)}
    </div>
  );

  return (
    <>
      <div className={fullClass}>
        <label htmlFor={idFor('title')}>Title</label>
        <input
          id={idFor('title')}
          name="title"
          type="text"
          required
          maxLength={180}
          value={values.title ?? ''}
          onChange={(e) => onChange('title', e.target.value)}
          placeholder="Short, clear summary"
        />
      </div>

      <div className={fullClass}>
        <label htmlFor={idFor('description')}>Description</label>
        <textarea
          ref={descRef}
          id={idFor('description')}
          name="description"
          value={values.description ?? ''}
          onChange={(e) => onChange('description', e.target.value)}
          placeholder="Optional context or notes"
        />
      </div>

      {inlineLayout ? (
        <>
          <div className="field">
            <label htmlFor={idFor('status')}>Status</label>
            <select
              id={idFor('status')}
              name="status"
              value={values.status ?? (kind === 'task' ? 'todo' : 'backlog')}
              onChange={(e) => onChange('status', e.target.value)}
            >
              {statuses.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={idFor('priority')}>Urgency</label>
            <select
              id={idFor('priority')}
              name="priority"
              value={values.priority ?? 'medium'}
              onChange={(e) => onChange('priority', e.target.value)}
            >
              {URGENCY_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          {renderAutocompleteInput('assignee', 'Assignee')}
          {renderAutocompleteInput('team', 'Team')}
          {renderAutocompleteInput('iteration', 'Iteration / Sprint')}
          <div className="field">
            <label htmlFor={idFor('labels')}>Labels</label>
            <input
              id={idFor('labels')}
              name="labels"
              type="text"
              value={values.labels ?? ''}
              onChange={(e) => onChange('labels', e.target.value)}
              placeholder="e.g. backend, urgent"
            />
          </div>
        </>
      ) : (
        <>
          <div className="field-row">
            <div className="field">
              <label htmlFor={idFor('status')}>Status</label>
              <select
                id={idFor('status')}
                name="status"
                value={values.status ?? (kind === 'task' ? 'todo' : 'backlog')}
                onChange={(e) => onChange('status', e.target.value)}
              >
                {statuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={idFor('priority')}>Urgency</label>
              <select
                id={idFor('priority')}
                name="priority"
                value={values.priority ?? 'medium'}
                onChange={(e) => onChange('priority', e.target.value)}
              >
                {URGENCY_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field-row">
            {renderAutocompleteInput('assignee', 'Assignee')}
            {renderAutocompleteInput('team', 'Team')}
          </div>
          {renderAutocompleteInput('iteration', 'Iteration / Sprint')}
          <div className="field">
            <label htmlFor={idFor('labels')}>Labels</label>
            <input
              id={idFor('labels')}
              name="labels"
              type="text"
              value={values.labels ?? ''}
              onChange={(e) => onChange('labels', e.target.value)}
              placeholder="e.g. backend, urgent"
            />
          </div>
        </>
      )}

      {kind === 'feature' && (
        <div className="field">
          <label htmlFor={idFor('target-date')}>Target date</label>
          <input
            id={idFor('target-date')}
            name="target_date"
            type="date"
            value={values.target_date ?? ''}
            onChange={(e) => onChange('target_date', e.target.value)}
          />
        </div>
      )}

      {kind === 'pbi' && (
        <>
          <div className="field">
            <label htmlFor={idFor('feature-id')}>Parent feature</label>
            <select
              id={idFor('feature-id')}
              name="feature_id"
              required
              value={values.feature_id ?? ''}
              onChange={(e) => onChange('feature_id', e.target.value)}
            >
              {features.map((f) => (
                <option key={f.id} value={String(f.id)}>
                  {f.key} — {f.title}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={idFor('story-points')}>Story points</label>
            <input
              id={idFor('story-points')}
              name="story_points"
              type="number"
              min="0"
              max="200"
              step="1"
              value={values.story_points ?? ''}
              onChange={(e) => onChange('story_points', e.target.value)}
              placeholder="e.g. 3"
            />
          </div>
          <div className={fullClass}>
            <label htmlFor={idFor('acceptance')}>Acceptance criteria</label>
            <textarea
              id={idFor('acceptance')}
              name="acceptance_criteria"
              value={values.acceptance_criteria ?? ''}
              onChange={(e) => onChange('acceptance_criteria', e.target.value)}
              placeholder="- Given ... when ... then ..."
            />
          </div>
        </>
      )}

      {kind === 'task' && (
        <>
          <div className="field">
            <label htmlFor={idFor('pbi-id')}>Parent PBI</label>
            <select
              id={idFor('pbi-id')}
              name="pbi_id"
              value={values.pbi_id ?? ''}
              onChange={(e) => onChange('pbi_id', e.target.value)}
            >
              <option value="">None (standalone task)</option>
              {features.flatMap((f) =>
                f.pbis.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {f.key} / {p.key} — {p.title}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="field">
            <label htmlFor={idFor('estimate')}>Estimate (hours)</label>
            <input
              id={idFor('estimate')}
              name="estimate_hours"
              type="number"
              min="0"
              max="1000"
              step="0.5"
              value={values.estimate_hours ?? ''}
              onChange={(e) => onChange('estimate_hours', e.target.value)}
              placeholder="e.g. 2.5"
            />
          </div>
        </>
      )}
    </>
  );
}
