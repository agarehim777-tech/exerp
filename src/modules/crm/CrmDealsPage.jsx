import React, { useState } from 'react';
import { DndContext, PointerSensor, useSensor, useSensors, closestCorners } from '@dnd-kit/core';
import { useDroppable, useDraggable } from '@dnd-kit/core';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { usePipelines } from '../../shared/hooks/usePipelines.js';
import { useDeals } from '../../shared/hooks/useDeals.js';
import { useCustomers } from '../../shared/hooks/useCustomers.js';
import { Button, EmptyState, Input, Select, Table, Tabs } from "../../shared/ui/primitives.tsx";
import { usePageQuery } from '../../shared/hooks/usePageQuery.jsx';
import { formatDate } from "../../services/date.js";
import { cashAmount } from '../../services/format.js';
import { usePermissions } from '../../shared/hooks/usePermissions.js';
import { appConfirm } from '../../shared/ui/dialogService.js';
import { formatCurrencyTotals } from './dealTotals.ts';

/** @param {{ onCreateSale?: (customerId: string | null) => void }} props */
export default function CrmDealsPage({ onCreateSale } = {}) {
  const { activeTenantId } = useAuth();
  const { canEdit } = usePermissions();
  const canManage = canEdit('crm');
  const { activePipeline, stagesFor, seedDefault, loaded: pipelinesLoaded = true, error: pipelinesError } = usePipelines(activeTenantId);
  const { deals, error: dealsError, move, create, update, remove } = useDeals(activeTenantId, activePipeline?.id);
  const [editing, setEditing] = useState(null);
  const [seedError, setSeedError] = useState('');
  const { customers } = useCustomers(activeTenantId);
  const [showNew, setShowNew] = useState(false);
  const [defaultStage, setDefaultStage] = useState(null);
  const [moveError, setMoveError] = useState('');
  const [pageQuery, setPageQuery] = usePageQuery({ view: 'kanban' });
  const view = pageQuery.view === 'list' ? 'list' : 'kanban';

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  // No stages are created just by opening the page (a viewer's silent failed write left "hazırlanır…" forever):
  // an editor creates them with the button, anyone else is told to ask one.
  if (!activePipeline && !pipelinesLoaded) {
    return <div className="u-padding-40px u-text-align-center" role="status">Yüklənir…</div>;
  }
  if (!activePipeline && pipelinesError) {
    return <div role="alert" className="ui-notice ui-notice-warning">Satış mərhələləri yüklənmədi: {pipelinesError.message}</div>;
  }
  if (!activePipeline) {
    return <div className="u-padding-40px u-text-align-center">
      <p>Satış mərhələləri hələ yaradılmayıb.</p>
      {canManage
        ? <Button variant="ghost" onClick={() => seedDefault().then(() => setSeedError('')).catch((failure) => setSeedError(failure?.message || 'Mərhələlər yaradılmadı.'))} className="u-background-action u-color-surface u-border-0 u-padding-10px_18px u-border-radius-10px u-cursor-pointer u-font-weight-600">Standart satış mərhələlərini yarat</Button>
        : <p className="u-color-text_secondary">Onları CRM-də redaktə icazəsi olan istifadəçi yarada bilər.</p>}
      {seedError && <div role="alert" className="ui-notice ui-notice-warning">{seedError}</div>}
    </div>;
  }

  const stages = stagesFor(activePipeline.id);
  const openDeals = deals.filter(d => d.status === 'open');

  const moveDeal = async (deal, newStageId) => {
    if (!deal || !newStageId || deal.stage_id === newStageId) return;
    const stage = stages.find(s => s.id === newStageId);
    const status = stage?.is_won ? 'won' : stage?.is_lost ? 'lost' : 'open';
    try {
      await move(deal.id, newStageId, status);
      setMoveError('');
      // A lost deal asks for the reason, a won one offers to open its sale.
      if (status !== 'open') setEditing({ ...deal, stage_id: newStageId, status });
    } catch (failure) {
      setMoveError(`Sövdələşmə köçürülmədi: ${failure?.message || 'naməlum xəta'}`);
    }
  };
  const onDragEnd = (e) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    moveDeal(deals.find(d => d.id === active.id), over.id);
  };
  // Cards could only be dragged with a mouse. With the keyboard, the left/right arrows move a focused card one stage.
  const moveByKey = (deal, step) => {
    const index = stages.findIndex(s => s.id === deal.stage_id);
    const target = stages[index + step];
    if (index >= 0 && target) moveDeal(deal, target.id);
  };
  const stageName = (id) => stages.find(s => s.id === id)?.name || '—';
  const statusLabel = { open: 'Açıq', won: 'Qazanılıb', lost: 'İtirilib' };

  return (
    <div className="u-padding-24px u-display-flex u-flex-direction-column u-gap-16px u-height-100">
      {dealsError && <div role="alert" className="ui-notice ui-notice-warning">Sövdələşmələr yüklənmədi: {dealsError.message}</div>}
      {moveError && <div role="alert" className="ui-notice ui-notice-warning">{moveError}</div>}
      <header className="u-display-flex u-justify-content-space_between u-align-items-center u-flex-wrap-wrap u-gap-12px">
        <div>
          <h2 className="u-margin-0 u-font-size-20px u-font-weight-600">{activePipeline.name}</h2>
          <div className="u-color-text_secondary u-font-size-14px">Açıq: <b className="u-color-action">{formatCurrencyTotals(openDeals)}</b> · {openDeals.length} sövdələşmə</div>
        </div>
        <Button variant="ghost" onClick={() => { setDefaultStage(stages[0]?.id); setShowNew(true); }}
          className="sx-ef4ac23 sx-4eb23a8 sx-012333e sx-618e663 sx-3c85720 sx-83e4487 sx-b202c6d">+ Sövdələşmə</Button>
      </header>
      <Tabs items={[['kanban', 'Kanban'], ['list', 'Siyahı']]} value={view} onChange={value => setPageQuery({ view: value })} />

      {view === 'list' ? (
        <div className="u-overflow-x-auto">
          {deals.length ? <Table className="ui-table">
            <thead><tr><th>Sövdələşmə</th><th>Müştəri</th><th>Mərhələ</th><th>Status</th><th className="is-right">Məbləğ</th><th>Gözlənilən tarix</th></tr></thead>
            <tbody>
              {deals.map(d => (
                <tr key={d.id} className="u-cursor-pointer" tabIndex={0} onClick={() => setEditing(d)}
                  onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setEditing(d); } }}>
                  <td><b>{d.title}</b></td>
                  <td>{d.customer?.name || '—'}</td>
                  <td>{stageName(d.stage_id)}</td>
                  <td>{statusLabel[d.status] || d.status}</td>
                  <td className="is-right">{cashAmount(Number(d.amount), d.currency || 'AZN')}</td>
                  <td>{d.expected_close ? formatDate(d.expected_close) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table> : <EmptyState title="Hələ sövdələşmə yoxdur" description="Sövdələşmə əlavə edəndə burada mərhələləri ilə görünəcək." />}
        </div>
      ) : <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
        <div className="u-display-flex u-gap-12px u-overflow-x-auto u-padding-bottom-12px u-flex-1">
          {stages.map(stage => {
            const stageDeals = deals.filter(d => d.stage_id === stage.id);
            return (
              <StageColumn key={stage.id} stage={stage} count={stageDeals.length} sum={formatCurrencyTotals(stageDeals)}
                onAdd={() => { setDefaultStage(stage.id); setShowNew(true); }}>
                {stageDeals.map(d => <DealCard key={d.id} deal={d} onOpen={() => setEditing(d)} onMove={canManage ? step => moveByKey(d, step) : null} />)}
              </StageColumn>
            );
          })}
        </div>
      </DndContext>}

      {showNew && (
        <NewDealModal
          stages={stages}
          defaultStage={defaultStage}
          customers={customers}
          onClose={() => setShowNew(false)}
          onCreate={async (v) => { await create(v); setShowNew(false); }}
 />
      )}
      {editing && (
        <DealModal
          deal={editing}
          stages={stages}
          customers={customers}
          canManage={canManage}
          onClose={() => setEditing(null)}
          onSave={async (values) => {
            const stage = stages.find(s => s.id === values.stage_id);
            await update(editing.id, { ...values, status: stage?.is_won ? 'won' : stage?.is_lost ? 'lost' : 'open' });
            setEditing(null);
          }}
          onDelete={async () => {
            if (!(await appConfirm(`“${editing.title}” sövdələşməsi silinsin? Bunu geri qaytarmaq olmur.`, { danger: true }))) return;
            await remove(editing.id);
            setEditing(null);
          }}
          onCreateSale={onCreateSale ? () => { onCreateSale(editing.customer_id || null); setEditing(null); } : null}
        />
      )}
    </div>
  );
}

function StageColumn({ stage, count, sum, onAdd, children }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  return (
    <div ref={setNodeRef} className={`sx-0ee1255 ${isOver ? "sx-e016922" : "sx-b55f8cb"} sx-2f18f99 sx-f7dbba7 sx-678b59d sx-b1185e5`} style={{ border: `2px solid ${isOver ? stage.color : 'transparent'}` }}>
      <div className="u-padding-12px u-border-bottom-1px_solid_border">
        <div className="u-display-flex u-align-items-center u-gap-8px">
          <span className="sx-90bc849 sx-c984939 sx-8f633ef" style={{ background: stage.color }} />
          <b className="u-flex-1">{stage.name}</b>
          <span className="u-background-surface u-padding-2px_8px u-border-radius-999px u-font-size-11px u-font-weight-600 u-color-text_secondary">{count}</span>
        </div>
        <div className="u-font-size-12px u-color-text_secondary u-margin-top-4px">{sum}</div>
        <Button variant="ghost" onClick={onAdd} className="u-margin-top-6px u-width-100 u-background-transparent u-border-1px_dashed_line_strong u-padding-6px u-border-radius-8px u-cursor-pointer u-color-text_secondary u-font-size-12px">+ əlavə et</Button>
      </div>
      <div className="u-padding-8px u-display-flex u-flex-direction-column u-gap-8px u-min-height-100px u-flex-1">
        {children}
      </div>
    </div>
  );
}

function DealCard({ deal, onOpen, onMove }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: deal.id });
  const style = {
    background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12,
    cursor: 'grab', transform: transform ? `translate(${transform.x}px, ${transform.y}px)` : undefined,
    opacity: isDragging ? 0.5 : 1, boxShadow: isDragging ? '0 8px 24px rgba(0,0,0,0.15)' : '0 1px 3px rgba(0,0,0,0.05)',
  };
  return (
    // A click (no drag: the sensor needs 5px of movement) opens the deal to edit, delete or turn into a sale.
    <div ref={setNodeRef} style={style} {...attributes} {...listeners} onClick={onOpen}
      aria-keyshortcuts={onMove ? 'Enter ArrowLeft ArrowRight' : 'Enter'} title={onMove ? 'Enter: aç · sol/sağ ox: mərhələni dəyiş' : undefined}
      onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen(); }
        else if (onMove && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) { event.preventDefault(); onMove(event.key === 'ArrowRight' ? 1 : -1); }
      }}>
      <div className="u-font-weight-600 u-font-size-14px">{deal.title}</div>
      {deal.status === 'lost' && deal.lost_reason && <div className="u-font-size-11px u-color-text_secondary">Səbəb: {deal.lost_reason}</div>}
      {deal.customer && <div className="u-font-size-12px u-color-text_secondary u-margin-top-2px">{deal.customer.name}</div>}
      <div className="u-display-flex u-justify-content-space_between u-align-items-center u-margin-top-8px">
        <span className="u-font-weight-600 u-color-action">{cashAmount(Number(deal.amount), deal.currency || 'AZN')}</span>
        {deal.expected_close && <span className="u-font-size-11px u-color-text_secondary">{formatDate(deal.expected_close)}</span>}
      </div>
    </div>
  );
}

function NewDealModal({ stages, defaultStage, customers, onClose, onCreate }) {
  const [form, setForm] = useState({ title: '', amount: 0, currency: 'AZN', customer_id: '', stage_id: defaultStage || stages[0]?.id, expected_close: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.stage_id) return;
    setBusy(true);
    setError('');
    try {
      await onCreate({
        title: form.title, amount: Number(form.amount) || 0, currency: form.currency,
        stage_id: form.stage_id, customer_id: form.customer_id || null,
        expected_close: form.expected_close || null,
      });
    } catch (failure) {
      // A refused insert used to leave the form open with no word about why.
      setError(`Sövdələşmə yaradılmadı: ${failure?.message || 'naməlum xəta'}`);
    } finally { setBusy(false); }
  };

  return (
    <div onClick={onClose} className="u-position-fixed u-inset-0 u-background-rgba_15_23_42_0_5 u-display-flex u-align-items-center u-justify-content-center u-z-index-100">
      <form onClick={e => e.stopPropagation()} onSubmit={submit}
 className="u-background-surface u-border-radius-16px u-padding-24px u-width-480px u-max-width-92vw u-display-flex u-flex-direction-column u-gap-12px">
        <h2 className="u-margin-0">Yeni sövdələşmə</h2>
        <label>Başlıq *<Input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="crm-deals-page-inp" required /></label>
        <label>Müştəri
          <Select value={form.customer_id} onChange={e => setForm({ ...form, customer_id: e.target.value })} className="crm-deals-page-inp">
            <option value="">—</option>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </label>
        <div className="u-display-grid u-grid-template-columns-2fr_1fr u-gap-8px">
          <label>Məbləğ<Input type="number" step="0.01" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="crm-deals-page-inp" /></label>
          <label>Valyuta
            <Select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} className="crm-deals-page-inp">
              <option>AZN</option><option>USD</option><option>EUR</option>
            </Select>
          </label>
        </div>
        <label>Mərhələ
          <Select value={form.stage_id} onChange={e => setForm({ ...form, stage_id: e.target.value })} className="crm-deals-page-inp">
            {stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
        <label>Gözlənilən bağlanma<Input type="date" value={form.expected_close} onChange={e => setForm({ ...form, expected_close: e.target.value })} className="crm-deals-page-inp" /></label>
        {error && <div role="alert" className="ui-notice ui-notice-danger">{error}</div>}
        <div className="u-display-flex u-justify-content-flex_end u-gap-8px">
          <Button variant="ghost" type="button" onClick={onClose} className="u-padding-8px_16px u-border-1px_solid_border u-border-radius-8px u-cursor-pointer u-background-surface">Ləğv</Button>
          <Button variant="ghost" type="submit" disabled={busy} className="u-background-action u-color-surface u-border-0 u-padding-8px_16px u-border-radius-8px u-cursor-pointer u-font-weight-600">{busy ? '...' : 'Yarat'}</Button>
        </div>
      </form>
    </div>
  );
}

// Edit, delete, record why a deal was lost, or open the sale of a won deal. There was no way to change or remove a
// deal, and a won one stayed apart from sales.
function DealModal({ deal, stages, customers, canManage, onClose, onSave, onDelete, onCreateSale }) {
  const [form, setForm] = useState({
    title: deal.title || '', amount: deal.amount ?? 0, currency: deal.currency || 'AZN', customer_id: deal.customer_id || '',
    stage_id: deal.stage_id, expected_close: deal.expected_close || '', lost_reason: deal.lost_reason || '', notes: deal.notes || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stage = stages.find(s => s.id === form.stage_id);
  const run = async (action) => {
    setBusy(true);
    setError('');
    try { await action(); } catch (failure) { setError(failure?.message || 'Əməliyyat alınmadı.'); } finally { setBusy(false); }
  };
  const submit = (e) => {
    e.preventDefault();
    if (!form.title.trim()) return;
    if (stage?.is_lost && !form.lost_reason.trim()) { setError('İtirilmə səbəbini yazın.'); return; }
    run(() => onSave({
      title: form.title.trim(), amount: Number(form.amount) || 0, currency: form.currency, customer_id: form.customer_id || null,
      stage_id: form.stage_id, expected_close: form.expected_close || null,
      lost_reason: stage?.is_lost ? form.lost_reason.trim() : null, notes: form.notes || null,
    }));
  };
  return (
    <div onClick={onClose} className="u-position-fixed u-inset-0 u-background-rgba_15_23_42_0_5 u-display-flex u-align-items-center u-justify-content-center u-z-index-100">
      <form onClick={e => e.stopPropagation()} onSubmit={submit} aria-label="Sövdələşmə"
        className="u-background-surface u-border-radius-16px u-padding-24px u-width-480px u-max-width-92vw u-display-flex u-flex-direction-column u-gap-12px">
        <h2 className="u-margin-0">Sövdələşmə</h2>
        <fieldset disabled={!canManage || busy} className="u-border-0 u-padding-0 u-margin-0 u-display-flex u-flex-direction-column u-gap-12px">
          <label>Başlıq *<Input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="crm-deals-page-inp" required /></label>
          <label>Müştəri
            <Select value={form.customer_id} onChange={e => setForm({ ...form, customer_id: e.target.value })} className="crm-deals-page-inp">
              <option value="">—</option>
              {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </label>
          <div className="u-display-grid u-grid-template-columns-2fr_1fr u-gap-8px">
            <label>Məbləğ<Input type="number" step="0.01" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="crm-deals-page-inp" /></label>
            <label>Valyuta
              <Select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} className="crm-deals-page-inp">
                <option>AZN</option><option>USD</option><option>EUR</option>
              </Select>
            </label>
          </div>
          <label>Mərhələ
            <Select value={form.stage_id} onChange={e => setForm({ ...form, stage_id: e.target.value })} className="crm-deals-page-inp">
              {stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </label>
          {stage?.is_lost && <label>İtirilmə səbəbi *<Input value={form.lost_reason} onChange={e => setForm({ ...form, lost_reason: e.target.value })} className="crm-deals-page-inp" placeholder="Məs.: qiymət baha gəldi" /></label>}
          <label>Gözlənilən bağlanma<Input type="date" value={form.expected_close} onChange={e => setForm({ ...form, expected_close: e.target.value })} className="crm-deals-page-inp" /></label>
          <label>Qeyd<Input value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="crm-deals-page-inp" /></label>
        </fieldset>
        {error && <div role="alert" className="ui-notice ui-notice-danger">{error}</div>}
        <div className="u-display-flex u-justify-content-space_between u-gap-8px u-flex-wrap-wrap">
          <div className="u-display-flex u-gap-8px">
            {canManage && <Button variant="danger" type="button" disabled={busy} onClick={() => run(onDelete)}>Sil</Button>}
            {stage?.is_won && onCreateSale && <Button variant="secondary" type="button" onClick={onCreateSale}>Satış yarat</Button>}
          </div>
          <div className="u-display-flex u-gap-8px">
            <Button variant="ghost" type="button" onClick={onClose} className="u-padding-8px_16px u-border-1px_solid_border u-border-radius-8px u-cursor-pointer u-background-surface">Bağla</Button>
            {canManage && <Button variant="ghost" type="submit" disabled={busy} className="u-background-action u-color-surface u-border-0 u-padding-8px_16px u-border-radius-8px u-cursor-pointer u-font-weight-600">{busy ? '...' : 'Yadda saxla'}</Button>}
          </div>
        </div>
      </form>
    </div>
  );
}
