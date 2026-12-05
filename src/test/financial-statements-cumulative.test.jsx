import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }));
vi.mock('../integrations/supabase/client', () => ({ supabase: { rpc: mocks.rpc, from: () => ({}) } }));
vi.mock('../services/readAllRows', () => ({ readAllRows: mocks.read }));
vi.mock('../shared/hooks/useRealtimeResync', () => ({ useRealtimeResync: () => false }));
import { useFinancialStatements } from '../shared/hooks/useFinancialStatements';
import { buildBalanceSheet, buildCashFlow } from '../shared/lib/financialReports';

afterEach(cleanup);
const line = (code, type, debit, credit) => ({ account_id: code, code, name: code, type, debit, credit, balance: debit - credit });

// Live: "Bu ay" showed Kassa 26 ₼ on the balance sheet (only December's lines) while the real balance was 196 ₼;
// the cash flow and forecast started from 0; the aging ignored 624 ₼ of credit.
it('builds the balance sheet from cumulative lines with earlier profit kept apart', () => {
  const rows = [line('1000', 'asset', 196, 0), line('2300', 'liability', 0, 176), line('4900', 'revenue', 0, 20)];
  const bs = buildBalanceSheet(rows, 0, 20);
  expect(bs).toMatchObject({ totalAssets: 196, totalLiabilities: 176, netProfit: 0, retainedEarnings: 20, totalEquity: 20, balanced: true });
});

it('runs the cash balance from the opening balance', () => {
  const cf = buildCashFlow([{ amount: 26, direction: 'in', occurred_at: '2026-12-04T10:00:00Z' }], 170);
  expect(cf).toMatchObject({ opening: 170, net: 26, closing: 196 });
  expect(cf.rows[0].cumulative).toBe(196);
});

it('uses every posted line, the opening cash and credit instalments', async () => {
  const period = [line('1000', 'asset', 26, 0), line('2300', 'liability', 0, 26)];
  const cumulative = [line('1000', 'asset', 196, 0), line('2300', 'liability', 0, 176), line('4900', 'revenue', 0, 20)];
  mocks.rpc.mockReset().mockImplementation((_name, args) => Promise.resolve({ data: args._from === '1900-01-01' ? cumulative : period, error: null }));
  const empty = { data: [], error: null };
  mocks.read.mockReset()
    .mockResolvedValueOnce(empty) // sales invoices
    .mockResolvedValueOnce({ data: [
      { id: 'a', amount: 170, direction: 'in', occurred_at: '2026-11-23T10:00:00Z' },
      { id: 'b', amount: 26, direction: 'in', occurred_at: '2026-12-04T10:00:00Z' },
    ], error: null })
    .mockResolvedValueOnce({ data: [{ id: 'k', opening_balance: 0, is_active: true }, { id: 'old', opening_balance: 5, is_active: false }], error: null })
    .mockResolvedValueOnce(empty).mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ data: [
      { due_date: '2026-11-20', principal_due: 100, principal_paid: 0, penalty_due: 0, penalty_paid: 0, status: 'overdue', credit: { status: 'overdue', customer_id: 'c1', customer: { id: 'c1', name: 'Məhəmməd' } } },
      { due_date: '2027-01-23', principal_due: 524, principal_paid: 0, penalty_due: 0, penalty_paid: 0, status: 'pending', credit: { status: 'active', customer_id: 'c1', customer: { id: 'c1', name: 'Məhəmməd' } } },
    ], error: null });
  const { result } = renderHook(() => useFinancialStatements('t', { from: '2026-12-01', to: '2026-12-05' }));
  await waitFor(() => expect(result.current.ready).toBe(true));
  const { balanceSheet, cashFlow, aging, accounts, cashFlowForecast } = result.current;
  expect(balanceSheet.assets.find((row) => row.code === '1000').amount).toBe(196);
  expect(balanceSheet).toMatchObject({ netProfit: 0, retainedEarnings: 20, balanced: true });
  expect(cashFlow).toMatchObject({ opening: 175, net: 26, closing: 201 });
  expect(cashFlowForecast.opening).toBe(201);
  expect(accounts.map((row) => row.id)).toEqual(['k']);
  expect(aging.rows).toHaveLength(1);
  expect(aging.rows[0]).toMatchObject({ customerName: 'Məhəmməd', total: 624, d1_30: 100, current: 524 });
});
