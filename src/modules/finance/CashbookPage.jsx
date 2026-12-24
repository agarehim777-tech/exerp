import { useEffect, useMemo, useRef, useState } from "react";
import { EXPENSE_STATUS_LABELS } from "../../shared/lib/expenseStatus.ts";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { usePermissions } from "../../shared/hooks/usePermissions.js";
import { ProjectAssignment } from "../projects/ProjectAssignment";
import { newTransactionNo, useCashbook } from "../../shared/hooks/useCashbook.js";
import { appConfirm, appPrompt } from "../../shared/ui/dialogService.js";
import { cashAmount } from "../../services/format.js";
import { Button, DataTable, Input, Select, Skeleton, Tabs } from '../../shared/ui/primitives.tsx';
import { usePageQuery } from '../../shared/hooks/usePageQuery.jsx';
import { toLocalIsoDate, formatDate } from "../../services/date.js";
import { foldSearchText } from "../../shared/lib/searchText.ts";
import LoadMoreBar from "../../components/LoadMoreBar.jsx";
import { ArrowLeftRight, ChevronLeft, ChevronRight, Link2, RefreshCw } from "lucide-react";
import { PageAction } from "../../shared/ui/PageAction.jsx";
import { CASH_CATEGORY_LABELS } from "../../shared/lib/cashCategories.ts";
import { describeFinanceError } from "../../shared/lib/financeErrors.js";

const ACCOUNT_TYPE = { cash: "Kassa", bank: "Bank", card: "Kart", other: "Digər" };
const EXPENSE_CATEGORIES = ["icarə", "kommunal", "əmək haqqı", "marketinq", "nəqliyyat", "digər"];

// One cash command at a time per panel: a double click on "+ Hesab", "Qəbul et" or "Təsdiqlə" sent the command
// twice (two accounts, or a second accept that failed with expense_not_acceptable). The ref blocks clicks that
// arrive before React re-renders the disabled button.
function useBusyAction() {
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const runBusy = async (action) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try { await action(); } finally { busyRef.current = false; setBusy(false); }
  };
  return { busy, runBusy };
}

export default function CashbookPage() {
  const [query, setQuery] = usePageQuery({ tab: 'accounts', status: '' });
  const { activeMembership, isPlatformAdmin } = useAuth();
  const { canEdit } = usePermissions();
  const tenantId = activeMembership?.tenant_id;
  const canApproveExpenses = Boolean(isPlatformAdmin || ["owner", "admin", "audit", "auditor"].includes(activeMembership?.role));
  const book = useCashbook(tenantId);
  const tab = ['accounts', 'transactions', 'expenses'].includes(query.tab) ? query.tab : 'accounts';
  const setTab = value => setQuery({ tab: value, status: '' });

  const [currency, setCurrency] = useState("AZN");
  const currencies = book.summary?.currencies || [];
  const selectedCurrency = currencies.some(item => item.currency === currency) ? currency : currencies[0]?.currency || "AZN";
  const totals = currencies.find(item => item.currency === selectedCurrency) || null;

  if (!tenantId) return <div className="ui-card">Aktiv şirkət seçilməyib.</div>;

  return (
    <div className="ui-page-stack">
      <Select className="currency-picker" aria-label="Hesabat valyutası" value={selectedCurrency} onChange={event => setCurrency(event.target.value)}  disabled={!book.ledgerReady}>
        {(currencies.length ? currencies : [{ currency: "AZN" }]).map(item => <option key={item.currency}>{item.currency}</option>)}
      </Select>
      <div className="ui-stat-grid cashbook-summary ui-spacer-bottom">
        <div className="ui-stat-card"><div className="ui-stat-label">Cari qalıq</div><div className="ui-stat-value">{cashAmount(totals?.balance ?? null, selectedCurrency)}</div></div>
        <div className="ui-stat-card"><div className="ui-stat-label">Mədaxil</div><div className="ui-stat-value">{cashAmount(totals?.inflow ?? null, selectedCurrency)}</div></div>
        <div className="ui-stat-card"><div className="ui-stat-label">Məxaric</div><div className={`ui-stat-value ${Number(totals?.outflow) > 0 ? "amount-due" : ""}`}>{cashAmount(totals?.outflow ?? null, selectedCurrency)}</div></div>
        <div className="ui-stat-card"><div className="ui-stat-label">Təsdiq gözləyən xərc</div><div className="ui-stat-value">{totals?.pending ?? "—"}</div></div>
        <div className="ui-stat-card"><div className="ui-stat-label">Geri qaytarılacaq</div><div className={`ui-stat-value ${totals?.refundPending ? "amount-due" : ""}`}>{cashAmount(totals?.refundPending ?? null, selectedCurrency)}</div></div>
      </div>

      <Tabs items={[["accounts", "Hesablar"], ["transactions", "Əməliyyatlar"], ["expenses", "Xərclər"]]} value={tab} onChange={setTab} />

      {book.loading && <Skeleton label="Kassa məlumatları yüklənir…" rows={6} className="ui-card" />}
      {book.error && <div className="ui-notice ui-notice-danger ui-toolbar" role="alert">
        <span>Xəta: {describeFinanceError(book.error)}</span>
        <Button variant="secondary" disabled={book.loading} onClick={() => book.refresh()}><RefreshCw size={16} /> Yenidən yüklə</Button>
      </div>}
      <div hidden={book.loading || Boolean(book.error)} aria-busy={book.loading}>
      {tab === "accounts" && <AccountsPanel book={book} />}
      {tab === "transactions" && <TransactionsPanel book={book} tenantId={tenantId} />}
      {tab === "expenses" && (
        <ExpensesPanel
          book={book}
          canApprove={canApproveExpenses}
          projectTenant={canEdit("finance") && canEdit("projects") ? tenantId : null}
        />
      )}
      </div>
    </div>
  );
}

const ACCOUNT_PAGE_SIZE = 20;

function AccountsPanel({ book }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const matches = useMemo(() => {
    const needle = foldSearchText(search.trim());
    if (!needle) return book.accounts;
    return book.accounts.filter(account =>
      [account.name, account.account_no, account.currency, ACCOUNT_TYPE[account.type]]
        .some(value => foldSearchText(value || "").includes(needle)));
  }, [book.accounts, search]);
  const pages = Math.max(1, Math.ceil(matches.length / ACCOUNT_PAGE_SIZE));
  const current = Math.min(page, pages);
  const visible = matches.slice((current - 1) * ACCOUNT_PAGE_SIZE, current * ACCOUNT_PAGE_SIZE);
  const [form, setForm] = useState({ name: "", type: "bank", currency: "AZN", account_no: "", opening_balance: "" });
  const [transfer, setTransfer] = useState({ fromAccountId: "", toAccountId: "", amount: "", occurredAt: toLocalIsoDate(), description: "" });
  const [openForm, setOpenForm] = useState("");
  const [msg, setMsg] = useState("");
  const { busy, runBusy } = useBusyAction();

  const submit = async (event) => {
    event.preventDefault();
    await runBusy(async () => {
      setMsg("");
      try {
        await book.createAccount(form);
        setSearch("");
        setPage(1);
        setForm({ name: "", type: "bank", currency: "AZN", account_no: "", opening_balance: "" });
        setOpenForm("");
        setMsg("Hesab yaradıldı.");
      } catch (error) { setMsg(`Xəta: ${describeFinanceError(error)}`); }
    });
  };

  return (
    <div className="ui-card">
      <h3 className="ui-section-title">Kassa və bank hesabları ({book.accounts.length})</h3>
      {msg && <div className={`ui-notice ui-notice-${msg.startsWith("Xəta") ? "danger" : "success"}`} role={msg.startsWith("Xəta") ? "alert" : "status"}>{msg}</div>}
      <div className="ui-table-actions ui-spacer-bottom">
        <PageAction><Button type="button"  onClick={() => setOpenForm(current => current === "account" ? "" : "account")}>+ Yeni kassa</Button></PageAction>
        {book.accounts.length > 1 && <Button type="button" variant="secondary" onClick={() => setOpenForm(current => current === "transfer" ? "" : "transfer")}><ArrowLeftRight size={14} aria-hidden="true" className="u-vertical-align-middle" /> Pul transferi</Button>}
      </div>
      {openForm === "account" && <form onSubmit={submit} className="ui-form-grid ui-form-surface">
        <Input aria-label="Hesab adı" required placeholder="Hesab adı" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}  />
        <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} >
          {Object.entries(ACCOUNT_TYPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <Input placeholder="Valyuta" aria-label="Valyuta" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}  />
        <Input aria-label="Hesab №" placeholder="Hesab №" value={form.account_no} onChange={(e) => setForm({ ...form, account_no: e.target.value })}  />
        <Input aria-label="Açılış qalığı" type="number" step="0.01" placeholder="Açılış qalığı" value={form.opening_balance} onChange={(e) => setForm({ ...form, opening_balance: e.target.value })}  />
        <Button type="submit" disabled={busy}>{busy ? "Saxlanır…" : "+ Hesab"}</Button>
        {String(form.currency || "AZN").trim().toUpperCase() !== "AZN" && <p className="muted">Bu kassanın əməliyyatları uçota AZN ilə yazılır: məzənnə Valyutalar səhifəsindən götürülür, USD üçün məzənnə yoxdursa 1 USD = 1,70 AZN. Bu kassa yaradılandan sonra satış və alışda bu valyutanı seçmək olar.</p>}
      </form>}
      {openForm === "transfer" && book.accounts.length > 1 && <form onSubmit={async event => {
        event.preventDefault();
        await runBusy(async () => {
          setMsg("");
          try { await book.transfer(transfer); setTransfer(current => ({ ...current, amount: "", description: "" })); setOpenForm(""); setMsg("Transfer tamamlandı."); }
          catch (error) { setMsg(`Xəta: ${describeFinanceError(error)}`); }
        });
      }} className="ui-form-grid ui-form-surface">
        <Select required value={transfer.fromAccountId} onChange={event => setTransfer({ ...transfer, fromAccountId: event.target.value })} ><option value="">Haradan</option>{book.accounts.map(account => <option key={account.id} value={account.id}>{account.name} — {cashAmount(book.balanceOf(account.id), account.currency)}</option>)}</Select>
        <Select required value={transfer.toAccountId} onChange={event => setTransfer({ ...transfer, toAccountId: event.target.value })} ><option value="">Haraya</option>{book.accounts.map(account => <option key={account.id} value={account.id}>{account.name}</option>)}</Select>
        <Input aria-label="Məbləğ" required type="number" min="0.01" step="0.01" placeholder="Məbləğ" value={transfer.amount} onChange={event => setTransfer({ ...transfer, amount: event.target.value })}  />
        <Input type="date" value={transfer.occurredAt} onChange={event => setTransfer({ ...transfer, occurredAt: event.target.value })}  />
        <Input aria-label="Qeyd" placeholder="Qeyd" value={transfer.description} onChange={event => setTransfer({ ...transfer, description: event.target.value })}  />
        <Button type="submit" disabled={busy}>{busy ? "Göndərilir…" : "Transfer et"}</Button>
      </form>}
      {(book.accounts.length > 1 || search) && <div className="account-directory-tools">
        <Input type="search" aria-label="Hesablarda axtar" placeholder="Ad, hesab nömrəsi, növ və ya valyuta" value={search}
          onChange={event => { setSearch(event.target.value); setPage(1); }} />
        <span role="status">{matches.length} hesab</span>
        {pages > 1 && <nav aria-label="Hesab səhifələri">
          <Button type="button" variant="secondary" aria-label="Əvvəlki səhifə" disabled={current === 1} onClick={() => setPage(current - 1)}><ChevronLeft size={16} /></Button>
          <span>{current} / {pages}</span>
          <Button type="button" variant="secondary" aria-label="Növbəti səhifə" disabled={current === pages} onClick={() => setPage(current + 1)}><ChevronRight size={16} /></Button>
        </nav>}
      </div>}
      <DataTable tableClassName="adaptive-table" label="Kassa və bank hesabları" rows={visible} emptyText={search ? "Uyğun hesab tapılmadı." : "Hesab yoxdur."}
        // The main cash account cannot be deleted; with no other account the actions column stays out.
        columns={[{key:'name',label:'Ad',sticky:true},{key:'type',label:'Növ',mobileHidden:true},{key:'currency',label:'Valyuta',mobileHidden:true},{key:'balance',label:'Cari qalıq',align:'right'},
          ...(book.accounts.some(account => account.name?.trim().toLocaleLowerCase("az") !== "əsas kassa") ? [{key:'action',label:'Əməl.'}] : [])]}
        renderCell={(/** @type {Record<string, any>} */ a, column) => {
          switch (column.key) {
            case 'name': return <b>{a.name}</b>;
            case 'type': return ACCOUNT_TYPE[a.type];
            case 'currency': return a.currency;
            case 'balance': return <b className="money-value">{cashAmount(book.balanceOf(a.id), a.currency)}</b>;
            case 'action': return a.name?.trim().toLocaleLowerCase("az") !== "əsas kassa" && <Button type="button" variant="danger" disabled={busy} onClick={async () => {
                if (!(await appConfirm(`${a.name} kassası silinsin?`, { danger: true }))) return;
                await runBusy(async () => {
                  setMsg("");
                  try { await book.removeAccount(a); setMsg("Kassa silindi."); } catch (error) { setMsg(`Xəta: ${describeFinanceError(error)}`); }
                });
              }}>Sil</Button>;
            default: return null;
          }
        }} />
    </div>
  );
}

function TransactionsPanel({ book, tenantId }) {
  const [form, setForm] = useState({ account_id: "", direction: "in", amount: "", category: "", customer_id: "", counterparty: "", description: "", occurred_at: toLocalIsoDate() });
  const [msg, setMsg] = useState("");
  const [search, setSearch] = useState("");
  const [hiddenIds, setHiddenIds] = useState(new Set());
  const [showHidden, setShowHidden] = useState(false);

  const hiddenStorageKey = tenantId ? `erp.cash.hidden.${tenantId}` : null;
  const persistHidden = (next) => {
    setHiddenIds(next);
    if (!hiddenStorageKey) return;
    try { window.localStorage.setItem(hiddenStorageKey, JSON.stringify([...next])); } catch { /* storage unavailable */ }
  };

  useEffect(() => {
    if (!hiddenStorageKey) { setHiddenIds(new Set()); return; }
    try {
      const raw = window.localStorage.getItem(hiddenStorageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setHiddenIds(new Set(Array.isArray(parsed) ? parsed : []));
    } catch { setHiddenIds(new Set()); }
  }, [hiddenStorageKey]);

  // A double click or a retry after a lost response must not write the transaction twice: the button is locked
  // while saving and the draft keeps one transaction number until it is saved or edited.
  const [savingTransaction, setSavingTransaction] = useState(false);
  const savingRef = useRef(false);
  const draftNo = useRef({ form: null, no: "" });
  const submit = async (event) => {
    event.preventDefault();
    if (savingRef.current) return;
    if (draftNo.current.form !== form) draftNo.current = { form, no: newTransactionNo() };
    savingRef.current = true;
    setSavingTransaction(true);
    setMsg("");
    try {
      await book.addTransaction({ ...form, transaction_no: draftNo.current.no });
      draftNo.current = { form: null, no: "" };
      setForm({ ...form, amount: "", customer_id: "", counterparty: "", description: "" });
    } catch (error) { setMsg(`Xəta: ${describeFinanceError(error)}`); }
    finally {
      savingRef.current = false;
      setSavingTransaction(false);
    }
  };

  const employeeByUser = useMemo(() => new Map(book.employees.map(item => [item.user_id, item])), [book.employees]);
  const visibleTransactions = useMemo(() => {
    const needle = foldSearchText(search.trim());
    const rows = showHidden ? book.transactions : book.transactions.filter(transaction => !hiddenIds.has(transaction.id));
    if (!needle) return rows;
    return rows.filter(transaction => [
      transaction.transaction_no,
      transaction.customer?.name,
      transaction.vendor?.name,
      transaction.counterparty,
      transaction.reference,
      transaction.category,
      transaction.description,
      transaction.account?.name,
      employeeByUser.get(transaction.created_by)?.full_name,
    ].some(value => foldSearchText(value || "").includes(needle)));
  }, [book.transactions, employeeByUser, hiddenIds, search, showHidden]);
  const reversedIds = useMemo(() => new Set(book.transactions.flatMap(item => {
    const markerId = String(item.description || "").match(/REVERSAL_OF:([0-9a-f-]{36})/i)?.[1];
    return [item.reversal_of, markerId].filter(Boolean);
  })), [book.transactions]);

  const reverse = async transaction => {
    const reason = await appPrompt(`${transaction.transaction_no || "Əməliyyat"} üçün ləğv səbəbini yazın:`);
    if (reason === null) return;
    setMsg("");
    try {
      await book.removeTransaction(transaction, reason);
      setMsg("Əməliyyat silinmədi, maliyyə auditi qorunaraq əks yazılışla ləğv edildi.");
    } catch (error) {
      setMsg(`Xəta: ${describeFinanceError(error)}`);
    }
  };

  const hideCanceled = async transaction => {
    if (!(await appConfirm("Ləğv edilmiş əməliyyat gündəlik siyahıdan silinsin? Maliyyə auditində saxlanılacaq."))) return;
    const pairIds = book.transactions.filter(item => {
      const markerId = String(item.description || "").match(/REVERSAL_OF:([0-9a-f-]{36})/i)?.[1];
      return item.id === transaction.id || item.reversal_of === transaction.id || markerId === transaction.id;
    }).map(item => item.id);
    const next = new Set([...hiddenIds, transaction.id, ...pairIds]);
    persistHidden(next);
    setMsg("Ləğv edilmiş əməliyyat cədvəldən silindi. Audit məlumatı qorunur.");
  };

  const restoreHidden = transaction => {
    const originalId = transaction.reversal_of || String(transaction.description || "").match(/REVERSAL_OF:([0-9a-f-]{36})/i)?.[1] || transaction.id;
    const pairIds = book.transactions.filter(item => {
      const markerId = String(item.description || "").match(/REVERSAL_OF:([0-9a-f-]{36})/i)?.[1];
      return item.id === originalId || item.reversal_of === originalId || markerId === originalId;
    }).map(item => item.id);
    const next = new Set([...hiddenIds].filter(id => !pairIds.includes(id)));
    persistHidden(next);
  };

  return (
    <div className="ui-card">
      <h3 className="ui-section-title">Kassa əməliyyatları</h3>
      {msg && <div className={`ui-notice ui-notice-${msg.startsWith("Xəta") ? "danger" : "success"}`} role={msg.startsWith("Xəta") ? "alert" : "status"}>{msg}</div>}
      <form onSubmit={submit} className="ui-form-grid ui-form-surface">
        <Select required value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })} >
          <option value="">Hesab seç…</option>
          {book.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </Select>
        <Select value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })} >
          <option value="in">Mədaxil</option>
          <option value="out">Məxaric</option>
        </Select>
        <Input aria-label="Məbləğ" required type="number" step="0.01" placeholder="Məbləğ" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })}  />
        <Input aria-label="Kateqoriya" placeholder="Kateqoriya" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}  />
        <Select value={form.customer_id} onChange={(e) => setForm({ ...form, customer_id: e.target.value, counterparty: "" })} >
          <option value="">Müştəri seç (istəyə bağlı)</option>
          {book.customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name}{customer.fin ? ` · ${customer.fin}` : ""}</option>)}
        </Select>
        <Input disabled={Boolean(form.customer_id)} placeholder={form.direction === "in" ? "Ödəyən şəxsin ad-soyadı" : "Ödənişi alanın ad-soyadı"} value={form.counterparty} onChange={(e) => setForm({ ...form, counterparty: e.target.value })}  />
        <Input aria-label="Qeyd / izah" placeholder="Qeyd / izah" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}  />
        <Input type="date" value={form.occurred_at} onChange={(e) => setForm({ ...form, occurred_at: e.target.value })}  />
        <Button type="submit" disabled={!book.accounts.length || savingTransaction} >{savingTransaction ? "Saxlanır…" : "+ Qeyd et"}</Button>
      </form>
      {!book.accounts.length && <div className="ui-notice ui-notice-warning">Əvvəlcə «Hesablar» bölməsindən kassa/bank hesabı yaradın.</div>}
      <div className="ui-toolbar ui-spacer-bottom">
        <b>{visibleTransactions.length} əməliyyat</b>
        <div className="ui-table-actions ui-spacer-bottom">
          {hiddenIds.size > 0 && <Button type="button" variant="secondary" onClick={() => setShowHidden(value => !value)}>{showHidden ? "Aktiv siyahı" : `Silinmişləri göstər (${hiddenIds.size})`}</Button>}
          <Input aria-label="Kassa əməliyyatlarında axtarış" placeholder="Ad, sənəd, kateqoriya və ya qeyd üzrə axtar…" value={search} onChange={event => setSearch(event.target.value)}  />
        </div>
      </div>
      <DataTable tableClassName="adaptive-table" label="Kassa əməliyyatları" rows={visibleTransactions}
        emptyText={book.transactions.length ? "Axtarışa uyğun əməliyyat yoxdur." : "Əməliyyat yoxdur."}
        columns={[
          { key: 'date', label: 'Tarix', nowrap: true }, { key: 'number', label: 'Əməliyyat №', sticky: true },
          { key: 'account', label: 'Hesab' }, { key: 'type', label: 'Növ' },
          { key: 'amount', label: 'Məbləğ', align: 'right' }, { key: 'party', label: 'Ödəyən / qarşı tərəf' },
          { key: 'reference', label: 'Bağlı sənəd' }, { key: 'category', label: 'Kateqoriya' },
          { key: 'employee', label: 'Daxil edən' }, { key: 'description', label: 'Qeyd', minWidth: 200 },
          { key: 'actions', label: 'Əməl.' },
        ]}
        renderCell={(/** @type {Record<string, any>} */ t, column) => {
            const employee = employeeByUser.get(t.created_by);
            const partyName = t.customer?.name || t.vendor?.name || t.counterparty || "—";
            switch (column.key) {
              case 'date': return formatDate(t.occurred_at);
              case 'number': return <b>{t.transaction_no || "—"}</b>;
              case 'account': return t.account?.name || "—";
              case 'type': return <span className={`ui-badge ui-badge-${t.category === "internal_transfer" ? "neutral" : t.direction === "in" ? "success" : "danger"}`}>{t.category === "internal_transfer" ? "Daxili transfer" : t.direction === "in" ? "Mədaxil" : "Məxaric"}</span>;
              case 'amount': return <b className="money-value">{cashAmount(t.amount, t.account?.currency || 'AZN')}</b>;
              case 'party': return <><b>{partyName}</b>{t.customer?.fin && <div className="muted">FİN: {t.customer.fin}</div>}</>;
              case 'reference': return t.reference || "—";
              case 'category': return CASH_CATEGORY_LABELS[t.category] || t.category || "—";
              case 'employee': return <>{employee?.full_name || "Sistem"}{employee?.position && <div className="muted">{employee.position}</div>}</>;
              case 'description': return t.description || "—";
              case 'actions': return showHidden && hiddenIds.has(t.id)
                ? <Button variant="secondary" type="button" onClick={() => restoreHidden(t)}>Bərpa et</Button>
                : t.reversal_of
                ? <span className={`ui-badge ui-badge-${"neutral"}`}>Ləğv yazılışı</span>
                : reversedIds.has(t.id)
                  ? <div className="ui-page-stack"><span className={`ui-badge ui-badge-${"neutral"}`}>Ləğv edilib</span><Button variant="danger" type="button" onClick={() => hideCanceled(t)}>Siyahıdan sil</Button></div>
                  : <Button variant="danger" onClick={() => reverse(t)}>Ləğv et</Button>;
              default: return null;
            }
        }} />
      <LoadMoreBar hasMore={book.transactionsHasMore} onLoadMore={book.loadMoreTransactions} loading={book.loading} label="Köhnə əməliyyatları yüklə" />
    </div>
  );
}

function ExpensesPanel({ book, canApprove, projectTenant }) {
  const [assignment, setAssignment] = useState(null);
  const [form, setForm] = useState({ account_id: "", category: "digər", description: "", amount: "", vat_amount: "", expense_date: toLocalIsoDate() });
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState(null);
  const [openCreate, setOpenCreate] = useState(false);
  const [openCategories, setOpenCategories] = useState(false);
  const [categoryName, setCategoryName] = useState("");
  const [editingCategory, setEditingCategory] = useState(null);
  const [filters, updateFilters] = usePageQuery({ search: "", category: "", status: "", dateFrom: "", dateTo: "" });
  const setFilters = values => updateFilters(values, { replace: true });
  const categoryNames = book.expenseCategories.map(item => item.name);
  const visibleExpenses = book.expenses.filter(expense => {
    const search = foldSearchText(filters.search.trim());
    const statusGroup = ["pending", "draft"].includes(expense.status) ? "pending" : expense.status === "rejected" ? "cancelled" : expense.status;
    return (!search || foldSearchText(`${expense.description || ""} ${expense.category || ""}`).includes(search))
      && (!filters.category || expense.category === filters.category)
      && (!filters.status || statusGroup === filters.status)
      && (!filters.dateFrom || String(expense.expense_date || "").slice(0, 10) >= filters.dateFrom)
      && (!filters.dateTo || String(expense.expense_date || "").slice(0, 10) <= filters.dateTo);
  });

  const { busy, runBusy } = useBusyAction();
  // Runs one expense command under the panel lock; on failure the form stays open and shows the mapped error.
  const act = (command, success) => runBusy(async () => {
    setMsg("");
    try {
      const result = await command();
      const text = typeof success === "function" ? success(result) : success;
      if (text) setMsg(text);
    } catch (error) { setMsg(`Xəta: ${describeFinanceError(error)}`); }
  });

  const submit = async (event) => {
    event.preventDefault();
    await act(async () => {
      await book.addExpense(form);
      setForm({ ...form, description: "", amount: "", vat_amount: "" });
      setOpenCreate(false);
    }, "Xərc qeydə alındı.");
  };

  return (
    <div className="ui-card">
      <h3 className="ui-section-title">Xərclər ({book.expenses.length})</h3>
      {msg && <div className={`ui-notice ui-notice-${msg.startsWith("Xəta") ? "danger" : "success"}`} role={msg.startsWith("Xəta") ? "alert" : "status"}>{msg}</div>}
      {projectTenant && assignment?.tenant === projectTenant && (
        <div className="ui-spacer-bottom">
          <p>{assignment.label}</p>
          <ProjectAssignment key={`${projectTenant}:${assignment.id}`} tenantId={projectTenant} kind="expense"
            recordId={assignment.id} projectId={assignment.projectId} onSaved={projectId => {
              setAssignment(current => current?.id === assignment.id ? { ...current, projectId } : current);
              void book.refresh();
            }} />
          <Button type="button" variant="ghost" onClick={() => setAssignment(null)}>Bağla</Button>
        </div>
      )}
      <div className="ui-table-actions ui-spacer-bottom">
        <PageAction><Button type="button"  onClick={() => setOpenCreate(value => !value)}>+ Yeni xərc</Button></PageAction>
        <Button type="button" variant="secondary" onClick={() => setOpenCategories(value => !value)}>Kateqoriyalar</Button>
      </div>
      {openCategories && <div className="ui-form-surface">
        <form onSubmit={async event => { event.preventDefault(); await act(async () => { if (editingCategory) await book.updateExpenseCategory(editingCategory, categoryName); else await book.createExpenseCategory(categoryName); setCategoryName(""); setEditingCategory(null); }); }} className="ui-table-actions ui-spacer-bottom">
          <Input required value={categoryName} onChange={event => setCategoryName(event.target.value)} placeholder="Kateqoriya adı"  />
          <Button type="submit" disabled={busy}>{editingCategory ? "Yadda saxla" : "+ Kateqoriya"}</Button>
          {editingCategory && <Button type="button" variant="danger" onClick={() => { setEditingCategory(null); setCategoryName(""); }}>Ləğv et</Button>}
        </form>
        <div className="ui-table-actions ui-spacer-bottom">{book.expenseCategories.map(category => <div key={category.id} className="ui-category-item"><span>{category.name}</span><Button type="button" variant="ghost" onClick={() => { setEditingCategory(category); setCategoryName(category.name); }}>Düzəlt</Button><Button type="button" variant="danger" disabled={busy} onClick={async () => { if (!(await appConfirm(`${category.name} kateqoriyası silinsin?`, { danger: true }))) return; await act(() => book.removeExpenseCategory(category)); }}>Sil</Button></div>)}</div>
      </div>}
      {openCreate && <form onSubmit={submit} className="ui-form-grid ui-form-surface">
        <Select required value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })} >
          <option value="">Kassa seçin</option>
          {book.accounts.map(account => <option key={account.id} value={account.id}>{account.name} — {cashAmount(book.balanceOf(account.id), account.currency)}</option>)}
        </Select>
        <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} >
          {categoryNames.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <Input aria-label="Təsvir" required placeholder="Təsvir" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}  />
        <Input aria-label="Məbləğ" required type="number" step="0.01" placeholder="Məbləğ" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })}  />
        <Input aria-label="ƏDV" type="number" step="0.01" placeholder="ƏDV" value={form.vat_amount} onChange={(e) => setForm({ ...form, vat_amount: e.target.value })}  />
        <Input type="date" value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })}  />
        <Button type="submit" disabled={busy}>{busy ? "Saxlanır…" : "+ Xərc"}</Button>
      </form>}
      {editing && <form onSubmit={async event => {
        event.preventDefault();
        await act(async () => { await book.updateExpense(editing.original, editing.values); setEditing(null); }, "Xərc və kassa əməliyyatı yeniləndi.");
      }} className="ui-form-grid ui-form-surface">
        <Select required value={editing.values.account_id || ""} onChange={event => setEditing(current => ({ ...current, values: { ...current.values, account_id: event.target.value } }))} ><option value="">Kassa seçin</option>{book.accounts.map(account => <option key={account.id} value={account.id}>{account.name} — {cashAmount(book.balanceOf(account.id), account.currency)}</option>)}</Select>
        <Select value={editing.values.category} onChange={event => setEditing(current => ({ ...current, values: { ...current.values, category: event.target.value } }))} >{categoryNames.map(category => <option key={category}>{category}</option>)}</Select>
        <Input required value={editing.values.description || ""} onChange={event => setEditing(current => ({ ...current, values: { ...current.values, description: event.target.value } }))}  placeholder="Təsvir" />
        <Input required type="number" min="0.01" step="0.01" value={editing.values.amount} onChange={event => setEditing(current => ({ ...current, values: { ...current.values, amount: event.target.value } }))}  placeholder="Məbləğ" />
        <Input type="number" step="0.01" value={editing.values.vat_amount || ""} onChange={event => setEditing(current => ({ ...current, values: { ...current.values, vat_amount: event.target.value } }))}  placeholder="ƏDV" />
        <Input type="date" value={editing.values.expense_date} onChange={event => setEditing(current => ({ ...current, values: { ...current.values, expense_date: event.target.value } }))}  />
        <Button type="submit" disabled={busy}>{busy ? "Saxlanır…" : "Dəyişiklikləri saxla"}</Button>
        <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Bağla</Button>
      </form>}
      <div className="ui-form-grid ui-form-surface">
        <Input value={filters.search} onChange={event => setFilters({ ...filters, search: event.target.value })} placeholder="Axtar…"  />
        <Select value={filters.category} onChange={event => setFilters({ ...filters, category: event.target.value })} ><option value="">Bütün kateqoriyalar</option>{categoryNames.map(category => <option key={category}>{category}</option>)}</Select>
        <Select value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value })} ><option value="">Bütün statuslar</option>{["pending", "approved", "paid", "refund_pending", "cancelled"].map(code => <option key={code} value={code}>{EXPENSE_STATUS_LABELS[code]}</option>)}</Select>
        <label className="ui-field"><span>Başlanğıc tarixi</span><Input type="date" value={filters.dateFrom} onChange={event => setFilters({ ...filters, dateFrom: event.target.value })}  /></label>
        <label className="ui-field"><span>Bitmə tarixi</span><Input type="date" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={event => setFilters({ ...filters, dateTo: event.target.value })}  /></label>
        <Button type="button" variant="secondary" onClick={() => setFilters({ search: "", category: "", status: "", dateFrom: "", dateTo: "" })}>Təmizlə</Button>
      </div>
      <DataTable tableClassName="adaptive-table" label="Xərclər" rows={visibleExpenses} emptyText="Filtrə uyğun xərc yoxdur."
        columns={[
          { key: 'date', label: 'Tarix', nowrap: true }, { key: 'category', label: 'Kateqoriya' },
          { key: 'description', label: 'Təsvir', sticky: true, emphasis: 'key' }, { key: 'amount', label: 'Məbləğ', align: 'right' },
          { key: 'status', label: 'Status' }, { key: 'approved', label: 'Təsdiq' },
          { key: 'accepted', label: 'Qəbul' }, { key: 'cancelled', label: 'Ləğv' },
          { key: 'impact', label: 'Kassa təsiri', align: 'right' }, { key: 'actions', label: 'Əməl.', minWidth: 200 },
        ]}
        renderCell={(/** @type {Record<string, any>} */ e, column) => {
            const isPending = ["pending", "draft"].includes(e.status);
            const isCancelled = ["cancelled", "rejected"].includes(e.status);
            const isAccepted = e.status === "paid";
            const isApproved = isAccepted || e.status === "approved";
            const cashImpact = !isCancelled && e.cash_transaction_id ? -Number(e.amount || 0) : 0;
            const currency = e.currency || e.account?.currency || book.accounts.find(account => account.id === e.account_id)?.currency || 'AZN';
            switch (column.key) {
              case 'date': return formatDate(e.expense_date);
              case 'category': return e.category;
              case 'description': return e.description || "—";
              case 'amount': return <b className="money-value">{cashAmount(e.amount, currency)}</b>;
              case 'status': return <span className={`ui-badge ui-badge-${isCancelled ? "danger" : isApproved ? "success" : e.status === "refund_pending" ? "danger" : "warning"}`}>{EXPENSE_STATUS_LABELS[isAccepted ? "paid" : isCancelled ? "cancelled" : e.status] || EXPENSE_STATUS_LABELS.pending}</span>;
              case 'approved': return isApproved ? "Bəli" : "—";
              case 'accepted': return isAccepted ? "Bəli" : "—";
              case 'cancelled': return isCancelled ? "Bəli" : "—";
              case 'impact': return <span className={cashImpact ? 'amount-due money-value' : 'muted'}>{cashImpact ? cashAmount(cashImpact, currency) : "—"}</span>;
              case 'actions': return <div className="ui-table-actions ui-spacer-bottom">
                {projectTenant && !isCancelled && <Button type="button" variant="secondary" onClick={() => setAssignment({
                  tenant: projectTenant, id: e.id, projectId: e.project_id ?? null, label: e.expense_no || e.description || "Xərc",
                })}><Link2 size={16} /> {e.project_id ? "Layihəni dəyiş" : "Layihəyə bağla"}</Button>}
                {isPending && <>
                  <Button variant="secondary" onClick={() => setEditing({ original: e, values: { account_id: e.account_id || "", category: e.category, description: e.description || "", amount: e.amount, vat_amount: e.vat_amount || "", expense_date: e.expense_date } })}>Redaktə et</Button>
                  {!canApprove && <Button variant="danger" disabled={busy} onClick={async () => { if (!(await appConfirm("Xərc ləğv edilsin?", { danger: true }))) return; await act(async () => { const res = await book.removeExpense(e); if (editing?.original?.id === e.id) setEditing(null); return res; }, res => res?.reversed ? "Xərc ləğv edildi, məbləğ kassaya qaytarıldı." : "Xərc ləğv edildi."); }}>Ləğv et</Button>}
                </>}
                {canApprove && isPending && <Button disabled={busy} onClick={() => act(() => book.approveExpense(e), "Xərc təsdiqləndi.")}>Təsdiqlə</Button>}
                {canApprove && !isAccepted && !isCancelled && <Button disabled={busy} onClick={() => act(() => book.acceptExpense(e), "Xərc qəbul edildi.")}>Qəbul et</Button>}
                {canApprove && !isCancelled && <Button variant="danger" disabled={busy} onClick={async () => { if (!(await appConfirm("Xərc ləğv edilsin?", { danger: true }))) return; await act(() => book.cancelExpense(e), res => res?.reversed ? "Xərc ləğv edildi, məbləğ kassaya qaytarıldı." : "Xərc ləğv edildi."); }}>Ləğv et</Button>}
                {canApprove && e.status === "refund_pending" && <Button disabled={busy} onClick={() => act(() => book.approveExpenseRefund(e), "Ləğv edilmiş məbləğ kassaya qaytarıldı.")}>Məbləği kassaya qaytar</Button>}
                </div>;
              default: return null;
            }
        }} />
      <LoadMoreBar hasMore={book.expensesHasMore} onLoadMore={book.loadMoreExpenses} loading={book.loading} label="Köhnə xərcləri yüklə" />
    </div>
  );
}
