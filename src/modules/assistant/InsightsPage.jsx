import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../../integrations/supabase/client";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { useTenantRequestScope } from '../../shared/hooks/useTenantRequestScope';
import { AlertTriangle, Brain, Check, Loader2, RefreshCw, ThumbsDown, Zap } from "lucide-react";
import { formatDate } from "../../services/date.js";
import { formatAmount } from "../../services/format.js";
import { Badge } from "../../shared/ui/primitives.tsx";
import { formatCurrencyTotals } from "../../shared/lib/currencyTotals.ts";

const CATEGORY_LABELS = {
  sales: "Satış",
  procurement: "Satınalma",
  inventory: "Anbar",
  receivables: "Debitor borclar",
  hr: "HR",
  general: "Ümumi",
};

const PRIORITY_TONE = {
  high: { border: "var(--danger-border)", tone: "danger", label: "Yüksək" },
  medium: { border: "var(--warning-border)", tone: "warning", label: "Orta" },
  low: { border: "var(--success-border)", tone: "success", label: "Aşağı" },
};

export default function InsightsPage() {
  const { activeTenantId } = useAuth();
  const { scope, begin } = useTenantRequestScope(activeTenantId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [storedData, setData] = useState(null);
  const [dataScope, setDataScope] = useState(null);
  const data = dataScope === scope ? storedData : null;
  const [feedback, setFeedback] = useState({});
  const [storedHistory, setHistory] = useState([]);
  const [historyScope, setHistoryScope] = useState(null);
  const history = historyScope === scope ? storedHistory : [];
  const [pendingFeedback, setPendingFeedback] = useState({});
  useEffect(() => {
    setData(null); setFeedback({}); setHistory([]); setError(null);
    setLoading(false); setPendingFeedback({});
  }, [scope]);

  const loadHistory = useCallback(async () => {
    if (!activeTenantId) return;
    const isCurrent = begin('history');
    const { data: rows, error: historyError } = await supabase
      .from("ai_insight_feedback")
      .select("insight_key,title,action,created_at")
      .eq("tenant_id", activeTenantId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (!isCurrent()) return;
    if (historyError) { setError(historyError.message); return; }
    setHistory(rows || []);
    setHistoryScope(scope);
  }, [activeTenantId, begin, scope]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const generate = useCallback(async () => {
    if (!activeTenantId) return;
    const isCurrent = begin('generate');
    setLoading(true);
    setError(null);
    try {
      const { data: result, error: fnError } = await supabase.functions.invoke("erp-insights", {
        body: { tenantId: activeTenantId },
      });
      if (!isCurrent()) return;
      if (fnError) throw fnError;
      if (result?.error) throw new Error(result.error);
      setData(result);
      setDataScope(scope);
      setFeedback({});
    } catch (nextError) {
      if (!isCurrent()) return;
      setError(nextError.message || String(nextError));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [activeTenantId, begin, scope]);

  const react = async (insight, action) => {
    if (!activeTenantId || pendingFeedback[insight.key]) return;
    const isCurrent = begin(`feedback:${insight.key}`);
    setPendingFeedback((prev) => ({ ...prev, [insight.key]: true }));
    setError(null);
    try {
      const { error: writeError } = await supabase.from("ai_insight_feedback").insert({
        tenant_id: activeTenantId,
        insight_key: insight.key || insight.title?.slice(0, 40) || "insight",
        category: insight.category || "general",
        title: insight.title || null,
        action,
      });
      if (!isCurrent()) return;
      if (writeError) throw writeError;
      setFeedback((prev) => ({ ...prev, [insight.key]: action }));
      await loadHistory();
    } catch (writeError) {
      if (isCurrent()) setError(writeError.message || String(writeError));
    } finally {
      if (isCurrent()) setPendingFeedback((prev) => ({ ...prev, [insight.key]: false }));
    }
  };

  const signals = data?.signals;

  return (
    <div className="stack u-padding-24px u-max-width-1100px u-margin-0_auto u-width-100" >
      <div className="insights-page--s-header">
        <div className="insights-page--s-header-icon"><Brain size={20} /></div>
        <div className="u-flex-1">
          <div className="insights-page--s-title">Risklər və tövsiyələr</div>
          <div className="insights-page--s-sub">Satış, satınalma, anbar qalıqları və vaxtı keçmiş borclar üzrə avtomatik təhlil. Rəyləriniz növbəti təhlildə nəzərə alınır.</div>
        </div>
        <button onClick={generate} disabled={loading || !activeTenantId} className="insights-page--s-primary-btn">
          {loading ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />} Təhlil et
        </button>
      </div>

      {signals && (
        <div className="insights-page--s-signal-grid">
          <Signal label="Az qalan məhsul" value={signals.lowStockCount} tone="var(--warning)" />
          <Signal label="Vaxtı keçmiş kredit" value={`${formatAmount(Number(signals.overdueCreditTotal || 0))}`} tone="var(--danger)" />
          <Signal label="Vaxtı keçmiş faktura" value={Array.isArray(signals.overdueInvoiceTotals)
            ? formatCurrencyTotals(signals.overdueInvoiceTotals)
            : formatAmount(Number(signals.overdueInvoiceTotal || 0))} tone="var(--danger)" />
          <Signal label="Açıq sifariş" value={signals.openOrderCount} tone="var(--action)" />
          <Signal label="Açıq satınalma" value={signals.openPurchaseOrderCount} tone="var(--action-hover)" />
        </div>
      )}

      {error && <div className="insights-page--s-error"><AlertTriangle size={16} /> {error}</div>}

      {!data && !loading && (
        <div className="insights-page--s-empty">
          <Zap size={28} color="var(--text-muted)" />
          <div className="u-font-weight-600 u-color-text_primary u-margin-top-8px">Hələ təhlil aparılmayıb</div>
          <div className="u-font-size-13px u-color-text_secondary">“Təhlil et” düyməsi ilə şirkət datası üzrə tövsiyələr yaradın.</div>
        </div>
      )}

      {(data?.insights || []).map((insight, index) => {
        const tone = PRIORITY_TONE[insight.priority] || PRIORITY_TONE.medium;
        const state = feedback[insight.key];
        return (
          <div key={insight.key || index} className="insights-page--s-card" style={{ borderColor: tone.border }}>
            <div className="insights-page--s-card-head">
              <Badge tone={tone.tone}>{tone.label}</Badge>
              <span className="insights-page--s-category">{CATEGORY_LABELS[insight.category] || insight.category || "Ümumi"}</span>
              {insight.impact && <span className="insights-page--s-impact">{insight.impact}</span>}
            </div>
            <div className="insights-page--s-card-title">{insight.title}</div>
            <div className="insights-page--s-card-detail">{insight.detail}</div>
            {insight.action && <div className="insights-page--s-action"><strong>Addım:</strong> {insight.action}</div>}
            <div className="insights-page--s-card-actions">
              <button onClick={() => react(insight, "accepted")} disabled={!!state || !!pendingFeedback[insight.key]} className={`insights-page--s-small-btn ${state === "accepted" ? "insights-page--s-small-btn-on" : ""}`}>
                <Check size={14} /> Qəbul et
              </button>
              <button onClick={() => react(insight, "done")} disabled={!!state || !!pendingFeedback[insight.key]} className={`insights-page--s-small-btn ${state === "done" ? "insights-page--s-small-btn-on" : ""}`}>
                <Zap size={14} /> İcra olundu
              </button>
              <button onClick={() => react(insight, "dismissed")} disabled={!!state || !!pendingFeedback[insight.key]} className={`insights-page--s-small-btn ${state === "dismissed" ? "insights-page--s-small-btn-off" : ""}`}>
                <ThumbsDown size={14} /> Uyğun deyil
              </button>
              {state && <span className="u-font-size-12px u-color-text_secondary">Rəy yadda saxlanıldı — növbəti təhlildə nəzərə alınacaq.</span>}
            </div>
          </div>
        );
      })}

      {data && !data.insights?.length && (
        <div className="insights-page--s-empty">Model struktur cavab qaytarmadı. Yenidən cəhd edin.</div>
      )}

      {history.length > 0 && (
        <div className="insights-page--s-card">
          <div className="insights-page--s-card-title">Öyrənmə tarixçəsi</div>
          <div className="u-display-grid u-gap-6px u-margin-top-8px">
            {history.map((row, index) => (
              <div key={index} className="insights-page--s-history-row">
                <span className="u-font-weight-600">{row.title || row.insight_key}</span>
                <span className={`${row.action === "dismissed" ? "sx-53875d1" : "sx-db8bce3"}`}>
                  {row.action === "dismissed" ? "rədd edildi" : row.action === "done" ? "icra olundu" : "qəbul edildi"}
                </span>
                <span className="u-color-text_secondary u-font-size-12px">{formatDate(row.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <style>{`.spin { animation: spin 1s linear infinite } @keyframes spin { to { transform: rotate(360deg) } }`}</style>
    </div>
  );
}

function Signal({ label, value, tone }) {
  return (
    <div className="insights-page--s-signal">
      <span className="u-font-size-12px u-color-text_secondary">{label}</span>
      <strong className="sx-bf83cf1" style={{ color: tone }}>{value}</strong>
    </div>
  );
}

const S = {
  header: { display: "flex", gap: 12, alignItems: "center", background: "var(--surface)", padding: 16, borderRadius: 14, border: "1px solid var(--border)" },
  headerIcon: { width: 40, height: 40, borderRadius: 12, background: "var(--action)", color: "#fff", display: "grid", placeItems: "center" },
  title: { fontSize: 16, fontWeight: 600, color: "var(--text-primary)" },
  sub: { fontSize: 12, color: "var(--text-muted)", marginTop: 2 },
  primaryBtn: { display: "inline-flex", gap: 8, alignItems: "center", padding: "10px 16px", borderRadius: 10, border: "none", background: "var(--action-hover)", color: "#fff", fontWeight: 600, cursor: "pointer" },
  signalGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10 },
  signal: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 12, display: "grid", gap: 4 },
  card: { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: 16 },
  cardHead: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
  badge: { fontSize: 12, fontWeight: 600, padding: "3px 8px", borderRadius: 999, border: "1px solid" },
  category: { fontSize: 12, color: "var(--text-secondary)", fontWeight: 600 },
  impact: { marginLeft: "auto", fontSize: 12, color: "var(--action)", fontWeight: 600 },
  cardTitle: { fontSize: 16, fontWeight: 600, color: "var(--text-primary)", marginTop: 8 },
  cardDetail: { fontSize: 13, color: "var(--text-secondary)", marginTop: 4, lineHeight: 1.55 },
  action: { fontSize: 13, color: "var(--text-primary)", marginTop: 8, background: "var(--surface-subtle)", borderRadius: 8, padding: "8px 10px" },
  cardActions: { display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" },
  smallBtn: { display: "inline-flex", gap: 6, alignItems: "center", padding: "7px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--surface)", cursor: "pointer", fontSize: 13 },
  smallBtnOn: { background: "var(--success-surface)", borderColor: "var(--success-border)", color: "var(--action)" },
  smallBtnOff: { background: "var(--danger-surface)", borderColor: "var(--danger-border)", color: "var(--danger)" },
  empty: { background: "var(--surface)", border: "1px dashed var(--line-strong)", borderRadius: 14, padding: 32, textAlign: "center", color: "var(--text-muted)" },
  error: { display: "flex", gap: 8, alignItems: "center", background: "var(--danger-surface)", border: "1px solid var(--danger-border)", color: "var(--danger)", padding: 12, borderRadius: 10, fontSize: 13 },
  historyRow: { display: "grid", gridTemplateColumns: "1fr auto auto", gap: 10, alignItems: "center", fontSize: 13, padding: "6px 0", borderBottom: "1px solid var(--border)" },
};
