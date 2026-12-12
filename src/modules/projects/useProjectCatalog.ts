import { useCallback, useEffect, useState } from 'react';
import { useTenantRequestScope } from '../../shared/hooks/useTenantRequestScope';
import { readProjects, type Project } from './projectRepository';

const empty: Project[] = [];

export function useProjectCatalog(tenantId: string | null | undefined) {
  const { scope, begin } = useTenantRequestScope(tenantId);
  const [result, setResult] = useState<{ scope: typeof scope; projects: Project[]; loading: boolean; error: boolean } | null>(null);
  const refresh = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin();
    setResult({ scope, projects: empty, loading: true, error: false });
    try {
      const projects = await readProjects(tenantId);
      if (isCurrent()) setResult({ scope, projects, loading: false, error: false });
    } catch {
      if (isCurrent()) setResult({ scope, projects: empty, loading: false, error: true });
    }
  }, [scope, begin, tenantId]);
  useEffect(() => { void refresh(); }, [refresh]);
  const current = result?.scope === scope ? result : null;
  return { projects: current?.projects || empty, loading: Boolean(tenantId && (!current || current.loading)), error: current?.error || false, refresh };
}
