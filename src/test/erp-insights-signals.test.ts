import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { buildInsights, buildSignals, money } from '../../supabase/functions/erp-insights/signals.ts';
import { readSignalRows } from '../../supabase/functions/erp-insights/readSignalRows.ts';

// AI Tövsiyələr counted installments of cancelled and closed credits as late debt (12.052 ₼ from "8 kredit"
// while Kreditlər showed 0 overdue) and printed money as "12,052.00 ₼". Only live credits and active products
// count now, late installments are grouped per credit and money reads like the rest of the app.
const TODAY = '2026-12-03';
const installment = (contract: string, status: string, extra: Record<string, unknown> = {}) => ({
  due_date: '2026-11-01', principal_due: 100, principal_paid: 0, penalty_due: 0, penalty_paid: 0, status: 'overdue',
  credit: { contract_no: contract, status, customer: { name: 'Müştəri' } }, ...extra,
});
const signals = (rows: { balances?: any[]; installments?: any[] }) => buildSignals({
  balances: { data: rows.balances || [] }, installments: { data: rows.installments || [] },
  openOrders: { data: [] }, openPos: { data: [] }, invoices: { data: [] }, today: TODAY, from: '2026-11-03',
});

it('counts only late installments of live credits, grouped per credit', () => {
  const result = signals({ installments: [
    installment('KR-1', 'active'), installment('KR-1', 'active', { due_date: '2026-10-01' }),
    installment('KR-2', 'overdue', { principal_paid: 40 }),
    installment('KR-3', 'cancelled'), installment('KR-4', 'closed'), installment('KR-5', 'draft'),
    installment('KR-6', 'active', { status: 'waived' }), installment('KR-7', 'active', { status: 'paid' }),
    installment('KR-8', 'active', { due_date: TODAY }),
  ] });
  expect(result.overdueCreditTotal).toBe(260);
  expect(result.overdueCreditCount).toBe(2);
  expect(buildInsights(result, new Set())[0].detail).toBe('2 kredit üzrə ümumilikdə 260,00 ₼ gecikmiş borc var.');
});

it('reports no credit risk when only cancelled credits have open installments', () => {
  const result = signals({ installments: Array.from({ length: 8 }, (_, i) => installment(`KR-${i}`, 'cancelled', { principal_due: 1506.5 })) });
  expect(result.overdueCreditTotal).toBe(0);
  expect(buildInsights(result, new Set()).map((insight) => insight.key)).toEqual(['operations-stable']);
});

it('ignores deactivated products in low stock', () => {
  const row = (name: string, isActive: boolean) => ({ on_hand: 1, reserved: 0, problem_qty: 0, minimum_level: 5,
    product: { name, sku: name, minimum_stock: 5, is_active: isActive } });
  const result = signals({ balances: [row('Sonia G5', true), row('Silinmiş', false), { on_hand: 0, minimum_level: 3, product: null }] });
  expect(result.lowStock.map((item) => item.product)).toEqual(['Sonia G5']);
});

it('formats money like the app', () => {
  expect(money(12052)).toBe('12.052,00 ₼');
  expect(money(1234567.891)).toBe('1.234.567,89 ₼');
  expect(money(-5.5)).toBe('-5,50 ₼');
  expect(money(0)).toBe('0,00 ₼');
});

it('asks the database for live credits and active products only', () => {
  const source = readFileSync('supabase/functions/erp-insights/index.ts', 'utf8');
  expect(source).toContain('credit:credit_contracts!inner(contract_no,status,customer:customers(name))');
  expect(source).toContain('.in("credit.status", LIVE_CREDIT_STATUSES)');
  expect(source).toContain('product:products!inner(name,sku,price,minimum_stock,is_active)');
  expect(source).toContain('.eq("product.is_active", true)');
  expect(source).not.toMatch(/toLocaleString\(/);
});

it('speaks Azerbaijani in every recommendation', () => {
  const result = buildSignals({
    balances: { data: [{ on_hand: 0, minimum_level: 2, product: { name: 'Un', is_active: true } }] },
    installments: { data: [installment('KR-1', 'active')] },
    openOrders: { data: [{ order_no: 'SF-1' }] }, openPos: { data: [{ po_number: 'AS-1' }] },
    invoices: { data: [{ invoice_no: 'F-1', due_date: '2026-11-01', total: 50, paid_amount: 0 }] }, today: TODAY, from: '2026-11-03',
  });
  const text = buildInsights(result, new Set()).flatMap((insight) => [insight.title, insight.detail, insight.action, insight.impact]).join(' ');
  expect(text).not.toMatch(/\b(PO|Vendor\w*|SKU)\b/);
});

it('uses exact counts and separates invoice currencies independently of sample size', () => {
  const result = buildSignals({
    balances: { data: Array.from({ length: 30 }, (_, i) => ({
      product_id: i, on_hand: 0, minimum_level: 1, product: { name: String(i) },
    })) },
    installments: { data: [] },
    openOrders: { data: Array.from({ length: 25 }, () => ({})), count: 90 },
    openPos: { data: [{}], count: 74 },
    invoices: { data: [
      { currency: 'AZN', total: 100, due_date: '2026-11-01' },
      { currency: 'USD', total: 50, due_date: '2026-11-02' },
    ] },
    today: TODAY, from: '2026-11-03',
  });
  expect(result).toMatchObject({ lowStockCount: 30, openOrderCount: 90, openPurchaseOrderCount: 74, overdueInvoiceCount: 2 });
  expect(result.openOrders).toHaveLength(20);
  expect(result.overdueInvoiceTotals).toEqual([{ currency: 'AZN', amount: 100 }, { currency: 'USD', amount: 50 }]);
  expect(buildInsights(result, new Set()).find(row => row.key === 'open-sales-orders')?.impact).toBe('90 açıq sifariş');
});

it('loads every page and reports an unexpectedly empty page as an error', async () => {
  const rows = Array.from({ length: 1030 }, (_, index) => index);
  const all = await readSignalRows(async (start, end) => ({ data: rows.slice(start, end + 1), count: rows.length, error: null }));
  expect(all).toEqual({ data: rows, error: null });
  const incomplete = await readSignalRows(async () => ({ data: [], count: 10, error: null }));
  expect(incomplete).toMatchObject({ data: null, error: expect.any(Error) });
});
