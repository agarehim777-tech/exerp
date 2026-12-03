import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { createProductCatalogActions } from '../shared/state/productCatalogActions.js';
import { productCreateError, productRemovalError, productRemovalMessage } from '../modules/warehouse/productRemoval.ts';

// "Sil" used to remove the product on screen first and then fail in the database, so the product came back on
// reload. Now the server decides first (remove_product) and the screen follows its answer.
function setup(deleteDbProduct) {
  const product = { id: 'p1', sku: 'K-1', name: 'Sonia G5' };
  let state = { products: [product], stock: [{ product: 'Sonia G5' }], warehouseStock: { w1: [{ product: 'Sonia G5' }] } };
  const notify = vi.fn();
  const actions = createProductCatalogActions({
    activeTenantId: 't1', appConfirm: async () => true, auditCurrentState: (next) => next,
    dbProducts: [{ id: 'p1', sku: 'K-1' }], deleteDbProduct, ensureStockItemSerials: () => {}, normalize: (v) => v,
    notify, removeDbProductImage: vi.fn(), requirePermission: () => true, setModal: vi.fn(),
    setState: (update) => { state = typeof update === 'function' ? update(state) : update; }, state,
    updateDbProduct: vi.fn(), uploadDbProductImage: vi.fn(),
  });
  return { actions, notify, getState: () => state };
}

it('keeps the product on screen when the server refuses because stock remains', async () => {
  const { actions, notify, getState } = setup(vi.fn().mockRejectedValue(new Error('product_has_stock')));
  await actions.deleteProduct('p1');
  expect(getState().products).toHaveLength(1);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('anbarda qalığı'), 'warning');
});

it('removes an archived product from the screen and says it was archived', async () => {
  const { actions, notify, getState } = setup(vi.fn().mockResolvedValue('archived'));
  await actions.deleteProduct('p1');
  expect(getState().products).toEqual([]);
  expect(getState().warehouseStock.w1).toEqual([]);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining('arxivə köçürüldü'));
});

it('words every outcome in Azerbaijani', () => {
  expect(productRemovalMessage('deleted', 'Un')).toBe('Un silindi.');
  expect(productRemovalMessage('archived', 'Un')).toMatch(/^Un arxivə köçürüldü/);
  expect(productRemovalError({ message: 'permission_denied' }, 'Un')).toBe('Un silinmədi: anbar redaktə icazəsi tələb olunur.');
  expect(productCreateError({ message: 'duplicate key value violates unique constraint "products_tenant_sku_uniq"' })).toMatch(/arxivdəki/);
  expect(productCreateError({ message: 'başqa xəta' })).toBeNull();
});

it('lists only active products and hides balance rows of archived ones', () => {
  expect(readFileSync('src/shared/hooks/useProducts.js', 'utf8')).toContain(".eq('is_active', true)");
  expect(readFileSync('src/shared/hooks/useProducts.js', 'utf8')).toContain("supabase.rpc('remove_product', { _product_id: id })");
  const stock = readFileSync('src/shared/hooks/useStock.js', 'utf8');
  expect(stock).toContain('product:products(id,name,sku,unit,price,minimum_stock,is_active)');
  expect(stock).toContain('data.balances.filter(isListedBalance).map(normalizeBalance)');
});
