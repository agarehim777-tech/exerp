import { useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { readAllRows } from '../../services/readAllRows.js';
import { salesHistoryStart } from '../lib/monthlySales.ts';
import { useTenantRequestScope } from './useTenantRequestScope';

type Sale = { order_date: string | null; total: number | null; currency: string | null; status: string | null };

/**
 * Every sale of the chart's twelve months, amounts only. The app keeps just the newest 200 sales in memory, so a
 * busier company's older months would come out too small. Not asked for (`needed` false) while those are all there is.
 */
export function useSalesHistory(tenantId: string | null | undefined, needed: boolean, revision: string) {
  const { begin } = useTenantRequestScope(tenantId);
  const [state, setState] = useState<{ tenantId: string; rows: Sale[] | null } | null>(null);
  useEffect(() => {
    const isCurrent = begin();
    if (!tenantId || !needed) return;
    readAllRows(() => supabase.from('orders').select('id,order_date,total,currency,status')
      .eq('tenant_id', tenantId).neq('status', 'cancelled').gte('order_date', salesHistoryStart()).order('id'))
      .then(({ data, error }: { data: Sale[] | null; error: unknown }) => {
        if (!isCurrent()) return;
        if (error) console.warn('sales history failed', error);
        setState({ tenantId, rows: error ? null : data || [] });
      })
      .catch(() => { if (isCurrent()) setState({ tenantId, rows: null }); });
  }, [tenantId, needed, revision, begin]);
  const current = state && state.tenantId === tenantId ? state : null;
  return { rows: current?.rows ?? null, failed: Boolean(current && !current.rows) };
}
