import { readFileSync } from 'node:fs';
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { dbOrderToLegacy } from '../shared/adapters/erpShape.js';
import { useFinanceViews } from '../shared/selectors/financeViews.js';
import { isCancelledOrder } from '../shared/lib/salesDomain.ts';
import { buildCustomerScore } from '../modules/crm/customer360Analytics.js';

// Cancelled sales stay visible in the sales list, but they are no invoice, receivable, revenue or report line;
// and server order lines keep their price (they showed 0 ₼ in "Məhsullar üzrə satışlar" and the reports).
const serverOrder = (id, status) => ({
  id, order_no: id, status, total: 800, paid_amount: 0, order_date: '2026-11-23', customer: { name: 'Məhəmməd' },
  items: [{ id: `${id}-1`, description: 'Sonia G5', qty: 1, unit_price: 800, line_total: 800 }],
});

it('keeps the unit price of server order lines where order screens read it', () => {
  const [line] = dbOrderToLegacy(serverOrder('SF-1', 'confirmed')).productLines;
  expect(line).toMatchObject({ product: 'Sonia G5', qty: 1, price: 800, unitPrice: 800, total: 800 });
});

it('recognises cancelled orders from the server and from older local rows', () => {
  expect(isCancelledOrder({ status: 'cancelled' })).toBe(true);
  expect(isCancelledOrder(dbOrderToLegacy(serverOrder('SF-2', 'cancelled')))).toBe(true);
  expect(isCancelledOrder({ status: 'Ləğv edilib' })).toBe(true);
  expect(isCancelledOrder({ status: 'Təhvil verilib' })).toBe(false);
});

it('leaves cancelled sales out of invoices and receivables', () => {
  const orders = [dbOrderToLegacy(serverOrder('SF-3', 'confirmed')), dbOrderToLegacy(serverOrder('SF-4', 'cancelled'))];
  const state = { orders, customers: [{ name: 'Məhəmməd' }], vendors: [], purchaseOrders: [], expenses: [], stock: [], employees: [], settings: {}, invoiceSettings: {} };
  const { result } = renderHook(() => useFinanceViews({ state, creditRecords: [] }));
  expect(result.current.invoiceRows.map((row) => row.orderId)).toEqual(['SF-3']);
  expect(result.current.receivableRows.flatMap((row) => row.orderIds || [])).not.toContain('SF-4');
});

it('counts no revenue for a cancelled sale in Customer 360', () => {
  const score = buildCustomerScore({ orders: [{ total: 800, status: 'confirmed' }, { total: 500, status: 'cancelled' }] });
  expect(score.revenue).toBe(800);
});

it('leaves cancelled sales out of the reports page', () => {
  const source = readFileSync('src/modules/reports/ReportsPage.jsx', 'utf8');
  expect(source).toMatch(/orders\.filter\(\s*\(row\) =>\s*!isCancelledOrder\(row\) &&/);
});
