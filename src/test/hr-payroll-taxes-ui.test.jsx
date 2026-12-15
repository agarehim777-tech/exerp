import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
const ops = vi.hoisted(() => ({
  employees: [{ id: 'e1', full_name: 'Aysel', salary: 1000 }],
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
afterEach(() => { cleanup(); sb.rpc.mockReset(); });

const owed = [
  { code: '2410', name: 'Gəlir vergisi', accrued: 24, paid: 0, outstanding: 24 },
  { code: '2420', name: 'DSMF ayırmaları', accrued: 250, paid: 0, outstanding: 250 },
  { code: '2430', name: 'İşsizlik sığortası', accrued: 10, paid: 10, outstanding: 0 },
  { code: '2440', name: 'İcbari tibbi sığorta', accrued: 0, paid: 0, outstanding: 0 },
];

// 20261210090000: the month's payroll taxes and insurance are owed in the ledger and paid from the payroll tab.
it('shows what the month owes and pays it from the chosen cash account', async () => {
  let rows = owed;
  sb.rpc.mockImplementation(async (name) => (name === 'payroll_tax_balance'
    ? { data: rows, error: null } : { data: { paid_count: 2, amount: 274 }, error: null }));
  const view = render(<HrOperationsPanel controlledTab="payroll" />);
  const period = /** @type {HTMLInputElement} */ (view.container.querySelector('input[type=month]')).value;
  expect(await screen.findByText(/Ödəniləcək vergi və sığortalar: Gəlir vergisi 24,00 ₼ · DSMF ayırmaları 250,00 ₼ · cəmi 274,00 ₼/)).toBeTruthy();
  const pay = screen.getByRole('button', { name: 'Vergiləri ödə' });
  expect(pay).toBeDisabled();
  await screen.findByRole('option', { name: 'Əsas kassa · AZN' });
  fireEvent.change(screen.getByLabelText('Əmək haqqı ödəniş hesabı'), { target: { value: 'K1' } });
  rows = owed.map((row) => ({ ...row, paid: row.accrued, outstanding: 0 }));
  fireEvent.click(pay);
  await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('pay_payroll_taxes', { _tenant_id: 'T', _period: period, _account_id: 'K1' }));
  expect(await screen.findByText('Bu dövrün vergi və sığortaları ödənilib.')).toBeTruthy();
});

it('shows nothing for a month with no taxes posted', async () => {
  sb.rpc.mockResolvedValue({ data: owed.map((row) => ({ ...row, accrued: 0, paid: 0, outstanding: 0 })), error: null });
  render(<HrOperationsPanel controlledTab="payroll" />);
  await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('payroll_tax_balance', expect.anything()));
  expect(screen.queryByTestId('payroll-taxes')).toBeNull();
});
