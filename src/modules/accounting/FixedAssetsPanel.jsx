import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { useTenantRequestScope } from "../../shared/hooks/useTenantRequestScope";
import { usePermissions } from "../../shared/hooks/usePermissions.js";
import { Badge, Button, Card, DataTable, FormGrid, Input, Notice, Select, StatCard, StatGrid, TableActions, Toolbar } from "../../shared/ui/primitives.jsx";
import { toLocalIsoDate } from "../../services/date.js";
import { money } from "../../services/format.js";
import { previousTaxPeriod } from "./taxLedger.js";

export const FIXED_ASSET_CATEGORIES = {
  equipment: "Avadanlıq",
  vehicle: "Nəqliyyat vasitəsi",
  furniture: "Mebel",
  computer: "Kompüter texnikası",
  building: "Bina və tikili",
  other: "Digər",
};
const STATUS = { active: ["İstifadədə", "success"], disposed: ["Silinib", "neutral"], cancelled: ["Ləğv edilib", "neutral"] };
const ERRORS = {
  insufficient_funds: "Seçilmiş kassada kifayət qədər vəsait yoxdur.",
  currency_mismatch: "Əsas vəsait yalnız AZN kassasından ödənilir.",
  accounting_period_locked: "Tarix bağlanmış uçot dövrünə düşür.",
  depreciation_period_not_ended: "Amortizasiya yalnız bitmiş ay üçün hesablanır.",
  fixed_asset_has_depreciation: "Amortizasiya hesablanmış əsas vəsaitin qeydiyyatı ləğv edilmir; onu silin.",
  fixed_asset_date_invalid: "Tarix düzgün deyil (gələcək tarix və ya alış tarixindən əvvəl).",
  fixed_asset_salvage_invalid: "Ləğv dəyəri dəyərdən az olmalıdır.",
  fixed_asset_opening_invalid: "Yığılmış amortizasiya amortizasiya olunan dəyəri aşa bilməz.",
  fixed_asset_life_invalid: "İstifadə müddəti 1–600 ay olmalıdır.",
  fixed_asset_cost_invalid: "Dəyər müsbət olmalıdır.",
  account_required: "Satış məbləği üçün kassa seçin.",
  permission_denied: "Bu əməliyyat üçün mühasibat (kassa ilə — həm də maliyyə) redaktə icazəsi lazımdır.",
};
const errorText = (error) => {
  const key = Object.keys(ERRORS).find((code) => error?.message?.includes(code));
  return key ? ERRORS[key] : error?.message || "Naməlum xəta";
};
const emptyForm = () => ({ name: "", category: "equipment", acquired_on: toLocalIsoDate(), cost: "", salvage_value: "0", useful_life_months: "60", source: "cash", account_id: "", opening_accumulated: "0" });

/** @param {{ tenantId?: string }} props */
export function FixedAssetsPanel({ tenantId }) {
  const { canEdit } = usePermissions();
  const canManage = canEdit("accounting");
  const canPay = canManage && canEdit("finance");
  const [rows, setRows] = useState(/** @type {any[]} */ ([]));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(/** @type {{ tone: string, text: string } | null} */ (null));
  const [cashAccounts, setCashAccounts] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [period, setPeriod] = useState(() => previousTaxPeriod(toLocalIsoDate()));
  const [disposal, setDisposal] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);
  const { begin } = useTenantRequestScope(tenantId || "");

  const load = useCallback(async () => {
    const isCurrent = begin();
    setError(null);
    if (!tenantId) { setRows([]); return; }
    setLoading(true);
    const { data, error: loadError } = await supabase.rpc("fixed_asset_register", { _tenant_id: tenantId });
    if (!isCurrent()) return;
    setLoading(false);
    if (loadError) { setError(loadError); setRows([]); return; }
    setRows(Array.isArray(data) ? data : []);
  }, [tenantId, begin]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!tenantId || !canPay) { setCashAccounts([]); return undefined; }
    let active = true;
    Promise.resolve(supabase.from("cash_accounts").select("id,name,currency").eq("tenant_id", tenantId).eq("is_active", true).order("name"))
      .then(({ data }) => { if (active) setCashAccounts((data || []).filter((account) => account.currency === "AZN")); })
      .catch(() => { if (active) setCashAccounts([]); });
    return () => { active = false; };
  }, [tenantId, canPay]);

  const run = async (label, call) => {
    setBusy(true);
    setMessage(null);
    const { data, error: callError } = await call();
    setBusy(false);
    if (callError) { setMessage({ tone: "danger", text: errorText(callError) }); return null; }
    setMessage({ tone: "success", text: label(data) });
    load();
    return data ?? true;
  };

  const submit = async (event) => {
    event.preventDefault();
    const fromCash = form.source === "cash";
    if (fromCash && !form.account_id) { setMessage({ tone: "danger", text: "Ödəniləcək kassanı seçin." }); return; }
    const done = await run((data) => `Əsas vəsait qeydə alındı: ${data?.asset_no || ""}`, () => supabase.rpc("register_fixed_asset", {
      _tenant_id: tenantId,
      _name: form.name,
      _category: form.category,
      _acquired_on: form.acquired_on,
      _cost: Number(form.cost),
      _salvage_value: Number(form.salvage_value || 0),
      _useful_life_months: Number(form.useful_life_months),
      _account_id: fromCash ? form.account_id : null,
      _opening_accumulated: fromCash ? 0 : Number(form.opening_accumulated || 0),
    }));
    if (done) { setForm(emptyForm()); setShowForm(false); }
  };

  const depreciate = () => run(
    (data) => Number(data?.amount || 0) > 0 ? `Amortizasiya hesablandı: ${money(data.amount)} (${data.assets} əsas vəsait)` : "Bu dövr üçün hesablanacaq amortizasiya yoxdur.",
    () => supabase.rpc("run_fixed_asset_depreciation", { _tenant_id: tenantId, _period: period }),
  );

  const dispose = async (event) => {
    event.preventDefault();
    const amount = Number(disposal.sale_amount || 0);
    const done = await run(
      (data) => Number(data?.result) >= 0 ? `Əsas vəsait silindi. Gəlir: ${money(Number(data?.result || 0))}` : `Əsas vəsait silindi. Zərər: ${money(-Number(data?.result || 0))}`,
      () => supabase.rpc("dispose_fixed_asset", {
        _tenant_id: tenantId,
        _asset_id: disposal.id,
        _disposed_on: disposal.disposed_on,
        _sale_amount: amount,
        _account_id: amount > 0 ? disposal.account_id || null : null,
      }),
    );
    if (done) setDisposal(null);
  };

  const cancel = (row) => run(() => `Qeydiyyat ləğv edildi: ${row.asset_no}`,
    () => supabase.rpc("cancel_fixed_asset", { _tenant_id: tenantId, _asset_id: row.id }));

  const active = rows.filter((row) => row.status === "active");
  const totalCost = active.reduce((sum, row) => sum + Number(row.cost || 0), 0);
  const totalBook = active.reduce((sum, row) => sum + Number(row.book_value || 0), 0);
  const monthly = active.filter((row) => Number(row.book_value) > Number(row.salvage_value)).reduce((sum, row) => sum + Number(row.monthly_amount || 0), 0);

  return (
    <Card
      title={`Əsas vəsaitlər (${active.length})`}
      actions={<Toolbar>
        {canManage && <Button variant="secondary" onClick={() => setShowForm((open) => !open)}>{showForm ? "Bağla" : "+ Əsas vəsait"}</Button>}
        <Button onClick={load} disabled={!tenantId || loading}>Yenilə</Button>
      </Toolbar>}
    >
      <p className="u-margin-0 u-font-size-12px u-color-text_muted">
        Dəyər 1600, yığılmış amortizasiya 1690 hesabındadır. Amortizasiya xətti üsulla, alışdan sonrakı aydan başlayaraq hər ay üçün 6400 hesabına yazılır.
      </p>
      {error && <Notice tone="danger">Əsas vəsaitlər oxunmadı: {error.message}</Notice>}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
      <StatGrid>
        <StatCard label="İlkin dəyər" value={money(totalCost)} />
        <StatCard label="Qalıq dəyər" value={money(totalBook)} />
        <StatCard label="Aylıq amortizasiya" value={money(monthly)} />
      </StatGrid>

      {canManage && showForm && (
        <FormGrid as="form" onSubmit={submit} className="ui-form-surface ui-spacer-top" aria-label="Yeni əsas vəsait">
          <label>Ad<Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Növ<Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {Object.entries(FIXED_ASSET_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select></label>
          <label>Alış tarixi<Input type="date" required max={toLocalIsoDate()} value={form.acquired_on} onChange={(e) => setForm({ ...form, acquired_on: e.target.value })} /></label>
          <label>Dəyər, ₼<Input type="number" required min="0.01" step="0.01" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></label>
          <label>Ləğv dəyəri, ₼<Input type="number" min="0" step="0.01" value={form.salvage_value} onChange={(e) => setForm({ ...form, salvage_value: e.target.value })} /></label>
          <label>İstifadə müddəti, ay<Input type="number" required min="1" max="600" step="1" value={form.useful_life_months} onChange={(e) => setForm({ ...form, useful_life_months: e.target.value })} /></label>
          <label>Mənbə<Select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
            {canPay && <option value="cash">Kassadan alınır</option>}
            <option value="existing">Artıq mövcuddur (açılış qalığı)</option>
          </Select></label>
          {form.source === "cash" && canPay ? (
            <label>Kassa<Select required value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })}>
              <option value="">Kassa seçin</option>
              {cashAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </Select></label>
          ) : (
            <label>Bu günədək yığılmış amortizasiya, ₼<Input type="number" min="0" step="0.01" value={form.opening_accumulated} onChange={(e) => setForm({ ...form, opening_accumulated: e.target.value })} /></label>
          )}
          <Button type="submit" disabled={busy}>Qeydə al</Button>
        </FormGrid>
      )}

      {canManage && active.length > 0 && (
        <Toolbar>
          <Input type="month" aria-label="Amortizasiya dövrü" value={period} onChange={(e) => setPeriod(e.target.value)} />
          <Button disabled={busy || !/^\d{4}-\d{2}$/.test(period)} onClick={depreciate}>{busy ? "Hesablanır…" : "Amortizasiyanı hesabla"}</Button>
          <span className="u-font-size-12px u-color-text_muted">Seçilmiş aya qədər hesablanmamış bütün aylar yazılır.</span>
        </Toolbar>
      )}

      {disposal && (
        <FormGrid as="form" onSubmit={dispose} className="ui-form-surface ui-spacer-top" aria-label="Əsas vəsaitin silinməsi">
          <strong>{disposal.asset_no} · {disposal.name} — silinmə / satış</strong>
          <label>Tarix<Input type="date" required max={toLocalIsoDate()} value={disposal.disposed_on} onChange={(e) => setDisposal({ ...disposal, disposed_on: e.target.value })} /></label>
          <label>Satış məbləği, ₼ (0 — silinmə)<Input type="number" min="0" step="0.01" value={disposal.sale_amount} onChange={(e) => setDisposal({ ...disposal, sale_amount: e.target.value })} /></label>
          {Number(disposal.sale_amount || 0) > 0 && (
            <label>Pulun daxil olduğu kassa<Select required value={disposal.account_id} onChange={(e) => setDisposal({ ...disposal, account_id: e.target.value })}>
              <option value="">Kassa seçin</option>
              {cashAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </Select></label>
          )}
          <Toolbar>
            <Button variant="secondary" type="button" onClick={() => setDisposal(null)}>Ləğv</Button>
            <Button type="submit" variant="danger" disabled={busy}>Təsdiqlə</Button>
          </Toolbar>
        </FormGrid>
      )}

      <DataTable
        columns={[
          { key: "asset_no", label: "№" },
          { key: "name", label: "Ad" },
          { key: "acquired_on", label: "Alış tarixi" },
          { key: "cost", label: "Dəyər", align: "right" },
          { key: "accumulated", label: "Amortizasiya", align: "right" },
          { key: "book_value", label: "Qalıq dəyər", align: "right" },
          { key: "status", label: "Status" },
          ...(canManage ? [{ key: "actions", label: "" }] : []),
        ]}
        rows={loading ? [] : rows}
        loading={loading} emptyText="Əsas vəsait qeydə alınmayıb."
        renderCell={(/** @type {any} */ row, column) => {
          if (column.key === "asset_no") return <strong>{row.asset_no}</strong>;
          if (column.key === "name") return <>{row.name}<br /><small className="u-color-text_muted">{FIXED_ASSET_CATEGORIES[row.category] || row.category} · {row.useful_life_months} ay · aylıq {money(Number(row.monthly_amount || 0))}</small></>;
          if (column.key === "cost") return money(Number(row.cost || 0));
          if (column.key === "accumulated") return <>{money(Number(row.accumulated || 0))}{row.last_period && <><br /><small className="u-color-text_muted">son ay: {String(row.last_period).slice(0, 7)}</small></>}</>;
          if (column.key === "book_value") return money(Number(row.book_value || 0));
          if (column.key === "status") {
            const [label, tone] = STATUS[row.status] || [row.status, "neutral"];
            return <Badge tone={tone}>{row.status === "disposed" && Number(row.disposal_amount) > 0 ? `Satılıb (${money(Number(row.disposal_amount))})` : label}</Badge>;
          }
          if (column.key === "actions") {
            if (row.status !== "active") return null;
            return <TableActions>
              <Button size="compact" variant="secondary" onClick={() => setDisposal({ ...row, disposed_on: toLocalIsoDate(), sale_amount: "0", account_id: "" })}>Sil / sat</Button>
              {Number(row.depreciation_count || 0) === 0 && <Button size="compact" variant="danger" disabled={busy} onClick={() => cancel(row)}>Qeydiyyatı ləğv et</Button>}
            </TableActions>;
          }
          return row[column.key];
        }}
      />
    </Card>
  );
}
