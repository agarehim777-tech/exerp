import { readFileSync } from 'node:fs';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), read: vi.fn() }));
vi.mock('../integrations/supabase/client', () => ({ supabase: { rpc: mocks.rpc, from: () => ({}) } }));
vi.mock('../services/readAllRows', () => ({ readAllRows: mocks.read }));
vi.mock('../shared/hooks/useRealtimeResync', () => ({ useRealtimeResync: () => false }));
import { useFinancialStatements } from '../shared/hooks/useFinancialStatements';

afterEach(cleanup);
const source = path => readFileSync(`src/${path}`, 'utf8');

describe('cash forecast', () => {
  it('includes open credit instalments, the current month and overdue amounts', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    const empty = { data: [], error: null };
    mocks.read.mockReset()
      .mockResolvedValueOnce(empty).mockResolvedValueOnce(empty).mockResolvedValueOnce(empty)
      .mockResolvedValueOnce(empty).mockResolvedValueOnce(empty)
      .mockResolvedValueOnce({ data: [
        { due_date: '2026-10-05', principal_due: 50, principal_paid: 0, penalty_due: 2, penalty_paid: 0, status: 'overdue' },
        { due_date: '2026-11-20', principal_due: 30, principal_paid: 10, penalty_due: 0, penalty_paid: 0, status: 'partial' },
        { due_date: '2026-12-05', principal_due: 30, principal_paid: 0, penalty_due: 0, penalty_paid: 0, status: 'pending' },
        { due_date: '2027-01-05', principal_due: 30, principal_paid: 30, penalty_due: 0, penalty_paid: 0, status: 'paid' },
        { due_date: '2027-02-05', principal_due: 30, principal_paid: 0, penalty_due: 0, penalty_paid: 0, status: 'pending' },
      ], error: null })
      .mockResolvedValue(empty);
    const { result } = renderHook(() => useFinancialStatements('t', { from: '2026-11-01', to: '2026-11-10' }));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.cashFlowForecast.rows.map(row => [row.month, row.expectedInflow])).toEqual([
      ['2026-11', 72], ['2026-12', 30], ['2027-01', 0],
    ]);
  });
});

describe('live-check labels', () => {
  it('shows Azerbaijani cash categories and no raw English words', () => {
    const cashbook = source('modules/finance/CashbookPage.jsx');
    expect(cashbook).toContain('CASH_CATEGORY_LABELS[t.category]');
    expect(cashbook).not.toMatch(/>\s*Reversal\s*</);
    expect(source('pages/ReceivablesPage.jsx')).not.toMatch(/"Aging"|>Aging</);
    expect(source('modules/reports/FinancialStatementsPage.jsx')).not.toMatch(/Cash-flow/);
    for (const file of ['shared/hooks/useReportTotals.ts', 'shared/lib/reportHelpers.ts']) {
      expect(source(file), file).not.toMatch(/\bSKU\b|\bPO\b|vendor aktiv/);
    }
  });

  it('counts distinct debtors and offers reversal only on manual journal entries', () => {
    expect(source('modules/reports/ReportsPage.jsx')).toMatch(/\$\{debtorCount\} borclu müştəri/);
    expect(source('modules/accounting/AccountingPage.jsx')).toMatch(/!entry\.source_type \|\| entry\.source_type === "manual"/);
  });
});
