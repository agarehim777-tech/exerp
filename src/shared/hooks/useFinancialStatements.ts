import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { useRealtimeResync } from './useRealtimeResync';
import { toLocalIsoDate } from '../../services/date';
import { readAllRows } from '../../services/readAllRows';
import { useTenantRequestScope } from './useTenantRequestScope';
import { toDateInputValue } from '../../services/date';
import {
  buildProfitAndLoss,
  buildBalanceSheet,
  buildReceivablesAging,
  buildCashFlow,
  type TrialBalanceRow,
  type InvoiceLike,
  type CashTransactionLike,
} from '../lib/financialReports';

// trial_balance filters entry_date BETWEEN _from AND _to (a NULL _from matches nothing), so the cumulative read
// starts at a date before any journal entry.
const LEDGER_START = '1900-01-01';

export interface DateRange {
  from: string;
  to: string;
}

function defaultRange(): DateRange {
  const now = new Date();
  const localDate = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const from = localDate(new Date(now.getFullYear(), 0, 1));
  const to = localDate(now);
  return { from, to };
}

export const inRange = (value: unknown, range: DateRange) => {
  const day = toDateInputValue(value);
  return Boolean(day && day >= range.from && day <= range.to);
};

function cleanReversedTransactions(rows: any[] = []) {
  const reversedIds = new Set(rows.flatMap((row) => {
    if (row.category !== 'transaction_reversal' && !row.reversal_of) return [];
    const markerId = String(row.description || '').match(/REVERSAL_OF:([0-9a-f-]{36})/i)?.[1];
    return [row.reversal_of, markerId].filter(Boolean);
  }));
  return rows.filter((row) => row.category !== 'transaction_reversal' && !row.reversal_of && !reversedIds.has(row.id));
}

/**
 * Maliyyə hesabatları üçün data qatı: trial balance + AR + kassa axını.
 */
export function useFinancialStatements(tenantId?: string | null, initialRange: DateRange = defaultRange()) {
  const [range, setRange] = useState<DateRange>(initialRange);
  const { scope, begin } = useTenantRequestScope(JSON.stringify([tenantId, range.from, range.to]));
  const [loadedScope, setLoadedScope] = useState<object | null>(null);
  const [trialRows, setTrialRows] = useState<TrialBalanceRow[]>([]);
  const [cumulativeRows, setCumulativeRows] = useState<TrialBalanceRow[]>([]);
  const [openingCash, setOpeningCash] = useState(0);
  const [invoices, setInvoices] = useState<InvoiceLike[]>([]);
  const [transactions, setTransactions] = useState<CashTransactionLike[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [stock, setStock] = useState<any[]>([]);
  const [vendorInvoices, setVendorInvoices] = useState<any[]>([]);
  const [creditInstallments, setCreditInstallments] = useState<any[]>([]);
  const [source] = useState<'journal'>('journal');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin();
    setLoading(true);
    setLoadedScope(null);
    setError(null);
    try {
    const [tb, cumulative, ar, cash, accountResult, stockResult, payableResult, installmentResult] = await Promise.all([
      supabase.rpc('trial_balance', { _tenant: tenantId, _from: range.from, _to: range.to }),
      // The balance sheet needs every posted line up to the report date, not only the selected period's.
      supabase.rpc('trial_balance', { _tenant: tenantId, _from: LEDGER_START, _to: range.to }),
      readAllRows(() => supabase
        .from('sales_invoices')
        .select('id,status,total,paid_amount,due_date,invoice_date,customer_id,customer:customers(id,name)')
        .eq('tenant_id', tenantId)
        .order('id')),
      readAllRows(() => supabase
        .from('cash_transactions')
        .select('id,amount,direction,category,occurred_at,created_at,description,reversal_of')
        .eq('tenant_id', tenantId)
        .order('occurred_at', { ascending: true })
        .order('id')),
      // Every account (inactive ones too) for the opening cash; the active ones are returned as before.
      readAllRows(() => supabase.from('cash_accounts').select('id,opening_balance,is_active').eq('tenant_id', tenantId).order('id')),
      readAllRows(() => supabase.from('stock_balances').select('product_id,on_hand,avg_cost').eq('tenant_id', tenantId).order('warehouse_id').order('product_id')),
      readAllRows(() => supabase.from('vendor_invoices').select('id,status,invoice_date,due_date,lines:vendor_invoice_lines(qty_invoiced,unit_price,tax_rate)').eq('tenant_id', tenantId).order('id')),
      // Credit instalments are expected cash too; the forecast showed 0 ₼ while the credits page expected payments.
      readAllRows(() => supabase.from('credit_installments')
        .select('id,due_date,principal_due,principal_paid,penalty_due,penalty_paid,status,credit:credit_contracts!inner(status,customer_id,customer:customers(id,name))')
        .eq('tenant_id', tenantId).in('credit.status', ['active', 'overdue']).order('due_date').order('id')),
    ]);
    if (!isCurrent()) return;
    const failure = tb.error || cumulative.error || ar.error || cash.error || accountResult.error || stockResult.error || payableResult.error || installmentResult?.error;
    if (failure) throw failure;
    const journalRows = (tb.data as TrialBalanceRow[]) || [];
    const cleanCash = cleanReversedTransactions(cash.data || []);
    // P&L and balance sheet are authoritative only when posted journal lines
    // exist. COGS is posted at delivery from sales_cost_allocations, preserving
    // the historical unit cost instead of recalculating with today's avg_cost.
    setTrialRows(journalRows);
    setCumulativeRows((cumulative.data as TrialBalanceRow[]) || []);
    // Cash on hand when the period starts: opening balances plus every receipt and payment before it (as Kassa
    // counts it, so the running balance ends at the Kassa balance).
    const before = (cash.data || []).filter((row: any) => String(row.occurred_at || row.created_at || '') < `${range.from}`
      && !inRange(row.occurred_at || row.created_at, range));
    setOpeningCash((accountResult.data || []).reduce((sum: number, row: any) => sum + Number(row.opening_balance || 0), 0)
      + before.reduce((sum: number, row: any) => sum + (row.direction === 'out' ? -1 : 1) * Number(row.amount || 0), 0));
    setInvoices((ar.data as unknown as InvoiceLike[]) || []);
    setTransactions(cleanCash.filter((row: any) => inRange(row.occurred_at || row.created_at, range)) as CashTransactionLike[]);
    setAccounts((accountResult.data || []).filter((row: any) => row.is_active !== false));
    setStock(stockResult.data || []);
    setVendorInvoices(payableResult.data || []);
    setCreditInstallments((installmentResult?.data || []).filter((row: any) => !['paid', 'waived'].includes(row.status)));
    setLoadedScope(scope);
    } catch (error) {
      if (isCurrent()) { setError(error); setLoadedScope(null); }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [tenantId, range.from, range.to, scope, begin]);

  useEffect(() => { load(); }, [load]);

  const degraded = useRealtimeResync(
    tenantId || null,
    ['journal_entries', 'journal_lines', 'cash_transactions', 'cash_accounts', 'sales_invoices', 'vendor_invoices'],
    load,
    { channelPrefix: 'financial-statements', debounceMs: 700 },
  );

  const profitAndLoss = useMemo(() => buildProfitAndLoss(trialRows), [trialRows]);
  const balanceSheet = useMemo(() => {
    const cumulativeProfit = buildProfitAndLoss(cumulativeRows).netProfit;
    return buildBalanceSheet(cumulativeRows, profitAndLoss.netProfit, cumulativeProfit - profitAndLoss.netProfit);
  }, [cumulativeRows, profitAndLoss.netProfit]);
  // Credit instalments are receivables too: the aging said "Açıq debitor borcu yoxdur" next to 624 ₼ of credit.
  const aging = useMemo(() => buildReceivablesAging([
    ...invoices,
    ...creditInstallments.map((row: any): InvoiceLike => ({
      status: 'open', due_date: row.due_date,
      total: Number(row.principal_due || 0) + Number(row.penalty_due || 0),
      paid_amount: Number(row.principal_paid || 0) + Number(row.penalty_paid || 0),
      customer_id: row.credit?.customer_id || row.credit?.customer?.id || null,
      customer: row.credit?.customer || null,
    })),
  ], range.to), [invoices, creditInstallments, range.to]);
  const cashFlow = useMemo(() => buildCashFlow(transactions, openingCash), [transactions, openingCash]);
  const cashFlowForecast = useMemo(() => {
    const today = new Date(range.to);
    const monthlyOutflow = cashFlow.rows.length ? cashFlow.outflow / cashFlow.rows.length : 0;
    let cumulative = cashFlow.closing;
    // The current month and the next two; anything already due before this month is expected in the current one.
    const rows = Array.from({ length: 3 }, (_, index) => {
      const start = new Date(today.getFullYear(), today.getMonth() + index, 1);
      const end = new Date(today.getFullYear(), today.getMonth() + index + 1, 0);
      // Compared as calendar dates: new Date("YYYY-MM-DD") is UTC midnight, 04:00 in Baku, which fell
      // after `end` (local midnight) and dropped invoices due on the last day of the month.
      const [from, to] = [index === 0 ? '0000-01-01' : toLocalIsoDate(start), toLocalIsoDate(end)];
      const invoiceInflow = invoices.filter(invoice => {
        const due = String(invoice.due_date || invoice.invoice_date || "").slice(0, 10);
        return due >= from && due <= to && Number(invoice.total || 0) > Number(invoice.paid_amount || 0);
      }).reduce((sum, invoice) => sum + Math.max(0, Number(invoice.total || 0) - Number(invoice.paid_amount || 0)), 0);
      const creditInflow = creditInstallments.filter(row => {
        const due = String(row.due_date || "").slice(0, 10);
        return due >= from && due <= to;
      }).reduce((sum, row) => sum + Math.max(0, Number(row.principal_due || 0) - Number(row.principal_paid || 0))
        + Math.max(0, Number(row.penalty_due || 0) - Number(row.penalty_paid || 0)), 0);
      const expectedInflow = invoiceInflow + creditInflow;
      const expectedOutflow = monthlyOutflow;
      cumulative += expectedInflow - expectedOutflow;
      return { month: toLocalIsoDate(start).slice(0, 7), expectedInflow, expectedOutflow, net: expectedInflow - expectedOutflow, cumulative };
    });
    return { rows, opening: cashFlow.closing, monthlyOutflow };
  }, [cashFlow, invoices, creditInstallments, range.to]);

  const ready = Boolean(tenantId && loadedScope === scope && !loading && !error);
  return { range, setRange, ready, loading, error, degraded, source, reload: load,
    trialRows: ready ? trialRows : [], accounts: ready ? accounts : [], stock: ready ? stock : [], vendorInvoices: ready ? vendorInvoices : [],
    profitAndLoss: ready ? profitAndLoss : null, balanceSheet: ready ? balanceSheet : null,
    aging: ready ? aging : null, cashFlow: ready ? cashFlow : null, cashFlowForecast: ready ? cashFlowForecast : null };
}
