import { sellableQty } from '../lib/stockMath.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { normalizeStockMovement } from '../lib/stockMovementNormalization.js';
import { stockBalanceKey } from '../lib/stockBalanceIdentity.js';
import { useTenantRequestScope } from './useTenantRequestScope';
import { postManualStockMovement, receiveStock, transferStock as transferStockCommand } from '../../services/coreOperations.js';
import { describeStockCommandError } from '../lib/stockErrors.js';
import { readInventoryBase, readInventoryValuationMethod, readOpenCostLayers, readStockMovementHistory } from '../../services/inventoryRead.js';
import { formatNumber } from '../../services/format.js';
import { warehouseHeldStock } from '../lib/warehouseDomain.ts';

const MOVEMENT_SELECT = '*, product:products(id,name,sku), warehouse:warehouses(id,name)';
const BALANCE_SELECT = '*, product:products(id,name,sku,unit,price,minimum_stock,is_active), warehouse:warehouses(id,name,code)';
// An archived product (remove_product) has no stock left; its empty balance rows would bring it back as a
// "köhnə məhsul" in the catalog and the stock lists.
const isListedBalance = (row) => row?.product?.is_active !== false;
const DEFAULT_PAGE_SIZE = 50;
export const normalizeBalance = (row) => ({
  ...row,
  qty: Number(row?.on_hand ?? row?.qty ?? row?.quantity ?? 0),
  on_hand: Number(row?.on_hand ?? row?.qty ?? row?.quantity ?? 0),
  reserved: Number(row?.reserved ?? 0),
  problem_qty: Number(row?.problem_qty ?? row?.problemQty ?? 0),
  reorder_point: Number(row?.minimum_level ?? row?.reorder_point ?? row?.product?.minimum_stock ?? 0),
  minimum_level: Number(row?.minimum_level ?? row?.reorder_point ?? row?.product?.minimum_stock ?? 0),
  avg_cost: Number(row?.avg_cost ?? 0),
});
const normalizeMovement = normalizeStockMovement;
export function useStock(tenantId, { movementsPageSize = DEFAULT_PAGE_SIZE } = {}) {
  const { scope, begin } = useTenantRequestScope(tenantId);
  const [loadedScope, setLoadedScope] = useState(null);
  const [movementScope, setMovementScope] = useState(null);
  const loaded = Boolean(tenantId && loadedScope === scope);
  const [warehouses, setWarehouses] = useState([]);
  const [balances, setBalances] = useState([]);
  const [movements, setMovements] = useState([]);
  const [movementsPage, setMovementsPage] = useState(0);
  const [movementsTotal, setMovementsTotal] = useState(0);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [degraded, setDegraded] = useState(null);

  const pageRef = useRef(0);
  pageRef.current = movementsPage;

  // --- Server-side paginated movements ---------------------------------
  const fetchMovements = useCallback(async (page = 0) => {
    if (!tenantId) return;
    const isCurrent = begin('movements');
    setMovementsLoading(true);
    const from = page * movementsPageSize;
    const { data, error: err, count } = await supabase
      .from('stock_movements')
      .select(MOVEMENT_SELECT, { count: 'exact' })
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .range(from, from + movementsPageSize - 1);
    if (!isCurrent()) return;
    if (err) setError(err);
    else {
      setMovements((data || []).map(normalizeMovement));
      setMovementsTotal(count ?? 0);
      setMovementScope(scope);
    }
    setMovementsLoading(false);
  }, [tenantId, movementsPageSize, scope, begin]);

  useEffect(() => { fetchMovements(movementsPage); }, [fetchMovements, movementsPage]);

  /** Dəyərləmə (FIFO/orta) üçün bütün hərəkətləri səhifələnmiş şəkildə yükləyir. */
  const fetchAllMovements = useCallback(async (productId = null) => {
    if (!tenantId) return [];
    const lane = Symbol('movement-history');
    const isCurrent = begin(lane);
    try {
      const rows = await readStockMovementHistory(tenantId, MOVEMENT_SELECT, isCurrent, productId);
      if (!rows || !isCurrent()) throw new Error('Inventory request is no longer current');
      return rows.map(normalizeMovement);
    } catch (err) {
      if (isCurrent()) setError(err);
      throw err;
    } finally {
      scope.requests.delete(lane);
    }
  }, [tenantId, begin, scope]);

  // The valuation report shows its own message when this fails, so it does not set the page error.
  const fetchBookValuation = useCallback(async () => {
    if (!tenantId) return { method: 'average', layers: null };
    const lane = Symbol('book-valuation');
    const isCurrent = begin(lane);
    try {
      const method = await readInventoryValuationMethod(tenantId);
      const layers = method === 'fifo' ? await readOpenCostLayers(tenantId, isCurrent) : null;
      if ((method === 'fifo' && !layers) || !isCurrent()) throw new Error('Inventory request is no longer current');
      return { method, layers };
    } finally {
      scope.requests.delete(lane);
    }
  }, [tenantId, begin, scope]);

  // --- Warehouses + balances -------------------------------------------
  const fetchBase = useCallback(async () => {
    if (!tenantId) return;
    const isCurrent = begin('base');
    setLoading(true);
    try {
      const data = await readInventoryBase(tenantId, BALANCE_SELECT, isCurrent);
      if (!isCurrent() || !data) return;
      setError(null);
      setWarehouses(data.warehouses);
      setBalances(data.balances.filter(isListedBalance).map(normalizeBalance));
      setLoadedScope(scope);
    } catch (error) {
      if (isCurrent()) {
        setError(error);
        setLoadedScope(null);
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [tenantId, scope, begin]);

  useEffect(() => { fetchBase(); }, [fetchBase]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchBase(), fetchMovements(pageRef.current)]);
  }, [fetchBase, fetchMovements]);

  // --- Incremental realtime (fallback: tam refetch) ---------------------
  useEffect(() => {
    if (!tenantId) return undefined;
    const filter = `tenant_id=eq.${tenantId}`;
    const suffix = Math.random().toString(36).slice(2, 10);
    let disposed = false;
    let resyncTimer = null;

    /** İnkremental yeniləmə alınmayanda bütün datanı yenidən çəkir. */
    const fallbackResync = (reason) => {
      if (disposed || resyncTimer) return;
      setDegraded(reason || 'realtime');
      resyncTimer = setTimeout(async () => {
        resyncTimer = null;
        if (disposed) return;
        try {
          await Promise.all([fetchBase(), fetchMovements(pageRef.current)]);
          if (!disposed) setDegraded(null);
        } catch (err) {
          if (!disposed) setError(err);
        }
      }, 400);
    };

    const hydrateMovement = async (id) => {
      if (!id) return null;
      const { data, error: err } = await supabase
        .from('stock_movements').select(MOVEMENT_SELECT).eq('id', id).maybeSingle();
      if (err) throw err;
      return data ? normalizeMovement(data) : null;
    };
    const hydrateBalance = async (identity) => {
      if (!stockBalanceKey(identity) || identity.tenant_id !== tenantId) return null;
      const { data, error: err } = await supabase
        .from('stock_balances').select(BALANCE_SELECT)
        .eq('tenant_id', tenantId)
        .eq('warehouse_id', identity.warehouse_id)
        .eq('product_id', identity.product_id).maybeSingle();
      if (err) throw err;
      return data ? normalizeBalance(data) : null;
    };

    const onMovement = async (payload) => {
      try {
        if (payload.eventType === 'DELETE') {
          const removedId = payload.old?.id;
          if (!removedId) { fallbackResync('movement-delete'); return; }
          setMovements((prev) => prev.filter((row) => row.id !== removedId));
          setMovementsTotal((prev) => Math.max(0, prev - 1));
          return;
        }
        const row = await hydrateMovement(payload.new?.id);
        if (disposed) return;
        if (!row) { fallbackResync('movement-hydrate'); return; }
        if (payload.eventType === 'INSERT') {
          setMovementsTotal((prev) => prev + 1);
          if (pageRef.current !== 0) return;
          setMovements((prev) => (prev.some((item) => item.id === row.id)
            ? prev
            : [row, ...prev].slice(0, movementsPageSize)));
          return;
        }
        setMovements((prev) => (prev.some((item) => item.id === row.id)
          ? prev.map((item) => (item.id === row.id ? row : item))
          : prev));
      } catch {
        fallbackResync('movement-error');
      }
    };

    const onBalance = async (payload) => {
      try {
        if (payload.eventType === 'DELETE') {
          const removedKey = stockBalanceKey(payload.old);
          if (!removedKey) { fallbackResync('balance-delete'); return; }
          setBalances((prev) => prev.filter((row) => stockBalanceKey(row) !== removedKey));
          return;
        }
        const row = await hydrateBalance(payload.new);
        if (disposed) return;
        if (!row) { fallbackResync('balance-hydrate'); return; }
        const key = stockBalanceKey(row);
        if (!isListedBalance(row)) { setBalances((prev) => prev.filter((item) => stockBalanceKey(item) !== key)); return; }
        setBalances((prev) => (prev.some((item) => stockBalanceKey(item) === key)
          ? prev.map((item) => (stockBalanceKey(item) === key ? row : item))
          : [...prev, row]));
      } catch {
        fallbackResync('balance-error');
      }
    };

    const onWarehouse = (payload) => {
      try {
        if (payload.eventType === 'DELETE') {
          setWarehouses((prev) => prev.filter((row) => row.id !== payload.old?.id));
          return;
        }
        const row = payload.new;
        if (!row?.id) { fallbackResync('warehouse-payload'); return; }
        setWarehouses((prev) => {
          const next = prev.some((item) => item.id === row.id)
            ? prev.map((item) => (item.id === row.id ? { ...item, ...row } : item))
            : [...prev, row];
          return next.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'az'));
        });
      } catch {
        fallbackResync('warehouse-error');
      }
    };

    const channel = supabase
      .channel(`stock:${tenantId}:${suffix}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements', filter }, onMovement)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_balances', filter }, onBalance)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'warehouses', filter }, onWarehouse)
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          fallbackResync(`channel-${status.toLowerCase()}`);
        } else if (status === 'SUBSCRIBED') {
          // Bağlantı bərpa olunanda mümkün itmiş event-lər üçün tam sinxronizasiya.
          fallbackResync('channel-resubscribed');
        }
      });

    // Tab yenidən aktivləşəndə / şəbəkə qayıdanda da tam sinxronizasiya.
    const onWake = () => {
      if (document.visibilityState === 'visible') fallbackResync('wake');
    };
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);

    return () => {
      disposed = true;
      if (resyncTimer) clearTimeout(resyncTimer);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
      supabase.removeChannel(channel);
    };
  }, [tenantId, movementsPageSize, fetchBase, fetchMovements]);

  // --- Mutations --------------------------------------------------------
  const createWarehouse = async (payload) => {
    const { error: err } = await supabase.from('warehouses').insert({ ...payload, tenant_id: tenantId });
    if (err) throw err;
    await fetchBase();
  };

  // The stock commands refuse an inactive warehouse on either side (private.assert_stock_scope), so stock
  // left in one could not even be transferred out: an inactive warehouse must be empty.
  const updateWarehouse = async (id, payload) => {
    const current = warehouses.find((warehouse) => warehouse.id === id);
    if (payload.is_active === false && current?.is_active !== false) {
      const held = warehouseHeldStock(balances, id);
      if (held.length) {
        throw new Error(`Anbarda ${held.length} məhsulun qalığı var. Deaktiv etməzdən əvvəl qalığı başqa anbara köçürün.`);
      }
    }
    const { error: err } = await supabase
      .from('warehouses')
      .update({
        code: payload.code,
        name: payload.name,
        address: payload.address || null,
        is_active: payload.is_active !== false,
      })
      .eq('id', id)
      .eq('tenant_id', tenantId);
    if (err) throw err;
    await fetchBase();
  };

  // Stock balances are deleted together with their warehouse (ON DELETE CASCADE), so a warehouse that still
  // holds stock is refused here; one with movement history is refused by the database (stock_movements RESTRICT).
  const removeWarehouse = async (id) => {
    const held = warehouseHeldStock(balances, id);
    if (held.length) {
      throw new Error(`Anbarda ${held.length} məhsulun qalığı var. Əvvəlcə qalığı başqa anbara köçürün.`);
    }
    const { error: err } = await supabase.from('warehouses').delete().eq('id', id).eq('tenant_id', tenantId);
    if (err) {
      if (err.code === '23503') throw new Error('Bu anbarın hərəkət və ya sənəd tarixçəsi var, ona görə silinə bilməz. Onu deaktiv edə bilərsiniz.');
      throw err;
    }
    await fetchBase();
  };

  const addMovement = async (payload) => {
    if (payload.move_type === 'in') {
      await receiveStock({
        tenantId,
        warehouseId: payload.warehouse_id,
        productId: payload.product_id,
        quantity: payload.qty,
        unitCost: payload.unit_cost,
        // reference_type is the source kind (it also names the cost layer); the document number goes into the note.
        referenceType: 'manual_receipt',
        note: [payload.doc_no, payload.note].filter(Boolean).join(' · ') || null,
      }).catch((commandError) => { throw new Error(describeStockCommandError(commandError)); });
      await fetchBase();
      if (pageRef.current !== 0) setMovementsPage(0);
      else await fetchMovements(0);
      return;
    }
    // Məxaric and Düzəliş go through the server command: it moves the balance and the cost layers together.
    try {
      await postManualStockMovement({
        tenantId,
        warehouseId: payload.warehouse_id,
        productId: payload.product_id,
        kind: payload.move_type === 'out' ? 'out' : 'adjust',
        quantity: payload.qty,
        unitCost: payload.unit_cost,
        documentNo: payload.doc_no,
        note: payload.note,
      });
    } catch (commandError) {
      throw new Error(describeStockCommandError(commandError));
    }
    await fetchBase();
    if (pageRef.current !== 0) setMovementsPage(0);
    else await fetchMovements(0);
  };

  const transferStock = async ({ fromWarehouseId, toWarehouseId, productId, qty, note }) => {
    const amount = Number(qty);
    if (!fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId) {
      throw new Error('Fərqli mənbə və hədəf anbar seçin.');
    }
    if (!productId || !Number.isFinite(amount) || amount <= 0) {
      throw new Error('Məhsul və düzgün miqdar seçin.');
    }

    const source = balances.find(
      (row) => row.warehouse_id === fromWarehouseId && row.product_id === productId,
    );
    const available = sellableQty(source || {});
    if (!source || available < amount) {
      throw new Error(`Mənbə anbarda yalnız ${formatNumber(available)} ədəd mövcuddur.`);
    }

    let result;
    try {
      result = await transferStockCommand({ tenantId, fromWarehouseId, toWarehouseId, productId, quantity: amount, note: note || null });
    } catch (commandError) {
      throw new Error(describeStockCommandError(commandError));
    }
    await refresh();
    return `TR-${String(result?.transfer_id || '').slice(0, 8).toUpperCase()}`;
  };

  const setReorderPoint = async (balance, value) => {
    let query = supabase
      .from('stock_balances')
      .update({ minimum_level: Number(value) || 0 })
      .eq('tenant_id', tenantId);
    query = balance?.id
      ? query.eq('id', balance.id)
      : query.eq('warehouse_id', balance?.warehouse_id).eq('product_id', balance?.product_id);
    const { error: err } = await query;
    if (err) throw err;
    await fetchBase();
  };

  return {
    loaded,
    warehouses: loaded ? warehouses : EMPTY_ROWS,
    balances: loaded ? balances : EMPTY_ROWS,
    movements: movementScope === scope ? movements : EMPTY_ROWS,
    movementsPage,
    movementsPageSize,
    movementsTotal,
    movementsPageCount: Math.max(1, Math.ceil(movementsTotal / movementsPageSize)),
    movementsLoading,
    degraded,
    setMovementsPage,
    fetchAllMovements,
    fetchBookValuation,
    loading,
    error,
    refresh,
    createWarehouse,
    updateWarehouse,
    removeWarehouse,
    addMovement,
    transferStock,
    setReorderPoint,
  };
}

// Frozen so no caller can fill the shared empty list; typed as the hook's row array so pages that take
// plain arrays accept it (a readonly type made every prop it reached a checkJs error).
const EMPTY_ROWS = /** @type {any[]} */ (Object.freeze([]));
