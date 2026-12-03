import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ORDER_STATUS_LABELS, orderStatusLabel } from '../shared/lib/orderStatus.ts';
import { EXPENSE_STATUS_LABELS, expenseStatusToCode, expenseStatusToLabel } from '../shared/lib/expenseStatus.ts';
import { dbOrderToLegacy } from '../shared/adapters/erpShape.js';
import { buildAllCreditRecords } from '../shared/lib/creditRecordHelpers.ts';

// The same order, expense or credit read differently from screen to screen. Each now has one definition.
const read = (path) => readFileSync(path, 'utf8');

it('names order statuses the same way on every screen', () => {
  expect(orderStatusLabel('shipped')).toBe('Təsdiqlənib');
  expect(orderStatusLabel('delivered')).toBe('Təhvil verilib');
  expect(orderStatusLabel('cancelled')).toBe('Ləğv edilib');
  expect(dbOrderToLegacy({ id: 'o', status: 'draft', total: 1 }).status).toBe(ORDER_STATUS_LABELS.draft);
  for (const file of ['src/modules/sales/SalesOrdersPage.jsx', 'src/modules/sales/OrderDrawer.jsx', 'src/modules/crm/CustomerDrawer.jsx']) {
    expect(read(file), file).toContain('ORDER_STATUS_LABELS');
    expect(read(file), file).not.toMatch(/Təsdiqləndi'|'Təhvil verildi'|'Ləğv edildi'/);
  }
});

it('names expense statuses the same way in Kassa and Hesabatlar', () => {
  for (const code of ['pending', 'approved', 'paid', 'cancelled', 'rejected', 'refund_pending']) {
    expect(expenseStatusToCode(expenseStatusToLabel(code))).toBe(code);
  }
  expect(read('src/services/reportData.js')).toContain('status: expenseStatusToLabel(row.status)');
  const cashbook = read('src/modules/finance/CashbookPage.jsx');
  expect(cashbook).toContain('EXPENSE_STATUS_LABELS[code]');
  expect(cashbook).not.toContain('"Təsdiqləndi"');
  expect(EXPENSE_STATUS_LABELS.refund_pending).toBe('Geri qaytarma gözləyir');
});

it('keeps the sale\'s own due and delivery dates', () => {
  const order = dbOrderToLegacy({ id: 'o', status: 'delivered', total: 10, order_date: '2026-11-01', due_date: '2026-11-15',
    delivery: { delivered_at: '2026-11-05T09:00:00+04:00' } });
  expect(order.dueDate).toBe('2026-11-15');
  expect(order.deliveryDate).toBe('2026-11-05');
  expect(dbOrderToLegacy({ id: 'p', status: 'confirmed', total: 10, order_date: '2026-11-01' }).deliveryDate).toBe('2026-11-01');
});

it('drops a credit cancelled on its own from the live credits', () => {
  const order = (id, status) => dbOrderToLegacy({ id, order_no: id, status: 'confirmed', total: 100, order_date: '2026-11-01',
    customer: { name: 'M' }, credit: { id: `k-${id}`, contract_no: id, principal: 100, initial_payment: 0, term_months: 2,
      start_date: '2026-11-01', status, installments: [] } });
  expect(buildAllCreditRecords([order('A', 'active'), order('B', 'cancelled')], []).map((c) => c.orderId)).toEqual(['A']);
});

it('counts open orders the same way in AI Tövsiyələr as on the dashboard', () => {
  expect(read('supabase/functions/erp-insights/index.ts')).toContain('.not("status", "in", "(delivered,cancelled)")');
  expect(read('src/modules/credits/CreditInitialPayments.jsx')).toContain('.filter((row) => !reversedIds.has(row.id))');
});
