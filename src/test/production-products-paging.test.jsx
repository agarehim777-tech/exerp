import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

// PostgREST caps every response at 1000 rows. The production form must still offer products and
// warehouses past that cap, otherwise a tenant with many of them cannot pick its newest ones.
const TOTAL = 1200;
const MAX_ROWS = 1000;
const products = Array.from({ length: TOTAL }, (_, i) => ({ id: 'p' + i, name: 'Product ' + String(i).padStart(4, '0'), sku: 'SKU' + i }));
const warehouses = Array.from({ length: TOTAL }, (_, i) => ({ id: 'w' + i, name: 'Warehouse ' + String(i).padStart(4, '0') }));
const production_batches = Array.from({ length: 101 }, (_, i) => ({
  id: 'b' + i, batch_no: 'B-' + i, product_id: 'p0', quantity: 1, total_cost: 1, unit_cost: 1,
  completed_at: '2026-11-01T00:00:00Z',
}));
const tables = { products, warehouses, production_batches };

vi.mock('../auth/AuthProvider.jsx', () => ({ useAuth: () => ({ activeTenantId: 'tenant-a' }) }));
vi.mock('../shared/hooks/usePermissions.js', () => ({ usePermissions: () => ({ canEdit: () => true }) }));
vi.mock('../integrations/supabase/client', () => ({ supabase: {
  from: table => {
    let from = 0, to = Infinity;
    const chain = {
      select: () => chain, eq: () => chain, order: () => chain,
      range: (start, end) => { from = start; to = end; return chain; },
      then: resolve => {
        const rows = (tables[table] || []).slice(from, Math.min(to + 1, from + MAX_ROWS));
        return Promise.resolve({ data: rows, error: null }).then(resolve);
      },
    };
    return chain;
  },
} }));

import ProductionLedgerPage from '../modules/production/ProductionLedgerPage.jsx';

afterEach(cleanup);

it('offers every active product, past the 1000-row response cap', async () => {
  render(<ProductionLedgerPage />);
  const select = screen.getByLabelText('Hazır məhsul');
  await waitFor(() => expect(select.querySelector('option[value="p' + (TOTAL - 1) + '"]')).not.toBeNull());
  expect(select.querySelectorAll('option[value^="p"]').length).toBe(TOTAL);
});

it('offers every active warehouse, past the 1000-row response cap', async () => {
  render(<ProductionLedgerPage />);
  const select = screen.getByLabelText('Anbar');
  await waitFor(() => expect(select.querySelector('option[value="w' + (TOTAL - 1) + '"]')).not.toBeNull());
  expect(select.querySelectorAll('option[value^="w"]').length).toBe(TOTAL);
});

it('loads older batches and stops offering more on the final page', async () => {
  const { container } = render(<ProductionLedgerPage />);
  const more = await screen.findByRole('button', { name: 'Daha köhnə partiyaları yüklə' });
  expect(container.querySelectorAll('[data-batch-id]')).toHaveLength(100);
  fireEvent.click(more);
  await waitFor(() => expect(container.querySelectorAll('[data-batch-id]')).toHaveLength(101));
  expect(container.querySelector('[data-batch-id="b100"]')).not.toBeNull();
  expect(screen.queryByRole('button', { name: 'Daha köhnə partiyaları yüklə' })).toBeNull();
});
