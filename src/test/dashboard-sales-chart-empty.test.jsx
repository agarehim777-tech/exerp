import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

// With no sales in the last five months the chart said "0 ₼" five times over empty bars, which looked broken.
// It now explains that there are no sales; with sales it still draws the bars.
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'T1' } }) }));
vi.mock('../shared/hooks/useCashbook.js', () => ({ useCashbook: () => ({ expenses: [], accounts: [], transactions: [] }) }));
import DashboardPage from '../pages/DashboardPage.jsx';

afterEach(cleanup);

it('explains an empty five-month sales chart instead of drawing zero bars', () => {
  const view = render(<DashboardPage orders={[]} customers={[]} onOpenPendingExpenses={() => {}} />);
  expect(view.getByTestId('sales-chart-empty')).toHaveTextContent('Son 5 ayda satış yoxdur');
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
  expect(view.container.querySelectorAll('.bar-visual rect[height="0"]')).toHaveLength(4);
  expect(view.container.querySelectorAll('.trend-values tbody tr')).toHaveLength(5);
});

it('uses one product name and keeps the assistant button off the side menu', () => {
  expect(readFileSync('src/components/AppShell.jsx', 'utf8')).toContain('<div className="brand-name">Expert ERP</div>');
  expect(readFileSync('index.html', 'utf8')).toContain('<title>Expert ERP — Çoxşirkətli ERP və CRM platforması</title>');
  for (const file of ['src/modules/assistant/AssistantLauncher.jsx', 'src/modules/assistant/FloatingAssistant.jsx']) {
    const source = readFileSync(file, 'utf8');
    expect(source).toMatch(/\.floating-assistant \{\s*position: fixed;\s*right: 16px;/);
  }
});
