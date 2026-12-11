import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { useTenantRequestScope } from "../../shared/hooks/useTenantRequestScope";
import { Badge, Button, Card, DataTable, Input, Notice, Toolbar } from "../../shared/ui/primitives.jsx";
import { formatPaymentDate, parsePaymentDate, toLocalIsoDate } from "../../services/date.js";
import { money } from "../../services/format.js";
import { buildTaxLiabilityRows, previousTaxPeriod, taxPeriodDates } from "./taxLedger.js";

const STATUS_TONE = { "Gecikib": "danger", "Bu gün": "danger", "Yaxınlaşır": "warning", "Planlı": "neutral", "Ödənilib": "success", "Öhdəlik yoxdur": "neutral" };
const LEDGER_START = "1900-01-01";

/** @param {{ tenantId?: string }} props */
export function TaxLiabilitiesPanel({ tenantId }) {
  const today = toLocalIsoDate();
  const [period, setPeriod] = useState(() => previousTaxPeriod(today));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [payrollError, setPayrollError] = useState(null);
  const { begin } = useTenantRequestScope(JSON.stringify([tenantId || "", period]));

  const load = useCallback(async () => {
    const isCurrent = begin();
    setRows([]);
    setError(null);
    setPayrollError(null);
    if (!tenantId || !/^\d{4}-\d{2}$/.test(period)) return;
    setLoading(true);
    const { from, to } = taxPeriodDates(period);
    const [month, total, payroll] = await Promise.all([
      supabase.rpc("trial_balance", { _tenant: tenantId, _from: from, _to: to }),
      supabase.rpc("trial_balance", { _tenant: tenantId, _from: LEDGER_START, _to: today }),
      supabase.rpc("payroll_tax_balance", { _tenant_id: tenantId, _period: period }),
    ]);
    if (!isCurrent()) return;
    setLoading(false);
    const ledgerError = month.error || total.error;
    if (ledgerError) { setError(ledgerError); return; }
    if (payroll.error) setPayrollError(payroll.error);
    setRows(buildTaxLiabilityRows({
      period,
      today,
      periodBalance: month.data || [],
      cumulativeBalance: total.data || [],
      payrollTaxes: payroll.error || !Array.isArray(payroll.data) ? [] : payroll.data,
    }));
  }, [tenantId, period, today, begin]);
  useEffect(() => { load(); }, [load]);

  const due = /^\d{4}-\d{2}$/.test(period) ? taxPeriodDates(period).due : null;
  const outstanding = rows.reduce((sum, row) => sum + row.outstanding, 0);

  return (
    <Card
      title="Vergi öhdəlikləri"
      actions={<Toolbar><Input type="month" aria-label="Vergi dövrü" value={period} onChange={(event) => setPeriod(event.target.value)} /><Button onClick={load} disabled={!tenantId || loading}>Yenilə</Button></Toolbar>}
    >
      <p className="u-margin-0 u-font-size-12px u-color-7a8782">
        Məbləğlər mühasibat kitabındandır. Seçilmiş ay üzrə ƏDV, gəlir vergisi və sosial ödənişlər növbəti ayın 20-dək ödənilir{due ? ` (${formatPaymentDate(parsePaymentDate(due))})` : ""}. Əmək haqqı vergiləri HR → Əmək haqqı tabında ödənilir.
      </p>
      {error && <Notice tone="danger">Vergi öhdəlikləri oxunmadı: {error.message}</Notice>}
      {payrollError && <Notice tone="warning">Əmək haqqı vergiləri göstərilmir: {payrollError.message}</Notice>}
      {!error && !loading && rows.length > 0 && (
        <Notice tone={outstanding > 0.005 ? "warning" : "success"}>
          {outstanding > 0.005 ? `Ödəniləcək cəmi: ${money(outstanding)}` : "Bu gün ödəniləcək vergi öhdəliyi yoxdur."}
        </Notice>
      )}
      <DataTable
        columns={[
          { key: "title", label: "Öhdəlik" },
          { key: "accounts", label: "Hesab" },
          { key: "accrued", label: "Ay üzrə hesablanıb", align: "right" },
          { key: "outstanding", label: "Ödənilməyib", align: "right" },
          { key: "due", label: "Son tarix" },
          { key: "status", label: "Status" },
        ]}
        rows={loading ? [] : rows.map((row) => ({ ...row, id: row.key }))}
        emptyText={loading ? "Yüklənir…" : "Məlumat yoxdur."}
        renderCell={(/** @type {any} */ row, column) => {
          if (column.key === "title") return <><strong>{row.title}</strong><br /><small className="u-color-7a8782">{row.detail}</small></>;
          if (column.key === "accrued") return money(row.accrued);
          if (column.key === "outstanding") {
            return row.carryForward > 0
              ? <>{money(0)}<br /><small className="u-color-7a8782">Əvəzləşdirməyə keçir: {money(row.carryForward)}</small></>
              : money(row.outstanding);
          }
          if (column.key === "due") return formatPaymentDate(parsePaymentDate(row.due));
          if (column.key === "status") return <Badge tone={STATUS_TONE[row.status] || "neutral"}>{row.status}</Badge>;
          return row[column.key];
        }}
      />
    </Card>
  );
}
