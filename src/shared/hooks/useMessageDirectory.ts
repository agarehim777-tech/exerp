import { useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { readAllRows } from '../../services/readAllRows.js';
import { useTenantRequestScope } from './useTenantRequestScope';

type Option = { id: string; name: string };
type Directory = { options: Option[]; error: boolean; loading: boolean };
const empty: Directory = { options: [], error: false, loading: false };

export function useMessageDirectory(tenantId: string | null | undefined, userId: string | undefined, enabled: boolean): Directory {
  const { scope, begin } = useTenantRequestScope(enabled && tenantId && userId ? `${tenantId}:${userId}` : null);
  const [result, setResult] = useState<{ scope: typeof scope; directory: Directory } | null>(null);
  useEffect(() => {
    if (!scope.tenantId || !tenantId) return;
    const isCurrent = begin();
    void (async () => {
      try {
        const { data, error } = await readAllRows(() => supabase.rpc('list_message_participants', { _tenant_id: tenantId })
          .order('full_name').order('user_id'));
        if (!isCurrent()) return;
        if (error) throw error;
        const options = (data || []).map(row => ({ id: row.user_id, name: row.full_name || `İstifadəçi · ${row.user_id.slice(0, 8)}` }));
        setResult({ scope, directory: { options, error: false, loading: false } });
      } catch {
        if (isCurrent()) setResult({ scope, directory: { ...empty, error: true } });
      }
    })();
  }, [scope, tenantId, begin]);
  if (!scope.tenantId) return empty;
  return result?.scope === scope ? result.directory : { ...empty, loading: true };
}
