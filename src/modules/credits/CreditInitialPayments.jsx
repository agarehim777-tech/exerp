import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { money } from "../../services/format.js";
import { formatDateTime } from "../../services/date.js";
// Same name as the Kassa category, so one down payment is not called two different things.
import { CREDIT_INITIAL_PAYMENT_LABEL } from "../../shared/lib/cashCategories.ts";

function formatStamp(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return formatDateTime(date, { seconds: false, shortYear: true });
}

/**
 * Kredit üzrə beh və ilkin ödənişlərin ayrı-ayrı tarixçəsi.
 * Mənbə: audit_events (credits modulu) — hər sətir tarix, məbləğ və qeyd göstərir.
 */
export function useCreditInitialPayments(creditId) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    if (!creditId) {
      setRows([]);
      return;
    }
    setLoading(true);
    try {
      const auditQuery = supabase
        .from("audit_events")
        .select("id,action,detail,payload,created_at")
        .eq("module", "credits")
        .in("action", ["create_draft", "initial_payment"])
        .contains("payload", { credit_id: creditId })
        .order("created_at", { ascending: true });
      // Yalnız kredit müqaviləsinə birbaşa bağlı ilkin ödəniş yazıları götürülür —
      // sifarişə aid digər ödənişlər behin cəminə qarışmamalıdır.
      const cashQuery = supabase
        .from("cash_transactions")
        .select("id,amount,category,description,occurred_at,created_at")
        .eq("direction", "in")
        .eq("category", "credit_initial")
        .eq("reference_id", creditId)
        .order("occurred_at", { ascending: true });
      const [auditResult, cashResult] = await Promise.all([auditQuery, cashQuery]);
      if (auditResult.error) throw auditResult.error;
      // A down payment returned to the customer (its reversal row points back at it) is no longer paid.
      const cashIds = (cashResult.data || []).map((row) => row.id);
      const reversals = cashIds.length
        ? await supabase.from("cash_transactions").select("reversal_of").in("reversal_of", cashIds)
        : { data: [], error: null };
      // Without the reversal rows a returned down payment would show as still paid.
      if (reversals.error) throw reversals.error;
      const reversedIds = new Set((reversals.data || []).map((row) => row.reversal_of));
      const auditRows = (auditResult.data || [])
        .map((row) => {
          const payload = /** @type {Record<string, any>} */ (row.payload || {});
          const amount =
            row.action === "create_draft"
              ? Number(payload.paid_initial || 0)
              : Number(payload.amount || 0);
          if (amount <= 0) return null;
          return {
            id: row.id,
            date: row.created_at,
            amount,
            kind: row.action === "create_draft" ? "Beh (satış anında)" : CREDIT_INITIAL_PAYMENT_LABEL,
            note: payload.note || row.detail || "",
            paidTotal: Number(payload.paid_initial || 0),
            target: Number(payload.required_initial || 0),
          };
        })
        .filter(Boolean);
      // Kassa sorğusu uğursuz olarsa audit tarixçəsi göstərilməyə davam edir.
      const cashRows = cashResult.error
        ? []
        : (cashResult.data || []).filter((row) => !reversedIds.has(row.id)).map((row) => ({
            id: `cash-${row.id}`,
            date: row.occurred_at || row.created_at,
            amount: Number(row.amount || 0),
            kind: CREDIT_INITIAL_PAYMENT_LABEL,
            note: row.description || "Kassaya daxil olub",
          }));
      // With no audit history the cash rows are the only source: a failed cash read must not look like "no payments".
      if (!auditRows.length && cashResult.error) throw cashResult.error;
      setRows(auditRows.length ? auditRows : cashRows);
      setError(null);
    } catch (nextError) {
      setError(nextError);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [creditId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { rows, loading, error, refresh };
}

export function CreditInitialPaymentsHistory({ creditId, orderId, orderNo, refreshKey = 0 }) {
  const { rows, loading, error, refresh } = useCreditInitialPayments(creditId);

  useEffect(() => {
    if (refreshKey) refresh();
  }, [refreshKey, refresh]);

  const collected = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);

  return (
    <div className="credit-schedule-preview">
      <strong>Beh / ilkin ödəniş tarixçəsi</strong>
      {loading ? <p className="form-help">Yüklənir…</p> : null}
      {error ? <p className="form-help">Tarixçə oxunmadı: {error.message}</p> : null}
      {!loading && !error && rows.length === 0 ? (
        <p className="form-help">Hələ ilkin ödəniş qeydə alınmayıb.</p>
      ) : null}
      {rows.length > 0 ? (
        <div className="credit-schedule-preview-scroll">
          <table className="credit-schedule-preview-table">
            <thead>
              <tr>
                <th>Tarix</th>
                <th>Növ</th>
                <th>Məbləğ</th>
                <th>Qeyd</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatStamp(row.date)}</td>
                  <td>{row.kind}</td>
                  <td>{money(row.amount)}</td>
                  <td>{row.note}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={2}><strong>Cəmi yığılıb</strong></td>
                <td colSpan={2}><strong>{money(collected)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export default CreditInitialPaymentsHistory;

