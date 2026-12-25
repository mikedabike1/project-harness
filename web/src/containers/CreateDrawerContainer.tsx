import { useEffect, useState, type FormEvent } from 'react';
import { CreateDrawer } from '../components/CreateDrawer';
import { normalizeWorkItemPayload } from '../logic/workspace';
import type { ApiError, DrawerState, Feature, FieldOption, WorkItemKind } from '../types/domain';

interface CreateDrawerContainerProps {
  drawer: DrawerState | null;
  features: Feature[];
  fieldOptions: Record<string, FieldOption[]>;
  onOptionQuery: (field: 'assignee' | 'team' | 'iteration', query: string) => void;
  onCreate: (kind: WorkItemKind, payload: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
  showToast: (message: string, isError?: boolean) => void;
}

function buildInitialValues(drawer: DrawerState | null): Record<string, string> {
  if (!drawer) return {};
  const defaults = drawer.defaults ?? {};
  const base: Record<string, string> = {
    title: '',
    description: '',
    status: drawer.kind === 'task' ? 'todo' : 'backlog',
    priority: 'medium',
    assignee: '',
    team: '',
    iteration: '',
  };
  if (drawer.kind === 'feature') base.target_date = '';
  if (drawer.kind === 'pbi') {
    base.feature_id = String(defaults.feature_id ?? '');
    base.story_points = '';
    base.acceptance_criteria = '';
  }
  if (drawer.kind === 'task') {
    base.pbi_id = defaults.pbi_id ? String(defaults.pbi_id) : '';
    base.estimate_hours = '';
  }
  return base;
}

export function CreateDrawerContainer({
  drawer,
  features,
  fieldOptions,
  onOptionQuery,
  onCreate,
  onClose,
  showToast,
}: CreateDrawerContainerProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValues(buildInitialValues(drawer));
    setError(null);
    if (drawer) {
      onOptionQuery('assignee', '');
      onOptionQuery('team', '');
      onOptionQuery('iteration', '');
    }
  }, [drawer, onOptionQuery]);

  const handleFieldChange = (name: string, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!drawer) return;
    setError(null);
    setSaving(true);
    try {
      const payload = normalizeWorkItemPayload(drawer.kind, values);
      await onCreate(drawer.kind, payload);
      onClose();
    } catch (err) {
      const apiErr = err as ApiError;
      setError(apiErr);
      showToast(apiErr.message ?? 'Save failed.', true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <CreateDrawer
      open={drawer !== null}
      kind={drawer?.kind ?? null}
      values={values}
      features={features}
      fieldOptions={fieldOptions}
      error={error}
      saving={saving}
      onFieldChange={handleFieldChange}
      onOptionQuery={onOptionQuery}
      onSubmit={(e) => void handleSubmit(e)}
      onClose={onClose}
    />
  );
}
