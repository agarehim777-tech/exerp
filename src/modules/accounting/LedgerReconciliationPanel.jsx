import { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { supabase } from "../../integrations/supabase/client";
import { useTenantRequestScope } from "../../shared/hooks/useTenantRequestScope";
import { Badge, Button, Card, DataTable, Notice, Toolbar } from "../../shared/ui/primitives.jsx";
import { formatDateTime } from "../../services/date.js";
import { formatNumber, money } from "../../services/format.js";

// Registers against the general ledger (migration 20261204110000). The database runs it every night and
// keeps each run; "İndi yoxla" runs it on demand. Count checks (unbalanced entries) are shown as numbers.
const COUNT_CHECKS = new Set(["entries"]);
const SOURCE_LABEL = { daily: "Gündəlik yoxlama", manual: "Əl ilə yoxlama" };

const amount = (check, value) => (COUNT_CHECKS.has(check.key) ? formatNumber(Number(value) || 0) : money(Number(value) || 0));

/** @param {{ tenantId?: string }} props */
export function LedgerReconciliationPanel({ tenantId }) {
  const [run, setRun] = useState(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);
  const { begin } = useTenantRequestScope(tenantId || "");

  const load = useCallback(async () => {
    const isCurrent = begin();
    setRun(null);
    setError(null);
    if (!tenantId) return;
    setLoading(true);
    const { data, error: readError } = await supabase.from("ledger_reconciliation_runs")
      .select("id,checked_at,source,mismatch_count,results")
      .eq("tenant_id", tenantId).order("checked_at", { ascending: false }).limit(1);
    if (!isCurrent()) return;
    if (readError) setError(readError);
    else setRun(data?.[0] || null);
    setLoading(false);
  }, [tenantId, begin]);
  useEffect(() => { load(); }, [load]);

  const runNow = async () => {
    if (!tenantId) return;
    setRunning(true);
    setError(null);
    const { data, error: runError } = await supabase.rpc("run_ledger_reconciliation", { _tenant_id: tenantId });
    setRunning(false);
    if (runError) setError(runError);
    else setRun(data);
  };

  const checks = Array.isArray(run?.results) ? run.results : [];
  const mismatches = checks.filter((check) => !check.ok).length;

  return (
    <Card
      title="Uçot tutuşdurması"
      actions={<Toolbar><Button onClick={runNow} disabled={!tenantId || running}>{running ? "Yoxlanılır…" : "İndi yoxla"}</Button></Toolbar>}
    >
      <p className="u-margin-0 u-font-size-12px u-color-7a8782">Kassa və anbar qalıqları hər gecə mühasibat hesabları ilə tutuşdurulur. 0,01 ₼-dək fərq yuvarlaqlaşdırma sayılır.</p>
      {error && <Notice tone="danger">Tutuşdurma oxunmadı: {error.message}</Notice>}
      {!error && run && (
        <Notice tone={mismatches ? "danger" : "success"}>
          {mismatches ? `${mismatches} yoxlamada fərq var` : "Hamısı tutuşur"} · {SOURCE_LABEL[run.source] || run.source} · {run.checked_at ? formatDateTime(run.checked_at) : "—"}
        </Notice>
      )}
      <DataTable
        columns={[
          { key: "label", label: "Yoxlama" },
          { key: "register", label: "Uçot registri", align: "right" },
          { key: "ledger", label: "Mühasibat kitabı", align: "right" },
          { key: "difference", label: "Fərq", align: "right" },
          { key: "ok", label: "Status" },
        ]}
        rows={loading ? [] : checks.map((check) => ({ ...check, id: check.key }))}
        emptyText={loading ? "Yüklənir…" : "Hələ yoxlama aparılmayıb. \"İndi yoxla\" düyməsini basın."}
        renderCell={(/** @type {any} */ check, column) => {
          if (column.key === "label") return check.label;
          if (column.key === "ok") {
            return <Badge tone={check.ok ? "success" : "danger"}>{check.ok
              ? <><Check size={14} aria-hidden="true" className="u-vertical-align-middle" /> Tutuşur</>
              : <><X size={14} aria-hidden="true" className="u-vertical-align-middle" /> Fərq var</>}</Badge>;
          }
          return amount(check, check[column.key]);
        }}
      />
    </Card>
  );
}
