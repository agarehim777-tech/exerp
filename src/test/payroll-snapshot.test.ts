import { expect, it } from 'vitest';
import { attendanceForPeriod, closedPayrollSnapshot } from '../modules/hr/payrollSnapshot';

it('uses approved hours once per employee/day, including zero and half days', () => {
  const row = (date: string, hours: number, status = 'approved') => ({
    employee_id: 'e', start_date: date, status, payload: { hours },
  });
  const result = attendanceForPeriod([
    row('2026-11-01', 0), row('2026-11-02', 4), row('2026-11-03', 8),
    row('2026-11-03', 8), row('2026-11-04', 8, 'draft'),
    row('2026-10-01', 8), row('2026-11-05', NaN),
  ], '2026-11');
  expect(result.get('e')).toEqual({ days: 1.5, hours: 12 });
});

it('reads the entire immutable payroll snapshot', () => {
  const calculation = { gross: 1000, net: 865, incomeTax: 30, socialEmployee: 86,
    unemploymentEmployee: 5, medicalEmployee: 14, totalDeductions: 135, employerCost: 1189 };
  expect(closedPayrollSnapshot({ amount: 865, payload: { calculation } })).toEqual(calculation);
});

it('marks missing historical costs unknown instead of using current salary', () => {
  expect(closedPayrollSnapshot({ amount: 865, payload: { gross: 1000, incomeTax: 30, social: 86 } }))
    .toMatchObject({ gross: 1000, net: 865, totalDeductions: 135, employerCost: null, medicalEmployee: null });
});
