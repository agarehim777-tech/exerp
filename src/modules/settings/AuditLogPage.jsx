import { useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { AUDIT_PAGE_SIZE, useAuditLogs } from "../../shared/hooks/useAuditLogs.js";
import { badgeClass } from "../../shared/ui/tokens.js";
import { Button, Input, Table } from "../../shared/ui/primitives.tsx";
import { formatDateTime } from "../../services/date.js";

const TABLE_LABEL = {
  journal_entries: "Jurnal yazılışları",
  sales_invoices: "Satış fakturaları",
  invoice_payments: "Ödənişlər",
  orders: "Sifarişlər",
  customers: "Müştərilər",
  products: "Məhsullar",
  tenant_members: "İstifadəçilər",
  purchase_orders: "Satınalma sifarişləri",
  vendor_invoices: "Təchizatçı fakturaları",
  stock_movements: "Anbar hərəkətləri",
  accounting_periods: "Mühasibat dövrləri",
};

const ACTION_LABEL = { INSERT: "Yaradıldı", UPDATE: "Dəyişdirildi", DELETE: "Silindi" };
const ACTION_TONE = { INSERT: "green", UPDATE: "amber", DELETE: "red" };

export default function AuditLogPage() {
  const { activeMembership } = useAuth();
  const tenantId = activeMembership?.tenant_id;
  const isAdmin = ["owner", "admin"].includes(activeMembership?.role);
  const [tableFilter, setTableFilter] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [pagination, setPagination] = useState({ tenantId, number: 1 });
  const page = pagination.tenantId === tenantId ? pagination.number : 1;
  const setPage = number => setPagination({ tenantId, number });
  const { logs, stats, loading, error, refresh } = useAuditLogs(isAdmin ? tenantId : null, {
    table: tableFilter, action: actionFilter, search: appliedSearch, from, through, page,
  });
  const pageCount = Math.max(1, Math.ceil(stats.total / AUDIT_PAGE_SIZE));

  if (!tenantId) return <div className="ui-tok-card">Aktiv şirkət seçilməyib.</div>;
  if (!isAdmin) return <div className="ui-tok-card">Audit izinə yalnız şirkət adminləri baxa bilər.</div>;

  return (
    <div className="u-display-grid u-gap-16px">
      <div className="u-display-flex u-gap-12px u-flex-wrap-wrap">
        <div className="ui-tok-stat-tile"><div className="ui-tok-stat-label">Qeyd</div><div className="ui-tok-stat-value">{loading || error ? "—" : stats.total}</div></div>
        <div className="ui-tok-stat-tile"><div className="ui-tok-stat-label">Yaradılıb</div><div className="ui-tok-stat-value">{loading || error ? "—" : stats.inserts}</div></div>
        <div className="ui-tok-stat-tile"><div className="ui-tok-stat-label">Dəyişib</div><div className="ui-tok-stat-value">{loading || error ? "—" : stats.updates}</div></div>
        <div className="ui-tok-stat-tile"><div className="ui-tok-stat-label">Silinib</div><div className="ui-tok-stat-value">{loading || error ? "—" : stats.deletes}</div></div>
      </div>

      {error && <div role="alert" className="ui-tok-msg-box">Xəta: {error.message}</div>}

      <div className="ui-tok-card">
        <div className="u-display-flex u-gap-8px u-flex-wrap-wrap u-align-items-center u-margin-bottom-12px">
          <select className="ui-tok-input" aria-label="Cədvəl" value={tableFilter} onChange={(e) => { setTableFilter(e.target.value); setPage(1); }}>
            <option value="">Bütün cədvəllər</option>
            {Object.entries(TABLE_LABEL).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <select className="ui-tok-input" aria-label="Əməliyyat" value={actionFilter} onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}>
            <option value="">Bütün əməliyyatlar</option>
            <option value="INSERT">Yaradıldı</option>
            <option value="UPDATE">Dəyişdirildi</option>
            <option value="DELETE">Silindi</option>
          </select>
          <Input type="date" aria-label="Başlanğıc tarix" value={from} max={through || undefined}
            onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
          <Input type="date" aria-label="Son tarix" value={through} min={from || undefined}
            onChange={(e) => { setThrough(e.target.value); setPage(1); }} />
          <form className="ui-table-actions" onSubmit={(e) => { e.preventDefault(); setAppliedSearch(search.trim()); setPage(1); }}>
            <Input aria-label="Audit qeydlərində axtarış" placeholder="Axtar…" value={search} maxLength={120}
              onChange={(e) => setSearch(e.target.value)} />
            <Button type="submit" variant="secondary" aria-label="Axtar"><Search size={16} /></Button>
          </form>
          <Button type="button" variant="secondary" onClick={refresh}>Yenilə</Button>
        </div>

        <Table className="ui-tok-table">
          <thead>
            <tr>
              <th className="ui-tok-th">Vaxt</th><th className="ui-tok-th">Cədvəl</th><th className="ui-tok-th">Əməliyyat</th>
              <th className="ui-tok-th">Qeyd</th><th className="ui-tok-th">Dəyişən sahələr</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <AuditRow key={log.id} log={log} />
            ))}
            {loading && <tr><td className="ui-tok-td" colSpan={5}>Audit qeydləri yüklənir…</td></tr>}
            {!logs.length && !loading && !error && (
              <tr><td className="ui-tok-td" colSpan={5}>Audit qeydi yoxdur.</td></tr>
            )}
          </tbody>
        </Table>
        {!loading && !error && (pageCount > 1 || page > 1) && (
          <div className="ui-table-actions" aria-label="Audit səhifələri">
            <Button type="button" variant="secondary" aria-label="Əvvəlki səhifə" disabled={page <= 1}
              onClick={() => setPage(Math.min(pageCount, page - 1))}><ChevronLeft size={16} /></Button>
            <span aria-live="polite">{Math.min(page, pageCount)} / {pageCount}</span>
            <Button type="button" variant="secondary" aria-label="Növbəti səhifə" disabled={page >= pageCount}
              onClick={() => setPage(page + 1)}><ChevronRight size={16} /></Button>
          </div>
        )}
      </div>
    </div>
  );
}

function AuditRow({ log }) {
  const [open, setOpen] = useState(false);
  const changed = (log.changed_fields || []).filter((f) => !["updated_at", "created_at"].includes(f));

  return (
    <>
      <tr className="u-cursor-pointer" onClick={() => setOpen((v) => !v)}>
        <td className="ui-tok-td">{formatDateTime(log.created_at)}</td>
        <td className="ui-tok-td">{TABLE_LABEL[log.table_name] || log.table_name}</td>
        <td className="ui-tok-td"><span className={`${badgeClass(ACTION_TONE[log.action])}`}>{ACTION_LABEL[log.action] || log.action}</span></td>
        <td className="ui-tok-td sx-e89ae9a sx-8b68521">{String(log.record_id || "—").slice(0, 8)}</td>
        <td className="ui-tok-td">{changed.length ? changed.join(", ") : "—"}</td>
      </tr>
      {open && (
        <tr>
          <td className="ui-tok-td" colSpan={5}>
            <div className="u-display-flex u-gap-16px u-flex-wrap-wrap">
              <pre className="audit-log-page-pre-style">{JSON.stringify(log.old_data, null, 2) || "—"}</pre>
              <pre className="audit-log-page-pre-style">{JSON.stringify(log.new_data, null, 2) || "—"}</pre>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

