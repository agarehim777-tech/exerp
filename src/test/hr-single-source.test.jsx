import { fireEvent, render, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { buildHrActivity, buildHrEmployeeRecords } from '../shared/lib/hrDomain.ts';
import { toLocalIsoDate } from '../services/date.js';

const period = toLocalIsoDate().slice(0, 7);
const year = period.slice(0, 4);
const ops = {
  employees: [{ id: 'uuid-1', record_key: 'EMP-1', full_name: 'Rəna', salary: 1000 }, { id: 'uuid-2', record_key: 'uuid-2', full_name: 'Orxan', salary: 800 }],
  employeeMap: {},
  events: [],
  byType: {
    attendance: [
      { employee_id: 'uuid-1', status: 'approved', start_date: `${period}-02`, payload: { hours: 8 } },
      { employee_id: 'uuid-1', status: 'approved', start_date: `${period}-03`, payload: { hours: 8 } },
    ],
    leave: [
      { employee_id: 'uuid-1', status: 'approved', start_date: `${year}-01-10`, end_date: `${year}-01-12`, payload: { kind: 'Əmək məzuniyyəti' } },
      { employee_id: 'uuid-1', status: 'draft', start_date: `${year}-02-01`, end_date: `${year}-02-02`, payload: { kind: 'Əmək məzuniyyəti' } },
      { employee_id: 'uuid-1', status: 'approved', start_date: `${year}-03-01`, end_date: `${year}-03-05`, payload: { kind: 'Xəstəlik' } },
    ],
    payroll: [{ employee_id: 'uuid-2', status: 'paid', payload: { period, net: 700.5, paid_at: `${period}-05T10:00:00Z` } }],
    performance: [], document: [],
  },
  loading: false, error: null, refresh: vi.fn(), createEvent: vi.fn(), updateEventStatus: vi.fn(),
};
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeTenantId: 'T' }) }));
vi.mock('../shared/hooks/useHrOperations.js', () => ({ useHrOperations: () => ops }));
vi.mock('../integrations/supabase/client', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => ({ data: [] }) }) }) }) }) } }));
const { default: HrPage } = await import('../pages/HrPage.jsx');

// Cards are addressed by record_key (EMP-1) for one and by the uuid for the other.
const cards = [
  { id: 'EMP-1', name: 'Rəna', initials: 'RA', position: 'Direktor', department: 'Satış', salary: 1000, leaveBalance: 21, attendanceRate: 99, payrollPaidAt: '2026-01-01' },
  { id: 'uuid-2', name: 'Orxan', initials: 'OR', position: 'Menecer', department: 'Satış', salary: 800, leaveBalance: 21 },
];

it('takes attendance, annual leave and the payroll status from the daily records, not the card', () => {
  const activity = buildHrActivity({ employees: ops.employees, ...ops.byType, period });
  const [rena, orxan] = buildHrEmployeeRecords(cards, [], activity);
  expect(rena.attendanceRate).toBeGreaterThan(0);
  expect(rena.attendanceRate).toBeLessThan(99);
  expect(rena.leaveBalance).toBe(18); // 3 approved annual-leave days; sick leave does not use the balance
  expect(rena.pendingLeaveDays).toBe(2);
  expect(rena.payrollStatus).toBe('Hesablanmayıb'); // the card's old "paid" flag no longer counts
  expect(orxan.payrollStatus).toBe('Ödənildi');
  expect(orxan.netSalary).toBe(700.5);
  expect(orxan.payrollPaidAt).toBe(`${period}-05`);
});

it('shows one block per tab: no card-based attendance or payroll tables, no invented planning advice', () => {
  const { container, getByText, queryByText } = render(
    <HrPage employees={cards} onEditEmployee={vi.fn()} onDeleteEmployee={vi.fn()} onUpdateEmployeeStructure={vi.fn()}
      onCreateDepartment={vi.fn()} onCreateVacancy={vi.fn()} onUpdateEmployeeDocuments={vi.fn()} onUpdateLeaveStatus={vi.fn()} />,
  );
  expect(container.textContent).toContain('Bu ay əmək haqqı: 1/2 ödənildi');
  const tabs = /** @type {HTMLElement} */ (container.querySelector('.hr-platform-toolbar'));
  ops.refresh.mockClear();
  fireEvent.click(within(tabs).getByText('İş vaxtı'));
  expect(ops.refresh).toHaveBeenCalledTimes(1); // the shared read is refreshed when an operations tab opens
  expect(queryByText('Gecikmə')).toBeNull();
  expect(getByText('Aylıq davamiyyət cədvəli')).toBeTruthy();
  fireEvent.click(within(tabs).getByText('Əmək haqqı'));
  expect(queryByText('HR qeydi: ödənildi')).toBeNull();
  expect(getByText('Aylıq əmək haqqı hesablaması')).toBeTruthy();
  fireEvent.click(within(tabs).getByText('Məzuniyyət'));
  expect(queryByText('Məzuniyyət qeydi')).toBeNull();
  expect(container.querySelector('[data-testid="hr-legacy-leave"]')).toBeNull();
  fireEvent.click(within(tabs).getByText('İşə qəbul'));
  expect(queryByText('Vakansiya aç')).toBeNull();
  expect(queryByText(/8% artım/)).toBeNull();
  expect(container.textContent).toContain('Aylıq maaş fondu');
});

it('re-reads the daily records shortly after an employee card changes', () => {
  vi.useFakeTimers();
  try {
    const props = { onEditEmployee: vi.fn(), onDeleteEmployee: vi.fn(), onUpdateEmployeeStructure: vi.fn(),
      onCreateDepartment: vi.fn(), onCreateVacancy: vi.fn(), onUpdateEmployeeDocuments: vi.fn(), onUpdateLeaveStatus: vi.fn() };
    const view = render(<HrPage employees={cards} {...props} />);
    ops.refresh.mockClear();
    view.rerender(<HrPage employees={[{ ...cards[0], salary: 1200 }, cards[1]]} {...props} />);
    expect(ops.refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1600);
    expect(ops.refresh).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});
