import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { readAllRows } from '../../services/readAllRows.js';
import { useRealtimeResync } from './useRealtimeResync.js';
import { useTenantRequestScope } from './useTenantRequestScope';

// Cost of goods booked when each order was delivered (order_accounting_events.cogs, the FIFO/average cost the
// delivery posted to 5000). Project profitability uses it for delivered sales instead of today's stock price.
// Map of order id -> cost; an order that is not in the map has no delivery yet.
export function useDeliveryCosts(tenantId) {
  const { begin } = useTenantRequestScope(tenantId);
  const [costs, setCosts] = useState(() => new Map());

  useEffect(() => { setCosts(new Map()); }, [tenantId]);
  const fetchCosts = useCallback(async () => {
    if (!tenantId) { setCosts(new Map()); return; }
    const isCurrent = begin();
    const { data, error } = await readAllRows(() => supabase.from('order_accounting_events')
      .select('id,order_id,cogs').eq('tenant_id', tenantId).eq('event_type', 'delivery').order('id'));
    if (!isCurrent() || error) return;
    setCosts(new Map((data || []).map((row) => [String(row.order_id), Number(row.cogs || 0)])));
  }, [tenantId, begin]);

  useEffect(() => { fetchCosts(); }, [fetchCosts]);
  // Delivery changes the order's status in the same transaction, so the orders feed signals a new cost.
  useRealtimeResync(tenantId, ['orders'], fetchCosts, { channelPrefix: 'delivery-costs' });
  return costs;
}
