import { useCallback, useEffect, useMemo, useState } from 'react';
import { expenseStatusToCode } from "./useExpensesSync.js";
import { supabase } from '../../integrations/supabase/client';
import { useRealtimeResync } from './useRealtimeResync.js';
import { useTenantRequestScope } from './useTenantRequestScope.js';
import { readAllRows } from '../../services/readAllRows.js';
import { createExpenseCommand, createExpenseEditCommand, createTransferCommand, createRefundCommand, financeRpcError } from '../../services/financeLedger.js';


const newAccountCode = type => `${type === 'bank' ? 'BNK' : type === 'card' ? 'KRT' : 'KAS'}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
const manualCashErrors = {
  cash_category_reserved: 'Bu kateqoriya sistem əməliyyatları üçündür (satış, kredit, transfer, xərc). Başqa kateqoriya seçin.',
  cash_category_required: 'Kateqoriya boşdur.',
  cash_amount_invalid: 'Məbləğ sıfırdan böyük olmalıdır.',
  cash_direction_invalid: 'Əməliyyat növü düzgün deyil.',
  cash_account_not_found: 'Hesab tapılmadı və ya aktiv deyil.',
  cash_transaction_no_taken: 'Bu nömrə ilə başqa əməliyyat var. Formu yenidən doldurun.',
  customer_not_found: 'Müştəri tapılmadı.',
  permission_denied: 'Kassa əməliyyatı üçün icazəniz yoxdur.',
};
const describeManualCashError = (error) => {
  const code = Object.keys(manualCashErrors).find((key) => String(error?.message || '').includes(key));
  return code ? new Error(manualCashErrors[code]) : financeRpcError(error);
};
export const newTransactionNo = (prefix = 'KAS') => `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

// Transactions and expenses load newest first, CASH_PAGE rows at a time; "load more" raises the limit and the
// next read (including realtime resyncs) fetches up to it, so older rows already shown are kept.
export const CASH_PAGE = 300;

export function useCashbook(tenantId) {
  const { scope, begin } = useTenantRequestScope(tenantId);
  const [summary, setSummary] = useState(null);
  const [loadedScope, setLoadedScope] = useState(null);
  const ledgerReady = Boolean(tenantId && summary && loadedScope === scope);
  const postExpense = useMemo(() => createExpenseCommand(tenantId), [tenantId]);
  const postExpenseEdit = useMemo(() => createExpenseEditCommand(tenantId), [tenantId]);
  const postTransfer = useMemo(() => createTransferCommand(tenantId), [tenantId]);
  const postRefund = useMemo(() => createRefundCommand(tenantId), [tenantId]);

  const [accounts, setAccounts] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [expenseCategories, setExpenseCategories] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [pageLimits, setPageLimits] = useState({ scope, transactions: CASH_PAGE, expenses: CASH_PAGE });
  const limits = pageLimits.scope === scope ? pageLimits : { scope, transactions: CASH_PAGE, expenses: CASH_PAGE };
  const [hasMore, setHasMore] = useState({ transactions: false, expenses: false });

  const fetchAll = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin();
    setLoading(true);
    const [acc, tx, exp, categoryResult, customerResult, employeeResult, ledgerResult] = await Promise.all([
      readAllRows(() => supabase.from('cash_accounts').select('*').eq('tenant_id', tenantId)
        .eq('is_active', true).order('created_at').order('id')),
      readAllRows(() => supabase
        .from('cash_transactions')
        .select('*, account:cash_accounts(id,name,currency), customer:customers(id,name,fin,phone), vendor:vendors(id,name)')
        .eq('tenant_id', tenantId)
        .order('occurred_at', { ascending: false })
        .order('id', { ascending: false }), undefined, limits.transactions + 1),
      readAllRows(() => supabase
        .from('expenses')
        .select('*, account:cash_accounts!expenses_account_id_fkey(id,name)')
        .eq('tenant_id', tenantId)
        .order('expense_date', { ascending: false })
        .order('id', { ascending: false }), undefined, limits.expenses + 1),
      supabase.from('expense_categories').select('*').eq('tenant_id', tenantId).eq('is_active', true).order('name'),
      readAllRows(() => supabase.from('customers').select('id,name,fin,phone').eq('tenant_id', tenantId).order('name').order('id')),
      readAllRows(() => supabase.from('employees').select('id,user_id,full_name,position').eq('tenant_id', tenantId).order('id')),
      supabase.rpc('cashbook_ledger_summary', { _tenant_id: tenantId }),
    ]);
    if (!isCurrent()) return;
    setSummary(ledgerResult.error ? null : ledgerResult.data);
    setLoadedScope(scope);
    const firstError = (ledgerResult.error && financeRpcError(ledgerResult.error)) || acc.error || tx.error || exp.error || customerResult.error || employeeResult.error;
    setError(firstError || null);
    setAccounts(acc.data || []);
    setTransactions((tx.data || []).slice(0, limits.transactions));
    setHasMore({ transactions: (tx.data || []).length > limits.transactions, expenses: (exp.data || []).length > limits.expenses });
    setExpenses((exp.data || []).slice(0, limits.expenses).map(row => ({ ...row, status: expenseStatusToCode(row.status) })));
    setCustomers(customerResult.data || []);
    setEmployees(employeeResult.data || []);
    if (categoryResult.error) setError(current => current || categoryResult.error);
    setExpenseCategories(categoryResult.data || []);
    setLoading(false);
  }, [tenantId, scope, begin, limits.transactions, limits.expenses]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const loadMore = useCallback((list) => setPageLimits(current => {
    const base = current.scope === scope ? current : { scope, transactions: CASH_PAGE, expenses: CASH_PAGE };
    return { ...base, [list]: base[list] + CASH_PAGE };
  }), [scope]);
  const loadMoreTransactions = useCallback(() => loadMore('transactions'), [loadMore]);
  const loadMoreExpenses = useCallback(() => loadMore('expenses'), [loadMore]);

  const degraded = useRealtimeResync(
    tenantId,
    ['cash_transactions', 'expenses', 'cash_accounts'],
    fetchAll,
    { channelPrefix: 'cash' },
  );


  const createAccount = async (payload) => {
    const cleanName = String(payload.name || '').trim();
    if (cleanName.toLocaleLowerCase('az') === 'əsas kassa') {
      throw new Error('“Əsas kassa” sistem tərəfindən idarə olunur. Başqa hesab adı daxil edin.');
    }
    if (!cleanName) throw new Error('Kassa adını daxil edin.');
    const { error: err } = await supabase.from('cash_accounts').insert({
      ...payload,
      code: payload.code || newAccountCode(payload.type),
      name: cleanName,
      currency: String(payload.currency || 'AZN').trim().toUpperCase(),
      opening_balance: Number(payload.opening_balance) || 0,
      tenant_id: tenantId,
      is_active: true,
    });
    if (err) throw err;
    await fetchAll();
  };

  // The page passes one transaction_no per draft. If a first attempt was saved but its response was lost, the
  // retry hits UNIQUE (tenant_id, transaction_no); that means "already saved", not a second transaction.
  // Manual cash in/out goes through post_manual_cash_transaction (the table is server-write only); the same
  // transaction_no returns the first row, so a retry after a lost response does not post twice.
  const addTransaction = async (payload) => {
    const customer = customers.find(item => item.id === payload.customer_id);
    const { error: err } = await supabase.rpc('post_manual_cash_transaction', {
      _tenant_id: tenantId,
      _transaction_no: payload.transaction_no || newTransactionNo(),
      _account_id: payload.account_id,
      _direction: payload.direction,
      _amount: Number(payload.amount) || 0,
      _category: String(payload.category || '').trim(),
      _description: payload.description || null,
      _customer_id: payload.customer_id || null,
      _counterparty: customer?.name || String(payload.counterparty || '').trim() || null,
      _occurred_at: payload.occurred_at ? String(payload.occurred_at).slice(0, 10) : null,
    });
    if (err) throw describeManualCashError(err);
    await fetchAll();
  };

  const addExpense = async (payload) => {
    if (!ledgerReady) throw new Error('Kassa balansı serverdən yüklənməyib.');
    const result = await postExpense(payload);
    await fetchAll();
    return result;
  };

  const createExpenseCategory = async (name) => {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Kateqoriya adını daxil edin.');
    if (expenseCategories.some(item => item.name.toLocaleLowerCase('az') === cleanName.toLocaleLowerCase('az'))) throw new Error('Bu kateqoriya artıq mövcuddur.');
    const { data, error: categoryError } = await supabase.from('expense_categories').insert({ tenant_id: tenantId, name: cleanName }).select('*').single();
    if (categoryError) throw categoryError;
    setExpenseCategories(current => [...current, data].sort((a, b) => a.name.localeCompare(b.name, 'az')));
  };

  const updateExpenseCategory = async (category, name) => {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Kateqoriya adını daxil edin.');
    const { error: categoryError } = await supabase.from('expense_categories').update({ name: cleanName }).eq('id', category.id).eq('tenant_id', tenantId);
    if (categoryError) throw categoryError;
    const next = expenseCategories.map(item => item.id === category.id ? { ...item, name: cleanName } : item).sort((a, b) => a.name.localeCompare(b.name, 'az'));
    setExpenseCategories(next);
  };

  const removeExpenseCategory = async (category) => {
    const { error: categoryError } = await supabase.from('expense_categories').update({ is_active: false }).eq('id', category.id).eq('tenant_id', tenantId);
    if (categoryError) throw categoryError;
    setExpenseCategories(expenseCategories.filter(item => item.id !== category.id));
  };

  const setExpenseStatus = async (id, status) => {
    const { error: err } = await supabase.from('expenses').update({ status }).eq('id', id);
    if (err) throw err;
    await fetchAll();
  };

  const removeTransaction = async (transaction, reason) => {
    const id = typeof transaction === 'string' ? transaction : transaction?.id;
    const { error: err } = await supabase.rpc('reverse_cash_transaction', {
      _tenant_id: tenantId,
      _transaction_id: id,
      _reason: reason,
    });
    if (err) throw financeRpcError(err);
    await fetchAll();
  };

  const approveExpense = async (expense, accountId) => {
    if (!['pending', 'draft'].includes(expense.status)) throw new Error('Bu xərc artıq emal edilib.');
    const { error: expenseError } = await supabase.from('expenses').update({ status: 'approved' })
      .eq('id', expense.id).eq('tenant_id', tenantId).in('status', ['pending', 'draft']).select('id').single();
    if (expenseError) throw expenseError;
    await fetchAll();
  };

  const rejectExpense = async (expenseId) => {
    const { error: err } = await supabase.from('expenses').update({ status: 'refund_pending' }).eq('id', expenseId).eq('tenant_id', tenantId).in('status', ['pending', 'draft', 'approved', 'paid']);
    if (err) throw err;
    await fetchAll();
  };

  // Bir addımlı ləğv: status "cancelled" olur və məbləğ əks yazılışla kassaya qayıdır.
  const cancelExpense = async (expense, reason = null) => {
    const data = await postRefund({ expenseId: expense.id, reason });
    await fetchAll();
    return data || {};
  };

  const acceptExpense = async (expense) => {
    const { data, error: err } = await supabase.rpc('accept_expense', { _tenant_id: tenantId, _expense_id: expense.id });
    if (err) throw err;
    await fetchAll();
    return data || {};
  };

  const approveExpenseRefund = async (expense) => {
    const result = await postRefund({ expenseId: expense.id, onlyPending: true, reason: 'Expense refund approved' });
    await fetchAll();
    return result;
  };

  const updateExpense = async (expense, payload) => {
    if (!ledgerReady) throw new Error('Kassa balansı serverdən yüklənməyib.');
    const result = await postExpenseEdit({ expense, ...payload });
    await fetchAll();
    return result;
  };

  const removeExpense = async (expense) => {
    const result = await postRefund({ expenseId: expense.id, reason: 'Expense removed from active queue' });
    await fetchAll();
    return result;
  };

  const removeAccount = async (account) => {
    if (!ledgerReady) throw new Error('Kassa balansı serverdən yüklənməyib.');
    if (account.name?.trim().toLocaleLowerCase('az') === 'əsas kassa') throw new Error('Əsas kassa silinə bilməz.');
    if (Math.abs(balanceOf(account.id)) > 0.0001) throw new Error('Kassanı silməzdən əvvəl qalığını başqa kassaya transfer edin.');
    const { error: err } = await supabase.from('cash_accounts').update({ is_active: false }).eq('id', account.id).eq('tenant_id', tenantId);
    if (err) throw err;
    await fetchAll();
  };

  const transfer = async (payload) => {
    if (!ledgerReady) throw new Error('Kassa balansı serverdən yüklənməyib.');
    const result = await postTransfer(payload);
    await fetchAll();
    return result;
  };

  const balanceOf = useCallback((accountId) => {
    if (!ledgerReady) return null;
    const account = summary.accounts.find(item => item.id === accountId);
    return account ? Number(account.balance) : null;
  }, [ledgerReady, summary]);

  return {
    accounts: loadedScope === scope ? accounts : [],
    transactions: loadedScope === scope ? transactions : [],
    expenses: loadedScope === scope ? expenses : [],
    expenseCategories: loadedScope === scope ? expenseCategories : [],
    customers: loadedScope === scope ? customers : [],
    employees: loadedScope === scope ? employees : [],
    ledgerReady, summary: ledgerReady ? summary : null, loading, error, degraded, refresh: fetchAll,
    transactionsHasMore: loadedScope === scope && hasMore.transactions, expensesHasMore: loadedScope === scope && hasMore.expenses,
    loadMoreTransactions, loadMoreExpenses,
    createAccount, addTransaction, addExpense, createExpenseCategory, updateExpenseCategory, removeExpenseCategory, updateExpense, removeExpense, setExpenseStatus, approveExpense, rejectExpense, cancelExpense, acceptExpense, approveExpenseRefund, removeTransaction, removeAccount, transfer, balanceOf,
  };
}
