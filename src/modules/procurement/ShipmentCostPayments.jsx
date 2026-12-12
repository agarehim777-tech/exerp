import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../integrations/supabase/client';
import { useTenantRequestScope } from '../../shared/hooks/useTenantRequestScope';
import { usePermissions } from '../../shared/hooks/usePermissions.js';
import { formatAmount } from '../../services/format.js';

// Pays a shipment's extra costs and its rate-based customs duty (pay_shipment_cost). The receipt books them on
// 2200 Təchizatçı borcları; paying them as a cash expense booked the cost a second time and left 2200 open.
const KIND_LABELS = {
  customs_duty: 'Gömrük rüsumu', customs_clearance: 'Gömrük rəsmiləşdirilməsi', broker: 'Broker xidməti',
  international_freight: 'Beynəlxalq nəqliyyat', local_freight: 'Yerli nəqliyyat', terminal: 'Terminal',
  insurance: 'Sığorta', certification: 'Sertifikatlaşdırma', other: 'Digər', customs_duty_rate: 'Gömrük rüsumu (dərəcə üzrə)',
};
const PAY_ERRORS = {
  insufficient_funds: 'Kassada kifayət qədər vəsait yoxdur.',
  currency_mismatch: 'Yükləmə xərcləri yalnız AZN kassasından ödənilir.',
  shipment_cost_already_paid: 'Bu xərc artıq ödənilib.',
  shipment_costing_not_approved: 'Əvvəlcə mayanı təsdiqləyin.',
  accounting_period_locked: 'Mühasibat dövrü bağlıdır.',
  permission_denied: 'Bu əməliyyat üçün maliyyə və satınalma üzrə redaktə icazəsi lazımdır.',
};
const errorText = (error) => {
  const raw = String(error?.message || error || '');
  const key = Object.keys(PAY_ERRORS).find((code) => raw.includes(code));
  return key ? PAY_ERRORS[key] : raw || 'Ödəniş alınmadı.';
};

// Mounted only once the costing is approved, so a draft shipment needs no permission or payment lookups.
export default function ShipmentCostPayments({ tenantId, shipment }) {
  const approved = Boolean(shipment?.costing_approved_at) && ['costed', 'received', 'closed'].includes(shipment?.status);
  return approved && shipment?.id ? <ShipmentCostPaymentList tenantId={tenantId} shipment={shipment} /> : null;
}

function ShipmentCostPaymentList({ tenantId, shipment }) {
  const { canEdit } = usePermissions();
  const canPay = canEdit('finance') && canEdit('procurement');
  const { begin } = useTenantRequestScope(tenantId);
  const [rows, setRows] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);

  const load = useCallback(async () => {
    if (!tenantId) { setRows([]); return; }
    const isCurrent = begin();
    const { data, error } = await supabase.rpc('shipment_cost_payables', { _tenant_id: tenantId, _shipment_id: shipment.id });
    if (!isCurrent()) return;
    if (error) { setMessage({ tone: 'error', text: errorText(error) }); return; }
    setRows(Array.isArray(data) ? data : []);
  }, [tenantId, shipment.id, begin]);

  useEffect(() => { load(); }, [load, shipment?.costs]);
  useEffect(() => {
    if (!tenantId || !canPay) { setAccounts([]); return; }
    let active = true;
    Promise.resolve(supabase.from('cash_accounts').select('id,name,currency').eq('tenant_id', tenantId)
      .eq('is_active', true).eq('currency', 'AZN').order('name'))
      .then(({ data }) => { if (active) setAccounts(data || []); });
    return () => { active = false; };
  }, [tenantId, canPay]);

  if (rows.length === 0) return null;

  const pay = async (row) => {
    if (!accountId || busy) return;
    const key = row.cost_id || 'duty';
    setBusy(key);
    setMessage(null);
    const { data, error } = await supabase.rpc('pay_shipment_cost', {
      _tenant_id: tenantId, _shipment_id: shipment.id, _cost_id: row.cost_id, _account_id: accountId,
    });
    setBusy('');
    if (error) { setMessage({ tone: 'error', text: errorText(error) }); return; }
    const paid = /** @type {{ amount?: number } | null} */ (data);
    setMessage({ tone: 'success', text: `${KIND_LABELS[row.kind] || row.kind} ödənildi: ${formatAmount(paid?.amount ?? row.amount)}` });
    await load();
  };

  const open = rows.filter((row) => !row.paid);
  return (
    <section className="landed-card" aria-label="Yükləmə xərclərinin ödənişi">
      <h3>Yükləmə xərclərinin ödənişi</h3>
      <p className="landed-hint">Qəbul zamanı bu xərclər təchizatçı borcuna (2200) yazılır. Onları buradan ödəyin, kassada xərc kimi yox.</p>
      {canPay && open.length > 0 && (
        <label className="landed-warehouse-picker">
          <span>Ödəniş kassası</span>
          <select aria-label="Yükləmə xərci kassası" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            <option value="">Kassa seçin</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
        </label>
      )}
      {rows.map((row) => (
        <div className="landed-cost-row" key={row.cost_id || 'duty'}>
          <span>{KIND_LABELS[row.kind] || row.kind}{row.document_no ? ` · ${row.document_no}` : ''}</span>
          <strong>{formatAmount(row.amount)}</strong>
          {row.paid
            ? <small>Ödənilib</small>
            : canPay
              ? <button type="button" className="landed-pay" disabled={!accountId || Boolean(busy)} onClick={() => pay(row)}>Ödə</button>
              : <small>Ödənilməyib</small>}
        </div>
      ))}
      {message && <p className={message.tone === 'error' ? 'landed-error' : 'landed-success'} role="status">{message.text}</p>}
    </section>
  );
}
