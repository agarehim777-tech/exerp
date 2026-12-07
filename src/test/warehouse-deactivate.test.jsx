import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultWarehouseId, isWarehouseActive, selectableWarehouses } from '../shared/lib/warehouseDomain.ts';

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeMembership: { tenant_id: 'T' } }) }));
vi.mock('../shared/hooks/usePermissions.js', () => ({ usePermissions: () => ({ isAdmin: true }) }));
vi.mock('./../modules/warehouse/StockAgingPanel.jsx', () => ({ default: () => null }));
vi.mock('../shared/ui/dialogService.js', () => ({ appConfirm: vi.fn(async () => true) }));
const { default: StockPage } = await import('../modules/warehouse/StockPage.jsx');
afterEach(cleanup);

const warehouses = [
  { id: 'W1', code: 'A', name: 'Əsas', is_active: false },
  { id: 'W2', code: 'B', name: 'Filial', is_active: true },
  { id: 'W3', code: 'C', name: 'Köhnə', status: 'Passiv' },
];
const stock = () => ({
  warehouses, balances: [], movements: [], movementsTotal: 0, movementsPage: 0, movementsPageCount: 1, movementsPageSize: 50,
  setMovementsPage: vi.fn(), addMovement: vi.fn(), transferStock: vi.fn(), removeWarehouse: vi.fn(),
  updateWarehouse: vi.fn(async () => {}), createWarehouse: vi.fn(), setReorderPoint: vi.fn(), fetchAllMovements: vi.fn(async () => []),
});

describe('inactive warehouses', () => {
  it('are left out of new-document pickers and defaults, except the one a record already uses', () => {
    expect(isWarehouseActive(warehouses[0])).toBe(false);
    expect(isWarehouseActive(warehouses[2])).toBe(false);
    expect(selectableWarehouses(warehouses).map((w) => w.id)).toEqual(['W2']);
    expect(selectableWarehouses(warehouses, 'W1').map((w) => w.id)).toEqual(['W1', 'W2']);
    expect(defaultWarehouseId(warehouses)).toBe('W2');
    expect(defaultWarehouseId([warehouses[0]])).toBe('');
  });

  it('shows the status and lets an admin deactivate or reactivate a warehouse', async () => {
    const inventory = stock();
    render(<StockPage inventory={inventory} products={[]} />);
    const filial = screen.getByText('Filial').closest('tr');
    expect(within(filial).getByText('Aktiv')).toBeTruthy();
    fireEvent.click(within(filial).getByRole('button', { name: 'Deaktiv et' }));
    await waitFor(() => expect(inventory.updateWarehouse).toHaveBeenCalledWith('W2', expect.objectContaining({ code: 'B', name: 'Filial', is_active: false })));
    const esas = screen.getByText('Əsas').closest('tr');
    expect(within(esas).getByText('Passiv')).toBeTruthy();
    fireEvent.click(within(esas).getByRole('button', { name: 'Aktiv et' }));
    await waitFor(() => expect(inventory.updateWarehouse).toHaveBeenCalledWith('W1', expect.objectContaining({ is_active: true })));
  });

  it('keeps manual movements and transfer targets to active warehouses, but lets stock leave an inactive one', () => {
    const { container } = render(<StockPage inventory={stock()} products={[]} />);
    fireEvent.click(screen.getByText('Hərəkətlər'));
    const options = (select) => [...select.querySelectorAll('option')].map((o) => o.textContent);
    expect(options(container.querySelector('form select'))).toEqual(['Anbar seç…', 'Filial']);
    fireEvent.click(screen.getByText('Daxili transfer'));
    const [source, target] = container.querySelectorAll('select');
    expect(options(source)).toEqual(['Seçin…', 'A · Əsas', 'B · Filial', 'C · Köhnə']);
    expect(options(target)).toEqual(['Seçin…', 'B · Filial']);
  });
});
