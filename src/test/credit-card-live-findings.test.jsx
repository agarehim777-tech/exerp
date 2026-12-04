import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { dbOrderToLegacy } from '../shared/adapters/erpShape.js';
import { buildAllCreditRecords } from '../shared/lib/creditRecordHelpers.ts';
import { CreditSchedule } from '../modules/credits/components/CreditDetail.tsx';

// Found on the live credit İN-1007 (800 ₼, 50 ₼ down payment, 11 × 63 + 57, one 100 ₼ payment): the card said
// "no payment received", "aylıq 26 ₼" and "8% tamamlanıb", and anyone could edit the payment dates.
const order = dbOrderToLegacy({
  id: 'o1', order_no: 'SF-1006', status: 'confirmed', total: 800, paid_amount: 150, order_date: '2026-11-23',
  customer: { name: 'Məhəmməd' }, payment_method: 'credit',
  credit: {
    id: 'c1', contract_no: 'İN-1007', principal: 800, initial_payment: 50, required_initial: 50, term_months: 12,
    start_date: '2026-11-23', status: 'active',
    installments: [
      { id: 'i1', installment_no: 1, due_date: '2026-12-23', principal_due: 63, principal_paid: 63, status: 'paid' },
      { id: 'i2', installment_no: 2, due_date: '2027-01-23', principal_due: 63, principal_paid: 37, status: 'pending' },
      ...Array.from({ length: 9 }, (_, i) => ({ id: `i${i + 3}`, installment_no: i + 3, due_date: `2027-${String(i + 2).padStart(2, '0')}-23`, principal_due: 63, principal_paid: 0, status: 'pending' })),
      { id: 'i12', installment_no: 12, due_date: '2027-11-23', principal_due: 57, principal_paid: 0, status: 'pending' },
    ],
    payments: [
      { id: 'p1', paid_at: '2026-11-23T10:31:00+04:00', amount: 100, principal_amount: 100, penalty_amount: 0, reversed_at: null },
      { id: 'p0', paid_at: '2026-11-20T10:00:00+04:00', amount: 40, principal_amount: 40, penalty_amount: 0, reversed_at: '2026-11-21T09:00:00+04:00' },
    ],
  },
});
const [credit] = buildAllCreditRecords([order], []);

it('lists the credit payments that were received (not the reversed ones)', () => {
  expect(credit.payments).toEqual([{ id: 'p1', date: '2026-11-23', principal: 100, penalty: 0, cashIn: 100 }]);
});

it('shows the scheduled monthly payment and the paid share of the contract', () => {
  expect(credit.monthly).toBe(63);
  expect(credit.lastPayment).toBe(57);
  expect(credit.rate).toBe(19);
  expect(credit.balance).toBe(650);
});

it('keeps payment dates read-only without credit management', () => {
  render(<CreditSchedule installments={[{ month: 1, amount: 63, due: '2026-12-23' }]} />);
  expect(screen.getByLabelText('1. ay ödəniş tarixi')).toBeDisabled();
  const onUpdate = vi.fn();
  render(<CreditSchedule installments={[{ month: 2, amount: 63, due: '2027-01-23' }]} onUpdatePaymentDate={onUpdate} />);
  expect(screen.getByLabelText('2. ay ödəniş tarixi')).not.toBeDisabled();
  expect(readFileSync('src/pages/groups/FinancePages.jsx', 'utf8')).toContain('onUpdatePaymentDate={can("credits.manage") ? updateCreditPaymentDate : undefined}');
  expect(readFileSync('src/modules/credits/components/CreditDetail.tsx', 'utf8')).not.toContain('bütün istifadəçilər üçün açıqdır');
});

it('sends credit sale payments to the credit page instead of the plain sale payment form', () => {
  expect(readFileSync('src/modules/sales/OrderDrawer.jsx', 'utf8')).toContain("order.payment_method === 'credit' ? <div");
});
