import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { supabase } from '../../integrations/supabase/client';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { usePermissions } from '../../shared/hooks/usePermissions.js';
import { createIdempotencyKey } from '../../services/coreOperations.js';
import { readAllRows } from '../../services/readAllRows.js';
import './production.css';
import { formatDate } from '../../services/date.js';
import { formatAmount, formatNumber } from '../../services/format.js';
import { appConfirm, appPrompt } from '../../shared/ui/dialogService.js';
import LoadMoreBar from '../../components/LoadMoreBar.jsx';

const BATCH_PAGE_SIZE = 100;

// Server errors of reverse_material_production, in words a user can act on.
const REVERSAL_ERRORS = {
  production_output_already_used: 'Hazır məhsul artıq satılıb, rezerv edilib və ya köçürülüb; bu partiyanı ləğv etmək olmaz.',
  production_reversal_reason_required: 'Ləğv səbəbini yazın (ən azı 3 simvol).',
  permission_denied: 'İstehsal və anbar üzrə redaktə icazəniz yoxdur.',
};
const reversalMessage = (failure) => {
  const text = String(failure?.message || failure || '');
  const known = Object.keys(REVERSAL_ERRORS).find(code => text.includes(code));
  return known ? REVERSAL_ERRORS[known] : text;
};

export default function ProductionLedgerPage() {
  const { activeTenantId: tenantId } = useAuth();
  const { canEdit } = usePermissions();
  const [products, setProducts] = useState([]), [warehouses, setWarehouses] = useState([]), [batches, setBatches] = useState([]);
  const [draft, setDraft] = useState({ product_id: '', warehouse_id: '', quantity: 1 });
  const [materials, setMaterials] = useState([{ product_id: '', quantity: 1 }]);
  const [error, setError] = useState(''), [pending, setPending] = useState(false);
  const generation = useRef(0), attempt = useRef(null), inFlight = useRef(false);
  const currentTenant = useRef(tenantId);
  currentTenant.current = tenantId;
  // The register used to stop at the newest 100 batches without saying so; "load more" widens the page.
  const batchLimit = useRef(BATCH_PAGE_SIZE);
  const [hasMoreBatches, setHasMoreBatches] = useState(false);
  const editable = canEdit('production') && canEdit('warehouse');
  const load = useCallback(async () => {
    if (tenantId !== currentTenant.current) return;
    const version = ++generation.current;
    if (!tenantId) { setProducts([]); setWarehouses([]); setBatches([]); return; }
    const limit = batchLimit.current;
    const responses = await Promise.all([
      // Paged: a tenant can have more than the 1000 products or warehouses PostgREST returns per request.
      readAllRows(() => supabase.from('products').select('id,name,sku').eq('tenant_id', tenantId).eq('is_active', true).order('name').order('id')),
      readAllRows(() => supabase.from('warehouses').select('id,name').eq('tenant_id', tenantId).eq('is_active', true).order('name').order('id')),
      readAllRows(() => supabase.from('production_batches').select('*, production_batch_materials(product_id,quantity)').eq('tenant_id', tenantId).order('completed_at', { ascending: false }).order('id', { ascending: false }), undefined, limit + 1),
    ]);
    if (version !== generation.current || tenantId !== currentTenant.current) return;
    const failure = responses.find(response => response.error)?.error;
    if (failure) { setError(failure.message); return; }
    setProducts(responses[0].data); setWarehouses(responses[1].data);
    setHasMoreBatches(responses[2].data.length > limit);
    setBatches(responses[2].data.slice(0, limit));
  }, [tenantId]);
  const loadMoreBatches = () => { batchLimit.current += BATCH_PAGE_SIZE; load(); };
  useEffect(() => {
    setProducts([]); setWarehouses([]); setBatches([]); setError('');
    batchLimit.current = BATCH_PAGE_SIZE; setHasMoreBatches(false);
    setDraft({ product_id: '', warehouse_id: '', quantity: 1 });
    setMaterials([{ product_id: '', quantity: 1 }]); attempt.current = null;
    load(); return () => { generation.current += 1; };
  }, [load]);
  async function post(event) {
    event.preventDefault();
    if (!editable || !tenantId || inFlight.current) return;
    const payload = { ...draft, quantity: Number(draft.quantity), materials: materials.map(row => ({ ...row, quantity: Number(row.quantity) })) };
    const signature = JSON.stringify([tenantId, payload]);
    if (attempt.current?.signature !== signature) attempt.current = { signature, key: createIdempotencyKey('production') };
    inFlight.current = true; setPending(true); setError('');
    try {
      const { error: failure } = await supabase.rpc('post_material_production', {
        _tenant_id: tenantId, _request_key: attempt.current.key, _payload: payload,
      });
      if (failure) throw failure;
      if (tenantId !== currentTenant.current) return;
      attempt.current = null;
      await load();
    } catch (failure) { if (tenantId === currentTenant.current) setError(failure.message); }
    finally { inFlight.current = false; setPending(false); }
  }
  // A posted batch already moved stock and posted a journal, so it is never deleted or edited in place: it is
  // cancelled with a storno (reverse_material_production). "Düzəlt" cancels it and puts its values back into the
  // form, so the corrected batch is posted as a new one.
  async function reverseBatch(batch, { correct = false } = {}) {
    if (!editable || !tenantId || inFlight.current) return;
    const label = batch.batch_no ? shortBatchNo(batch.batch_no) : 'Partiya';
    const confirmed = await appConfirm(correct
      ? `${label} ləğv ediləcək: xammal anbara qayıdacaq, hazır məhsul çıxılacaq. Sonra eyni dəyərlərlə forma açılacaq ki, düzəldib yenidən qeyd edəsiniz.`
      : `${label} ləğv ediləcək: xammal anbara qayıdacaq, hazır məhsul anbardan çıxılacaq və jurnal əks yazılışla bağlanacaq.`);
    if (!confirmed) return;
    const reason = await appPrompt(`${label} üçün ləğv səbəbini yazın:`, correct ? 'Düzəliş' : '');
    if (reason === null) return;
    inFlight.current = true; setPending(true); setError('');
    try {
      const { error: failure } = await supabase.rpc('reverse_material_production', { _tenant_id: tenantId, _batch_id: batch.id, _reason: reason });
      if (failure) throw failure;
      if (tenantId !== currentTenant.current) return;
      if (correct) {
        setDraft({ product_id: batch.product_id, warehouse_id: batch.warehouse_id, quantity: Number(batch.quantity) });
        const rows = (batch.production_batch_materials || []).map(row => ({ product_id: row.product_id, quantity: Number(row.quantity) }));
        setMaterials(rows.length ? rows : [{ product_id: '', quantity: 1 }]);
        attempt.current = null;
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      await load();
    } catch (failure) { if (tenantId === currentTenant.current) setError(reversalMessage(failure)); }
    finally { inFlight.current = false; setPending(false); }
  }
  const selectProduct = (value, change, material = false) => <select className="ui-input" aria-label={material ? 'Xammal' : 'Hazır məhsul'} required
    value={value} disabled={pending || !editable} onChange={event => change(event.target.value)}>
    <option value="">Məhsul seçin</option>
    {products.filter(product => !material || product.id !== draft.product_id).map(product =>
      <option key={product.id} value={product.id}>{product.sku} · {product.name}</option>)}
  </select>;
  return <div className="stack production-ledger">
    {error && <p role="alert" className="inline-alert danger">{error}</p>}
    <form onSubmit={post} className="production-command" data-testid="production-command">
      <div className="production-fields">
        <label>Hazır məhsul{selectProduct(draft.product_id, product_id => setDraft({ ...draft, product_id }))}</label>
        <label>Anbar<select className="ui-input" aria-label="Anbar" required value={draft.warehouse_id} disabled={pending || !editable}
          onChange={event => setDraft({ ...draft, warehouse_id: event.target.value })}>
          <option value="">Anbar seçin</option>{warehouses.map(warehouse => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
        </select></label>
        <label>Hazır məhsul miqdarı<input className="ui-input" aria-label="Hazır məhsul miqdarı" required type="number" step="0.001" min="0.001"
          value={draft.quantity} disabled={pending || !editable} onChange={event => setDraft({ ...draft, quantity: event.target.value })} /></label>
      </div>
      <h3>BOM / Xammal sərfi</h3>
      {materials.map((row, index) => <div className="production-material" key={index}>
        {selectProduct(row.product_id, product_id => setMaterials(materials.map((item, i) => i === index ? { ...item, product_id } : item)), true)}
        <input className="ui-input" aria-label="Xammal miqdarı" required type="number" min="0.001" step="0.001" value={row.quantity}
          disabled={pending || !editable} onChange={event => setMaterials(materials.map((item, i) => i === index ? { ...item, quantity: event.target.value } : item))} />
        <button type="button" className="icon-btn" title="Xammalı çıxar" aria-label="Xammalı çıxar" disabled={pending || !editable || materials.length === 1}
          onClick={() => setMaterials(materials.filter((_, i) => i !== index))}><Trash2 size={16} /></button>
      </div>)}
      <div className="production-actions">
        <button type="button" className="secondary-btn" disabled={pending || !editable || materials.length >= 100}
          onClick={() => setMaterials([...materials, { product_id: '', quantity: 1 }])}><Plus size={16} /> Xammal</button>
        <button type="submit" className="primary-btn" disabled={pending || !editable}>{pending ? 'Qeydə alınır…' : 'İstehsalı tamamla'}</button>
      </div>
    </form>
    <section className="production-register">
      <div className="production-actions"><h3>İstehsal reyestri</h3><button className="icon-btn" title="Yenilə" aria-label="Yenilə" onClick={load}><RefreshCw size={16} /></button></div>
      <div className="table-scroll"><table className="adaptive-table"><thead><tr><th>Partiya</th><th>Məhsul</th><th>Miqdar</th><th>Material mayası</th><th>Vahid maya</th><th>Tarix</th><th>Status</th><th aria-label="Əməliyyat" /></tr></thead>
        <tbody>{batches.map(batch => <tr key={batch.id} data-batch-id={batch.id} className={batch.reversed_at ? 'production-reversed' : undefined}>
          <td data-label="Partiya" title={batch.batch_no}>{shortBatchNo(batch.batch_no)}</td><td data-label="Məhsul">{products.find(product => product.id === batch.product_id)?.name || batch.product_id}</td>
          <td data-label="Miqdar" className="numeric">{formatNumber(batch.quantity, { maximumFractionDigits: 3 })}</td><td data-label="Material mayası" className="numeric">{formatAmount(batch.total_cost)}</td>
          <td data-label="Vahid maya" className="numeric">{formatAmount(batch.unit_cost)}</td><td data-label="Tarix">{formatDate(batch.completed_at)}</td>
          <td data-label="Status" title={batch.reversal_reason || undefined}>{batch.reversed_at ? `Ləğv edilib · ${formatDate(batch.reversed_at)}` : 'Tamamlandı'}</td>
          <td className="production-row-actions">{!batch.reversed_at && editable && <>
            <button type="button" className="icon-btn" title="Düzəlt (ləğv edib yenidən qeyd et)" aria-label="Partiyanı düzəlt" disabled={pending}
              onClick={() => reverseBatch(batch, { correct: true })}><Pencil size={16} /></button>
            <button type="button" className="icon-btn" title="Ləğv et (storno)" aria-label="Partiyanı ləğv et" disabled={pending}
              onClick={() => reverseBatch(batch)}><Undo2 size={16} /></button>
          </>}</td>
        </tr>)}</tbody></table></div>
      <LoadMoreBar hasMore={hasMoreBatches} onLoadMore={loadMoreBatches} loading={false} label="Daha köhnə partiyaları yüklə" />
    </section>
  </div>;
}

// "PROD-<uuid>" is long; the first 8 characters identify a batch, the full number stays in the cell title.
function shortBatchNo(batchNo) {
  const text = String(batchNo || '');
  return text.startsWith('PROD-') && text.length > 13 ? text.slice(0, 13) : text;
}
