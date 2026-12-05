import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { useRealtimeResync } from "./useRealtimeResync";
import { useTenantRequestScope } from "./useTenantRequestScope";
import { readAllRows, readRowsByIds } from "../../services/readAllRows";

export function useSalesBonusLedger(tenantId) {
  const { begin } = useTenantRequestScope(tenantId);
  const [assignments, setAssignments] = useState([]);
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => { setAssignments([]); setEntries([]); }, [tenantId]);
  const refresh = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin();
    setLoading(true);
    const [assignmentResult, entryResult] = await Promise.all([
      readAllRows(() => supabase.from("order_bonus_assignments").select("*").eq("tenant_id", tenantId).order("effective_from", { ascending: false }).order("id")),
      readAllRows(() => supabase.from("sales_bonus_entries").select("*").eq("tenant_id", tenantId).order("accrued_on", { ascending: false }).order("id")),
    ]);
    if (!isCurrent()) return;
    const nextError = assignmentResult.error || entryResult.error;
    setError(nextError || null);
    if (!assignmentResult.error) setAssignments(assignmentResult.data || []);
    if (!entryResult.error) {
      const rawEntries = entryResult.data || [];
      const orderIds = [...new Set(rawEntries.map((row) => row.order_id).filter(Boolean))];
      let ordersById = new Map();
      let customersById = new Map();
      if (orderIds.length) {
        const { data: orderRows, error: orderError } = await readRowsByIds(orderIds, (chunk) => supabase.from("orders")
          .select("id,order_no,customer_id,items:order_items(qty,unit_price,description,line_no,product:products(name))")
          .eq("tenant_id", tenantId).in("id", chunk).order("id"));
        if (!isCurrent()) return;
        if (orderError) setError(orderError);
        else {
          ordersById = new Map((orderRows || []).map((row) => [row.id, row]));
          const customerIds = [...new Set((orderRows || []).map((row) => row.customer_id).filter(Boolean))];
          if (customerIds.length) {
            const { data: customerRows, error: customerError } = await readRowsByIds(customerIds, (chunk) => supabase.from("customers")
              .select("id,name").eq("tenant_id", tenantId).in("id", chunk).order("id"));
            if (!isCurrent()) return;
            if (customerError) setError(customerError);
            else customersById = new Map((customerRows || []).map((row) => [row.id, row]));
          }
        }
      }
      setEntries(rawEntries.map((entry) => {
        const order = ordersById.get(entry.order_id);
        return { ...entry, order: order ? { ...order, customer: customersById.get(order.customer_id) || null } : null };
      }));
    }
    setLoading(false);
  }, [tenantId, begin]);

  useEffect(() => { refresh(); }, [refresh]);
  useRealtimeResync(tenantId, ["order_bonus_assignments", "sales_bonus_entries"], refresh, { channelPrefix: "sales-bonus-ledger" });

  const replaceAssignments = async (orderId, effectiveFrom, allocations, reason) => {
    const { error: rpcError } = await supabase.rpc("set_order_bonus_assignments", {
      _order_id: orderId,
      _effective_from: effectiveFrom,
      _allocations: allocations,
      _reason: reason || null,
    });
    if (rpcError) throw rpcError;
    await refresh();
  };

  // A cancelled or deleted sale, or a reversed payment, leaves its bonus entries as 'reversed' for the audit
  // trail; they are no longer owed to the seller, so totals and counts skip them.
  const rows = useMemo(() => entries.filter((entry) => entry.status !== "reversed").map((entry) => {
    // The sold products, so the bonus lists name them (they read "Kassa daxilolması") and show the order lines.
    const productLines = [...(entry.order?.items || [])]
      .sort((a, b) => Number(a.line_no || 0) - Number(b.line_no || 0))
      .map((item) => ({ product: item.product?.name || item.description || "Məhsul", qty: Number(item.qty || 0), price: Number(item.unit_price || 0) }));
    const product = productLines.length
      ? `${productLines[0].product}${productLines.length > 1 ? ` +${productLines.length - 1}` : ""}`
      : "Kassa daxilolması";
    return {
    id: entry.id,
    paymentId: entry.cash_transaction_id,
    orderId: entry.order?.order_no || entry.order_id,
    date: entry.accrued_on,
    customer: entry.order?.customer?.name || "—",
    product,
    productLines,
    paymentMethod: "Kassa/bank",
    seller: entry.seller_name,
    rate: Number(entry.rate || 0),
    paid: Number(entry.payment_amount || 0),
    bonusAmount: Number(entry.bonus_amount || 0),
    status: entry.status,
    };
  }), [entries]);

  return { assignments, entries, rows, loading, error, refresh, replaceAssignments };
}
