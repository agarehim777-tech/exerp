import { journalTotals } from "../../shared/lib/journalTotals.ts";
import { useTenantRequestScope } from "../../shared/hooks/useTenantRequestScope";
import { useCallback, useEffect, useState, useMemo } from "react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { usePermissions } from "../../shared/hooks/usePermissions.js";
import { useChartOfAccounts, useJournalEntries, fetchTrialBalance } from "../../shared/hooks/useAccounting.js";
import { ReconciliationPanel } from "../finance/ReconciliationPanel.jsx";
import { toLocalIsoDate } from "../../services/date.js";
import { AccountingPeriodPanel } from "../finance/components/AccountingPeriodPanel.jsx";
import { LedgerReconciliationPanel } from "./LedgerReconciliationPanel.jsx";
import { TaxLiabilitiesPanel } from "./TaxLiabilitiesPanel.jsx";
import { FixedAssetsPanel } from "./FixedAssetsPanel.jsx";
import { FxRevaluationPanel } from "./FxRevaluationPanel.jsx";
import ConfirmActionDialog from "../../shared/components/ConfirmActionDialog.jsx";
import { appAlert } from "../../shared/ui/dialogService.js";
import { Badge, Button, Card, DataTable, FormGrid, Input, Notice, PageStack, Select, TableActions, Tabs, Toolbar } from "../../shared/ui/primitives.jsx";
import { PageAction } from "../../shared/ui/PageAction.jsx";
import { formatNumber } from "../../services/format.js";
import LoadMoreBar from "../../components/LoadMoreBar.jsx";
import { Check, X } from "lucide-react";
// Ledger columns show plain 2-decimal amounts (debit/credit); Azerbaijani separators, no currency sign.
const fixed2 = (value) => formatNumber(Number(value) || 0, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TYPE_LABEL = { asset: "Aktiv", liability: "Öhdəlik", equity: "Kapital", revenue: "Gəlir", expense: "Xərc" };

/** @param {{ onExportJournal?: () => void, initialTab?: string }} props */
export default function AccountingPage({ onExportJournal, initialTab = "coa" } = {}) {
  const { activeMembership } = useAuth();
  const { isAdmin, canEdit } = usePermissions();
  const tenantId = activeMembership?.tenant_id;
  const [tab, setTab] = useState(initialTab);

  return (
    <PageStack>
      <Tabs value={tab} onChange={setTab} items={[["coa", "Hesablar planı"], ["journal", "Jurnal"], ["tb", "Sınaq balansı"], ["reconciliation", "Kassa / bank uzlaşdırması"], ["ledger-check", "Uçot tutuşdurması"], ["taxes", "Vergi öhdəlikləri"], ["fixed-assets", "Əsas vəsaitlər"], ["periods", "Dövr bağlanışı"]]} />
      {tab === "coa" && <ChartOfAccountsPanel isAdmin={isAdmin} />}
      {tab === "journal" && <JournalPanel canManage={canEdit("accounting")} onExportJournal={onExportJournal} />}
      {tab === "tb" && <TrialBalancePanel tenantId={tenantId} />}
      {tab === "reconciliation" && <ReconciliationPanel />}
      {tab === "ledger-check" && <LedgerReconciliationPanel tenantId={tenantId} />}
      {tab === "taxes" && <TaxLiabilitiesPanel tenantId={tenantId} />}
      {tab === "fixed-assets" && <FixedAssetsPanel tenantId={tenantId} />}
      {tab === "periods" && <FxRevaluationPanel tenantId={tenantId} />}
      {tab === "periods" && <AccountingPeriodPanel tenantId={tenantId} canManage={isAdmin} />}
    </PageStack>
  );
}

function ChartOfAccountsPanel({ isAdmin }) {
  const { accounts, loading, error: accountsError, seedDefaults, create, remove } = useChartOfAccounts();
  const [form, setForm] = useState({ code: "", name: "", type: "asset" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);

  const doSeed = async () => {
    setBusy(true); setMsg("");
    try { await seedDefaults(); setMsg("Standart hesablar əlavə edildi"); }
    catch (e) { setMsg("Xəta: " + e.message); }
    setBusy(false);
  };

  const doCreate = async (e) => {
    e.preventDefault(); setBusy(true); setMsg("");
    try { await create(form); setForm({ code: "", name: "", type: "asset" }); }
    catch (er) { setMsg("Xəta: " + er.message); }
    setBusy(false);
  };

  return (
    <Card title={`Hesablar planı (${accounts.length})`} actions={isAdmin && accounts.length === 0 && <Button onClick={doSeed} disabled={busy}>Standart hesabları yüklə</Button>}>
      {accountsError && <div role="alert" className="ui-notice ui-notice-warning">Hesablar planı yüklənmədi: {accountsError.message}</div>}
      {msg && <Notice tone={msg.startsWith("Xəta") ? "danger" : "info"}>{msg}</Notice>}
      {isAdmin && (
        <FormGrid as="form" onSubmit={doCreate} className="ui-form-surface ui-spacer-top">
          <Input aria-label="Kod" required placeholder="Kod" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          <Input aria-label="Ad" required placeholder="Ad" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            {Object.entries(TYPE_LABEL).map(([k,l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          <Button type="submit" disabled={busy}>+ Əlavə et</Button>
        </FormGrid>
      )}
      <DataTable columns={[{ key: "code", label: "Kod" }, { key: "name", label: "Ad" }, { key: "type", label: "Tip" }, ...(isAdmin ? [{ key: "actions", label: "" }] : [])]} rows={loading ? [] : accounts} loading={loading} emptyText="Hesab yoxdur." renderCell={(account, column) => column.key === "code" ? <strong>{account.code}</strong> : column.key === "type" ? TYPE_LABEL[account.type] : column.key === "actions" ? <Button variant="danger" size="compact" onClick={() => setPendingDelete(account)}>Sil</Button> : account[column.key]} />
      <ConfirmActionDialog open={Boolean(pendingDelete)} title="Hesab silinsin?" description={`${pendingDelete?.code || ''} ${pendingDelete?.name || ''} hesabı yalnız istifadə edilməyibsə silinəcək.`} confirmLabel="Hesabı sil" destructive onCancel={() => setPendingDelete(null)} onConfirm={async () => { try { await remove(pendingDelete.id); setPendingDelete(null); } catch (error) { setMsg(`Xəta: ${error.message}`); } }} />
    </Card>
  );
}

/** @param {{ canManage: boolean, onExportJournal?: () => void }} props */
function JournalPanel({ canManage, onExportJournal }) {
  const { entries, loading, error: entriesError, createEntry, post, remove, reverse, hasMore, loadMore, controlAccountIds } = useJournalEntries();
  const lockedAccounts = useMemo(() => new Set(controlAccountIds || []), [controlAccountIds]);
  const { accounts } = useChartOfAccounts();
  const [showForm, setShowForm] = useState(false);
  const [entryDate, setEntryDate] = useState(toLocalIsoDate());
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState([{ account_id: "", debit: 0, credit: 0, memo: "" }, { account_id: "", debit: 0, credit: 0, memo: "" }]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [pendingAction, setPendingAction] = useState(null);
  const [reason, setReason] = useState("");

  const totals = useMemo(() => journalTotals(lines), [lines]);

  const addLine = () => setLines([...lines, { account_id: "", debit: 0, credit: 0, memo: "" }]);
  const upd = (i, field, val) => setLines(lines.map((l, idx) => idx === i ? { ...l, [field]: val } : l));

  const submit = async (e) => {
    e.preventDefault();
    if (!totals.balanced) { setMsg("Debet və kredit bərabər olmalıdır"); return; }
    setBusy(true); setMsg("");
    try {
      await createEntry({ entry_date: entryDate, reference, description,
        lines: lines.filter((l) => l.account_id && ((Number(l.debit) || 0) > 0 || (Number(l.credit) || 0) > 0)) });
      setShowForm(false); setReference(""); setDescription("");
      setLines([{ account_id: "", debit: 0, credit: 0, memo: "" }, { account_id: "", debit: 0, credit: 0, memo: "" }]);
    } catch (er) { setMsg("Xəta: " + er.message); }
    setBusy(false);
  };

  return (
    // The page's main action is a new entry (top right, PageAction); exporting the journal is a secondary step.
    <Card title={`Jurnal yazılışları (${entries.length}${hasMore ? "+" : ""})`} actions={onExportJournal && <Button variant="secondary" onClick={onExportJournal}>Jurnalı ixrac et</Button>}>
      {canManage && <PageAction><Button onClick={() => setShowForm(!showForm)}>{showForm ? "Bağla" : "+ Yeni yazılış"}</Button></PageAction>}
      {entriesError && <div role="alert" className="ui-notice ui-notice-warning">Jurnal yazılışları yüklənmədi: {entriesError.message}</div>}
      {msg && <Notice tone={msg.startsWith("Xəta") || msg.includes("bərabər") ? "danger" : "info"}>{msg}</Notice>}
      {showForm && (
        <form onSubmit={submit} className="ui-form-surface ui-spacer-top">
          <Notice tone="info">Kassa, debitor (1200), anbar (2050), təchizatçı (2200) və avans (2300) hesablarına əl ilə yazılış edilmir: bu qalıqlar yalnız kassa, satış, anbar və satınalma sənədləri ilə dəyişir.</Notice>
          <FormGrid>
            <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required />
            <Input aria-label="İstinad" placeholder="Reference" value={reference} onChange={(e) => setReference(e.target.value)} />
            <Input aria-label="Təsvir" placeholder="Təsvir" value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormGrid>
          <div className="ui-table-wrap ui-spacer-top"><table className="ui-table">
            <thead><tr><th>Hesab</th><th className="is-numeric">Debet</th><th className="is-numeric">Kredit</th><th>Memo</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>
                    <Select value={l.account_id} onChange={(e) => upd(i, "account_id", e.target.value)} required>
                      <option value="">— Hesab seç —</option>
                      {accounts.map((a) => <option key={a.id} value={a.id} disabled={lockedAccounts.has(a.id)}>{a.code} — {a.name}{lockedAccounts.has(a.id) ? " (yalnız sənədlə)" : ""}</option>)}
                    </Select>
                  </td>
                  <td><Input type="number" step="0.01" min="0" value={l.debit} onChange={(e) => upd(i, "debit", e.target.value)} /></td>
                  <td><Input type="number" step="0.01" min="0" value={l.credit} onChange={(e) => upd(i, "credit", e.target.value)} /></td>
                  <td><Input value={l.memo} onChange={(e) => upd(i, "memo", e.target.value)} /></td>
                </tr>
              ))}
              <tr>
                <td className="is-numeric"><strong>Cəm:</strong></td>
                <td className="is-numeric"><Badge tone={totals.balanced ? "success" : "danger"}>{fixed2(totals.d)}</Badge></td>
                <td className="is-numeric"><Badge tone={totals.balanced ? "success" : "danger"}>{fixed2(totals.c)}</Badge></td>
                <td>{totals.balanced ? <><Check size={14} aria-hidden="true" className="u-vertical-align-middle" /> balanslıdır</> : <><X size={14} aria-hidden="true" className="u-vertical-align-middle" /> balanssız</>}</td>
              </tr>
            </tbody>
          </table></div>
          <TableActions><Button type="button" variant="secondary" onClick={addLine}>+ Sətir</Button><Button type="submit" disabled={busy || !totals.balanced}>Yarat</Button></TableActions>
        </form>
      )}
      <DataTable columns={[{ key: "entry_date", label: "Tarix" }, { key: "reference", label: "Ref" }, { key: "description", label: "Təsvir", emphasis: "key" }, { key: "total", label: "Cəm", align: "right" }, { key: "status", label: "Status" }, ...(canManage ? [{ key: "actions", label: "" }] : [])]} rows={loading ? [] : entries} loading={loading} emptyText="Jurnal yazılışı yoxdur." renderCell={(entry, column) => ({ entry_date: entry.entry_date, reference: entry.reference || "—", description: entry.description || "—", total: fixed2((entry.journal_lines || []).reduce((sum, line) => sum + Number(line.debit), 0)), status: <Badge tone={entry.posted ? "success" : "neutral"}>{entry.posted ? "Postlanıb" : "Layihə"}</Badge>, actions: <TableActions>{!entry.posted && <Button variant="secondary" size="compact" onClick={() => setPendingAction({ type: "post", entry })}>Postla</Button>}{!entry.posted && <Button variant="danger" size="compact" onClick={() => setPendingAction({ type: "delete", entry })}>Sil</Button>}{entry.posted && (!entry.source_type || entry.source_type === "manual") && <Button variant="danger" size="compact" onClick={() => { setReason(""); setPendingAction({ type: "reverse", entry }); }}>Əks yazılış</Button>}</TableActions> })[column.key]} />
      <LoadMoreBar hasMore={hasMore} onLoadMore={loadMore} loading={loading} label="Daha köhnə yazılışları yüklə" />
      <ConfirmActionDialog open={Boolean(pendingAction)} title={pendingAction?.type === 'reverse' ? 'Əks jurnal yaradılsın?' : pendingAction?.type === 'post' ? 'Jurnal postlansın?' : 'Jurnal layihəsi silinsin?'} description={pendingAction?.type === 'reverse' ? 'Orijinal jurnal dəyişməyəcək; debet və kreditləri əks olan yeni jurnal yaradılacaq.' : pendingAction?.type === 'post' ? 'Postlandıqdan sonra jurnal dəyişdirilə və silinə bilməz.' : 'Yalnız post edilməmiş jurnal layihəsi silinəcək.'} confirmLabel={pendingAction?.type === 'reverse' ? 'Əks yazılış yarat' : pendingAction?.type === 'post' ? 'Postla' : 'Layihəni sil'} destructive={pendingAction?.type !== 'post'} reason={reason} onReasonChange={pendingAction?.type === 'reverse' ? setReason : undefined} reasonRequired={pendingAction?.type === 'reverse'} onCancel={() => setPendingAction(null)} onConfirm={async () => { try { if (pendingAction.type === 'post') await post(pendingAction.entry.id); else if (pendingAction.type === 'reverse') await reverse(pendingAction.entry.id, reason); else await remove(pendingAction.entry.id); setPendingAction(null); } catch (error) { setMsg(`Xəta: ${error.message}`); } }} />
    </Card>
  );
}

export function TrialBalancePanel({ tenantId }) {
  const [from, setFrom] = useState(toLocalIsoDate(new Date(new Date().getFullYear(), 0, 1)));
  const [to, setTo] = useState(toLocalIsoDate());
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const { begin } = useTenantRequestScope(JSON.stringify([tenantId, from, to]));

  const load = useCallback(async () => {
    const isCurrent = begin();
    setRows([]);
    if (!tenantId) { setLoading(false); return; }
    setLoading(true);
    try { const next = await fetchTrialBalance(tenantId, from, to); if (isCurrent()) setRows(next); }
    catch (e) { if (isCurrent()) appAlert(e.message); }
    finally { if (isCurrent()) setLoading(false); }
  }, [tenantId, from, to, begin]);
  useEffect(() => { load(); }, [load]);

  const totals = rows.reduce((a, r) => ({ d: a.d + Number(r.debit), c: a.c + Number(r.credit) }), { d: 0, c: 0 });

  return (
    <Card title="Sınaq balansı" actions={<Toolbar><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /><Button onClick={load}>Yenilə</Button></Toolbar>}>
      <DataTable columns={[{ key: "code", label: "Kod" }, { key: "name", label: "Hesab" }, { key: "type", label: "Tip" }, { key: "debit", label: "Debet", align: "right" }, { key: "credit", label: "Kredit", align: "right" }, { key: "balance", label: "Balans", align: "right" }]} rows={loading ? [] : rows} loading={loading} emptyText="Məlumat yoxdur." renderCell={(row, column) => column.key === "code" ? <strong>{row.code}</strong> : column.key === "type" ? TYPE_LABEL[row.type] : ["debit", "credit", "balance"].includes(column.key) ? fixed2(row[column.key]) : row[column.key]} footer={<tfoot><tr><td colSpan={3} className="is-numeric"><strong>Cəm</strong></td><td className="is-numeric"><strong>{fixed2(totals.d)}</strong></td><td className="is-numeric"><strong>{fixed2(totals.c)}</strong></td><td className="is-numeric"><Badge className="ui-badge-plain" tone={Math.abs(totals.d - totals.c) < 0.01 ? "success" : "danger"}>{Math.abs(totals.d - totals.c) < 0.01 ? <Check size={14} aria-hidden="true" className="u-vertical-align-middle" /> : <><X size={14} aria-hidden="true" className="u-vertical-align-middle" /> balanssız</>}</Badge></td></tr></tfoot>} />
    </Card>
  );
}


