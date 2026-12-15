import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { useTenantRequestScope } from "../../shared/hooks/useTenantRequestScope";
import { usePermissions } from "../../shared/hooks/usePermissions.js";
import { useCashCurrencies } from "../../shared/hooks/useCashCurrencies.js";
import { Badge, Button, Card, DataTable, Input, Notice, Toolbar } from "../../shared/ui/primitives.jsx";
import { toLocalIsoDate } from "../../services/date.js";
import { formatAmount, formatNumber, money } from "../../services/format.js";
import { previousTaxPeriod } from "./taxLedger.js";

const ERRORS = {
  fx_revaluation_period_not_ended: "Məzənnə fərqi yalnız bitmiş ay üçün hesablanır.",
  fx_revaluation_period_invalid: "Ay düzgün seçilməyib.",
  fx_revaluation_out_of_order: "Bu kassa və ya satış üçün sonrakı ay artıq hesablanıb; əvvəlki ay hesablanmır.",
  exchange_rate_missing: "Ayın son günü üçün məzənnə yoxdur. Valyutalar səhifəsində məzənnəni daxil edin.",
  accounting_period_locked: "Ay bağlanmış uçot dövrünə düşür.",
  permission_denied: "Bu əməliyyat üçün mühasibat redaktə icazəsi lazımdır.",
};
const errorText = (error) => {
  const key = Object.keys(ERRORS).find((code) => error?.message?.includes(code));
  return key ? ERRORS[key] : error?.message || "Naməlum xəta";
};

/**
 * Month-end revaluation of cash accounts and of receivables on sales in another currency.
 * Shown only when the company has a cash account in another currency (a sale in one needs it).
 * @param {{ tenantId?: string }} props
 */
export function FxRevaluationPanel({ tenantId }) {
  const { canEdit } = usePermissions();
  const canManage = canEdit("accounting");
  const hasForeignCash = useCashCurrencies(tenantId).some((currency) => currency !== "AZN");
  const [period, setPeriod] = useState(() => previousTaxPeriod(toLocalIsoDate()));
  const [rows, setRows] = useState(/** @type {any[]} */ ([]));
  const [saleRows, setSaleRows] = useState(/** @type {any[]} */ ([]));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(/** @type {any} */ (null));
  const [message, setMessage] = useState(/** @type {{ tone: string, text: string } | null} */ (null));
  const [busy, setBusy] = useState(false);
  const { begin } = useTenantRequestScope(tenantId || "");

  const load = useCallback(async () => {
    const isCurrent = begin();
    setError(null);
    if (!tenantId || !hasForeignCash || !/^\d{4}-\d{2}$/.test(period)) { setRows([]); setSaleRows([]); return; }
    setLoading(true);
    const args = { _tenant_id: tenantId, _period: period };
    const [cash, sales] = await Promise.all([
      supabase.rpc("fx_revaluation_preview", args),
      supabase.rpc("fx_receivable_revaluation_preview", args),
    ]);
    if (!isCurrent()) return;
    setLoading(false);
    const loadError = cash.error || sales.error;
    if (loadError) { setError(loadError); setRows([]); setSaleRows([]); return; }
    setRows(Array.isArray(cash.data) ? cash.data : []);
    setSaleRows(Array.isArray(sales.data) ? sales.data : []);
  }, [tenantId, hasForeignCash, period, begin]);
  useEffect(() => { load(); }, [load]);

  if (!hasForeignCash) return null;

  const pending = [...rows, ...saleRows].filter((row) => !row.done);
  const revalue = async () => {
    setBusy(true);
    setMessage(null);
    const { data: result, error: runError } = await supabase.rpc("run_fx_revaluation", { _tenant_id: tenantId, _period: period });
    setBusy(false);
    if (runError) { setMessage({ tone: "danger", text: errorText(runError) }); return; }
    const data = /** @type {{ accounts?: number, receivables?: number, gain?: number, loss?: number } | null} */ (result);
    const gain = Number(data?.gain || 0);
    const loss = Number(data?.loss || 0);
    setMessage({ tone: "success", text: Number(data?.accounts || 0) + Number(data?.receivables || 0) === 0
      ? "Bu ay üçün hesablanacaq kassa və ya debitor borcu yoxdur."
      : `Məzənnə fərqi yazıldı: gəlir ${money(gain)}, zərər ${money(loss)}.` });
    load();
  };

  return (
    <Card
      title="Valyuta kassaları və debitorların yenidən qiymətləndirilməsi"
      actions={<Toolbar><Button onClick={load} disabled={!tenantId || loading}>Yenilə</Button></Toolbar>}
    >
      <p className="u-margin-0 u-font-size-12px u-color-7a8782">
        Ayın sonunda xarici valyutalı kassanın qalığı ayın son gününün məzənnəsi ilə (Valyutalar səhifəsi; USD üçün məzənnə yoxdursa 1,70)
        yenidən qiymətləndirilir. Xarici valyutalı təhvil verilmiş satışlar üzrə müştərinin qalan borcu (1200) da eyni məzənnə ilə
        yenidən qiymətləndirilir. Fərq ayın son günü ilə yazılır: artım 4950 Məzənnə fərqindən gəlir, azalma 6950 Məzənnə fərqindən zərər hesabına.
      </p>
      {error && <Notice tone="danger">Məzənnə fərqi oxunmadı: {errorText(error)}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <Toolbar>
        <Input type="month" aria-label="Yenidən qiymətləndirmə ayı" value={period} onChange={(e) => setPeriod(e.target.value)} />
        {canManage && (
          <Button disabled={busy || loading || pending.length === 0} onClick={revalue}>{busy ? "Hesablanır…" : "Məzənnə fərqini hesabla"}</Button>
        )}
      </Toolbar>
      <DataTable
        columns={[
          { key: "account_name", label: "Kassa" },
          { key: "foreign_balance", label: "Qalıq", align: "right" },
          { key: "rate", label: "Məzənnə", align: "right" },
          { key: "book_value", label: "Uçotdakı dəyər", align: "right" },
          { key: "revalued_value", label: "Yeni dəyər", align: "right" },
          { key: "difference", label: "Fərq", align: "right" },
          { key: "status", label: "Status" },
        ]}
        rows={loading ? [] : rows}
        emptyText={loading ? "Yüklənir…" : "Seçilmiş ayın sonunda xarici valyutalı kassa yoxdur."}
        renderCell={renderCell}
      />
      <strong className="u-font-size-12px">Xarici valyutalı satışlar üzrə debitor borcları</strong>
      <DataTable
        columns={[
          { key: "order_no", label: "Satış" },
          { key: "customer_name", label: "Müştəri" },
          { key: "foreign_balance", label: "Qalan borc", align: "right" },
          { key: "rate", label: "Məzənnə", align: "right" },
          { key: "book_value", label: "Uçotdakı dəyər", align: "right" },
          { key: "revalued_value", label: "Yeni dəyər", align: "right" },
          { key: "difference", label: "Fərq", align: "right" },
          { key: "status", label: "Status" },
        ]}
        rows={loading ? [] : saleRows}
        emptyText={loading ? "Yüklənir…" : "Seçilmiş ayın sonunda xarici valyutalı açıq satış borcu yoxdur."}
        renderCell={renderCell}
      />
    </Card>
  );
}

/** @param {any} row @param {any} column @returns {import("react").ReactNode} */
function renderCell(row, column) {
  if (column.key === "account_name") return <strong>{row.account_name}</strong>;
  if (column.key === "order_no") return <strong>{row.order_no}</strong>;
  if (column.key === "foreign_balance") return formatAmount(row.foreign_balance, { currency: row.currency });
  if (column.key === "rate") return row.rate == null ? "—" : formatNumber(row.rate, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  if (column.key === "book_value") return money(Number(row.book_value || 0));
  if (column.key === "revalued_value") return row.revalued_value == null ? "—" : money(Number(row.revalued_value));
  if (column.key === "difference") {
    if (row.difference == null) return "—";
    const value = Number(row.difference);
    return <span className={value < 0 ? "u-color-danger" : undefined}>{value > 0 ? "+" : ""}{money(value)}</span>;
  }
  if (column.key === "status") {
    if (row.done) return <Badge tone="success">Hesablanıb</Badge>;
    if (row.rate_missing) return <Badge tone="danger">Məzənnə yoxdur</Badge>;
    if (row.later_done) return <Badge tone="neutral">Sonrakı ay hesablanıb</Badge>;
    return <Badge tone="warning">Gözləyir</Badge>;
  }
  return row[column.key];
}
