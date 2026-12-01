import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { navItems } from '../data.js';
import { money } from '../services/format.js';

// Style rules from the 2026-12-01 pass: one money format, colour only where an amount means something,
// green for good and red for bad, menu names that match their pages, labelled date filters.
const source = (file) => readFileSync(file, 'utf8');

it('prints money with two decimals everywhere, as the cashbook does', () => {
  expect(money(170)).toBe('170,00 ₼');
  expect(money(0)).toBe('0,00 ₼');
});

it('colours an outflow, an overdue total or a paid amount only when it is not zero', () => {
  expect(source('src/modules/finance/CashbookPage.jsx')).toContain('Number(totals?.outflow) > 0 ? "amount-due" : ""');
  expect(source('src/modules/finance/SalesInvoicesPage.jsx')).toContain('Number(totals.overdue) > 0 ? "amount-due" : ""');
  expect(source('src/modules/sales/SalesOrdersPage.jsx')).toContain("Number(order.paid_amount) > 0 ? 'amount-positive' : ''");
});

it('shows healthy checks and good attendance in green, not red', () => {
  const reconciliation = source('src/modules/admin/DataReconciliationPage.jsx');
  expect(reconciliation).toContain("healthy ? 'amount-positive' : 'amount-due'");
  expect(reconciliation).toContain("(ok ? 'amount-positive' : 'amount-due')");
  expect(source('src/modules/hr/HrOperationsPanel.jsx')).toContain("rate >= 90 ? 'amount-positive' : 'amount-due'");
});

it('names menu items like the pages they open and labels the sales date filters', () => {
  const label = (id) => navItems.find((item) => item.id === id)?.label;
  expect(label('sales')).toBe('Satışlar');
  expect(label('settings')).toBe('Tənzimləmələr');
  const sales = source('src/modules/sales/SalesOrdersPage.jsx');
  expect(sales).toContain('<label className="toolbar-date-filter"><span>Başlanğıc</span>');
  expect(sales).toContain('<label className="toolbar-date-filter"><span>Son</span>');
});

it('keeps one logout on desktop: the sidebar copy is only for phones and tablets', () => {
  const css = source('src/styles/responsive.css');
  expect(css).toMatch(/^\.sidebar-logout,\s*\.sidebar \.admin-card \{ display: none; \}/m);
  // The hide rule comes before the media blocks, so the phone/tablet rule below wins.
  expect(css.indexOf('.sidebar .admin-card { display: none; }')).toBeLessThan(css.indexOf('@media (max-width: 900px)'));
  expect(css).toMatch(/@media \(max-width: 900px\) \{\s*\.sidebar-logout, \.sidebar \.admin-card \{ display: flex; \}/);
});
