import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { warehouseHeldStock } from '../shared/lib/warehouseDomain.ts';

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'T' } }) }));
vi.mock('../shared/hooks/usePermissions.js', () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock('./../modules/warehouse/StockAgingPanel.jsx', () => ({ default: () => null }));
const { default: StockPage } = await import('../modules/warehouse/StockPage.jsx');
afterEach(cleanup);

const balances = [
  { warehouse_id: 'W1', product_id: 'P1', sku: 'K-1', qty: 5, on_hand: 5, reserved: 3, problem_qty: 1, product: { name: 'Sonia G5', sku: 'K-1' } },
  { warehouse_id: 'W1', product_id: 'P2', sku: 'K-2', qty: 2, on_hand: 2, reserved: 2, problem_qty: 0, product: { name: 'Rezervdə', sku: 'K-2' } },
  { warehouse_id: 'W2', product_id: 'P1', sku: 'K-1', qty: 0, on_hand: 0, reserved: 0, problem_qty: 0, product: { name: 'Sonia G5', sku: 'K-1' } },
];
const stock = () => ({
  warehouses: [{ id: 'W1', code: 'A', name: 'Əsas' }, { id: 'W2', code: 'B', name: 'Filial' }],
  balances, movements: [], movementsTotal: 0, movementsPage: 0, movementsPageCount: 1, movementsPageSize: 50,
  setMovementsPage: vi.fn(), addMovement: vi.fn(async () => {}), transferStock: vi.fn(), removeWarehouse: vi.fn(),
  updateWarehouse: vi.fn(), createWarehouse: vi.fn(), setReorderPoint: vi.fn(), fetchAllMovements: vi.fn(async () => []),
});

it('refuses to delete a warehouse that still holds stock (its balances would be deleted with it)', () => {
  expect(warehouseHeldStock(balances, 'W1').map((row) => row.product_id)).toEqual(['P1', 'P2']);
  expect(warehouseHeldStock(balances, 'W2')).toEqual([]);
});

it('offers only stock that is free to move in a transfer, with that amount as the limit', () => {
  const { container } = render(<StockPage inventory={stock()} products={[]} />);
  fireEvent.click(screen.getByText('Daxili transfer'));
  fireEvent.change(container.querySelector('select'), { target: { value: 'W1' } });
  fireEvent.focus(screen.getByPlaceholderText('Məhsul adı və ya məhsul kodu yazın'));
  // 5 on hand, 3 reserved, 1 problem: 1 can move. The fully reserved product is not offered.
  fireEvent.click(screen.getByRole('button', { name: 'Sonia G5 1 ədəd köçürülə bilər' }));
  expect(screen.queryByText('Rezervdə')).toBeNull();
  expect(container.querySelector('input[type="number"]').getAttribute('max')).toBe('1');
});

it('keeps the note typed for a stock movement', async () => {
  const inventory = stock();
  render(<StockPage inventory={inventory} products={[]} />);
  fireEvent.click(screen.getByText('Hərəkətlər'));
  fireEvent.change(screen.getByLabelText('Hərəkət qeydi'), { target: { value: 'Sayım fərqi' } });
  expect(/** @type {HTMLInputElement} */ (screen.getByLabelText('Hərəkət qeydi')).value).toBe('Sayım fərqi');
});
