import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { currentBusinessDate } from '../shared/lib/appDomain.jsx';
import { shiftPaymentDate } from '../shared/lib/credit.js';
import { money } from '../services/format.js';

// The dashboard's "Bu gün" block: credit instalments due today and overdue, expenses waiting for approval and
// the AZN cash balance, each opening the list behind it.
const mocks = vi.hoisted(() => ({ navigate: vi.fn(), cashbook: null }));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'T1' } }) }));
vi.mock('../shared/hooks/useCashbook.js', () => ({ useCashbook: () => mocks.cashbook }));
import DashboardPage, { buildTodayActions } from '../pages/DashboardPage.jsx';

const credit = (id, next, extra = {}) => ({ id, contractId: id, status: 'Aktiv', startDate: '2026-01-01', total: 1200, months: 12, paidMonths: 0, next, ...extra });
const today = currentBusinessDate;
const lastMonth = shiftPaymentDate(today, -1);
const nextMonth = shiftPaymentDate(today, 1);
const credits = [credit('K-TODAY', today), credit('K-LATE', lastMonth), credit('K-LATER', nextMonth),
  credit('K-DRAFT', today, { status: 'Başlanmamış', startDate: null })];
const expenses = [{ id: 'X1', status: 'pending', amount: 40 }, { id: 'X2', status: 'draft', amount: 10 }, { id: 'X3', status: 'paid', amount: 99 }];
const cashAccounts = [{ id: 'A1', currency: 'AZN' }, { id: 'A2', currency: 'USD' }];

beforeEach(() => {
  mocks.navigate.mockReset();
  mocks.cashbook = { expenses, accounts: cashAccounts, ledgerReady: true, summary: { accounts: [{ id: 'A1', balance: 170 }, { id: 'A2', balance: 50 }] } };
});
afterEach(cleanup);

it('counts what is due today and overdue, what waits for approval and the AZN cash', () => {
  const result = buildTodayActions({ credits, expenses, cashAccounts, ledgerAccounts: mocks.cashbook.summary.accounts });
  expect(result.dueToday).toEqual({ count: 1, amount: 100 });
  expect(result.overdue).toEqual({ count: 1, amount: 100 });
  expect(result.pendingExpenses).toEqual({ count: 2, amount: 50 });
  expect(result.cashBalance).toBe(170);
  expect(result.otherCurrencyAccounts).toBe(1);
  expect(buildTodayActions({ ledgerAccounts: null }).cashBalance).toBeNull();
});

it('shows the four tiles and opens the list behind each', () => {
  const onOpenPendingExpenses = vi.fn();
  const view = render(<DashboardPage orders={[]} customers={[]} credits={credits} onOpenPendingExpenses={onOpenPendingExpenses} />);
  expect(view.getByTestId('today-due')).toHaveTextContent('1');
  expect(view.getByTestId('today-overdue').className).toContain('danger');
  expect(view.getByTestId('today-expenses')).toHaveTextContent(money(50));
  expect(view.getByTestId('today-cash')).toHaveTextContent(money(170));
  expect(view.getByTestId('today-cash')).toHaveTextContent('1 başqa valyutada hesab');
  fireEvent.click(view.getByTestId('today-due'));
  fireEvent.click(view.getByTestId('today-overdue'));
  fireEvent.click(view.getByTestId('today-cash'));
  fireEvent.click(view.getByTestId('today-expenses'));
  expect(mocks.navigate.mock.calls.map(([path]) => decodeURIComponent(path))).toEqual(['/kredit?filter=Bugünkü', '/kredit?filter=Gecikmiş', '/maliyye/kassa']);
  expect(onOpenPendingExpenses).toHaveBeenCalledOnce();
});

it('says the figures are loading instead of showing zeros', () => {
  mocks.cashbook = { ...mocks.cashbook, ledgerReady: false, summary: null };
  const view = render(<DashboardPage orders={[]} customers={[]} credits={[]} ordersLoaded={false} onOpenPendingExpenses={() => {}} />);
  expect(view.getByTestId('today-due')).toHaveTextContent('Yüklənir');
  expect(view.getByTestId('today-cash')).toHaveTextContent('Yüklənir');
});
