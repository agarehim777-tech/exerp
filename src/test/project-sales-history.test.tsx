import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useProjectSales } from '../modules/projects/useProjectSales';

const mock = vi.hoisted(() => ({ ranges: [] as number[][], fail: false }));
vi.mock('../shared/hooks/useRealtimeResync.js', () => ({ useRealtimeResync: vi.fn() }));
vi.mock('../integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      expect(table).toBe('orders');
      let tenant = '';
      const query = {
        select: (columns: string) => {
          expect(columns).toContain('order_accounting_events(event_type,cogs)');
          return query;
        },
        eq: (_column: string, value: string) => { tenant = value; return query; },
        neq: () => query,
        order: () => query,
        range: async (start: number, end: number) => {
          mock.ranges.push([start, end]);
          if (mock.fail) return { data: null, error: new Error('read failure') };
          const count = tenant === 'tenant-a' ? 1021 : 1;
          const data = Array.from({ length: Math.max(0, Math.min(count, end + 1) - start) }, (_, offset) => {
            const n = start + offset;
            return {
              id: `${tenant}-${n}`, order_date: '2026-10-03', status: 'delivered', total: 100, paid_amount: 25,
              items: [{ description: 'Masa', qty: 1 }],
              accounting_events: n === 1 ? [{ event_type: 'delivery', cogs: 55 }, { event_type: 'cancellation', cogs: 55 }]
                : [{ event_type: 'delivery', cogs: 0 }],
            };
          });
          return { data, count, error: null };
        },
      };
      return query;
    },
  },
}));

beforeEach(() => { mock.ranges = []; mock.fail = false; });

it('reads beyond the order list and server page caps, excluding reversed orders', async () => {
  const { result, rerender } = renderHook(({ tenant }) => useProjectSales(tenant), { initialProps: { tenant: 'tenant-a' } });
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.orders).toHaveLength(1020);
  expect(result.current.orders.at(-1)).toMatchObject({ id: 'tenant-a-1020', postedCost: 0 });
  expect(mock.ranges).toEqual([[0, 499], [500, 999], [1000, 1499]]);

  rerender({ tenant: 'tenant-b' });
  expect(result.current.orders).toEqual([]);
  await waitFor(() => expect(result.current.orders.map(row => row.id)).toEqual(['tenant-b-0']));
});

it('does not present a failed costing read as an empty successful portfolio', async () => {
  mock.fail = true;
  const { result } = renderHook(() => useProjectSales('tenant-a'));
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(result.current.loading).toBe(false);
  expect(result.current.orders).toEqual([]);
});
