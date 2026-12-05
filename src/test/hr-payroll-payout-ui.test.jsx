import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
const ops = vi.hoisted(() => ({
  employees: [{ id: 'e1', full_name: 'Aysel', salary: 1000 }, { id: 'e2', full_name: 'Orxan', salary: 800 }],
  byType: { attendance: [], payroll: [], leave: [] },
  loading: false, error: null, createEvent: vi.fn(), refresh: vi.fn(),
}));
const sb = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeTenantId: 'T' }) }));
vi.mock('../shared/hooks/useHrOperations.js', () => ({ useHrOperations: () => ops }));
vi.mock('../integrations/supabase/client', () => ({ supabase: {
  rpc: sb.rpc,
  from: () => { const q = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: [{ id: 'K1', name: 'Əsas kassa', currency: 'AZN' }] }) }; return q; },
} }));
import HrOperationsPanel from '../modules/hr/HrOperationsPanel.jsx';
afterEach(cleanup);

// A closed payroll month is paid from Kassa (pay_payroll_period); before, nothing left Kassa or reached the ledger.
it('pays the closed, unpaid lines of the month from the chosen cash account', async () => {
  const view = render(<HrOperationsPanel controlledTab="payroll" />);
  const period = /** @type {HTMLInputElement} */ (view.container.querySelector('input[type=month]')).value;
  ops.byType.payroll = [
    { id: 'p1', employee_id: 'e1', status: 'approved', amount: 865, payload: { period, net: 865, gross: 1000 } },
    { id: 'p2', employee_id: 'e2', status: 'paid', amount: 692, payload: { period, net: 692, gross: 800, expense_id: 'x' } },
  ];
  view.rerender(<HrOperationsPanel controlledTab="payroll" />);
  expect(screen.getByText(/Bağlanmış, ödənilməmiş: 1 əməkdaş · 865,00 ₼/)).toBeTruthy();
  expect(screen.getByText(/Ödənilib$/)).toBeTruthy();
  const pay = screen.getByRole('button', { name: 'Dövrü ödə' });
  expect(pay).toBeDisabled();
  await screen.findByRole('option', { name: 'Əsas kassa · AZN' });
  fireEvent.change(screen.getByLabelText('Əmək haqqı ödəniş hesabı'), { target: { value: 'K1' } });
  sb.rpc.mockResolvedValue({ data: { paid_count: 1, amount: 865 }, error: null });
  fireEvent.click(pay);
  await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('pay_payroll_period', { _tenant_id: 'T', _period: period, _account_id: 'K1' }));
  await waitFor(() => expect(ops.refresh).toHaveBeenCalled());
});

it('explains a shortfall in Azerbaijani', async () => {
  const view = render(<HrOperationsPanel controlledTab="payroll" />);
  const period = /** @type {HTMLInputElement} */ (view.container.querySelector('input[type=month]')).value;
  ops.byType.payroll = [{ id: 'p1', employee_id: 'e1', status: 'approved', amount: 865, payload: { period, net: 865 } }];
  view.rerender(<HrOperationsPanel controlledTab="payroll" />);
  await screen.findByRole('option', { name: 'Əsas kassa · AZN' });
  fireEvent.change(screen.getByLabelText('Əmək haqqı ödəniş hesabı'), { target: { value: 'K1' } });
  sb.rpc.mockResolvedValue({ data: null, error: { message: 'insufficient_funds' } });
  fireEvent.click(screen.getByRole('button', { name: 'Dövrü ödə' }));
  expect(await screen.findByText('Seçilmiş kassada kifayət qədər vəsait yoxdur.')).toBeTruthy();
});
