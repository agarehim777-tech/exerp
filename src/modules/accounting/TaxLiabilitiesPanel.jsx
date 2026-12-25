import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { useTenantRequestScope } from "../../shared/hooks/useTenantRequestScope";
import { usePermissions } from "../../shared/hooks/usePermissions.js";
import { Badge, Button, Card, DataTable, Input, Notice, Select, Toolbar } from "../../shared/ui/primitives.jsx";
import { formatPaymentDate, parsePaymentDate, toLocalIsoDate } from "../../services/date.js";
import { money } from "../../services/format.js";
import { buildTaxLiabilityRows, previousTaxPeriod, taxPeriodDates } from "./taxLedger.js";

const STATUS_TONE = { "Gecikib": "danger", "Bu gün": "danger", "Yaxınlaşır": "warning", "Planlı": "neutral", "Ödənilib": "success", "Öhdəlik yoxdur": "neutral", "Əvəzləşdirilməyib": "warning" };
const PAY_ERRORS = {
  insufficient_funds: "Seçilmiş kassada kifayət qədər vəsait yoxdur.",
  vat_period_not_ended: "Ay bitməmiş ƏDV ödənilmir.",
  accounting_period_locked: "Bugünkü tarix bağlanmış dövrdədir.",
  permission_denied: "ƏDV ödəmək üçün maliyyə redaktə icazəsi lazımdır.",
};
const isPeriod = (value) => /^\d{4}-\d{2}$/.test(value);

/** @param {{ tenantId?: string }} props */
export function TaxLiabilitiesPanel({ tenantId }) {
  const today = toLocalIsoDate();
  const { canEdit } = usePermissions();
  const canPay = canEdit("finance");
  const [period, setPeriod] = useState(() => previousTaxPeriod(today));
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [cashAccounts, setCashAccounts] = useState([]);
  const [accountId, setAccountId] = useState("");
  const [paying, setPaying] = useState(false);
  const [message, setMessage] = useState(null);
  const { begin } = useTenantRequestScope(JSON.stringify([tenantId || "", period]));

  const load = useCallback(async () => {
    const isCurrent = begin();
    setRows([]);
    setError(null);
    setWarnings([]);
    if (!tenantId || !isPeriod(period)) return;
    setLoading(true);
    const { from, to } = taxPeriodDates(period);
    const [month, vat, payroll] = await Promise.all([
      supabase.rpc("trial_balance", { _tenant: tenantId, _from: from, _to: to }),
      supabase.rpc("vat_balance", { _tenant_id: tenantId, _period: period }),
      supabase.rpc("payroll_tax_balance", { _tenant_id: tenantId, _period: period }),
    ]);
    if (!isCurrent()) return;
    setLoading(false);
    if (month.error) { setError(month.error); return; }
    setWarnings([
      vat.error && `ƏDV göstərilmir: ${vat.error.message}`,
      payroll.error && `Əmək haqqı vergiləri göstərilmir: ${payroll.error.message}`,
    ].filter(Boolean));
    setRows(buildTaxLiabilityRows({
      period,
      today,
      periodBalance: month.data || [],
      vatBalance: vat.error || !vat.data || typeof vat.data !== "object" ? null : vat.data,
      payrollTaxes: payroll.error || !Array.isArray(payroll.data) ? [] : payroll.data,
    }));
  }, [tenantId, period, today, begin]);
  useEffect(() => { load(); }, [load]);

  // Cash accounts VAT is paid from (pay_vat, migration 20261211090000).
  useEffect(() => {
    if (!tenantId || !canPay) { setCashAccounts([]); return undefined; }
    let active = true;
    Promise.resolve(supabase.from("cash_accounts").select("id,name,currency").eq("tenant_id", tenantId).eq("is_active", true).order("name"))
      .then(({ data }) => { if (active) setCashAccounts(data || []); })
      .catch(() => { if (active) setCashAccounts([]); });
    return () => { active = false; };
  }, [tenantId, canPay]);

  const vatRow = rows.find((row) => row.key === "vat");
  const monthEnded = isPeriod(period) && taxPeriodDates(period).to < today;
  const vatToSettle = Boolean(vatRow && (vatRow.outstanding > 0.005 || vatRow.offset > 0.005));

  const payVat = async () => {
    setPaying(true);
    setMessage(null);
    const { data, error: payError } = await supabase.rpc("pay_vat", { _tenant_id: tenantId, _period: period, _account_id: accountId });
    setPaying(false);
    if (payError) {
      const key = Object.keys(PAY_ERRORS).find((code) => payError.message?.includes(code));
      setMessage({ tone: "danger", text: key ? PAY_ERRORS[key] : payError.message });
      return;
    }
    const result = /** @type {{ amount?: number, offset?: number } | null} */ (data);
    const paid = Number(result?.amount || 0);
    const offset = Number(result?.offset || 0);
    setMessage({ tone: "success", text: [paid > 0 && `ƏDV ödənildi: ${money(paid)}`, offset > 0 && `əvəzləşdirildi: ${money(offset)}`].filter(Boolean).join(" · ") || "Ödəniləcək ƏDV yoxdur." });
    load();
  };

  const due = isPeriod(period) ? taxPeriodDates(period).due : null;
  const outstanding = rows.reduce((sum, row) => sum + row.outstanding, 0);

  return (
    <Card
      title="Vergi öhdəlikləri"
      actions={<Toolbar><Input type="month" aria-label="Vergi dövrü" value={period} onChange={(event) => setPeriod(event.target.value)} /><Button onClick={load} disabled={!tenantId || loading}>Yenilə</Button></Toolbar>}
    >
      <p className="u-margin-0 u-font-size-12px u-color-text_muted">
        Məbləğlər mühasibat kitabındandır. Seçilmiş ay üzrə ƏDV, gəlir vergisi və sosial ödənişlər növbəti ayın 20-dək ödənilir{due ? ` (${formatPaymentDate(parsePaymentDate(due))})` : ""}. Əmək haqqı vergiləri HR → Əmək haqqı tabında ödənilir.
      </p>
      {error && <Notice tone="danger">Vergi öhdəlikləri oxunmadı: {error.message}</Notice>}
      {warnings.map((text) => <Notice key={text} tone="warning">{text}</Notice>)}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      {!error && !loading && rows.length > 0 && (
        <Notice tone={outstanding > 0.005 ? "warning" : "success"}>
          {outstanding > 0.005 ? `Ödəniləcək cəmi: ${money(outstanding)}` : "Bu ay üzrə ödəniləcək vergi öhdəliyi yoxdur."}
        </Notice>
      )}
      {canPay && vatToSettle && (
        <Toolbar>
          {monthEnded ? (
            <>
              <Select aria-label="ƏDV ödəniləcək kassa" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                <option value="">Kassa seçin</option>
                {cashAccounts.map((account) => <option key={account.id} value={account.id}>{account.name} ({account.currency})</option>)}
              </Select>
              <Button disabled={paying || !accountId} onClick={payVat}>
                {paying ? "Ödənilir…" : vatRow.outstanding > 0.005 ? `ƏDV-ni ödə (${money(vatRow.outstanding)})` : "ƏDV-ni əvəzləşdir"}
              </Button>
            </>
          ) : <span className="u-font-size-12px u-color-text_muted">ƏDV ay bitəndən sonra ödənilir.</span>}
        </Toolbar>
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
        loading={loading} emptyText="Məlumat yoxdur."
        renderCell={(/** @type {any} */ row, column) => {
          if (column.key === "title") return <><strong>{row.title}</strong><br /><small className="u-color-text_muted">{row.detail}</small></>;
          if (column.key === "accrued") return money(row.accrued);
          if (column.key === "outstanding") {
            return row.carryForward > 0
              ? <>{money(row.outstanding)}<br /><small className="u-color-text_muted">Növbəti aya keçən əvəzləşdirmə: {money(row.carryForward)}</small></>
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
