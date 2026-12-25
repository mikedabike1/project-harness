import type { FormEvent } from 'react';
import { kindDisplayName } from '../logic/constants';
import type { ApiError, Feature, FieldOption, WorkItemKind } from '../types/domain';
import { WorkItemFields } from './WorkItemFields';

interface CreateDrawerProps {
  open: boolean;
  kind: WorkItemKind | null;
  values: Record<string, string>;
  features: Feature[];
  fieldOptions: Record<string, FieldOption[]>;
  error: ApiError | null;
  saving: boolean;
  onFieldChange: (name: string, value: string) => void;
  onOptionQuery: (field: 'assignee' | 'team' | 'iteration', query: string) => void;
  onSubmit: (event: FormEvent) => void;
  onClose: () => void;
}

export function CreateDrawer({
  open,
  kind,
  values,
  features,
  fieldOptions,
  error,
  saving,
  onFieldChange,
  onOptionQuery,
  onSubmit,
  onClose,
}: CreateDrawerProps) {
  const label = kind ? kindDisplayName(kind) : 'Feature';
  const validOptions = error?.details?.validOptions ?? [];
  const errorField = error?.details?.field ?? '';

  return (
    <>
      <div className="drawer-backdrop" hidden={!open} onClick={onClose} />
      <aside
        className={`drawer${open ? ' open' : ''}`}
        aria-hidden={!open}
        aria-labelledby="drawer-title"
      >
        <div className="drawer-header">
          <div>
            <span className={`kind-pill ${kind ?? 'feature'}`}>{label}</span>
            <h2 id="drawer-title" className="drawer-title">
              New {label}
            </h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close panel" onClick={onClose}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form className="drawer-form" onSubmit={onSubmit}>
          {error && (
            <div className="drawer-error" role="alert">
              <div>{error.message}</div>
              {validOptions.length > 0 && errorField && (
                <div className="option-chips">
                  {validOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      className="option-chip"
                      onClick={() => onFieldChange(errorField, opt)}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="drawer-fields">
            {open && kind && (
              <WorkItemFields
                kind={kind}
                values={values}
                features={features}
                fieldOptions={fieldOptions}
                prefix="drawer"
                onChange={onFieldChange}
                onOptionQuery={onOptionQuery}
              />
            )}
          </div>

          <div className="drawer-footer">
            <div />
            <div className="drawer-footer-right">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </form>
      </aside>
    </>
  );
}
