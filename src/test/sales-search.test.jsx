import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

// Satış 8–9: the sales list searched only the newest 200 loaded sales and never saw cancelled ones; the old
// "salesOperation" edit/delete modal had no opener left.
const mocks = vi.hoisted(() => ({ calls: [], customers: [] }));
vi.mock('../integrations/supabase/client', () => ({ supabase: { from: (table) => {
  const calls = [];
  mocks.calls.push({ table, calls });
  const chain = new Proxy({}, { get: (_, name) => {
    if (name === 'then') {
      const data = table === 'customers' ? mocks.customers : [];
      return (resolve) => Promise.resolve({ data, count: data.length, error: null }).then(resolve);
    }
    return (...args) => { calls.push([name, ...args]); return chain; };
  } });
  return chain;
} } }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeTenantId: 'tenant', activeMembership: { role: 'admin' } }) }));
vi.mock('../shared/hooks/useCashbook.js', () => ({ useCashbook: () => ({ accounts: [] }) }));
vi.mock('../modules/sales/OrderDrawer.jsx', () => ({ default: ({ order }) => <div role="dialog">{order.order_no}</div> }));

import { orderSearchText, readOrderById, searchOrders } from '../services/orderRead.js';
import SalesOrdersPage from '../modules/sales/SalesOrdersPage.jsx';

beforeEach(() => { mocks.calls = []; mocks.customers = []; });
const ordersCalls = () => mocks.calls.filter((entry) => entry.table === 'orders').at(-1).calls;

it('searches every sale by number or customer name, within dates and status scope', async () => {
  mocks.customers = [{ id: 'c1' }, { id: 'c2' }];
  await searchOrders('tenant', { q: 'Əli', from: '2025-01-01', to: '2025-12-31', status: 'cancelled', limit: 201 }, () => true);
  const customerCalls = mocks.calls.find((entry) => entry.table === 'customers').calls;
  expect(customerCalls).toContainEqual(['ilike', 'name', '%Əli%']);
  const calls = ordersCalls();
  expect(calls).toContainEqual(['eq', 'status', 'cancelled']);
  expect(calls).toContainEqual(['gte', 'order_date', '2025-01-01']);
  expect(calls).toContainEqual(['lte', 'order_date', '2025-12-31']);
  expect(calls).toContainEqual(['or', 'order_no.ilike.*Əli*,customer_id.in.(c1,c2)']);
});

it('keeps active sales by default, adds no status filter for all, and matches numbers alone when no customer fits', async () => {
  await searchOrders('tenant', { q: 'SF-10' }, () => true);
  expect(ordersCalls()).toContainEqual(['neq', 'status', 'cancelled']);
  expect(ordersCalls()).toContainEqual(['ilike', 'order_no', '%SF-10%']);
  await searchOrders('tenant', { status: 'all' }, () => true);
  expect(ordersCalls().some(([name, column]) => column === 'status' && ['eq', 'neq'].includes(name))).toBe(false);
});

it('drops characters that would break the filter syntax', () => {
  expect(orderSearchText(' SF-1,(x)*% "a" ')).toBe('SF-1 x a');
});

it('opens a cancelled sale by link', async () => {
  await readOrderById('tenant', 'order-1', () => true);
  expect(ordersCalls().some(([name, column]) => column === 'status')).toBe(false);
});

it('shows older and cancelled sales the database finds', async () => {
  const loaded = { id: 'new', order_no: 'SF-2000', total: 10, paid_amount: 0, currency: 'AZN', order_date: '2026-12-01', status: 'confirmed', customer: { name: 'Yeni' } };
  const old = { id: 'old', order_no: 'SF-1001', total: 20, paid_amount: 0, currency: 'AZN', order_date: '2024-01-05', status: 'cancelled', customer: { name: 'Köhnə' } };
  const search = vi.fn(async () => ({ rows: [old], truncated: true }));
  render(<SalesOrdersPage repository={{ orders: [loaded], loading: false, hasMore: false, search }} />);
  expect(search).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Satış statusu'), { target: { value: 'cancelled' } });
  await waitFor(() => expect(screen.getByText('SF-1001')).toBeVisible());
  expect(search).toHaveBeenLastCalledWith({ q: '', from: '', to: '', status: 'cancelled' });
  expect(screen.queryByText('SF-2000')).toBeNull();
  expect(screen.getByText(/Ən yeni 200 uyğun satış göstərilir/)).toBeVisible();
});

it('no longer carries the unopened sales and expense operation modals', () => {
  expect(readFileSync('src/components/modals/CreateModal.jsx', 'utf8')).not.toMatch(/SalesOperationModal|salesOperation|ExpenseOperationModal|expenseOperation/);
  expect(readFileSync('src/config/modal-registry.js', 'utf8')).not.toMatch(/salesOperation|expenseOperation/);
  expect(readFileSync('src/shared/state/salesOrderActions.js', 'utf8')).not.toMatch(/function (updateSalesOrder|deleteSalesOrder|updateExpense|deleteExpense)/);
  expect(readFileSync('src/components/modals/OperationModals.jsx', 'utf8')).not.toMatch(/ExpenseOperationModal/);
});
