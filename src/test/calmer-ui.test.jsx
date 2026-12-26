import { cleanup, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

// Fewer things shouting at once: no duplicated tile on the dashboard, no "-100%" early in a month, a calm note
// instead of a red error for a standing rule, quiet row delete buttons, no decorative glow on the cards.
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'T1' } }) }));
vi.mock('../shared/hooks/useCashbook.js', () => ({ useCashbook: () => ({ expenses: [], accounts: [], ledgerReady: false }) }));
vi.mock('../shared/hooks/usePermissions.js', () => ({ usePermissions: () => ({ canView: () => true }) }));
import DashboardPage, { revenueTrend } from '../pages/DashboardPage.jsx';

afterEach(cleanup);
const css = (file) => readFileSync(file, 'utf8');

it('describes the revenue trend in words when a percentage would mislead, and colours a fall red', () => {
  expect(revenueTrend({ revenue: 0, previousRevenue: 800, revenueChange: -100 })).toEqual({ trend: 'Bu ay hələ satış yoxdur', trendTone: 'neutral' });
  expect(revenueTrend({ revenue: 500, previousRevenue: 0, revenueChange: 100 })).toEqual({ trend: 'Keçən ay satış yox idi', trendTone: 'neutral' });
  expect(revenueTrend({ revenue: 400, previousRevenue: 800, revenueChange: -50 })).toMatchObject({ trendTone: 'down' });
  expect(revenueTrend({ revenue: 900, previousRevenue: 800, revenueChange: 12.5 })).toMatchObject({ trend: '+12,5% keçən aya', trendTone: 'up' });
});

it('counts pending expenses once, in "Bu gün", and shows three top tiles', () => {
  const view = render(<DashboardPage orders={[]} customers={[]} onOpenPendingExpenses={() => {}} />);
  const labels = [...view.container.querySelectorAll('.metric-card > div:first-child > span')].map((node) => node.textContent);
  expect(labels).toEqual(['Aylıq gəlir', 'Bu ay alış edən', 'Açıq sifariş']);
  expect(view.container.querySelector('.metric-grid.three')).toBeTruthy();
  expect(view.getByText('Bu ay hələ satış yoxdur').className).toBe('metric-trend-neutral');
  expect(view.getByTestId('today-expenses')).toBeTruthy();
});

it('keeps standing notices calm, row deletes quiet and the cards free of decoration', () => {
  expect(readFileSync('src/modules/procurement/ProcurementPage.jsx', 'utf8')).toContain('procurement-page-styles-message-info">\n          Birbaşa PO ödənişi bağlıdır'.replace('\n', readFileSync('src/modules/procurement/ProcurementPage.jsx', 'utf8').includes('\r\n') ? '\r\n' : '\n'));
  const components = css('src/styles/components.css');
  expect(components).toContain('.main :is(table, .ui-table) .ui-button-danger { border-color: var(--border); color: var(--text-secondary); }');
  expect(components).toContain('.main .metric-card::after { display: none; }');
  const responsive = css('src/styles/responsive.css');
  expect(responsive.indexOf('.dashboard-page .mobile-operations { display: none; }')).toBeLessThan(responsive.indexOf('.dashboard-page .mobile-operations { display: grid; }'));
});
