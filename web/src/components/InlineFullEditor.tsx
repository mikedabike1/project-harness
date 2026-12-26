import { useEffect, useState, type FormEvent } from 'react';
import { fetchFieldOptions } from '../api/client';
import { normalizeWorkItemPayload } from '../logic/workspace';
import type { AnyWorkItem, ApiError, Feature, FieldOption, WorkItemKind } from '../types/domain';
import { CollaborationPanel } from './CollaborationPanel';
import { WorkItemFields } from './WorkItemFields';

interface InlineFullEditorProps {
  kind: WorkItemKind;
  item: AnyWorkItem;
  initialDescription?: string;
  features: Feature[];
  fieldOptions: Record<string, FieldOption[]>;
  isBoard?: boolean;
  onOptionQuery: (field: 'assignee' | 'team' | 'iteration', query: string) => void;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
  onDelete: () => Promise<void>;
  onCancel: () => void;
}

function itemToFormValues(item: AnyWorkItem, descriptionOverride?: string): Record<string, string> {
  const base: Record<string, string> = {
    title: item.title ?? '',
    description: descriptionOverride ?? item.description ?? '',
    status: item.status ?? '',
    priority: item.priority ?? 'medium',
    assignee: item.assignee ?? '',
    team: item.team ?? '',
    iteration: item.iteration ?? '',
    labels: Array.isArray(item.labels) ? item.labels.join(', ') : '',
  };
  if ('target_date' in item) {
    base.target_date = item.target_date ?? '';
  }
  if ('feature_id' in item) {
    base.feature_id = String(item.feature_id ?? '');
    base.story_points = item.story_points === null || item.story_points === undefined ? '' : String(item.story_points);
    base.acceptance_criteria = item.acceptance_criteria ?? '';
  }
  if ('pbi_id' in item) {
    base.pbi_id = item.pbi_id === null || item.pbi_id === undefined ? '' : String(item.pbi_id);
    base.estimate_hours =
      item.estimate_hours === null || item.estimate_hours === undefined ? '' : String(item.estimate_hours);
  }
  return base;
}

export function InlineFullEditor({
  kind,
  item,
  initialDescription,
  features,
  fieldOptions,
  isBoard = false,
  onOptionQuery,
  onSave,
  onDelete,
  onCancel,
}: InlineFullEditorProps) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    itemToFormValues(item, initialDescription)
  );
  const [liveStatusOptions, setLiveStatusOptions] = useState<FieldOption[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    // Only request live transitions for items that have external workflow keys (e.g. Jira)
    if (!item.external_url) return;
    fetchFieldOptions('status', '', { kind, id: item.key })
      .then((opts) => {
        if (active && opts.some((o) => o.id !== undefined)) {
          setLiveStatusOptions(opts);
        }
      })
      .catch(() => {
        // Fall back silently to static statuses
      });
    return () => {
      active = false;
    };
  }, [item.external_url, item.key, kind]);

  const handleFieldChange = (name: string, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const payload = normalizeWorkItemPayload(kind, values);

      // Avoid overwriting rich remote descriptions (e.g. Jira ADF) when unchanged
      if ((values.description ?? '') === (item.description ?? '')) {
        delete payload.description;
      }

      // Send transition_id when a live workflow transition was selected
      if (typeof values.status === 'string' && values.status.startsWith('transition:')) {
        payload.transition_id = values.status.slice('transition:'.length);
        delete payload.status;
      } else if (values.status === item.status) {
        delete payload.status;
      }

      await onSave(payload);
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setSaving(false);
    }
  };

  const validOptions = error?.details?.validOptions ?? [];
  const errorField = error?.details?.field ?? '';

  return (
    <div
      className={isBoard ? 'board-card-detail' : 'tile-detail'}
      onClick={(e) => e.stopPropagation()}
    >
      <form className="inline-editor-form" onSubmit={(e) => void handleSubmit(e)}>
        {error && (
          <div className="inline-error" role="alert">
            <div>{error.message}</div>
            {validOptions.length > 0 && errorField && (
              <div className="option-chips">
                {validOptions.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className="option-chip"
                    onClick={() => handleFieldChange(errorField, opt)}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="inline-editor-grid">
          <WorkItemFields
            kind={kind}
            values={values}
            features={features}
            fieldOptions={fieldOptions}
            liveStatusOptions={liveStatusOptions}
            prefix={`inline-${kind}-${item.id}`}
            inlineLayout
            onChange={handleFieldChange}
            onOptionQuery={onOptionQuery}
          />
        </div>

        <div className="inline-footer">
          <div className="inline-footer-left">
            <button
              type="button"
              className="btn btn-danger btn-xs"
              onClick={() => void onDelete()}
              disabled={saving}
            >
              Delete
            </button>
            {item.external_url && (
              <a
                className="btn btn-ghost btn-xs"
                href={item.external_url}
                target="_blank"
                rel="noreferrer"
              >
                Open source ↗
              </a>
            )}
          </div>
          <div className="inline-footer-right">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={onCancel}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-xs" disabled={saving}>
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </form>

      <CollaborationPanel kind={kind} itemId={item.id} />
    </div>
  );
}
