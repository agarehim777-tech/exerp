import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { useTenantRequestScope } from './useTenantRequestScope';

export const AUDIT_PAGE_SIZE = 100;
const emptyStats = { total: 0, inserts: 0, updates: 0, deletes: 0 };

export function useAuditLogs(tenantId, { table = '', action = '', search = '', from = '', through = '', page = 1 } = {}) {
  const { scope, begin } = useTenantRequestScope(tenantId);
  const key = JSON.stringify([scope, table, action, search, from, through, page]);
  const [result, setResult] = useState(null);

  const refresh = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin();
    setResult(null);
    try {
      const { data, error } = await supabase.rpc('search_company_audit_logs', {
        _tenant_id: tenantId, _table: table, _action: action, _query: search,
        _from: from || undefined, _through: through || undefined,
        _offset: (page - 1) * AUDIT_PAGE_SIZE,
      });
      if (error) throw error;
      const payload = /** @type {{ rows: any[], stats: typeof emptyStats }} */ (data);
      if (isCurrent()) setResult({ key, logs: payload.rows, stats: payload.stats, error: null });
    } catch (error) {
      if (isCurrent()) setResult({ key, logs: [], stats: emptyStats, error });
    }
  }, [tenantId, begin, key, table, action, search, from, through, page]);

  useEffect(() => { void refresh(); }, [refresh]);
  const current = result?.key === key ? result : null;
  return { logs: current?.logs || [], stats: current?.stats || emptyStats,
    error: current?.error || null, loading: Boolean(tenantId && !current), refresh };
}
