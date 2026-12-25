import React, { useState } from 'react';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useActivities } from '../../shared/hooks/useActivities.js';
import { useCustomers } from '../../shared/hooks/useCustomers.js';
import { Button, EmptyState, Input, Select } from "../../shared/ui/primitives.tsx";
import { formatDateTime } from "../../services/date.js";
import { Mail, MessageSquare, Phone, StickyNote, Users } from "lucide-react";

const icon = { call: Phone, meeting: Users, email: Mail, note: StickyNote, sms: MessageSquare };
// The filter buttons rendered `${icon} ${type}`: the icon object became "[object Object]" next to "call".
export const ACTIVITY_TYPE_LABELS = { call: 'Zəng', meeting: 'Görüş', email: 'E-poçt', note: 'Qeyd', sms: 'SMS' };

export default function CrmActivitiesPage() {
  const { activeTenantId } = useAuth();
  const { items, error: loadError, create } = useActivities(activeTenantId, { limit: 200 });
  const { customers } = useCustomers(activeTenantId, { optionsOnly: true });
  const [customerId, setCustomerId] = useState('');
  const [actionError, setActionError] = useState('');
  const [filter, setFilter] = useState('all');
  const [subject, setSubject] = useState('');
  const [type, setType] = useState('note');

  const filtered = filter === 'all' ? items : items.filter(a => a.type === filter);

  const add = async () => {
    if (!subject.trim()) return;
    try {
      // Linked to a customer when one is chosen, so it shows on the customer card and counts as their activity.
      await create({ type, subject, customer_id: customerId || null });
      setSubject('');
      setActionError('');
    } catch (createError) {
      setActionError(createError?.message || 'Aktivlik əlavə edilmədi.');
    }
  };

  return (
    <div className="u-padding-24px u-display-flex u-flex-direction-column u-gap-16px">
      <div className="activity-quick-add u-display-flex u-gap-8px u-background-surface u-padding-12px u-border-radius-12px u-border-1px_solid_border">
        <Select aria-label="Aktivliyin növü" value={type} onChange={e => setType(e.target.value)} className="activity-quick-add-type u-padding-8px_10px u-border-1px_solid_border u-border-radius-8px">
          <option value="note">Qeyd</option><option value="call">Zəng</option><option value="meeting">Görüş</option>
          <option value="email">E-poçt</option><option value="sms">SMS</option>
        </Select>
        <Select aria-label="Aktivliyin müştərisi" value={customerId} onChange={e => setCustomerId(e.target.value)} className="activity-quick-add-customer u-padding-8px_10px u-border-1px_solid_border u-border-radius-8px">
          <option value="">Müştərisiz</option>
          {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Input value={subject} onChange={e => setSubject(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()}
          aria-label="Aktivliyin mövzusu" placeholder="Sürətli aktivlik əlavə et…"
 className="activity-quick-add-subject u-flex-1 u-padding-8px_12px u-border-1px_solid_border u-border-radius-8px u-font-size-14px" />
        <Button variant="ghost" onClick={add} className="activity-quick-add-button u-background-action u-color-surface u-border-0 u-padding-8px_18px u-border-radius-8px u-cursor-pointer u-font-weight-600">Əlavə et</Button>
      </div>

      <div className="u-display-flex u-gap-6px u-flex-wrap-wrap">
        {['all', 'call', 'meeting', 'email', 'note', 'sms'].map(t => (
          <button key={t} type="button" aria-pressed={filter === t} onClick={() => setFilter(t)}
            className={`sx-0352431 sx-1eb7905 sx-4fd67c1 sx-b202c6d ${filter === t ? "u-background-action u-color-surface" : "sx-0695ff9 sx-53deb6e"} sx-e634e6d sx-6b9c179 u-display-inline_flex u-gap-4px u-align-items-center`}>
            {t === 'all' ? 'Hamısı' : <>{(() => { const Icon = icon[t]; return <Icon size={14} aria-hidden="true" />; })()} {ACTIVITY_TYPE_LABELS[t]}</>}
          </button>
        ))}
      </div>

      {(actionError || loadError) && (
        <div role="alert" className="inline-alert danger">{actionError || `Aktivliklər yüklənmədi: ${loadError.message}`}</div>
      )}

      <div className="u-background-surface u-border-1px_solid_border u-border-radius-14px u-padding-16px u-display-flex u-flex-direction-column u-gap-8px">
        {filtered.length === 0 ? (
          <EmptyState kind={filter === 'all' ? 'empty' : 'filtered'} title={filter === 'all' ? "Hələ aktivlik yoxdur" : "Bu növdə aktivlik yoxdur"} description={filter === 'all' ? "Zəng, görüş və ya qeydi yuxarıdakı sətirdən əlavə edin." : "Başqa növ seçin və ya Hamısı-na qayıdın."} />
        ) : filtered.map(a => (
          <div key={a.id} className="u-display-flex u-gap-12px u-padding-12px u-background-surface_subtle u-border-radius-10px">
            <span className="u-font-size-20px">{(() => { const Icon = icon[a.type]; return Icon ? <Icon size={20} aria-hidden="true" /> : '•'; })()}</span>
            <div className="u-flex-1">
              <div className="u-font-weight-600">{a.subject}</div>
              {a.body && <div className="u-font-size-13px u-color-text_secondary u-margin-top-2px">{a.body}</div>}
              <div className="u-font-size-12px u-color-text_secondary u-margin-top-4px">
                {a.customer?.name && <b className="u-color-action">{a.customer.name} · </b>}
                {formatDateTime(a.occurred_at)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
