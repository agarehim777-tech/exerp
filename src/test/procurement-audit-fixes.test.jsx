import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getError } from '../modules/procurement/procurementShared.jsx';
import { InvoicesTab } from '../modules/procurement/tabs/InvoicesTab.jsx';
import { PurchaseOrdersTab } from '../modules/procurement/tabs/PurchaseOrdersTab.jsx';

afterEach(cleanup);
const noop = vi.fn();

describe('procurement server errors', () => {
  it('explains server codes in Azerbaijani and keeps unknown messages', () => {
    expect(getError({ message: 'insufficient_funds' })).toBe('Seçilən hesabda kifayət qədər vəsait yoxdur.');
    expect(getError({ message: 'invoice_quantity_exceeds_receipts' })).toBe('Fakturalanan miqdar mədaxil olunan miqdardan çoxdur.');
    expect(getError({ message: 'accounting_period_locked' })).toBe('Bu tarix bağlanmış mühasibat dövrünə düşür.');
    expect(getError({ code: '23503', message: 'update or delete on table "vendors" violates foreign key constraint' }))
      .toBe('Bu qeyd başqa sənədlərdə istifadə olunur, ona görə silinə bilməz.');
    expect(getError({ message: 'Şəbəkə xətası' })).toBe('Şəbəkə xətası');
    expect(getError(null)).toBe('Əməliyyat tamamlanmadı');
  });
});

function rowActions(text) {
  const row = screen.getByText(text).closest('tr');
  return within(/** @type {HTMLElement} */ (row)).queryAllByRole('button').map((button) => button.getAttribute('title') || button.textContent?.trim());
}

describe('invoice row actions', () => {
  const invoices = ['open', 'paid', 'cancelled'].map((key) => ({
    id: key, invoice_number: `INV-${key}`, status: key === 'open' ? 'exception' : key, currency: 'AZN', vendors: { name: 'Təchizatçı' },
  }));

  it('offers matching and editing only while the invoice is open', () => {
    render(<InvoicesTab form={{ po_id: '', invoice_number: '', invoice_date: '', due_date: '', currency: 'AZN', match_notes: '' }}
      setForm={noop} draftLines={[]} setDraftLines={noop} editingId={null} poOptions={[]} invoices={invoices}
      invoiceLinesByInvoice={new Map()} poLines={[]} invoiceTotals={new Map()} matchRows={{}} expandedInvoice={null}
      setExpandedInvoice={noop} onSubmit={noop} onCancel={noop} onEdit={noop} onDelete={noop} onMatch={noop}
      onApprove={noop} onPaid={noop} onCancelInvoice={noop} saving={false} />);
    expect(rowActions('INV-open')).toContain('Uyğunlaşdır');
    // A cancelled invoice went back to "Uyğundur" (payable) after matching or editing.
    expect(rowActions('INV-cancelled')).not.toContain('Uyğunlaşdır');
    expect(rowActions('INV-paid')).not.toContain('Uyğunlaşdır');
    const editCancelled = within(/** @type {HTMLElement} */ (screen.getByText('INV-cancelled').closest('tr')))
      .getAllByRole('button').find((button) => button.textContent?.trim() === 'Düzəliş');
    expect(/** @type {HTMLButtonElement} */ (editCancelled).disabled).toBe(true);
  });
});

describe('purchase order row actions', () => {
  it('does not offer cancelling an order that is fully received', () => {
    const purchaseOrders = ['approved', 'partial', 'received'].map((status) => ({
      id: status, po_number: `PO-${status}`, status, currency: 'AZN', vendors: { name: 'Təchizatçı' },
    }));
    render(<PurchaseOrdersTab vendors={[]} products={[]} purchaseOrders={purchaseOrders} allPurchaseOrders={purchaseOrders}
      linesByPo={new Map()} poMetrics={new Map()} paymentByPo={new Map()} poPayments={[]} poPaymentsAvailable={false}
      acceptedByLine={new Map()} invoicedByLine={new Map()} expandedPo={null} setExpandedPo={noop}
      form={{}} setForm={noop} draftLines={[]} setDraftLines={noop} setProductOnLine={noop} editingPoId={null}
      paymentPoId={null} paymentForm={{}} setPaymentForm={noop} editingPaymentId={null} onPaymentOpen={noop}
      onPaymentEdit={noop} onPaymentSubmit={noop} onPaymentDelete={noop} onSubmit={noop} onCancel={noop}
      onEdit={noop} onDelete={noop} onApprove={noop} onCancelPo={noop} onClose={noop} onReceive={noop}
      onInvoice={noop} saving={false} />);
    expect(rowActions('PO-approved')).toContain('Ləğv');
    expect(rowActions('PO-partial')).toContain('Ləğv');
    expect(rowActions('PO-received')).not.toContain('Ləğv');
    expect(rowActions('PO-received')).toContain('Bağla');
  });
});
