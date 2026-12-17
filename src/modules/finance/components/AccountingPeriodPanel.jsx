import { useCallback, useEffect, useState } from "react";
import { CalendarClock, CheckCircle2, LockKeyhole, RotateCcw, TriangleAlert } from "lucide-react";
import { Button, EmptyState, Input, Panel, PanelHeader, StatusBadge, Table } from "../../../shared/ui/primitives.tsx";
import { appPrompt } from "../../../shared/ui/dialogService.js";
import { formatPaymentDate, toLocalIsoDate } from "../../../services/date.js";
import {
  listAccountingPeriodLocks,
  lockAccountingPeriod,
  reopenAccountingPeriod,
} from "../../../services/coreOperations.js";

function dayRange(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { start: "1900-01-01", end: date };
}

function formatDate(value) {
  if (!value) return "-";
  return formatPaymentDate(new Date(`${String(value).slice(0, 10)}T00:00:00`));
}

function periodErrorMessage(error, fallback) {
  const message = error?.message || "";
  if (/accounting_period_locks|schema cache|PGRST205/i.test(message)) {
    return "Dövr bağlanışı bazada aktiv deyil. Son Supabase migration-ını tətbiq edin.";
  }
  if (/permission_denied/i.test(message)) return "Bu əməliyyat üçün şirkət administratoru icazəsi tələb olunur.";
  return message || fallback;
}

export function AccountingPeriodPanel({ tenantId, canManage = false, expenses = [], notify }) {
  const [selectedDate, setSelectedDate] = useState(toLocalIsoDate());
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [locks, setLocks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const range = dayRange(selectedDate);
  const pendingExpenses = expenses.filter((item) => {
    const date = String(item.expenseDate || item.date || "").slice(0, 10);
    return range && date && date <= range.end && /gözləyir|pending/i.test(item.status || "");
  }).length;
  const currentLock = locks.find((item) => (
    item.status === "locked"
    && item.period_start <= range?.start
    && range?.end <= item.period_end
  ));

  const loadLocks = useCallback(async () => {
    if (!tenantId) return;
    try {
      setError("");
      setLocks(await listAccountingPeriodLocks(tenantId));
    } catch (loadError) {
      setError(periodErrorMessage(loadError, "Dövr tarixçəsi yüklənmədi"));
    }
  }, [tenantId]);

  useEffect(() => { loadLocks(); }, [loadLocks]);

  async function closePeriod() {
    if (!range || !confirmed || reason.trim().length < 3) return;
    setLoading(true);
    setError("");
    try {
      await lockAccountingPeriod({ tenantId, periodStart: range.start, periodEnd: range.end, reason: reason.trim() });
      setConfirmed(false);
      setReason("");
      await loadLocks();
      notify?.("Seçilmiş tarix daxil olmaqla bütün keçmiş maliyyə dövrü bağlandı.", "success");
    } catch (closeError) {
      setError(periodErrorMessage(closeError, "Dövr bağlanmadı"));
    } finally {
      setLoading(false);
    }
  }

  async function reopenPeriod(lock) {
    const reopenReason = await appPrompt("Periodun yenidən açılma səbəbini yazın:");
    if (!reopenReason || reopenReason.trim().length < 3) return;
    setLoading(true);
    setError("");
    try {
      await reopenAccountingPeriod({ tenantId, periodLockId: lock.id, reason: reopenReason.trim() });
      await loadLocks();
      notify?.("Maliyyə periodu yenidən açıldı və audit qeydi yaradıldı.", "success");
    } catch (reopenError) {
      setError(periodErrorMessage(reopenError, "Dövr yenidən açılmadı"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Panel className="accounting-period-panel">
      <PanelHeader
        title="Dövr bağlanışı"
        subtitle="Seçilmiş tarix daxil olmaqla həmin günə qədər kassa, xərc, ödəniş, anbar, satış, faktura və mühasibat jurnalı əməliyyatları bloklanır."
        icon={CalendarClock}
      />
      <div className="accounting-period-layout">
        <div className="accounting-period-form">
          <label className="field">
            <span>Bağlanış tarixi</span>
            <Input type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} />
          </label>
          <label className="field full">
            <span>Bağlanış səbəbi</span>
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Məsələn: Bu tarixədək kassa və maliyyə bağlanışı" />
          </label>
          <div className={`period-readiness ${pendingExpenses ? "warning" : "ready"}`}>
            {pendingExpenses ? <TriangleAlert size={18} /> : <CheckCircle2 size={18} />}
            <div>
              <strong>{pendingExpenses ? `${pendingExpenses} təsdiq gözləyən xərc var` : "İlkin yoxlama tamamdır"}</strong>
              <span>{pendingExpenses ? "Bağlamadan əvvəl seçilmiş tarixədək gözləyən xərcləri yoxlayın." : "Seçilmiş tarixədək gözləyən xərc tapılmadı."}</span>
            </div>
          </div>
          <label className="period-confirmation">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            <span>Seçilmiş tarix daxil olmaqla bütün keçmiş dövrün bloklanacağını təsdiq edirəm.</span>
          </label>
          {error && <div className="period-error" role="alert">{error}</div>}
          <Button variant="primary"
            
            type="button"
            onClick={closePeriod}
            disabled={!tenantId || !canManage || !confirmed || reason.trim().length < 3 || loading || Boolean(currentLock)}
          >
            <LockKeyhole size={16} /> {currentLock ? "Bu tarixədək artıq bağlıdır" : loading ? "İcra olunur…" : "Bu tarixədək bağla"}
          </Button>
          {!canManage && <small className="period-permission-note">Bu əməliyyat üçün Maliyyə idarəetməsi icazəsi tələb olunur.</small>}
        </div>

        <div className="accounting-period-history">
          <h3>Bağlanış tarixçəsi</h3>
          <div className="table-wrap">
            <Table>
              <thead><tr><th>Tarix</th><th>Status</th><th>Səbəb</th><th>Əməliyyat</th></tr></thead>
              <tbody>
                {locks.map((lock) => (
                  <tr key={lock.id}>
                    <td>{lock.period_start === "1900-01-01"
                      ? `${formatDate(lock.period_end)} tarixinədək`
                      : lock.period_start === lock.period_end
                      ? formatDate(lock.period_start)
                      : `${formatDate(lock.period_start)} - ${formatDate(lock.period_end)}`}</td>
                    <td><StatusBadge status={lock.status === "locked" ? "Bağlı" : "Yenidən açılıb"} /></td>
                    <td>{lock.reason || "-"}</td>
                    <td>
                      {lock.status === "locked" && canManage ? (
                        <Button variant="secondary" size="compact"  type="button" onClick={() => reopenPeriod(lock)} disabled={loading}>
                          <RotateCcw size={14} /> Yenidən aç
                        </Button>
                      ) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {!locks.length && !error && <EmptyState compact icon={LockKeyhole} title="Hələ bağlanmış period yoxdur" description="Ay bağlananda həmin dövrün yazılışları dəyişməz qalır." />}
          </div>
        </div>
      </div>
    </Panel>
  );
}
