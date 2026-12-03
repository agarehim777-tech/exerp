import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getCreditDisplayPlan, getCreditDueSummary, getCreditPaymentState, todayIso } from '../shared/lib/credit.js';
import { dbOrderToLegacy } from '../shared/adapters/erpShape.js';
import { buildAllCreditRecords } from '../shared/lib/creditRecordHelpers.ts';
import { buildTodayActions } from '../pages/DashboardPage.jsx';

// One definition of "late" and "this month" for Kreditlər, the dashboard and AI Tövsiyələr:
// overdue = every unpaid instalment already past due, principal + penalty (not only the next instalment);
// this month = instalments due from today to the end of the month. "Today" is read at the moment of the call.
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 3, 10, 0, 0)); });
afterEach(() => { vi.useRealTimers(); });

const serverCredit = (installments) => dbOrderToLegacy({
  id: 'o1', order_no: 'SF-1', status: 'delivered', total: 800, paid_amount: 150, order_date: '2026-09-01',
  customer: { name: 'Müştəri' },
  credit: { id: 'c1', contract_no: 'KR-1', principal: 800, initial_payment: 150, required_initial: 150, term_months: 4,
    start_date: '2026-09-15', status: 'active', installments },
});
const inst = (no, due, principalDue, principalPaid = 0, penaltyDue = 0, status = 'pending') => ({
  id: `i${no}`, installment_no: no, due_date: due, principal_due: principalDue, principal_paid: principalPaid,
  penalty_due: penaltyDue, penalty_paid: 0, status,
});

it('reads today at the moment of the call', () => {
  expect(todayIso()).toBe('2026-12-03');
  vi.setSystemTime(new Date(2026, 11, 4, 0, 5));
  expect(todayIso()).toBe('2026-12-04');
});

it('counts every late instalment with its penalty, not only the next one', () => {
  const order = serverCredit([inst(1, '2026-10-15', 162.5, 162.5, 0, 'paid'), inst(2, '2026-11-15', 162.5, 40, 3.2),
    inst(3, '2026-12-01', 162.5), inst(4, '2026-12-20', 162.5), inst(5, '2027-01-15', 0, 0, 0, 'waived')]);
  const [credit] = buildAllCreditRecords([order], []);
  const state = getCreditPaymentState(credit, getCreditDisplayPlan(credit));
  expect(state.isOverdue).toBe(true);
  expect(state.overdueCount).toBe(2);
  expect(state.overdueAmount).toBeCloseTo(122.5 + 3.2 + 162.5);
  expect(state.monthCount).toBe(1);
  expect(state.monthAmount).toBe(162.5);
  // Portfel qalığı equals what Borclar counts: remaining principal + penalty on the schedule.
  expect(credit.balance).toBeCloseTo(122.5 + 3.2 + 162.5 + 162.5);
  const today = buildTodayActions({ credits: [credit] });
  expect(today.overdue).toEqual({ count: 1, amount: expect.closeTo(288.2, 5) });
});

it('does not count next year as this month and skips undated rows', () => {
  const summary = getCreditDueSummary({ installments: [
    { due: '2027-01-23', amount: 26 }, { due: '—', amount: 10 }, { due: '2026-12-31', amount: 5, penalty: 1 },
  ] }, '2026-12-03');
  expect(summary).toEqual({ overdueCount: 0, overdueAmount: 0, monthCount: 1, monthAmount: 6 });
});
