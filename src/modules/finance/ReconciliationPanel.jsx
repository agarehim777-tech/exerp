import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, RefreshCw, Save } from "lucide-react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Button, Input, Panel, PanelHeader, SimpleTable as DataTable, StatusBadge, TwoLine } from "../../shared/ui/primitives.tsx";
import { listReconciliations, saveReconciliation } from "../../services/enterpriseWorkflows.js";
import { money } from "../../services/format.js";
import { toLocalIsoDate } from "../../services/date.js";
import { describeFinanceError } from "../../shared/lib/financeErrors.js";

const today = () => toLocalIsoDate();
export function ReconciliationPanel() {
  const { activeTenantId } = useAuth();
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState({ period_start: today(), period_end: today(), statement_balance: 0, ledger_balance: 0, status: "draft" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const load = useCallback(async () => {
    if (!activeTenantId) return;
    try { setRows(await listReconciliations({ tenantId: activeTenantId })); setError(""); }
    catch (nextError) { setError(nextError.message); }
  }, [activeTenantId]);
  useEffect(() => { load(); }, [load]);
  // The save used to reject unhandled (no message on failure) and a double click created two rows.
  async function submit(event) {
    event.preventDefault();
    if (savingRef.current) return;
    if (form.period_end < form.period_start) { setError("Son tarix başlanğıc tarixindən əvvəl ola bilməz."); return; }
    savingRef.current = true;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await saveReconciliation({ tenantId: activeTenantId, reconciliation: { ...form, statement_balance: Number(form.statement_balance), ledger_balance: Number(form.ledger_balance) } });
      setNotice("Uzlaşdırma yaradıldı.");
      await load();
    } catch (saveError) {
      setError(`Uzlaşdırma saxlanmadı: ${describeFinanceError(saveError)}`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  return <Panel className="finance-reconciliation-panel">
    <PanelHeader title="Kassa və bank uzlaşdırması" subtitle="Statement qalığı ilə ERP ledger qalığını müqayisə edin" icon={RefreshCw} />
    {error && <div className="ui-notice ui-notice-danger" role="alert">{error}</div>}
    {notice && <div className="ui-notice ui-notice-success" role="status">{notice}</div>}
    <form className="production-form-grid" onSubmit={submit}>
      <label><span>Başlanğıc</span><Input type="date" value={form.period_start} onChange={(e) => setForm({ ...form, period_start: e.target.value })} /></label>
      <label><span>Son tarix</span><Input type="date" value={form.period_end} onChange={(e) => setForm({ ...form, period_end: e.target.value })} /></label>
      <label><span>Bank/kassa çıxarışı</span><Input type="number" step="0.01" value={form.statement_balance} onChange={(e) => setForm({ ...form, statement_balance: e.target.value })} /></label>
      <label><span>ERP ledger</span><Input type="number" step="0.01" value={form.ledger_balance} onChange={(e) => setForm({ ...form, ledger_balance: e.target.value })} /></label>
      <Button variant="primary" type="submit" disabled={saving || !activeTenantId}><Save size={16} /> {saving ? "Saxlanır…" : "Uzlaşdırma yarat"}</Button>
    </form>
    <DataTable columns={["Dövr", "Çıxarış", "Uçot", "Fərq", "Status"]} rows={rows.map((row) => [
      <TwoLine title={`${row.period_start} — ${row.period_end}`} subtitle={row.id.slice(0, 8)} />,
      money(row.statement_balance), money(row.ledger_balance),
      <strong>{money(row.difference)}</strong>, <StatusBadge status={row.status} />,
    ])} />
    {!rows.length && !error && <div className="finance-signal-empty"><CheckCircle2 size={16} /> Uzlaşdırma qeydi yoxdur</div>}
  </Panel>;
}
