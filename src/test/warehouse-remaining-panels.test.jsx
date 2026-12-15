import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), confirm: vi.fn(), save: vi.fn(), remove: vi.fn(), rows: [] }));
vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeTenantId: 'T' }) }));
vi.mock('../shared/ui/dialogService.js', () => ({ appConfirm: mocks.confirm }));
vi.mock('../integrations/supabase/client', () => ({ supabase: {
  from: () => {
    const query = { select: () => query, eq: () => query, order: () => Promise.resolve({ data: mocks.rows, error: null }) };
    return query;
  },
  rpc: mocks.rpc,
} }));
vi.mock('../shared/hooks/useInventoryUnits.js', () => ({ useInventoryUnits: () => ({
  units: [{ id: 'U1', warehouse_id: 'W1', product_id: 'P1', imei: '3500', quantity: 1, unit_cost: 5, status: 'written_off', expiry_date: '2027-03-01' }],
  loading: false, error: null, save: mocks.save, remove: mocks.remove,
}) }));
vi.mock('../components/ProductSearchSelect.jsx', () => ({ default: () => null }));

const { default: ProductReturnsPanel } = await import('../modules/warehouse/ProductReturnsPanel.jsx');
const { InventoryUnitsPanel } = await import('../modules/warehouse/InventoryUnitsPanel.jsx');
afterEach(cleanup);
beforeEach(() => { vi.clearAllMocks(); mocks.rows = []; mocks.rpc.mockResolvedValue({ error: null }); });

const warehouses = [{ id: 'W1', name: 'Əsas', is_active: true }];
const product = { id: 'P1', name: 'Sonia G5' };

function fillWriteOff(container) {
  const [warehouse, disposition] = container.querySelectorAll('select');
  fireEvent.change(warehouse, { target: { value: 'W1' } });
  fireEvent.change(disposition, { target: { value: 'write_off' } });
  fireEvent.change(screen.getByPlaceholderText('Zədə, nasazlıq və ya silinmə səbəbi'), { target: { value: 'Sınıb' } });
}

describe('problem stock and write-off', () => {
  it('asks before a write-off and does nothing when it is declined', async () => {
    mocks.confirm.mockResolvedValue(false);
    const { container } = render(<ProductReturnsPanel product={product} warehouses={warehouses} />);
    fillWriteOff(container);
    fireEvent.click(screen.getByRole('button', { name: 'Məhsulu sil' }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith(expect.stringMatching(/geri qaytarılmır/), { danger: true }));
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('writes off after confirmation and explains a server refusal in Azerbaijani', async () => {
    mocks.confirm.mockResolvedValue(true);
    mocks.rpc.mockResolvedValue({ error: { message: 'permission_denied' } });
    const { container } = render(<ProductReturnsPanel product={product} warehouses={warehouses} />);
    fillWriteOff(container);
    fireEvent.click(screen.getByRole('button', { name: 'Məhsulu sil' }));
    await waitFor(() => expect(screen.getByText('Anbar əməliyyatı üçün icazəniz yoxdur.')).toBeTruthy());
    expect(mocks.rpc).toHaveBeenCalledWith('record_problem_stock_action', expect.objectContaining({ _action: 'write_off', _quantity: 1 }));
  });

  it('moves stock to problem stock without asking', async () => {
    const { container } = render(<ProductReturnsPanel product={product} warehouses={warehouses} />);
    fireEvent.change(container.querySelector('select'), { target: { value: 'W1' } });
    fireEvent.change(screen.getByPlaceholderText('Zədə, nasazlıq və ya silinmə səbəbi'), { target: { value: 'Ekran' } });
    fireEvent.click(screen.getByRole('button', { name: 'Problemli stoka keçir' }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('record_problem_stock_action', expect.objectContaining({ _action: 'problem' })));
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});

describe('serial, batch and location register', () => {
  it('shows statuses in Azerbaijani while keeping the stored code', () => {
    render(<InventoryUnitsPanel warehouses={warehouses} products={[{ id: 'P1', name: 'Sonia G5', sku: 'K-1' }]} />);
    expect(screen.getByText('Silinib')).toBeTruthy();
    expect(screen.queryByText('written_off')).toBeNull();
    fireEvent.click(screen.getByTitle('Redaktə et'));
    const status = /** @type {HTMLSelectElement} */ ([...document.querySelectorAll('select')].at(-1));
    expect(status.value).toBe('written_off');
    expect([...status.options].map((option) => option.textContent)).toContain('Satışa uyğun');
  });

  it('keeps the form open and shows why a save failed', async () => {
    mocks.save.mockRejectedValue(new Error('duplicate key value'));
    render(<InventoryUnitsPanel warehouses={warehouses} products={[{ id: 'P1', name: 'Sonia G5', sku: 'K-1' }]} />);
    fireEvent.click(screen.getByTitle('Redaktə et'));
    fireEvent.click(screen.getByRole('button', { name: /Saxla/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Saxlanılmadı: duplicate key value/));
    expect(screen.getByText('Stok vahidini redaktə et')).toBeTruthy();
  });
});
