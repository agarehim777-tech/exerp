import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PurchaseOrdersTab } from '../modules/procurement/tabs/PurchaseOrdersTab.jsx';
import { showDate } from '../services/date.js';
import { stockDocumentLabel } from '../shared/lib/warehouseDomain.ts';

it('shows ISO dates the way the rest of the app does and leaves other text alone', () => {
  expect(showDate('2027-02-23')).toBe('23.02.2027');
  expect(showDate('—')).toBe('—');
  expect(showDate(null)).toBe('');
});

it('names the source of a stock movement in words and keeps real document numbers', () => {
  expect(stockDocumentLabel('production_batch')).toBe('İstehsal');
  expect(stockDocumentLabel('stock_reservation')).toBe('Rezerv');
  expect(stockDocumentLabel('GRN-0012')).toBe('GRN-0012');
  expect(stockDocumentLabel(null)).toBe('');
});

it('keeps the two dates of a purchase order on one line', () => {
  const po = { id: 'po', po_number: 'PO-1', order_date: '2026-08-09', expected_date: '2026-08-31', currency: 'AZN', status: 'closed', vendors: { name: 'A' } };
  /** @type {any} */
  const props = { vendors: [], products: [], purchaseOrders: [po], allPurchaseOrders: [po], linesByPo: new Map(), poMetrics: new Map(),
    paymentByPo: new Map(), poPayments: [], draftLines: [], form: {} };
  const { container } = render(<PurchaseOrdersTab {...props} />);
  expect(container.querySelector('.procurement-page-styles-link-cell span').textContent).toBe('09.08.2026\u00a0→\u00a031.08.2026');
});
