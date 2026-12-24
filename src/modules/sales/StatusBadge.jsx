import React from 'react';
import { ORDER_STATUS_LABELS } from '../../shared/lib/orderStatus.ts';
import { Badge } from '../../shared/ui/primitives.tsx';

const MAP = {
  // quote
  draft:     { tone: 'neutral', label: 'Layihə' },
  sent:      { tone: 'info', label: 'Göndərilib' },
  accepted:  { tone: 'success', label: 'Qəbul edildi' },
  rejected:  { tone: 'danger', label: 'Rədd edildi' },
  expired:   { tone: 'warning', label: 'Vaxtı bitib' },
  // order
  pending:    { tone: 'warning', label: 'Gözləyir' },
  confirmed:  { tone: 'info', label: ORDER_STATUS_LABELS.confirmed },
  processing: { tone: 'info', label: 'İşlənir' },
  shipped:    { tone: 'info', label: 'Göndərildi' },
  delivered:  { tone: 'success', label: ORDER_STATUS_LABELS.delivered },
  cancelled:  { tone: 'danger', label: ORDER_STATUS_LABELS.cancelled },
  // payment
  unpaid:  { tone: 'danger', label: 'Ödənilməyib' },
  partial: { tone: 'warning', label: 'Qismən' },
  paid:    { tone: 'success', label: 'Ödənilib' },
  // ship
  packed: { tone: 'info', label: 'Yığılıb' },
};

// Pages pass either the code or the Azerbaijani label (Satışlar passed labels, which matched no key and showed grey
// with a different wording from the sale drawer). Labels resolve to their code's tone.
const BY_LABEL = Object.fromEntries(['confirmed', 'delivered', 'cancelled'].map((code) => [MAP[code].label, MAP[code]]));

export default function StatusBadge({ status }) {
  const s = MAP[status] || BY_LABEL[status] || { tone: 'neutral', label: status || '—' };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
