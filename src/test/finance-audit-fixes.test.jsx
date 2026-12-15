import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageQueryProvider } from '../shared/hooks/usePageQuery.jsx';
import { describeFinanceError } from '../shared/lib/financeErrors.js';

const mocks = vi.hoisted(() => ({
  book: {},
  fx: {},
  saveReconciliation: vi.fn(),
  listReconciliations: vi.fn(),
}));
vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: () => ({ activeMembership: { tenant_id: 't1', role: 'owner' }, activeTenantId: 't1' }),
}));
vi.mock('../shared/hooks/useCashbook.js', () => ({ useCashbook: () => mocks.book, newTransactionNo: () => 'KAS-1' }));
vi.mock('../shared/hooks/useCurrencies.js', () => ({ useCurrencies: () => mocks.fx }));
vi.mock('../services/enterpriseWorkflows.js', () => ({
  saveReconciliation: mocks.saveReconciliation,
  listReconciliations: mocks.listReconciliations,
}));
import CashbookPage from '../modules/finance/CashbookPage.jsx';
import CurrenciesPage from '../modules/finance/CurrenciesPage.jsx';
import { ReconciliationPanel } from '../modules/finance/ReconciliationPanel.jsx';

const deferred = () => {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const Cashbook = () => <BrowserRouter><PageQueryProvider scope="t1"><CashbookPage /></PageQueryProvider></BrowserRouter>;

beforeEach(() => {
  mocks.book = {
    loading: false, error: null, ledgerReady: true,
    summary: { currencies: [{ currency: 'AZN', balance: 100, inflow: 100, outflow: 0, pending: 0 }] },
    accounts: [{ id: 'acc1', name: 'Əsas kassa', type: 'cash', currency: 'AZN' }],
    transactions: [], expenses: [], expenseCategories: [{ id: 'c1', name: 'digər' }], customers: [], employees: [],
    refresh: vi.fn(), balanceOf: () => 100,
    createAccount: vi.fn(), acceptExpense: vi.fn(), approveExpense: vi.fn(), cancelExpense: vi.fn(), addExpense: vi.fn(),
  };
  window.history.replaceState(null, '', '/kassa');
});
afterEach(() => { cleanup(); window.history.replaceState(null, '', '/'); vi.clearAllMocks(); });

describe('describeFinanceError', () => {
  it('maps server codes to Azerbaijani text', () => {
    expect(describeFinanceError({ message: 'insufficient_funds' })).toBe('Seçilən hesabda kifayət qədər vəsait yoxdur.');
    expect(describeFinanceError(new Error('expense_not_acceptable'))).toMatch(/qəbul edilə bilməz/);
    expect(describeFinanceError({ message: 'P0001', details: 'cancel_linked_order_first' })).toMatch(/Əvvəlcə satışı ləğv edin/);
    expect(describeFinanceError({ message: 'invalid_invoice_lines' })).toMatch(/ən azı bir düzgün sətir/);
    expect(describeFinanceError({ message: 'invoice_order_totals_mismatch' })).toMatch(/satışın məbləği/);
  });
  it('keeps unknown messages and falls back when there is none', () => {
    expect(describeFinanceError(new Error('Connection lost'))).toBe('Connection lost');
    expect(describeFinanceError(null)).toBe('Əməliyyat tamamlanmadı.');
    expect(describeFinanceError({ code: '23505', message: 'duplicate key value violates unique constraint' })).toBe('Bu adla qeyd artıq var.');
  });
});

describe('CashbookPage', () => {
  it('creates an account once on a double click and shows mapped errors', async () => {
    const pending = deferred();
    mocks.book.createAccount.mockReturnValue(pending.promise);
    render(<Cashbook />);
    fireEvent.click(screen.getByRole('button', { name: '+ Yeni kassa' }));
    fireEvent.change(screen.getByPlaceholderText('Hesab adı'), { target: { value: 'Bank hesabı' } });
    const save = screen.getByRole('button', { name: '+ Hesab' });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(mocks.book.createAccount).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Saxlanır…' })).toBeDisabled();
    await act(async () => pending.reject({ code: '23505', message: 'duplicate key value violates unique constraint' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Xəta: Bu adla qeyd artıq var.');
    expect(screen.getByPlaceholderText('Hesab adı')).toHaveValue('Bank hesabı');
  });

  it('accepts an expense once and shows the reason in Azerbaijani when it fails', async () => {
    window.history.replaceState(null, '', '/kassa?tab=expenses');
    mocks.book.expenses = [{ id: 'e1', status: 'approved', amount: 50, category: 'digər', description: 'Taksi', expense_date: '2026-12-01', account_id: 'acc1' }];
    const pending = deferred();
    mocks.book.acceptExpense.mockReturnValue(pending.promise);
    render(<Cashbook />);
    const accept = screen.getAllByRole('button', { name: 'Qəbul et' })[0];
    fireEvent.click(accept);
    fireEvent.click(accept);
    expect(mocks.book.acceptExpense).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Qəbul et' })[0]).toBeDisabled());
    await act(async () => pending.reject(new Error('insufficient_funds')));
    expect(await screen.findByRole('alert')).toHaveTextContent('Xəta: Seçilən hesabda kifayət qədər vəsait yoxdur.');
    expect(screen.getAllByRole('button', { name: 'Qəbul et' })[0]).toBeEnabled();
  });

  it('shows a success notice that is not styled as a warning', async () => {
    window.history.replaceState(null, '', '/kassa?tab=expenses');
    mocks.book.expenses = [{ id: 'e1', status: 'pending', amount: 50, category: 'digər', description: 'Taksi', expense_date: '2026-12-01', account_id: 'acc1' }];
    mocks.book.approveExpense.mockResolvedValue(undefined);
    render(<Cashbook />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Təsdiqlə' })[0]);
    const notice = await screen.findByRole('status');
    expect(notice).toHaveTextContent('Xərc təsdiqləndi.');
    expect(notice).toHaveClass('ui-notice-success');
  });
});

describe('ReconciliationPanel', () => {
  it('saves once, reports failures and keeps the form', async () => {
    mocks.listReconciliations.mockResolvedValue([]);
    const pending = deferred();
    mocks.saveReconciliation.mockReturnValue(pending.promise);
    render(<ReconciliationPanel />);
    const save = screen.getByRole('button', { name: /Uzlaşdırma yarat/ });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(mocks.saveReconciliation).toHaveBeenCalledTimes(1);
    await act(async () => pending.reject(new Error('permission_denied')));
    expect(await screen.findByRole('alert')).toHaveTextContent('Uzlaşdırma saxlanmadı: Bu maliyyə əməliyyatı üçün icazəniz yoxdur.');
    expect(screen.getByRole('button', { name: /Uzlaşdırma yarat/ })).toBeEnabled();
  });

  it('rejects an end date before the start date without saving', async () => {
    mocks.listReconciliations.mockResolvedValue([]);
    const { container } = render(<ReconciliationPanel />);
    const [start, end] = container.querySelectorAll('input[type="date"]');
    fireEvent.change(start, { target: { value: '2026-12-10' } });
    fireEvent.change(end, { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: /Uzlaşdırma yarat/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Son tarix başlanğıc tarixindən əvvəl ola bilməz.');
    expect(mocks.saveReconciliation).not.toHaveBeenCalled();
  });
});

describe('CurrenciesPage', () => {
  it('adds a currency once and explains a duplicate code', async () => {
    const pending = deferred();
    mocks.fx = {
      currencies: [], rates: [], baseCurrency: { code: 'AZN' }, degraded: false, error: null,
      addCurrency: vi.fn(() => pending.promise), toggleActive: vi.fn(), setRate: vi.fn(), rateFor: () => 1,
    };
    render(<CurrenciesPage />);
    fireEvent.change(screen.getByPlaceholderText('USD'), { target: { value: 'usd' } });
    const add = screen.getByRole('button', { name: 'Əlavə et' });
    fireEvent.click(add);
    fireEvent.click(add);
    expect(mocks.fx.addCurrency).toHaveBeenCalledTimes(1);
    await act(async () => pending.reject({ code: '23505', message: 'duplicate key value violates unique constraint' }));
    expect(await screen.findByText('Bu kodla valyuta artıq var.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Əlavə et' })).toBeEnabled();
  });
});
