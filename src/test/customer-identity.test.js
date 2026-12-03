import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { dbCustomerToLegacy, dbOrderToLegacy } from '../shared/adapters/erpShape.js';
import { getCustomerOrders, getCustomerRelatedCredits, isSameCustomer } from '../shared/lib/salesDomain.ts';
import { buildAllCreditRecords } from '../shared/lib/creditRecordHelpers.ts';

// Two customers with the same name kept getting each other's sales, credits and debts because rows were
// matched by FİN or name. Rows that carry a customer id are matched by id; the FİN lives in customers.fin.
const ali1 = dbCustomerToLegacy({ id: 'c1', name: 'Əli Məmmədov', fin: 'AAA1111' });
const ali2 = dbCustomerToLegacy({ id: 'c2', name: 'Əli Məmmədov', fin: 'BBB2222' });
const order = (id, customerId) => dbOrderToLegacy({ id, order_no: id, status: 'confirmed', total: 100, paid_amount: 0,
  order_date: '2026-11-01', customer_id: customerId, customer: { name: 'Əli Məmmədov' },
  credit: { id: `k-${id}`, contract_no: `KR-${id}`, principal: 100, initial_payment: 0, term_months: 2, status: 'draft', installments: [] } });

it('keeps the sales and credits of two customers with the same name apart', () => {
  const orders = [order('SF-1', 'c1'), order('SF-2', 'c2')];
  expect(getCustomerOrders(ali1, orders).map((row) => row.id)).toEqual(['SF-1']);
  expect(getCustomerOrders(ali2, orders).map((row) => row.id)).toEqual(['SF-2']);
  const credits = buildAllCreditRecords(orders, []);
  expect(getCustomerRelatedCredits(ali1, credits).map((credit) => credit.orderId)).toEqual(['SF-1']);
});

it('still matches older rows without a customer id by FİN or name', () => {
  expect(isSameCustomer(ali1, { customer: 'Əli Məmmədov' })).toBe(true);
  expect(isSameCustomer(ali1, { fin: 'AAA1111', customer: 'Başqa' })).toBe(true);
  expect(isSameCustomer(ali1, { customer: 'Vəli' })).toBe(false);
});

it('reads the FİN from customers.fin first', () => {
  expect(dbCustomerToLegacy({ id: 'c3', name: 'X', fin: 'FIN1234', notes: '__crm_meta__:{"fin_code":"OLD0000"}' }).fin_code).toBe('FIN1234');
  const hook = readFileSync('src/shared/hooks/useCustomers.js', 'utf8');
  expect(hook).toContain("fin: String(fin_code || '').trim().toUpperCase() || null,");
  expect(hook).toContain('fin_code: customer.fin || meta.fin_code ||');
  expect(hook).toContain(".is('archived_at', null)");
  expect(hook).toContain("supabase.rpc('remove_customer', { _customer_id: id })");
});
