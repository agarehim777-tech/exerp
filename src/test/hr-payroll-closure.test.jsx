import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
const ops = vi.hoisted(() => ({
  employees: [{ id: 'e', full_name: 'Employee', salary: 1000 }],
  byType: { attendance: [], payroll: [], leave: [] },
  loading: false, error: null, createEvent: vi.fn(),
}));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeTenantId: 'A' }) }));
vi.mock('../shared/hooks/useHrOperations.js', () => ({ useHrOperations: () => ops }));
vi.mock('../integrations/supabase/client', () => ({ supabase: {
  from: () => {
    const query = { select: () => query, eq: () => query, order: async () => ({ data: [] }) };
    return query;
  },
  rpc: async () => ({ data: [] }),
} }));
import HrOperationsPanel from '../modules/hr/HrOperationsPanel.jsx';
beforeEach(() => { ops.byType.attendance = []; ops.byType.payroll = []; ops.loading = false; ops.error = null; ops.createEvent.mockClear(); });
it('blocks payroll closure when attendance is missing', () => {
  render(<HrOperationsPanel controlledTab="payroll" />);
  expect(screen.getByRole('button', { name: 'Davamiyyət yoxdur' })).toBeDisabled();
  expect(ops.createEvent).not.toHaveBeenCalled();
});
it('persists the complete calculation and attendance inputs when closing a period', async () => {
  const view = render(<HrOperationsPanel controlledTab="payroll" />);
  const period = /** @type {HTMLInputElement} */ (view.container.querySelector('input[type=month]')).value;
  ops.byType.attendance = [{ employee_id: 'e', start_date: period + '-01', status: 'approved', payload: { hours: 4 } }];
  view.rerender(<HrOperationsPanel controlledTab="payroll" />);
  fireEvent.click(screen.getByRole('button', { name: 'Bağla' }));
  await waitFor(() => expect(ops.createEvent).toHaveBeenCalledOnce());
  const payload = ops.createEvent.mock.calls[0][0].payload;
  expect(payload.inputs).toMatchObject({ baseSalary: 1000, workedDays: .5 });
  expect(payload.calculation).toMatchObject({
    totalDeductions: expect.any(Number), employerCost: expect.any(Number),
    medicalEmployee: expect.any(Number), unemploymentEmployee: expect.any(Number),
  });
});
it('explains a calculation the server refuses in Azerbaijani', async () => {
  const view = render(<HrOperationsPanel controlledTab="payroll" />);
  const period = /** @type {HTMLInputElement} */ (view.container.querySelector('input[type=month]')).value;
  ops.byType.attendance = [{ employee_id: 'e', start_date: period + '-01', status: 'approved', payload: { hours: 8 } }];
  ops.createEvent.mockRejectedValueOnce(new Error('payroll_tax_mismatch'));
  view.rerender(<HrOperationsPanel controlledTab="payroll" />);
  fireEvent.click(screen.getByRole('button', { name: 'Bağla' }));
  expect(await screen.findByText(/2026 qaydalarına uyğun deyil/)).toBeTruthy();
});
