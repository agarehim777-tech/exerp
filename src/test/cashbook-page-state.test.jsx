import { act, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PageQueryProvider } from '../shared/hooks/usePageQuery.jsx';
const book = vi.hoisted(() => ({
  loading: false, error: null, ledgerReady: true,
  summary: { currencies: [{ currency: 'AZN', balance: 0, inflow: 0, outflow: 0, pending: 0 }] },
  accounts: [], transactions: [], expenses: [], expenseCategories: [], customers: [], employees: [],
  refresh: vi.fn(), balanceOf: () => 0,
}));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'a', role: 'owner' } }) }));
vi.mock('../shared/hooks/useCashbook.js', () => ({ useCashbook: () => book, newTransactionNo: () => 'test' }));
import CashbookPage from '../modules/finance/CashbookPage.jsx';
const View = () => <BrowserRouter><PageQueryProvider scope="a"><CashbookPage /></PageQueryProvider></BrowserRouter>;
beforeEach(() => { book.loading = false; book.error = null; book.refresh.mockClear(); window.history.replaceState(null, '', '/kassa'); });
afterEach(() => window.history.replaceState(null, '', '/'));
it('distinguishes loading/error from a successful empty result and offers retry', () => {
  book.loading = true;
  const view = render(<View />);
  expect(screen.getByRole('status')).toHaveTextContent('yüklənir');
  expect(screen.getByText('Hesab yoxdur.')).not.toBeVisible();
  book.loading = false; book.error = new Error('Connection lost');
  view.rerender(<View />);
  expect(screen.getByRole('alert')).toHaveTextContent('Connection lost');
  fireEvent.click(screen.getByRole('button', { name: 'Yenidən yüklə' }));
  expect(book.refresh).toHaveBeenCalledOnce();
  book.error = null; view.rerender(<View />);
  expect(screen.getByText('Hesab yoxdur.')).toBeVisible();
});
it('keeps an unfinished form through refresh failure', () => {
  const view = render(<View />);
  fireEvent.click(screen.getByRole('button', { name: '+ Yeni kassa' }));
  fireEvent.change(screen.getByPlaceholderText('Hesab adı'), { target: { value: 'Draft account' } });
  book.loading = true; view.rerender(<View />);
  book.loading = false; book.error = new Error('Offline'); view.rerender(<View />);
  book.error = null; view.rerender(<View />);
  expect(screen.getByPlaceholderText('Hesab adı')).toHaveValue('Draft account');
});
it('changes tabs on the latest browser path, not a stale router path', () => {
  window.history.replaceState(null, '', '/satis');
  render(<View />);
  act(() => window.history.pushState(null, '', '/kassa?status=pending'));
  fireEvent.click(screen.getByRole('tab', { name: 'Əməliyyatlar' }));
  expect(window.location.pathname).toBe('/kassa');
  expect(new URLSearchParams(window.location.search).get('tab')).toBe('transactions');
  expect(new URLSearchParams(window.location.search).has('status')).toBe(false);
});
