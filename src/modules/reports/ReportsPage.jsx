import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Boxes,
  CircleAlert,
  CreditCard,
  Download,
  Factory,
  Filter,
  RefreshCw,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { reportTemplates } from "../../data.js";
import { Button, EmptyState, MetricCard, Panel, PanelHeader, Select, SimpleTable as DataTable, StatusBadge, TwoLine } from "../../shared/ui/primitives.tsx";
import { formatMonthShort, formatPaymentDate, parsePaymentDate } from "../../services/date.js";
import { money, normalize, percent } from "../../services/format.js";
import { useAuth } from "../../auth/AuthProvider.jsx";
import { useLiveReportData } from "../../shared/hooks/useLiveReportData.js";
import { mapModuleSummary, useReportModules, useReportSeries, useReportTotals } from "../../shared/hooks/useReportTotals.ts";
import { useTenantRequestScope } from "../../shared/hooks/useTenantRequestScope.js";
import { downloadReportCsv, downloadReportPdf } from "../../shared/lib/reportDownload.js";
import { isCancelledOrder } from "../../shared/lib/salesDomain.ts";
import { creditReportBalance } from "../../shared/lib/creditReportBalance.ts";

// Older export rows stored "2026-11-21 09:52", newer ones "05.12.2026, 10:09"; show both the newer way.
const formatExportTime = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(value || ""));
  return match ? `${match[3]}.${match[2]}.${match[1]}, ${match[4]}:${match[5]}` : value || "—";
};

function sumRows(rows, key) {
  return rows.reduce((sum, row) => sum + Number(row[key] || 0), 0);
}

// The business date (order, expense, invoice, payment date) decides the period, as in the report_* database
// functions; createdAt is only a fallback, so an October expense entered in November stays in October.
function getRowDate(row, fallback) {
  const raw = row?.date || row?.orderDate || row?.at || row?.completedAt || row?.approvedAt || row?.createdAt;
  const parsed = raw ? new Date(raw) : new Date(fallback);
  return Number.isNaN(parsed.getTime()) ? new Date(fallback) : parsed;
}

function inSelectedPeriod(row, period, snapshotDate) {
  if (period === "Hamısı") return true;
  const date = getRowDate(row, snapshotDate);
  const snapshot = new Date(snapshotDate);
  if (period === "Bu ay") {
    return date.getFullYear() === snapshot.getFullYear() && date.getMonth() === snapshot.getMonth();
  }
  if (period === "Bu rüb") {
    return date.getFullYear() === snapshot.getFullYear() && Math.floor(date.getMonth() / 3) === Math.floor(snapshot.getMonth() / 3);
  }
  return date.getFullYear() === snapshot.getFullYear();
}

function isCancelledExpense(row) {
  const status = normalize(row?.status);
  return status.includes("imtina") || status.includes("ləğv") || status.includes("cancel") || status.includes("reject");
}

// Draft and pending expenses are not costs yet: the ledger books an expense once it is approved or paid, and the
// server total (report_totals since 20261206090000) counts the same way. They are shown apart as "təsdiq gözləyən".
function isPendingExpense(row) {
  const status = normalize(row?.status);
  return status === "draft" || status === "pending" || status.includes("gözlə") || status.includes("qaralama");
}
const isCountedExpense = (row) => !isCancelledExpense(row) && !isPendingExpense(row);

function buildMonthlyTrend(orders, expenses, snapshotDate) {
  const snapshot = new Date(snapshotDate);
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(snapshot.getFullYear(), snapshot.getMonth() - (5 - index), 1);
    const sameMonth = (row) => {
      const rowDate = getRowDate(row, snapshotDate);
      return rowDate.getFullYear() === date.getFullYear() && rowDate.getMonth() === date.getMonth();
    };
    return {
      label: formatMonthShort(date),
      revenue: orders.filter(sameMonth).reduce((sum, row) => sum + Number(row.amount || 0), 0),
      expense: expenses
        .filter((row) => sameMonth(row) && isCountedExpense(row))
        .reduce((sum, row) => sum + Number(row.amount || 0), 0),
    };
  });
}

export function ReportsPage({
  orders = [],
  credits = [],
  employees = [],
  warehouseStock = {},
  warehouses = [],
  products = [],
  exports = [],
  onExport,
  canExport = true,
  snapshotDate,
  buildExecutiveInsights,
  buildReportPackage,
}) {
  const { activeTenantId } = useAuth();
  const [period, setPeriod] = useState("Bu ay");
  const [warehouseFilter, setWarehouseFilter] = useState("all");
  const [moduleFilter, setModuleFilter] = useState("Hamısı");
  const { scope, begin } = useTenantRequestScope(JSON.stringify([activeTenantId, period, warehouseFilter, moduleFilter, snapshotDate]));
  const [pendingExport, setPendingExport] = useState(null);
  // Full rows load only for a warehouse filter (server functions are company-wide) or an export.
  const live = useLiveReportData(activeTenantId, { enabled: warehouseFilter !== "all" || Boolean(pendingExport) });
  // "Yenilə" bumps the revision so the server totals, chart and module summary are read again with the rows.
  const [revision, setRevision] = useState(0);
  const serverModulesRaw = useReportModules(activeTenantId, period, snapshotDate, revision);
  // The server answers for the whole company or for the selected warehouse (orders, their booked cost, production).
  const serverTotalsRaw = useReportTotals(activeTenantId, period, snapshotDate, revision, warehouseFilter === "all" ? null : warehouseFilter);
  const serverSeries = useReportSeries(activeTenantId, snapshotDate, revision);
  const refreshReports = () => { live.refresh(); setRevision((value) => value + 1); };
  const [riskFilter, setRiskFilter] = useState("Hamısı");
  const [exportState, setExportState] = useState(null);
  const exporting = pendingExport?.scope === scope ? `${pendingExport.report.title}:${pendingExport.format}` : exportState?.scope === scope ? exportState.key : '';
  const exportError = exportState?.scope === scope ? exportState.error : '';
  const reportExpenses = live.expenses;
  const reportVendors = live.vendors;
  const reportPurchaseOrders = live.purchaseOrders;
  const reportInvoices = live.invoices;
  const reportCashEntries = live.cashEntries;
  const reportProduction = live.productionPlans;
  const exportReady = canExport && !live.error;
  const dataReady = live.loaded && !live.loading;

  const filteredOrders = useMemo(
    () =>
      orders.filter(
        (row) =>
          !isCancelledOrder(row) &&
          inSelectedPeriod(row, period, snapshotDate) &&
          (warehouseFilter === "all" || row.warehouseId === warehouseFilter),
      ),
    [orders, period, snapshotDate, warehouseFilter],
  );
  const filteredExpenses = useMemo(
    () => reportExpenses.filter((row) => inSelectedPeriod(row, period, snapshotDate)),
    [reportExpenses, period, snapshotDate],
  );
  const filteredPurchaseOrders = useMemo(
    () =>
      reportPurchaseOrders.filter(
        (row) =>
          inSelectedPeriod(row, period, snapshotDate) &&
          (warehouseFilter === "all" || row.warehouseId === warehouseFilter),
      ),
    [reportPurchaseOrders, period, snapshotDate, warehouseFilter],
  );
  const filteredProduction = useMemo(
    () =>
      reportProduction.filter(
        (row) =>
          inSelectedPeriod(row, period, snapshotDate) &&
          (warehouseFilter === "all" || row.warehouseId === warehouseFilter),
      ),
    [reportProduction, period, snapshotDate, warehouseFilter],
  );
  const filteredWarehouseStock = useMemo(() => {
    if (warehouseFilter === "all") return warehouseStock;
    return { [warehouseFilter]: warehouseStock[warehouseFilter] || [] };
  }, [warehouseFilter, warehouseStock]);
  const filteredCashEntries = useMemo(
    () => reportCashEntries.filter((row) => inSelectedPeriod(row, period, snapshotDate)),
    [reportCashEntries, period, snapshotDate],
  );
  const filteredInvoices = useMemo(
    () => reportInvoices.filter((row) => inSelectedPeriod(row, period, snapshotDate)),
    [reportInvoices, period, snapshotDate],
  );

  const executiveInsights = useMemo(
    () => buildExecutiveInsights({ orders: filteredOrders, credits, vendors: reportVendors, employees }),
    [buildExecutiveInsights, filteredOrders, credits, reportVendors, employees],
  );
  const reportPackage = useMemo(
    () =>
      buildReportPackage({
        orders: filteredOrders,
        credits,
        vendors: reportVendors,
        employees,
        expenses: filteredExpenses,
        warehouseStock: filteredWarehouseStock,
        products,
        purchaseOrders: filteredPurchaseOrders,
        productionPlans: filteredProduction,
        invoices: filteredInvoices,
        cashEntries: filteredCashEntries,
      }),
    [
      buildReportPackage,
      filteredOrders,
      credits,
      reportVendors,
      employees,
      filteredExpenses,
      filteredWarehouseStock,
      products,
      filteredPurchaseOrders,
      filteredProduction,
      filteredInvoices,
      filteredCashEntries,
    ],
  );

  const productByName = useMemo(
    () => new Map(products.map((product) => [normalize(product.name), product])),
    [products],
  );
  // Headline totals come from the database, for the company or the selected warehouse; row sums are only the
  // fallback when the server read fails.
  const serverTotals = serverTotalsRaw;
  const revenue = serverTotals ? serverTotals.revenue : sumRows(filteredOrders, "amount");
  // The server cost matches the server revenue (the period's orders, cost booked at delivery). The row sum below is
  // only the fallback for a failed server read or a database without sales_cost.
  const serverSalesCost = serverTotals?.sales_cost ?? null;
  const rowSalesCost = filteredOrders.reduce(
    (sum, order) =>
      sum +
      (order.productLines || []).reduce((lineSum, line) => {
        const product = productByName.get(normalize(line.product));
        return lineSum + Number(line.qty || 0) * Number(product?.costPrice || line.costPrice || 0);
      }, 0),
    0,
  );
  const salesCost = serverSalesCost ?? rowSalesCost;
  const estimatedSalesCost = serverSalesCost === null ? 0 : serverTotals.sales_cost_estimated;
  const operatingExpense = serverTotals ? serverTotals.operating_expense : filteredExpenses
    .filter(isCountedExpense)
    .reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const pendingExpense = serverTotals?.pending_expense ?? filteredExpenses
    .filter((row) => !isCancelledExpense(row) && isPendingExpense(row))
    .reduce((sum, row) => sum + Number(row.amount || 0), 0);
  const grossProfit = revenue - salesCost;
  const netResult = grossProfit - operatingExpense;
  const stockRows = Object.values(filteredWarehouseStock).flatMap((rows) => rows || []);
  const stockValue = stockRows.reduce(
    (sum, row) => sum + Number(row.total || 0) * Number(row.costPrice || row.price || 0),
    0,
  );
  const productionCost = serverTotals ? serverTotals.production_cost : filteredProduction.reduce((sum, row) => sum + Number(row.totalCost || 0), 0);
  // Debtors behind "Açıq borc": customers with an open credit or invoice balance ("0 müştəri" stood next to 650 ₼
  // because it counted this period's buyers).
  const debtorCount = new Set([
    ...credits.filter((credit) => Number(credit.balance || 0) > 0).map((credit) => credit.customerId || credit.customer),
    ...(reportInvoices || []).filter((row) => row.status !== "cancelled" && Number(row.total || 0) > Number(row.paid_amount || 0))
      .map((row) => row.customer_id || row.customer?.name),
  ].filter(Boolean)).size;
  const orderCount = serverTotals ? serverTotals.order_count : filteredOrders.length;
  const averageOrder = orderCount ? revenue / orderCount : 0;
  // Chart and risk register come from the database; row-based builders are the offline fallback.
  const trendRows = useMemo(
    () => serverSeries?.trend || buildMonthlyTrend(orders, reportExpenses, snapshotDate),
    [serverSeries, orders, reportExpenses, snapshotDate],
  );
  const maxTrendValue = Math.max(0, ...trendRows.flatMap((row) => [row.revenue, row.expense]));

  const serverModules = useMemo(
    () => (warehouseFilter === "all" && serverModulesRaw ? mapModuleSummary(serverModulesRaw, money) : null),
    [warehouseFilter, serverModulesRaw],
  );
  const moduleRows = useMemo(() => {
    if (serverModules) {
      const hr = reportPackage.moduleRows.filter((row) => row.module === "HR");
      const rows = [...serverModules.rows, ...hr, serverModules.production];
      return moduleFilter === "Hamısı" ? rows : rows.filter((row) => row.module === moduleFilter);
    }
    const rows = [...reportPackage.moduleRows];
    rows.push({
      module: "İstehsalat",
      metric: money(productionCost),
      count: `${filteredProduction.length} plan`,
      signal: filteredProduction.some((row) => normalize(row.status).includes("risk"))
        ? "Xammal riski var"
        : `${filteredProduction.filter((row) => /istehsal edildi|tamamlandı/.test(normalize(row.status))).length} tamamlanıb`,
      status: filteredProduction.some((row) => normalize(row.status).includes("risk")) ? "Risk" : "Hazır",
    });
    return moduleFilter === "Hamısı" ? rows : rows.filter((row) => row.module === moduleFilter);
  }, [serverModules, reportPackage.moduleRows, productionCost, filteredProduction, moduleFilter]);

  const productionRisks = serverModules ? serverModules.productionRisks : filteredProduction
    .filter((row) => normalize(row.status).includes("risk") || row.materials?.some((item) => !item.enough))
    .map((row) => ({
      id: row.id,
      area: "İstehsalat",
      title: row.product,
      amount: Number(row.totalCost || 0),
      owner: row.warehouseName,
      action: row.bottleneck || "Xammal təminatı",
      priority: "Yüksək",
      status: "Xammal riski",
    }));
  const allRiskRows = [...productionRisks, ...(serverSeries?.risks || reportPackage.riskRows)];
  const riskAreas = ["Hamısı", ...new Set(allRiskRows.map((row) => row.area))];
  const visibleRiskRows = allRiskRows.filter(
    (row) =>
      (riskFilter === "Hamısı" || row.area === riskFilter) &&
      (moduleFilter === "Hamısı" || normalize(row.area).includes(normalize(moduleFilter))),
  );

  const topProducts = useMemo(() => {
    const byProduct = new Map();
    filteredOrders.forEach((order) => {
      (order.productLines || []).forEach((line) => {
        const current = byProduct.get(line.product) || { count: 0, amount: 0 };
        byProduct.set(line.product, {
          count: current.count + Number(line.qty || 0),
          amount: current.amount + Number(line.qty || 0) * Number(line.price || 0),
        });
      });
    });
    return [...byProduct.entries()]
      .map(([name, values]) => [name, values.count, values.amount])
      .sort((a, b) => b[2] - a[2])
      .slice(0, 5);
  }, [filteredOrders]);

  const reportPayload = (title) => {
    const common = {
      title,
      period,
      summary: [
        ["Satış dövriyyəsi (ƏDV daxil)", money(revenue)], ["Ümumi mənfəət", money(grossProfit)],
        ["Xalis nəticə", money(netResult)], ["Anbar dəyəri", money(stockValue)],
        ["Açıq borc", money(reportPackage.creditBalance + reportPackage.invoiceBalance)],
      ],
    };
    if (title.startsWith('İdarəetmə paketi')) return { ...common, columns: ['Modul', 'Göstərici', 'Say', 'Siqnal', 'Status'],
      rows: moduleRows.map(row => [row.module, row.metric, row.count, row.signal, row.status]) };
    if (title === "Aylıq satış hesabatı") return { ...common, columns: ["Sifariş", "Müştəri", "Tarix", "Məhsul", "Məbləğ"], rows: filteredOrders.map((row) => [row.orderNo || row.id, row.customer, row.date, row.products, money(row.amount)]) };
    if (title === "Maliyyə mənfəət/zərər") return { ...common, columns: ["Tarix", "Kateqoriya", "Təsvir", "Status", "Məbləğ"], rows: filteredExpenses.map((row) => [row.date, row.category, row.description, row.status, money(row.amount)]) };
    if (title === "Anbar hərəkəti") return { ...common, columns: ["Məhsul", "Kod", "Qalıq", "Rezerv", "Maya", "Dəyər"], rows: stockRows.map((row) => [row.product, row.sku, row.total, row.reserved, money(row.costPrice || row.price), money(Number(row.total || 0) * Number(row.costPrice || row.price || 0))]) };
    return { ...common, columns: ["Müqavilə", "Müştəri", "Status", "Müddət", "Qalıq"], rows: credits.map((row) => [row.contractId || row.id, row.customer, row.status, `${row.months || row.termMonths || "—"} ay`, money(creditReportBalance(row))]) };
  };

  const runDownload = async (report, format) => {
    if (!exportReady || (exporting && !pendingExport)) return;
    if (!dataReady) { setPendingExport({ scope, report, format }); return; }
    const isCurrent = begin('download');
    const key = `${report.title}:${format}`;
    setExportState({ scope, key, error: '' });
    try {
      const payload = reportPayload(report.title);
      if (format === "PDF") await downloadReportPdf(payload, { isCurrent });
      else downloadReportCsv(payload);
      if (!isCurrent()) return;
      const saved = await onExport(report.title, format, { ...reportPackage, period, moduleRows, riskRows: allRiskRows });
      if (saved === null) throw new Error('Audit qeydi serverdə saxlanmadı.');
    } catch (error) {
      if (isCurrent()) setExportState({ scope, key: '', error: `İxrac tamamlanmadı: ${error.message || error}` });
    } finally {
      if (isCurrent()) setExportState(current => ({ ...current, key: '' }));
    }
  };

  useEffect(() => {
    if (!pendingExport) return;
    if (pendingExport.scope !== scope || live.error || !canExport) {
      setPendingExport(null);
      return;
    }
    if (!dataReady) return;
    setPendingExport(null);
    if (pendingExport.scope === scope) runDownload(pendingExport.report, pendingExport.format);
    // runDownload reads the freshly loaded rows of this render; rerunning only on these inputs is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingExport, dataReady, scope, live.error, canExport]);

  return (
    <div className="stack reports-module">
      <section className="reports-filter-bar">
        <div><Filter size={16} /><strong>Hesabat filtrləri</strong></div>
        <label>
          <span>Dövr</span>
          <Select aria-label="Dövr" value={period} onChange={(event) => setPeriod(event.target.value)}>
            <option>Bu ay</option><option>Bu rüb</option><option>Bu il</option><option>Hamısı</option>
          </Select>
        </label>
        <label>
          <span>Modul</span>
          <Select aria-label="Modul" value={moduleFilter} onChange={(event) => setModuleFilter(event.target.value)}>
            <option>Hamısı</option><option>Satış</option><option>Kredit</option><option>Anbar</option>
            <option>Təchizatçı / alış sifarişi</option><option>İstehsalat</option><option>Maliyyə</option><option>Faktura</option><option>HR</option>
          </Select>
        </label>
        <label>
          <span>Anbar</span>
          <Select aria-label="Anbar" value={warehouseFilter} onChange={(event) => setWarehouseFilter(event.target.value)}>
            <option value="all">Bütün anbarlar</option>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </Select>
        </label>
        <Button variant="secondary"  type="button" disabled={live.loading} onClick={refreshReports} title="Real datanı yenilə">
          <RefreshCw size={16} /> {live.loading ? "Yenilənir" : "Yenilə"}
        </Button>
      </section>

      {live.error && <div role="alert" className="inline-alert danger">Hesabat məlumatları yüklənmədi. İxrac dayandırılıb. {live.error.message}</div>}
      {live.degraded && !live.error && <div className="inline-alert warning">Canlı hesabat bağlantısı zəifləyib. «Yenilə» ilə təkrar yoxlayın.</div>}
      {exportError && <div className="inline-alert danger">{exportError}</div>}

      <section className="metric-grid four">
        {/* Order-date sales including VAT; the ledger's revenue (delivered sales, without VAT) is on Maliyyə hesabatları. */}
        <MetricCard label="Satış dövriyyəsi" value={money(revenue)} trend={`${orderCount} sifariş · orta ${money(averageOrder)} · ƏDV daxil`} icon={Wallet} tone="success" />
        <MetricCard label="Ümumi mənfəət" value={money(grossProfit)} trend={`Marja ${percent(revenue ? (grossProfit / revenue) * 100 : 0)}${estimatedSalesCost > 0 ? ` · ${money(estimatedSalesCost)} təxmini maya` : ""}`} icon={TrendingUp} tone={grossProfit >= 0 ? "success" : "danger"} />
        <MetricCard label="Xalis nəticə" value={money(netResult)} trend={`${money(operatingExpense)} xərc${pendingExpense > 0 ? ` · ${money(pendingExpense)} təsdiq gözləyir` : ''}`} icon={BarChart3} tone={netResult >= 0 ? "primary" : "danger"} />
        <MetricCard label="Açıq borc" value={money(reportPackage.creditBalance + reportPackage.invoiceBalance)} trend={`${debtorCount} borclu müştəri`} icon={CreditCard} tone="warning" />
      </section>

      {/* Production cost is in the module table (İstehsalat row); the readiness score stays in each export. */}
      <section className="reports-summary-strip" data-testid="reports-control-panel">
        <span>Anbar dəyəri <strong>{money(stockValue)}</strong> · {stockRows.length} stok sətri</span>
        <span>Risk siqnalı <strong>{allRiskRows.length}</strong></span>
        <span>Məlumat vəziyyəti <strong>{formatPaymentDate(parsePaymentDate(snapshotDate))}</strong></span>
      </section>

      <section className="reports-analytics-grid">
        <Panel className="reports-trend-panel">
          <PanelHeader title="Gəlir və xərc trendi" subtitle="Son 6 ay üzrə müqayisə" icon={BarChart3} />
          {trendRows.every((row) => !row.revenue && !row.expense) && (
            <p className="reports-trend-empty">Son 6 ayda gəlir və ya xərc qeydə alınmayıb.</p>
          )}
          <div className="reports-trend-chart">
            {trendRows.map((row) => (
              <div className="reports-trend-column" key={row.label}>
                <div className="reports-trend-bars">
                  {row.revenue > 0 && <span className="revenue" style={{ height: `${(row.revenue / maxTrendValue) * 100}%` }} title={money(row.revenue)} />}
                  {row.expense > 0 && <span className="expense" style={{ height: `${(row.expense / maxTrendValue) * 100}%` }} title={money(row.expense)} />}
                </div>
                <strong>{row.label}</strong>
              </div>
            ))}
          </div>
          <div className="reports-chart-legend"><span className="revenue">Gəlir</span><span className="expense">Xərc</span></div>
          {maxTrendValue > 0 && <TrendValues columns={["Gəlir", "Xərc"]}
            rows={trendRows.map(row => ({month: row.label, values: [money(row.revenue), money(row.expense)]}))} />}
        </Panel>

        <Panel>
          <PanelHeader title="Rəhbərlik xülasəsi" subtitle="Avtomatik operativ nəticələr" icon={TrendingUp} />
          <div className="executive-insight-grid reports-insights">
            {executiveInsights.map((insight) => (
              <div className={`executive-insight-card ${insight.tone}`} key={insight.title}>
                <span>{insight.title}</span><strong>{insight.value}</strong><small>{insight.desc}</small>
              </div>
            ))}
          </div>
        </Panel>
      </section>

      <Panel className="report-module-panel" data-testid="report-module-panel">
        <PanelHeader title="Modullar üzrə analitika" subtitle="Əsas metrik, həcm və nəzarət siqnalları" icon={Boxes} />
        <DataTable tableClassName="adaptive-table"
          columns={["Modul", "Əsas metrik", "Həcm", "Siqnal", "Status"]}
          rows={moduleRows.map((row) => [
            <strong>{row.module}</strong>, row.metric, row.count, row.signal, <StatusBadge status={row.status} />,
          ])}
 />
      </Panel>

      <Panel className="report-risk-panel" data-testid="report-risk-panel">
        <PanelHeader title="Risk reyestri" subtitle="Kredit, stok, satınalma, istehsal və maliyyə üzrə operativ siyahı" icon={CircleAlert} />
        <div className="report-risk-toolbar">
          <div className="report-risk-tabs">
            {riskAreas.map((area) => (
              <button key={area} className={riskFilter === area ? "active" : ""} onClick={() => setRiskFilter(area)}>{area}</button>
            ))}
          </div>
          <span>{visibleRiskRows.length}/{allRiskRows.length} siqnal</span>
        </div>
        {visibleRiskRows.length ? (
          <DataTable tableClassName="adaptive-table"
            columns={["Sahə", "Mövzu", "Məbləğ", "Məsul/Mənbə", "Növbəti addım", "Prioritet", "Status"]}
            rows={visibleRiskRows.map((row) => [
              row.area,
              row.title,
              money(row.amount),
              row.owner || "—",
              row.action,
              <StatusBadge status={row.priority} />,
              <StatusBadge status={row.status} />,
            ])}
 />
        ) : <EmptyState kind="filtered" title="Seçilmiş filtr üzrə risk yoxdur" />}
      </Panel>

      <section className="dashboard-grid">
        <Panel className="span-2">
          <PanelHeader title="Hesabatlar" subtitle="Hesabatı PDF və ya Excel kimi yükləyin" />
          <div className="report-list">
            {[...reportTemplates, { title: `İdarəetmə paketi · ${period}`, desc: "Bütün modullar üzrə əsas göstərici, həcm və siqnallar", cadence: period, isPackage: true }].map((report) => (
              <article key={report.title} className="report-row report-template-row">
                <div><strong>{report.title}</strong><span>{report.desc}</span><small>{report.cadence}</small></div>
                <StatusBadge status={report.cadence} />
                <div className="report-actions">
                  <Button variant="secondary" size="compact"  onClick={() => runDownload(report, "PDF")} disabled={!exportReady || Boolean(exporting)}><Download size={16} /> {exporting === `${report.title}:PDF` ? "Hazırlanır" : "PDF"}</Button>
                  <Button variant="primary" size="compact"  data-testid={report.isPackage ? "report-package-export" : "report-template-export"} onClick={() => runDownload(report, "Excel")} disabled={!exportReady || Boolean(exporting)}><Download size={16} /> {exporting === `${report.title}:Excel` ? "Hazırlanır" : "Excel"}</Button>
                </div>
              </article>
            ))}
          </div>
        </Panel>
        <Panel>
          <PanelHeader title="Top 5 məhsul" subtitle={`${period} üzrə satış`} />
          <div className="rank-list product">
            {topProducts.map(([name, count, amount], index) => (
              <div className="rank-row" key={name}><span>{index + 1}</span><TwoLine title={name} subtitle={`${count} ədəd`} /><strong>{money(amount)}</strong></div>
            ))}
            {!topProducts.length && <EmptyState title="Satış məlumatı yoxdur" />}
          </div>
        </Panel>
      </section>

      <Panel>
        <PanelHeader title="Son yükləmələr" subtitle="Kim, nə vaxt, hansı hesabatı yüklədi" icon={Download} />
        <DataTable tableClassName="adaptive-table"
          columns={["Hesabat", "Format", "Dövr", "Vaxt", "İcraçı", "Status"]}
          rows={exports.map((row) => [
            <strong>{row.title}</strong>, row.format || "PDF", row.period || row.snapshot?.period || "—",
            formatExportTime(row.at), row.owner, <StatusBadge status={row.status} />,
          ])}
 />
        {!exports.length && <EmptyState title="Hələ hesabat yüklənməyib" />}
      </Panel>
    </div>
  );
}
import TrendValues from "../../shared/ui/TrendValues";
