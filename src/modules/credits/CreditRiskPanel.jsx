import { useState } from "react";
import { FileText, RefreshCw, ShieldAlert } from "lucide-react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { Input, Panel, PanelHeader, SimpleTable as DataTable, StatusBadge, TwoLine } from "../../shared/ui/primitives.tsx";
import { useCreditPortfolio } from "../../shared/hooks/useCreditPortfolio.js";
import { money } from "../../services/format.js";
import { toLocalIsoDate, formatDateTime } from "../../services/date.js";
import { todayIso } from "../../shared/lib/credit.js";

const stages = ["current", "reminder", "soft_collection", "hard_collection", "legal", "restructured", "closed"];
// The stored codes stay; the select shows them in Azerbaijani.
const creditStatusLabels = { draft: "Başlanmamış", active: "Aktiv", overdue: "Gecikmiş", closed: "Bağlanıb", cancelled: "Ləğv edilib" };
const stageLabels = { current: "Cari", reminder: "Xatırlatma", soft_collection: "Yumşaq yığım", hard_collection: "Sərt yığım",
  legal: "Məhkəmə", restructured: "Restrukturizasiya", closed: "Bağlanıb" };
export function CreditRiskPanel() {
  const { activeTenantId } = useAuth();
  const { contracts, loading, error, recalculate, setCollection, audit, restructure, requestAdjustment, decideAdjustment } = useCreditPortfolio(activeTenantId);
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState(null);
  const [message, setMessage] = useState("");
  const open = async credit => { setSelected(credit); setMessage(""); try { setHistory(await audit(credit.id)); } catch (nextError) { setMessage(nextError.message); } };
  // Cancelled and closed contracts are history, not collection work. Late means past due and still owed, by date,
  // so the list is right even before the nightly overdue refresh has run.
  const today = todayIso();
  const liveContracts = contracts.filter((credit) => ["draft", "active", "overdue"].includes(credit.status));
  const lateInstallments = (credit) => (credit.installments || []).filter((item) => !["paid", "waived"].includes(item.status)
    && item.due_date < today
    && Number(item.principal_due || 0) + Number(item.penalty_due || 0) > Number(item.principal_paid || 0) + Number(item.penalty_paid || 0));
  return <Panel className="credit-risk-panel">
    <PanelHeader title="Risk və kolleksiya reyestri" subtitle={`${liveContracts.length} müqavilə · gecikmə, cərimə və kolleksiya mərhələsi`} icon={ShieldAlert}
      action={<button className="secondary-btn" type="button" onClick={recalculate} disabled={loading}><RefreshCw size={16} /> Gecikməni hesabla</button>} />
    {error && <div className="inline-alert danger">{error.message}</div>}
    <DataTable columns={["Müqavilə", "Müştəri", "Əsas məbləğ", "Risk", "Kolleksiya", "Gecikən taksit"]}
      rows={liveContracts.slice(0, 20).map((credit) => {
        const overdue = lateInstallments(credit);
        return [
          <button type="button" className="text-btn" onClick={() => open(credit)}><TwoLine title={credit.contract_no} subtitle={creditStatusLabels[credit.status] || credit.status} /></button>,
          <TwoLine title={credit.customer?.name || "Müştəri"} subtitle={credit.customer?.fin || ""} />,
          money(Number(credit.principal || 0) - Number(credit.initial_payment || 0)),
          <TwoLine title={`${credit.risk_score || 0}/100`} subtitle={credit.last_risk_calculated_at ? "Yenilənib" : "Hesablanmayıb"} />,
          <select value={credit.collection_stage || "current"} onChange={(event) => setCollection(credit, event.target.value)}>{stages.map((stage) => <option key={stage} value={stage}>{stageLabels[stage]}</option>)}</select>,
          overdue.length ? <StatusBadge status={`${overdue.length} gecikmə`} /> : "—",
        ];
      })} />
    {selected && <div className="modal-backdrop" onMouseDown={() => setSelected(null)}><section className="modal-card credit-workflow-modal" role="dialog" onMouseDown={event => event.stopPropagation()}>
      <header className="modal-header"><div><h2>{selected.contract_no}</h2><p>Restrukturizasiya, güzəşt və tam audit tarixçəsi</p></div><button type="button" className="secondary-btn icon-only" onClick={() => setSelected(null)}>×</button></header>
      {message && <div className="inline-alert danger">{message}</div>}
      <div className="credit-workflow-grid">
        <form onSubmit={async event => { event.preventDefault(); const values=Object.fromEntries(new FormData(event.currentTarget)); try { await restructure({ creditId:selected.id,term:values.term,startDate:values.startDate,reason:values.reason }); setMessage("Yeni müqavilə və ödəniş cədvəli yaradıldı."); } catch(nextError){setMessage(nextError.message);} }} className="workflow-form">
          <h3>Restrukturizasiya</h3><label>Müddət<select name="term" defaultValue="12">{[2,3,4,5,6,12,18,24,36,48].map(term=><option key={term} value={term}>{term} ay</option>)}</select></label><label>Başlanğıc tarixi<input required name="startDate" type="date" defaultValue={toLocalIsoDate()}/></label><label>Səbəb<Input required name="reason" placeholder="Qısa səbəb" /></label><button className="primary-btn">Yeni cədvəl yarat</button>
        </form>
        <form onSubmit={async event => { event.preventDefault(); const values=Object.fromEntries(new FormData(event.currentTarget)); try { await requestAdjustment({creditId:selected.id,type:values.type,amount:values.amount,reason:values.reason}); setMessage("Təsdiq gözləyən düzəliş yaradıldı."); setHistory(await audit(selected.id)); } catch(nextError){setMessage(nextError.message);} }} className="workflow-form">
          <h3>Qismən bağlanış / güzəşt</h3><label>Növ<select name="type"><option value="waiver">Güzəşt</option><option value="principal">Qismən bağlanış</option><option value="penalty">Cərimə düzəlişi</option></select></label><label>Məbləğ<input required min="0.01" step="0.01" name="amount" type="number" /></label><label>Səbəb<Input required name="reason" placeholder="Qısa səbəb" /></label><button className="secondary-btn">Təsdiqə göndər</button>
        </form>
      </div>
      <h3><FileText size={16}/> Kredit audit timeline</h3><div className="credit-audit-list">{[
        ...(history?.payments||[]).map(row=>({id:`p-${row.id}`,at:row.paid_at,title:`Ödəniş ${row.receipt_no}`,detail:money(row.amount)})),
        ...(history?.collection||[]).map(row=>({id:`c-${row.id}`,at:row.created_at,title:`Kolleksiya: ${row.stage}`,detail:row.note||row.outcome})),
        ...(history?.adjustments||[]).map(row=>({id:`a-${row.id}`,adjustment:row,at:row.created_at,title:`Düzəliş: ${row.adjustment_type}`,detail:`${row.requested_amount ? money(row.requested_amount)+" · " : ""}${row.reason} · ${row.approval_status || "approved"}`})),
        ...(history?.restructures||[]).map(row=>({id:`r-${row.id}`,at:row.created_at,title:"Restrukturizasiya",detail:`${row.new_term_months} ay · ${row.reason}`})),
      ].sort((a,b)=>new Date(b.at)-new Date(a.at)).map(row=><div key={row.id}><small>{formatDateTime(row.at)}</small><b>{row.title}</b><span>{row.detail||"—"}</span>{row.adjustment?.approval_status==="pending" && <span className="audit-actions"><button className="secondary-btn" type="button" onClick={async()=>{await decideAdjustment({adjustmentId:row.adjustment.id,decision:"approved"});setHistory(await audit(selected.id));}}>Təsdiq et</button><button className="danger-btn" type="button" onClick={async()=>{await decideAdjustment({adjustmentId:row.adjustment.id,decision:"rejected"});setHistory(await audit(selected.id));}}>Rədd et</button></span>}</div>)}</div>
    </section></div>}
  </Panel>;
}
