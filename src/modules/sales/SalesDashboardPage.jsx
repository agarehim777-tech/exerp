import { cashAmount, formatAmount, formatNumber } from "../../services/format.js";
import React, { Suspense, lazy } from 'react';
import { BarChart3, CircleDollarSign, ReceiptText, ShoppingCart, TrendingUp } from 'lucide-react';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useSalesDashboard } from '../../shared/hooks/useSalesDashboard.js';
import { Skeleton, Table } from "../../shared/ui/primitives.tsx";

const money = (value) => formatAmount(value);
// Charts (recharts, ~400 KB) load separately so the figures and rankings show without waiting for them.
// One import shared by both charts, so the chunk is requested once.
let chartsModule;
const loadCharts = () => (chartsModule ||= import('./SalesDashboardCharts.jsx'));
const DailySalesChart = lazy(() => loadCharts().then((module) => ({ default: module.DailySalesChart })));
const StatusDonutChart = lazy(() => loadCharts().then((module) => ({ default: module.StatusDonutChart })));
const ChartLoading = () => <div className="sales-analytics-empty" role="status"><BarChart3 size={24} /><span>Qrafik yüklənir…</span></div>;

const STATUS_META = {
  draft: { label: 'Qaralama', color: '#94a3b8' },
  pending: { label: 'Gözləyir', color: '#f59e0b' },
  confirmed: { label: 'Təsdiqlənib', color: '#3b82f6' },
  processing: { label: 'Hazırlanır', color: '#52525b' },
  shipped: { label: 'Göndərilib', color: '#14b8a6' },
  delivered: { label: 'Təhvil verilib', color: '#10b981' },
  cancelled: { label: 'Ləğv edilib', color: '#ef4444' },
};

export default function SalesDashboardPage() {
  const { activeTenantId } = useAuth();
  const { data, loading } = useSalesDashboard(activeTenantId, 30);

  if (loading && !data) return <Skeleton page rows={6} label="Satış göstəriciləri yüklənir…" />;
  if (!data) return <DashboardState text="Göstəriləcək satış məlumatı yoxdur." />;

  const statusData = Object.entries(data.status_breakdown || {}).map(([key, value]) => ({
    name: STATUS_META[key]?.label || key,
    value: Number(value || 0),
    color: STATUS_META[key]?.color || '#94a3b8',
  })).filter((item) => item.value > 0);
  const statusTotal = statusData.reduce((sum, item) => sum + item.value, 0);
  // Revenue, average and rankings are AZN figures; sales in other currencies are listed beside them, not added in.
  const otherCurrencies = (data.revenue_by_currency || []).filter((row) => row.currency !== 'AZN' && Number(row.amount || 0) !== 0);
  const otherCurrencyHint = otherCurrencies.length
    ? `+ ${otherCurrencies.map((row) => cashAmount(Number(row.amount || 0), row.currency)).join(' · ')}`
    : '';
  const cancelledCount = Number(data.cancelled_count || 0);

  return (
    <main className="sales-analytics-page">
      <header className="sales-analytics-head">
        <span className="sales-analytics-eyebrow"><BarChart3 size={16} /> Son 30 gün</span>
      </header>

      <section className="sales-analytics-kpis" aria-label="Əsas satış göstəriciləri">
        <Kpi label="Dövriyyə" value={money(data.revenue)} hint={["Son 30 gün üzrə sifarişlər", otherCurrencyHint].filter(Boolean).join(" · ")} icon={CircleDollarSign} tone="green" />
        <Kpi label="Sifariş sayı" value={data.orders_count || 0} hint={cancelledCount ? `${cancelledCount} ləğv edilib` : ''} icon={ShoppingCart} tone="blue" />
        <Kpi label="Açıq sifariş" value={data.open_orders || 0} icon={ReceiptText} tone="amber" />
        <Kpi label="Orta satış" value={money(data.avg_ticket)} hint={otherCurrencies.length ? 'AZN satışlar üzrə' : ''} icon={TrendingUp} tone="violet" />
      </section>

      <section className="sales-analytics-chart-grid">
        <Card title="Gündəlik satış dinamikası" subtitle={otherCurrencies.length ? 'Son 30 gün üzrə AZN satış məbləği' : 'Son 30 gün üzrə satış məbləği'}>
          <div className="sales-analytics-chart">
            {(data.daily || []).length ? (
              <Suspense fallback={<ChartLoading />}><DailySalesChart daily={data.daily} /></Suspense>
            ) : <EmptyBlock text="Bu dövr üzrə satış yoxdur." />}
          </div>
        </Card>

        <Card title="Status paylanması" subtitle="Sifarişlərin cari vəziyyəti">
          {statusData.length ? (
            <div className="sales-status-layout">
              <div className="sales-status-chart">
                <Suspense fallback={<ChartLoading />}><StatusDonutChart statusData={statusData} /></Suspense>
                <div className="sales-status-total"><strong>{statusTotal}</strong><span>sifariş</span></div>
              </div>
              <div className="sales-status-legend">
                {statusData.map((status) => (
                  <div key={status.name}>
                    <span className="sales-status-dot" style={{ background: status.color }} />
                    <span>{status.name}</span>
                    <strong>{status.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : <EmptyBlock text="Status məlumatı yoxdur." />}
        </Card>
      </section>

      <section className="sales-analytics-table-grid">
        <Card title="Top 5 müştəri" subtitle="Satış məbləğinə görə sıralama">
          <MiniTable
            rows={data.top_customers || []}
            columns={[
              { key: 'name', label: 'Müştəri' },
              { key: 'orders_count', label: 'Sifariş', align: 'right' },
              { key: 'amount', label: 'Məbləğ', align: 'right', format: money },
            ]}
 />
        </Card>
        <Card title="Top 5 məhsul" subtitle="Ən çox satılan məhsullar">
          <MiniTable
            rows={data.top_products || []}
            columns={[
              { key: 'name', label: 'Məhsul' },
              { key: 'qty', label: 'Miqdar', align: 'right', format: (value) => formatNumber(Number(value || 0)) },
              { key: 'amount', label: 'Məbləğ', align: 'right', format: money },
            ]}
 />
        </Card>
      </section>
    </main>
  );
}

function DashboardState({ text }) {
  return <div className="sales-analytics-state"><BarChart3 size={24} /><span>{text}</span></div>;
}

function Kpi({ label, value, hint = '', icon: Icon, tone }) {
  return (
    <article className={`sales-analytics-kpi tone-${tone}`}>
      <div><span>{label}</span><strong>{value}</strong>{hint && <small className="sales-analytics-kpi-hint">{hint}</small>}</div>
      <i><Icon size={20} /></i>
    </article>
  );
}

function Card({ title, subtitle, children }) {
  return (
    <article className="sales-analytics-card">
      <header><h2>{title}</h2><p>{subtitle}</p></header>
      {children}
    </article>
  );
}

function EmptyBlock({ text }) {
  return <div className="sales-analytics-empty"><BarChart3 size={24} /><span>{text}</span></div>;
}

function MiniTable({ rows, columns }) {
  if (!rows.length) return <EmptyBlock text="Bu dövr üzrə məlumat yoxdur." />;
  const maxAmount = Math.max(...rows.map((row) => Number(row.amount || 0)), 1);

  return (
    <div className="sales-ranking-scroll">
      <Table className="sales-ranking-table">
        <thead><tr><th aria-label="Sıra" />{columns.map((column) => <th key={column.key} className={column.align === 'right' ? 'is-right' : ''}>{column.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.name || 'row'}-${index}`}>
              <td><span className="sales-rank-badge">{index + 1}</span></td>
              {columns.map((column) => (
                <td key={column.key} className={column.align === 'right' ? 'is-right' : ''}>
                  {column.key === 'name' ? (
                    <div className="sales-ranking-name">
                      <strong>{row[column.key] || 'Adsız'}</strong>
                      <span style={{ width: `${Math.max(5, (Number(row.amount || 0) / maxAmount) * 100)}%` }} />
                    </div>
                  ) : (column.format ? column.format(row[column.key]) : row[column.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
