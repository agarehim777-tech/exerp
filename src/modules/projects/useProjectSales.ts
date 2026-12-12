import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { readAllRows } from '../../services/readAllRows.js';
import { orderStatusLabel } from '../../shared/lib/orderStatus';
import { useTenantRequestScope } from '../../shared/hooks/useTenantRequestScope';
import { useRealtimeResync } from '../../shared/hooks/useRealtimeResync.js';

type Source = {
  id: string; total: number; paid_amount: number | null; order_date: string | null; status: string | null; currency: string | null; project_id: string | null;
  items: { description: string | null; qty: number }[];
  accounting_events: { event_type: string; cogs: number | null }[];
};

export function toProjectSale(order: Source) {
  const postedCost = order.accounting_events.find(event => event.event_type === 'delivery')?.cogs ?? null;
  return {
    id: order.id, date: order.order_date, amount: Number(order.total || 0), paid: Number(order.paid_amount || 0),
    status: orderStatusLabel(order.status), currency: order.currency || 'AZN', postedCost, projectId: order.project_id,
    reversed: order.accounting_events.some(event => event.event_type === 'cancellation'),
    productLines: order.items.map(item => ({ product: item.description || '', qty: Number(item.qty || 0) })),
  };
}

type Order = ReturnType<typeof toProjectSale>;
const empty: Order[] = [];

export function useProjectSales(tenantId: string | null) {
  const { scope, begin } = useTenantRequestScope(tenantId);
  const [result, setResult] = useState<{ scope: typeof scope; orders: Order[]; error: boolean; loading: boolean } | null>(null);

  const refresh = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin();
    setResult({ scope, orders: empty, loading: true, error: false });
    try {
      const { data, error } = await readAllRows(() => supabase.from('orders').select(
        'id,total,paid_amount,order_date,status,currency,project_id,items:order_items(description,qty),accounting_events:order_accounting_events(event_type,cogs)',
        { count: 'exact' },
      ).eq('tenant_id', tenantId).neq('status', 'cancelled').order('order_date').order('id'));
      if (!isCurrent()) return;
      if (error) throw error;
      const orders = (data as Source[]).map(toProjectSale).filter(order => !order.reversed);
      setResult({ scope, orders, loading: false, error: false });
    } catch {
      if (isCurrent()) setResult({ scope, orders: empty, loading: false, error: true });
    }
  }, [tenantId, scope, begin]);

  useEffect(() => { void refresh(); }, [refresh]);
  useRealtimeResync(tenantId, ['orders', 'order_items'], refresh, { channelPrefix: 'project-sales' });
  const current = result?.scope === scope ? result : null;
  return { orders: current?.orders || empty, loading: Boolean(tenantId && (!current || current.loading)), error: current?.error || false, refresh };
}
