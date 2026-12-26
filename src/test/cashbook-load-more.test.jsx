import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rows: { cash_transactions: 0, expenses: 0 }, ranges: [] }));

vi.mock('../shared/hooks/useRealtimeResync.js', () => ({ useRealtimeResync: () => false }));
vi.mock('../integrations/supabase/client', () => ({
  supabase: {
    rpc(name) { return name === 'employee_directory' ? this.from(name) : Promise.resolve({ data: { balances: [] }, error: null }); },
    from: (table) => {
      let start = 0, end = Infinity;
      const builder = {
        select: () => builder, eq: () => builder, order: () => builder,
        range: (from, through) => { start = from; end = through; db.ranges.push([table, start, end]); return builder; },
        then: (resolve, reject) => {
          const total = db.rows[table] ?? 0;
          const length = Math.max(0, Math.min(total, end + 1, start + 1000) - start);
          const data = Array.from({ length }, (_, i) => ({ id: `${table}-${start + i}`, status: 'pending' }));
          return Promise.resolve({ data, error: null, count: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  },
}));

import { CASH_PAGE, useCashbook } from '../shared/hooks/useCashbook.js';

beforeEach(() => {
  db.rows = { cash_transactions: 0, expenses: 0 };
  db.ranges = [];
});

const lastLimit = (table) => db.ranges.filter(([name]) => name === table).at(-1)?.[2] + 1;

it('loads searchable accounts beyond the first API page', async () => {
  db.rows = { cash_accounts: 1205, cash_transactions: 0, expenses: 0 };
  const { result } = renderHook(() => useCashbook('tenant-a'));
  await waitFor(() => expect(result.current.accounts).toHaveLength(1205));
  expect(result.current.accounts.at(-1).id).toBe('cash_accounts-1204');
});

it('offers more only when there is another row beyond the displayed page', async () => {
  db.rows = { cash_transactions: CASH_PAGE + 20, expenses: CASH_PAGE };
  const { result } = renderHook(() => useCashbook('tenant-a'));
  await waitFor(() => expect(result.current.transactions).toHaveLength(CASH_PAGE));
  expect(result.current.expenses).toHaveLength(CASH_PAGE);
  expect(result.current.transactionsHasMore).toBe(true);
  expect(result.current.expensesHasMore).toBe(false);
});

it('raises the limit on load more and keeps it for later reloads', async () => {
  db.rows = { cash_transactions: CASH_PAGE + 20, expenses: CASH_PAGE * 2 + 1 };
  const { result } = renderHook(() => useCashbook('tenant-a'));
  await waitFor(() => expect(result.current.transactions).toHaveLength(CASH_PAGE));

  act(() => result.current.loadMoreTransactions());
  await waitFor(() => expect(result.current.transactions).toHaveLength(CASH_PAGE + 20));
  expect(result.current.transactionsHasMore).toBe(false);
  expect(lastLimit('cash_transactions')).toBe(CASH_PAGE * 2 + 1);
  expect(lastLimit('expenses')).toBe(CASH_PAGE + 1);

  act(() => result.current.loadMoreExpenses());
  await waitFor(() => expect(result.current.expenses).toHaveLength(CASH_PAGE * 2));
  expect(result.current.expensesHasMore).toBe(true);

  await act(() => result.current.refresh());
  expect(lastLimit('cash_transactions')).toBe(CASH_PAGE * 2 + 1);
  expect(lastLimit('expenses')).toBe(CASH_PAGE * 2 + 1);
  expect(result.current.transactions).toHaveLength(CASH_PAGE + 20);
});

it('starts again from one page for another tenant', async () => {
  db.rows = { cash_transactions: CASH_PAGE + 20, expenses: 0 };
  const { result, rerender } = renderHook(({ tenant }) => useCashbook(tenant), { initialProps: { tenant: 'tenant-a' } });
  await waitFor(() => expect(result.current.transactions).toHaveLength(CASH_PAGE));
  act(() => result.current.loadMoreTransactions());
  await waitFor(() => expect(result.current.transactions).toHaveLength(CASH_PAGE + 20));
  rerender({ tenant: 'tenant-b' });
  await waitFor(() => expect(lastLimit('cash_transactions')).toBe(CASH_PAGE + 1));
  await waitFor(() => expect(result.current.transactions).toHaveLength(CASH_PAGE));
});

it('loads history past the server row cap with no gaps or duplicate rows', async () => {
  const total = CASH_PAGE * 4 + 20;
  db.rows = { cash_transactions: total, expenses: 0 };
  const { result } = renderHook(() => useCashbook('tenant-a'));
  await waitFor(() => expect(result.current.transactions).toHaveLength(CASH_PAGE));

  for (let pages = 2; pages <= 5; pages += 1) {
    expect(result.current.transactionsHasMore).toBe(true);
    act(() => result.current.loadMoreTransactions());
    await waitFor(() => expect(result.current.transactions).toHaveLength(Math.min(total, CASH_PAGE * pages)));
  }
  expect(result.current.transactions.map(row => row.id)).toEqual(Array.from({ length: total }, (_, i) => `cash_transactions-${i}`));
  expect(result.current.transactionsHasMore).toBe(false);
});
