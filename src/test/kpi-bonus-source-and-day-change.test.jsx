import { readFileSync } from 'node:fs';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useKpiViews } from '../shared/selectors/kpiViews.js';
import { useDayChangeReload } from '../shared/hooks/useDayChangeReload.ts';

// KPI took seller bonuses from an estimate over orders while Bonuslar used the server bonus ledger; and a tab left
// open past midnight kept counting yesterday as today.
const state = { orders: [{ id: 'S-1', date: '2026-12-01', customer: 'A', paid: 1000, seller: 'Elvin 2%' }], employees: [], kpiTargets: [] };
const kpiLedger = { data: { periods: [] } };

it('takes KPI bonuses from the bonus ledger once it has entries', () => {
  const ledger = { entries: [{ id: 'e1' }], rows: [{ id: 'e1', seller: 'Elvin', rate: 2, paid: 500, bonusAmount: 10.5, date: '2026-12-01' }] };
  const { result } = renderHook(() => useKpiViews({ state, selectedKpiPeriod: '2026-12', kpiLedger, bonusLedger: ledger }));
  expect(result.current.salesBonusRows).toBe(ledger.rows);
});

it('keeps the order estimate only while the ledger is empty', () => {
  const { result } = renderHook(() => useKpiViews({ state, selectedKpiPeriod: '2026-12', kpiLedger, bonusLedger: { entries: [], rows: [] } }));
  expect(result.current.salesBonusRows.map((row) => [row.seller, row.bonusAmount])).toEqual([['Elvin', 20]]);
  expect(readFileSync('src/App.jsx', 'utf8')).toContain('useKpiViews({ state, selectedKpiPeriod, kpiLedger, bonusLedger })');
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 3, 23, 59, 0)); });
afterEach(() => { vi.useRealTimers(); });

it('asks once to reload when the day changes, and reloads only on yes', async () => {
  const ask = vi.fn().mockResolvedValue(true);
  const reload = vi.fn();
  const { rerender } = renderHook(() => useDayChangeReload({ ask, reload, intervalMs: 1000 }));
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(ask).not.toHaveBeenCalled();
  vi.setSystemTime(new Date(2026, 11, 4, 0, 1, 0));
  rerender();
  await act(async () => { vi.advanceTimersByTime(1000); });
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('does not reload when the user says no', async () => {
  const ask = vi.fn().mockResolvedValue(false);
  const reload = vi.fn();
  renderHook(() => useDayChangeReload({ ask, reload, intervalMs: 1000 }));
  vi.setSystemTime(new Date(2026, 11, 4, 0, 1, 0));
  await act(async () => { vi.advanceTimersByTime(1000); });
  expect(ask).toHaveBeenCalledTimes(1);
  expect(reload).not.toHaveBeenCalled();
});
