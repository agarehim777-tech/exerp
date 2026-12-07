import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeTenantId: 'T' }) }));
vi.mock('../modules/warehouse/ProductReturnsPanel.jsx', () => ({ default: () => null }));
const { Product360Modal } = await import('../modules/warehouse/ProductBalancesPage.jsx');
afterEach(cleanup);

const product = { id: 'P1', name: 'Sonia G5', sku: 'K-1', salePrice: 10 };
// As useStock normalizes them: in/out carry an absolute qty.
const movements = [
  { id: 'm1', product_id: 'P1', move_type: 'in', qty: 10, unit_cost: 4, created_at: '2026-12-01T08:00:00Z' },
  { id: 'm2', product_id: 'P1', move_type: 'out', qty: 3, unit_cost: 4, created_at: '2026-12-02T08:00:00Z' },
];
const modal = (props = {}) => render(<Product360Modal product={product} warehouses={[]} warehouseStock={{}} inventoryBalances={[]}
  purchaseOrders={[]} orders={[]} movements={movements} loadingMovements={false} reservations={[]} receiptLinks={{}}
  loadingLinks={false} linksError={false} onClose={vi.fn()} onEdit={vi.fn()} onOpenOrder={vi.fn()} onOpenProcurement={vi.fn()} {...props} />);

it('shows issues as minus in the product stock history', () => {
  modal();
  fireEvent.click(screen.getByRole('tab', { name: /Stok 360/ }));
  const cells = screen.getAllByRole('cell').map((cell) => cell.textContent);
  expect(cells).toContain('+10');
  expect(cells).toContain('-3');
});

it('says the reservations did not load instead of claiming there are none', () => {
  modal({ linksError: true });
  fireEvent.click(screen.getByRole('tab', { name: /Rezervlər/ }));
  expect(screen.getByRole('alert').textContent).toMatch(/Rezervlər yüklənmədi/);
  expect(screen.queryByText('Bu məhsul üzrə aktiv rezerv yoxdur.')).toBeNull();
});
