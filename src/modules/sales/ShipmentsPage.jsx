import React from 'react';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useShipments } from '../../shared/hooks/useShipments.js';
import StatusBadge from './StatusBadge.jsx';
import { appConfirm } from '../../shared/ui/dialogService.js';
import { Button, EmptyState, Table } from "../../shared/ui/primitives.tsx";
import { formatDate } from "../../services/date.js";

const NEXT = { pending: 'packed', packed: 'shipped', shipped: 'delivered' };

export default function ShipmentsPage() {
  const { activeTenantId } = useAuth();
  const { shipments, error: shipmentsError, setStatus, remove } = useShipments(activeTenantId);

  return (
    <div className="u-padding-24px u-display-flex u-flex-direction-column u-gap-16px">
      {shipmentsError && <div role="alert" className="ui-notice ui-notice-warning">Göndərişlər yüklənmədi: {shipmentsError.message}</div>}
      <div className="u-background-surface u-border-radius-14px u-border-1px_solid_border u-overflow-hidden">
        <Table className="u-width-100 u-border-collapse-collapse u-font-size-13px">
          <thead className="u-background-surface_subtle">
            <tr>
              <Th>№</Th><Th>Sifariş</Th><Th>Müştəri</Th><Th>Daşıyıcı</Th><Th>Tracking</Th><Th>Status</Th><Th>Göndərilmə</Th><Th align="right">Əməliyyat</Th>
            </tr>
          </thead>
          <tbody>
            {shipments.map(s => (
              <tr key={s.id} className="u-border-top-1px_solid_surface_subtle">
                <Td className="is-quiet"><b>{s.shipment_no}</b></Td>
                <Td>{s.order?.order_no || '—'}</Td>
                <Td className="is-key">{s.order?.customer?.name || '—'}</Td>
                <Td>{s.carrier || '—'}</Td>
                <Td className="u-font-family-monospace u-font-size-12px">{s.tracking_no || '—'}</Td>
                <Td><StatusBadge status={s.status} /></Td>
                <Td className="is-quiet">{s.shipped_at ? formatDate(s.shipped_at) : '—'}</Td>
                <Td align="right">
                  <div className="u-display-inline_flex u-gap-6px">
                    {NEXT[s.status] && (
                      <Button variant="ghost" onClick={() => setStatus(s.id, NEXT[s.status])}
 className="u-background-action u-color-surface u-border-0 u-padding-4px_10px u-border-radius-6px u-cursor-pointer u-font-size-12px u-font-weight-600">
                        → {NEXT[s.status]}
                      </Button>
                    )}
                    <Button variant="ghost" onClick={async () => (await appConfirm('Göndəriş silinsin?', { danger: true })) && remove(s.id)}
                      className="sx-0695ff9 sx-c9e3486 sx-2388b5c sx-cd22087 sx-9aae82e sx-b202c6d sx-6b9c179">×</Button>
                  </div>
                </Td>
              </tr>
            ))}
            {shipments.length === 0 && <tr><td colSpan={8}><EmptyState compact title="Çatdırılma yoxdur" description="Çatdırılma satış sifarişindən yaradılır." /></td></tr>}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
/** @param {{ children?: import('react').ReactNode, align?: string }} props */
const Th = ({ children, align }) => <th className={`sx-f5c04ae sx-d2abea5 sx-83e4487 sx-6b9c179 sx-5f7abeb sx-03c5603 shipments-align-${align || 'left'}`}>{children}</th>;
// className used to be dropped here, so the tracking number never got its monospace style.
/** @param {{ children?: import('react').ReactNode, align?: string, className?: string }} props */
const Td = ({ children, align, className }) => <td className={`shipments-td shipments-align-${align || 'left'}${className ? ` ${className}` : ''}`}>{children}</td>;
