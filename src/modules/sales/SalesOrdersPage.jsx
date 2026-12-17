import React, { useEffect, useState, useMemo } from 'react';
import { ORDER_STATUS_LABELS } from "../../shared/lib/orderStatus.ts";
import { foldSearchText } from "../../shared/lib/searchText.ts";
import { AlertTriangle, ChevronLeft, ChevronRight, CreditCard, Download, PackageCheck, ReceiptText, X } from 'lucide-react';
import { downloadReportCsv } from '../../shared/lib/reportDownload.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { usePermissions } from '../../shared/hooks/usePermissions.js';
import { useCashbook } from '../../shared/hooks/useCashbook.js';
import StatusBadge from './StatusBadge.jsx';
import OrderDrawer from './OrderDrawer.jsx';
import LoadMoreBar from '../../components/LoadMoreBar.jsx';
import { Button, DataTable, Input, Tabs } from '../../shared/ui/primitives.jsx';
import ModuleLink from '../../shared/ui/ModuleLink.jsx';
import { pathForRecord } from '../../config/routes.js';
import { usePageQuery } from '../../shared/hooks/usePageQuery.jsx';
import { cashAmount, formatAmount } from '../../services/format.js';
import { formatCurrencyTotals } from '../../shared/lib/currencyTotals.ts';
import './sales-reversal.css';
import { formatDate } from '../../services/date.js';

const KANBAN_STATUSES = ['confirmed', 'delivered', 'cancelled'];
const STATUS_LABELS = ORDER_STATUS_LABELS;
const canonicalStatus = status => ['draft', 'pending', 'processing', 'shipped'].includes(status) ? 'confirmed' : status;
const PAYMENT_STATUS_LABELS = { unpaid: 'Ödənilməyib', partial: 'Qismən', paid: 'Ödənilib' };
// Cancelled sales were filtered out everywhere, so the Kanban "Ləğv edilib" column was always empty.
const STATUS_FILTERS = [['active', 'Aktiv'], ['cancelled', 'Ləğv edilmiş'], ['all', 'Hamısı']];

export default function SalesOrdersPage({ repository, customers = [], products = [], selectedOrderId = '', onSelectedOrderHandled = null }) {
  const { activeTenantId, user, activeMembership, isPlatformAdmin } = useAuth();
  const { canEdit } = usePermissions();
  const { orders, update, updateStatus, updateHeader, registerPayment, remove, previewRemoval, hasMore, loadMore, loading: ordersLoading, error: ordersError } = repository;
  const { accounts: cashAccounts } = useCashbook(activeTenantId);
  const [pageQuery, setPageQuery] = usePageQuery({ order: '', view: 'table', q: '', from: '', to: '', page: '1', status: 'active' });
  const statusFilter = ['active', 'cancelled', 'all'].includes(pageQuery.status) ? pageQuery.status : 'active';
  const view = pageQuery.view === 'kanban' ? 'kanban' : 'table';
  const { q, from: fromDate, to: toDate } = pageQuery;
  const setFilter = patch => setPageQuery({ ...patch, page: '1' }, { replace: true });
  const setQ = value => setFilter({ q: value });
  const setFromDate = value => setFilter({ from: value });
  const setToDate = value => setFilter({ to: value });
  const [selected, setSelected] = useState(null);
  const [actionError, setActionError] = useState('');
  const [reversal, setReversal] = useState(null);
  const [deleteReason, setDeleteReason] = useState('Müştərinin müraciəti ilə satış ləğv edildi');
  const [deleting, setDeleting] = useState(false);
  const page = Math.max(0, (Number.parseInt(pageQuery.page, 10) || 1) - 1);
  const setPage = value => setPageQuery({ page: String(value + 1) });
  const [detailLoading, setDetailLoading] = useState(false);
  const requestedId = pageQuery.order || selectedOrderId;
  const getOrderById = repository.getById;
  const openOrder = order => { setActionError(''); setSelected(order); setPageQuery({ order: order.id }); };
  const closeOrder = () => { setSelected(null); setPageQuery({ order: '' }); };

  // Kanban shows every status, the cancelled column included; the table follows the status filter.
  const statusScope = view === 'kanban' ? 'all' : statusFilter;
  // The loaded list holds the newest 200 active sales only. A search text, a date or another status scope asks the
  // database (repository.search) so older and cancelled sales are found too; loaded rows stay the fresher copy.
  const serverSearch = repository.search;
  const searchKey = (q.trim() || fromDate || toDate || statusScope !== 'active')
    ? JSON.stringify([q.trim(), fromDate, toDate, statusScope]) : '';
  const [remote, setRemote] = useState({ key: '', rows: [], truncated: false, loading: false, error: '' });
  useEffect(() => {
    if (!searchKey || !serverSearch) { setRemote({ key: '', rows: [], truncated: false, loading: false, error: '' }); return undefined; }
    let current = true;
    const [text, from, to, status] = JSON.parse(searchKey);
    setRemote(prev => ({ ...prev, loading: true, error: '' }));
    const timer = setTimeout(() => {
      serverSearch({ q: text, from, to, status })
        .then(result => { if (current && result) setRemote({ key: searchKey, rows: result.rows, truncated: result.truncated, loading: false, error: '' }); })
        .catch(error => { if (current) setRemote(prev => ({ ...prev, loading: false, error: error?.message || 'Axtarış alınmadı.' })); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [searchKey, serverSearch, orders]);
  const candidates = useMemo(() => {
    if (!searchKey || remote.key !== searchKey) return orders;
    const byId = new Map(remote.rows.map(row => [row.id, row]));
    orders.forEach(row => byId.set(row.id, row));
    return [...byId.values()].sort((a, b) => String(b.order_date || '').localeCompare(String(a.order_date || ''))
      || String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [orders, remote, searchKey]);
  const filtered = useMemo(() => candidates.filter(o =>
    (statusScope === 'all' || (statusScope === 'cancelled' ? o.status === 'cancelled' : o.status !== 'cancelled'))
    && (!fromDate || String(o.order_date || '').slice(0, 10) >= fromDate)
    && (!toDate || String(o.order_date || '').slice(0, 10) <= toDate)
    && (!q || foldSearchText(o.order_no).includes(foldSearchText(q)) || foldSearchText(o.customer?.name).includes(foldSearchText(q)))
  ), [candidates, q, fromDate, toDate, statusScope]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / 50));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = filtered.slice(currentPage * 50, (currentPage + 1) * 50);

  const exportRegistry = () => downloadReportCsv({
    title: 'Satış reyestri',
    columns: ['Sifariş', 'Müştəri', 'Müqavilə', 'Məbləğ', 'Ödənilib', 'Qalıq', 'Valyuta', 'Tarix', 'Status', 'Ödəniş statusu'],
    rows: filtered.map(o => [o.order_no, o.customer?.name || '', o.credit?.contract_no || '',
      Number(o.total), Number(o.paid_amount || 0), Math.max(0, Number(o.total) - Number(o.paid_amount || 0)),
      o.currency, o.order_date, STATUS_LABELS[o.status] || o.status, PAYMENT_STATUS_LABELS[o.payment_status] || o.payment_status || ''].map(value => typeof value === 'string' && /^[\s]*[=+@-]/.test(value) ? `'${value}` : value)),
  });

  useEffect(() => {
    let current = true;
    setSelected(null);
    setDetailLoading(false);
    if (!requestedId) return;
    // A link may point at a cancelled sale too; it opens like any other.
    const target = orders.find(order => String(order.id) === String(requestedId) || String(order.order_no) === String(requestedId));
    if (target) {
      setSelected(target);
      if (selectedOrderId) onSelectedOrderHandled?.();
    } else if (!ordersLoading && getOrderById) {
      setDetailLoading(true);
      getOrderById(requestedId).then(order => {
        if (!current) return;
        setSelected(order);
        setActionError(order ? '' : 'Bağlı sifariş tapılmadı və ya bu şirkətdə əlçatan deyil.');
      }).catch(error => { if (current) setActionError(error.message || 'Sifariş oxunmadı.'); })
        .finally(() => { if (current) setDetailLoading(false); });
    }
    return () => { current = false; };
  }, [requestedId, orders, ordersLoading, getOrderById, activeTenantId, selectedOrderId, onSelectedOrderHandled]);

  return (
    <div className="ui-page-stack sales-registry">
      {detailLoading && <p role="status">Sifariş yüklənir…</p>}
      {ordersError && <div role="alert" className="form-error">{ordersError.message || 'Satış məlumatları oxunmadı.'}</div>}
      {searchKey && remote.loading && <p role="status" className="u-color-text_secondary u-font-size-12px">Bütün satışlarda axtarılır…</p>}
      {searchKey && remote.error && <div role="alert" className="form-error">Bütün satışlarda axtarış alınmadı: {remote.error}. Yalnız yüklənmiş satışlar göstərilir.</div>}
      {searchKey && !remote.loading && remote.key === searchKey && remote.truncated && <p role="status" className="u-color-text_secondary u-font-size-12px">Ən yeni 200 uyğun satış göstərilir — axtarışı və ya tarixi dəqiqləşdirin.</p>}
      {actionError && <div role="alert" className="u-padding-10px_14px u-border-1px_solid_fecaca u-border-radius-10px u-background-fff1f2 u-color-danger u-font-size-13px">{actionError}</div>}
      <div className="ui-toolbar sales-registry-toolbar">
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Axtar…"
          className="u-flex-1 u-min-width-200px u-padding-8px_12px u-border-1px_solid_border u-border-radius-8px" />
        <label className="toolbar-date-filter"><span>Başlanğıc</span>
          <Input aria-label="Başlanğıc tarixi" type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="u-height-38px u-border-1px_solid_border u-border-radius-8px u-padding-0_8px" /></label>
        <label className="toolbar-date-filter"><span>Son</span>
          <Input aria-label="Son tarix" type="date" min={fromDate || undefined} value={toDate} onChange={e => setToDate(e.target.value)} className="u-height-38px u-border-1px_solid_border u-border-radius-8px u-padding-0_8px" /></label>
        <Button variant="secondary" type="button" onClick={exportRegistry} disabled={!filtered.length || ordersLoading}  title="Görünən satışları CSV formatında ixrac et"><Download size={16} /> CSV ixrac</Button>
        {view === 'table' && <select aria-label="Satış statusu" className="ui-input" value={statusFilter} onChange={e => setFilter({ status: e.target.value })}>
          {STATUS_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>}
        <Tabs items={[["table", "Cədvəl"], ["kanban", "Kanban"]]} value={view} onChange={value => setPageQuery({ view: value })} />
      </div>

      {view === 'table' ? (
        <div>
          <DataTable tableClassName="adaptive-table" label="Satış reyestri" rows={pageRows} onRowClick={openOrder}
            emptyText={ordersLoading ? 'Yüklənir…' : ordersError ? 'Məlumat alınmadı' : 'Sifariş yoxdur'}
            columns={[
              { key: 'order_no', label: '№', sticky: true, nowrap: true },
              { key: 'customer', label: 'Müştəri' },
              { key: 'total', label: 'Ümumi məbləğ', align: 'right', mobileHidden: true },
              { key: 'paid', label: 'Ödənilib', align: 'right', mobileHidden: true },
              { key: 'balance', label: 'Qalıq borc', align: 'right' },
              { key: 'status', label: 'Status', mobileHidden: true },
              { key: 'payment', label: 'Ödəniş statusu', mobileHidden: true },
              { key: 'date', label: 'Tarix', nowrap: true, mobileHidden: true },
            ]}
            renderCell={(order, column) => {
              const balance = Math.max(0, Number(order.total) - Number(order.paid_amount || 0));
              switch (column.key) {
                case 'order_no': return <ModuleLink className="record-link" to={pathForRecord('sales', order.id)} onSelect={() => openOrder(order)}>{order.order_no}</ModuleLink>;
                case 'customer': return order.customer?.name || '—';
                case 'total': return <b className="money-value">{cashAmount(order.total, order.currency || 'AZN')}</b>;
                case 'paid': return <b className={`money-value ${Number(order.paid_amount) > 0 ? 'amount-positive' : ''}`}>{cashAmount(Math.max(0, Number(order.paid_amount || 0)), order.currency || 'AZN')}</b>;
                case 'balance': return <b className={`money-value ${balance > 0 ? 'amount-due' : 'amount-positive'}`}>{cashAmount(balance, order.currency || 'AZN')}</b>;
                case 'status': return <StatusBadge status={order.status} />;
                case 'payment': return <StatusBadge status={order.payment_status} />;
                case 'date': return formatDate(order.order_date || order.created_at);
                default: return null;
              }
            }} />
          <LoadMoreBar hasMore={hasMore} onLoadMore={loadMore} loading={ordersLoading} />
        </div>
      ) : (
        <div className="u-display-flex u-gap-12px u-overflow-x-auto u-padding-bottom-12px">
          {KANBAN_STATUSES.map(st => {
            const col = filtered.filter(o => canonicalStatus(o.status) === st);
            return (
              <div key={st} className="u-min-width-260px u-background-surface_subtle u-border-radius-12px u-padding-10px">
                <div className="u-display-flex u-justify-content-space_between u-align-items-center u-margin-bottom-8px">
                  <StatusBadge status={st} />
                  <div className="u-font-size-11px u-color-text_secondary u-font-weight-600">{col.length} · {formatCurrencyTotals(col.map(o => ({ amount: o.total, currency: o.currency })))}</div>
                </div>
                <div className="u-display-flex u-flex-direction-column u-gap-8px">
                  {col.filter(o => pageRows.includes(o)).map(o => (
                    <div key={o.id}
                      className="u-background-surface u-padding-10px u-border-radius-10px u-cursor-pointer u-border-1px_solid_border">
                      <ModuleLink className="record-link" to={pathForRecord('sales', o.id)} onSelect={() => openOrder(o)}>{o.order_no}</ModuleLink>
                      <div className="u-font-size-12px u-color-text_secondary u-margin-2px_0">{o.customer?.name || '—'}</div>
                      <div className="u-display-flex u-justify-content-space_between u-align-items-center u-margin-top-6px">
                        <b className="money-value amount-positive">{cashAmount(o.total, o.currency || 'AZN')}</b>
                        <StatusBadge status={o.payment_status} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <nav aria-label="Satış reyestri səhifələri" className="u-display-flex u-align-items-center u-justify-content-space_between u-gap-12px u-flex-wrap-wrap">
        <span>{filtered.length} sifariş · {currentPage + 1} / {pageCount}</span>
        <div className="u-display-flex u-gap-8px">
          <Button variant="ghost" type="button" className="icon-btn" title="Əvvəlki səhifə" aria-label="Əvvəlki səhifə" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={18} /></Button>
          <Button variant="ghost" type="button" className="icon-btn" title="Növbəti səhifə" aria-label="Növbəti səhifə" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={18} /></Button>
        </div>
      </nav>

      {selected && (
        <OrderDrawer
          key={`${activeTenantId}:${selected.id}`}
          order={selected} customers={customers} products={products}
          cashAccounts={cashAccounts.filter(account => account.is_active !== false)}
          canManageOrder={Boolean(isPlatformAdmin || ['owner', 'admin'].includes(activeMembership?.role) || (selected.created_by && selected.created_by === user?.id))}
          projectAssignment={activeTenantId && canEdit('projects') && canEdit('sales') ? {
            tenantId: activeTenantId,
            onSaved: projectId => {
              setSelected(current => current?.id === selected.id ? { ...current, project_id: projectId } : current);
              void repository.refresh?.();
            },
          } : null}
          onClose={closeOrder}
          onStatus={(id, s) => updateStatus(id, s)}
          onPatch={(id, p) => updateHeader(id, p)}
          onPayment={(amount, accountId) => registerPayment(selected, amount, accountId)}
          onUpdate={async (id, values) => {
            await update(id, values);
            closeOrder();
          }}
          onDelete={async (id) => {
            setActionError('');
            try {
              setReversal({ loading: true, orderId: id });
              const preview = await previewRemoval(id);
              setReversal({ loading: false, orderId: id, preview });
            } catch (error) {
              const message = error?.message || error?.details || error?.hint || String(error || '');
              setActionError(message && message !== '[object Object]' ? message : 'Sifariş silinmədi. Əlaqəli əməliyyatları və istifadəçi icazəsini yoxlayın.');
              setReversal(null);
            }
          }}
        />
      )}
      {reversal && <ReversalPreview
        state={reversal}
        reason={deleteReason}
        setReason={setDeleteReason}
        deleting={deleting}
        onClose={() => !deleting && setReversal(null)}
        onConfirm={async () => {
          if (deleteReason.trim().length < 3) return setActionError('Ləğv səbəbini yazın.');
          setDeleting(true); setActionError('');
          try {
            await remove(reversal.orderId, deleteReason.trim());
            closeOrder(); setReversal(null);
          } catch (error) {
            setActionError(error?.message || 'Satış ləğv edilmədi.');
          } finally { setDeleting(false); }
        }}
      />}
    </div>
  );
}

function ReversalPreview({ state, reason, setReason, deleting, onClose, onConfirm }) {
  const p = state.preview || {};
  return <div className="reversal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="reversal-dialog" role="dialog" aria-modal="true" aria-labelledby="reversal-title">
      <header><div><span className="reversal-warning"><AlertTriangle size={18} /></span><div><h2 id="reversal-title">Satışın ləğv təsiri</h2><p>{state.loading ? 'Əlaqələr yoxlanılır…' : `${p.order_no} üzrə dəyişəcək qeydlər`}</p></div></div><button type="button" onClick={onClose} aria-label="Bağla"><X size={20} /></button></header>
      {!state.loading && <>
        <div className="reversal-impact-grid">
          <Impact icon={CreditCard} label="Bağlanacaq kredit" value={p.credit_count || 0} />
          <Impact icon={ReceiptText} label="Geri çevriləcək ödəniş" value={`${formatAmount(Number(p.payment_amount || 0))}`} />
          <Impact icon={PackageCheck} label="Buraxılacaq rezerv" value={p.reservation_count || 0} />
          <Impact icon={PackageCheck} label="Anbara qaytarılacaq" value={p.stock_return_count || 0} />
        </div>
        {p.warning && <div className="reversal-note">{p.warning}</div>}
        <label className="reversal-reason"><span>Ləğv səbəbi</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} /></label>
        <footer><Button variant="secondary" type="button"  onClick={onClose}>İmtina</Button><Button variant="danger" type="button"  onClick={onConfirm} disabled={deleting}>{deleting ? 'Ləğv edilir…' : 'Satışı ləğv et'}</Button></footer>
      </>}
    </section>
  </div>;
}

function Impact({ icon: Icon, label, value }) {
  return <div><Icon size={18} /><span>{label}</span><strong>{value}</strong></div>;
}

