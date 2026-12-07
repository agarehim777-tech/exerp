import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useStock } from '../shared/hooks/useStock.js';

// The stock commands refuse an inactive warehouse on both sides, so stock left there could not be moved out.
const mocks = vi.hoisted(() => ({ update: vi.fn() }));
const rows = {
  warehouses: [{ id: 'W1', code: 'A', name: 'Əsas', is_active: true }, { id: 'W2', code: 'B', name: 'Boş', is_active: true }],
  stock_balances: [
    { warehouse_id: 'W1', product_id: 'P1', on_hand: 0, reserved: 2, problem_qty: 0 },
    { warehouse_id: 'W2', product_id: 'P1', on_hand: 0, reserved: 0, problem_qty: 0 },
  ],
};
vi.mock('../integrations/supabase/client', () => ({ supabase: {
  from: (table) => {
    const data = rows[table] || [];
    const query = { select: () => query, eq: () => query, order: () => query, range: () => query, gt: () => query,
      update: (values) => { mocks.update(table, values); return query; },
      then: (resolve, reject) => Promise.resolve({ data, count: data.length, error: null }).then(resolve, reject) };
    return query;
  },
  channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
  removeChannel: vi.fn(),
} }));

it('refuses to deactivate a warehouse that still holds stock, and deactivates an empty one', async () => {
  const { result } = renderHook(() => useStock('tenant'));
  await waitFor(() => expect(result.current.warehouses).toHaveLength(2));
  await act(async () => {
    await expect(result.current.updateWarehouse('W1', { code: 'A', name: 'Əsas', is_active: false }))
      .rejects.toThrow('Deaktiv etməzdən əvvəl qalığı başqa anbara köçürün');
  });
  expect(mocks.update).not.toHaveBeenCalled();
  // Renaming it while it stays active is still allowed.
  await act(async () => { await result.current.updateWarehouse('W1', { code: 'A', name: 'Mərkəz', is_active: true }); });
  await act(async () => { await result.current.updateWarehouse('W2', { code: 'B', name: 'Boş', is_active: false }); });
  expect(mocks.update.mock.calls.map(([, values]) => [values.name, values.is_active])).toEqual([['Mərkəz', true], ['Boş', false]]);
});
