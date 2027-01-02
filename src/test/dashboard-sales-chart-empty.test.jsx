import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// With no sales in the last months the chart said "0 ₼" over empty bars, which looked broken.
// It now explains that there are no sales; with sales it still draws the bars.
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'T1' } }) }));
vi.mock('../shared/hooks/useCashbook.js', () => ({ useCashbook: () => ({ expenses: [], accounts: [], transactions: [] }) }));
const history = vi.hoisted(() => ({ result: { data: [], error: null }, reads: 0 }));
vi.mock('../services/readAllRows.js', () => ({ readAllRows: async () => { history.reads += 1; return history.result; } }));
import DashboardPage from '../pages/DashboardPage.jsx';

afterEach(cleanup);

it('explains an empty sales chart instead of drawing zero bars', () => {
  const view = render(<DashboardPage orders={[]} customers={[]} onOpenPendingExpenses={() => {}} />);
  expect(view.getByTestId('sales-chart-empty')).toHaveTextContent('Son 12 ayda satış yoxdur');
  expect(view.queryByLabelText('Aylıq satış qrafiki')).toBeNull();
});

it('says the sales are loading instead of "no sales" before the orders arrive', () => {
  const view = render(<DashboardPage orders={[]} customers={[]} ordersLoaded={false} onOpenPendingExpenses={() => {}} />);
  expect(view.getByTestId('sales-chart-loading')).toHaveTextContent('Satış məlumatları yüklənir');
  expect(view.queryByTestId('sales-chart-empty')).toBeNull();
});

it('draws the bars once there is a sale', () => {
  const today = new Date().toISOString().slice(0, 10);
  const view = render(<DashboardPage orders={[{ id: 'O1', order_date: today, total: 1200, status: 'confirmed' }]}
    customers={[]} onOpenPendingExpenses={() => {}} />);
  expect(view.queryByTestId('sales-chart-empty')).toBeNull();
  expect(view.getByLabelText('Aylıq satış qrafiki')).toBeTruthy();
  expect(view.container.querySelectorAll('.sales-trend-month')).toHaveLength(12);
  expect(view.container.querySelectorAll('.trend-values tbody tr')).toHaveLength(12);
  expect(history.reads).toBe(0);

  // The figures follow the month in focus, arrows move between months, and leaving returns to the current month.
  /** @type {NodeListOf<HTMLButtonElement>} */
  const bars = view.container.querySelectorAll('.sales-trend-month');
  expect(view.getByTestId('sales-trend-amount')).toHaveTextContent('1.200,00 ₼');
  bars[11].focus();
  fireEvent.keyDown(bars[11], { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(bars[10]);
  expect(view.getByTestId('sales-trend-amount')).toHaveTextContent('0,00 ₼');
  fireEvent.blur(bars[10]);
  expect(view.getByTestId('sales-trend-amount')).toHaveTextContent('1.200,00 ₼');
});

it('reads the months from the database when only the newest sales are in memory', async () => {
  const today = new Date().toISOString().slice(0, 10);
  history.result = { data: [{ order_date: today, total: 1200 }, { order_date: today, total: 300 }], error: null };
  const props = { orders: [{ id: 'O1', order_date: today, total: 1200, status: 'confirmed' }], customers: [], hasMoreOrders: true, onOpenPendingExpenses: () => {} };
  const view = render(<DashboardPage {...props} />);
  expect(view.getByTestId('sales-chart-loading')).toBeTruthy();
  await waitFor(() => expect(view.getByTestId('sales-trend-amount')).toHaveTextContent('1.500,00 ₼'));
  // The revenue card above counts the same sales as the chart.
  expect(view.getByText('Aylıq gəlir').closest('.metric-card')).toHaveTextContent('1.500,00 ₼');
  view.unmount();

  history.result = { data: null, error: new Error('offline') };
  const failed = render(<DashboardPage {...props} />);
  await waitFor(() => expect(failed.getByTestId('sales-chart-error')).toHaveTextContent('Aylıq satışlar yüklənmədi'));
});

it('uses one product name and keeps the assistant button off the side menu', () => {
  expect(readFileSync('src/components/AppShell.jsx', 'utf8')).toContain('<div className="brand-name">Expert ERP</div>');
  expect(readFileSync('index.html', 'utf8')).toContain('<title>Expert ERP — Çoxşirkətli ERP və CRM platforması</title>');
  const app = readFileSync('src/App.jsx', 'utf8');
  expect(app.slice(app.indexOf('<Topbar'), app.indexOf('</Topbar>'))).toContain('<FloatingAssistant');
  expect(readFileSync('src/modules/assistant/FloatingAssistant.jsx', 'utf8'))
    .toMatch(/\.floating-assistant \{\s*position: fixed;\s*right: 16px;/);
});
