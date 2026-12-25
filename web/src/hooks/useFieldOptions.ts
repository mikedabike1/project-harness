import { useCallback, useEffect, useState } from 'react';
import { fetchFieldOptions } from '../api/client';
import type { FieldOption } from '../types/domain';

export function useFieldOptions() {
  const [options, setOptions] = useState<Record<string, FieldOption[]>>({
    assignee: [],
    team: [],
    iteration: [],
  });

  const loadOption = useCallback(async (field: 'assignee' | 'team' | 'iteration', query = '') => {
    try {
      const list = await fetchFieldOptions(field, query);
      setOptions((prev) => ({ ...prev, [field]: list }));
    } catch {
      // Keep typing responsive if option lookup fails
    }
  }, []);

  useEffect(() => {
    void loadOption('assignee');
    void loadOption('team');
    void loadOption('iteration');
  }, [loadOption]);

  return { options, loadOption };
}
