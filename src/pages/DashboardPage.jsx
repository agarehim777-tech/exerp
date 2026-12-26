import {
  Award,
  BadgeDollarSign,
  CalendarClock,
  CircleAlert,
  PackageSearch,
  Plus,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useState } from "react";
import { Button, MetricCard, Panel, PanelHeader, Select, Skeleton } from "../shared/ui/primitives.tsx";
import { usePermissions } from "../shared/hooks/usePermissions.js";
import { cashAmount, money, percent } from "../services/format.js";
import { formatCurrencyTotals, sumByCurrency } from "../shared/lib/currencyTotals.ts";
import { useAuth } from "../auth/AuthProvider.jsx";
import { useCashbook } from "../shared/hooks/useCashbook.js";
import { useSalesHistory } from "../shared/hooks/useSalesHistory.ts";
import { buildMonthlySales } from "../shared/lib/monthlySales.ts";
import MonthlySalesChart from "../shared/ui/MonthlySalesChart.tsx";
import TrendValues from "../shared/ui/TrendValues";
import { getCreditDisplayPlan, getCreditPaymentState, getOrderSellerBonuses, normalizeOrderProductLines } from "../shared/lib/appDomain.jsx";
import { pathForModule } from "../config/routes.js";

const closedOrderStatuses = new Set(["delivered", "cancelled", "təhvil verilib", "ləğv edilib"]);

function orderDate(order) {
  const value = order.order_date || order.date || order.created_at;
  const date = value ? new Date(`${String(value).slice(0, 10)}T00:00:00`) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function orderAmount(order) {
  return Math.max(0, Number(order.total ?? order.amount ?? 0));
}

const orderCurrency = (order) => String(order.currency || "AZN").trim().toUpperCase() || "AZN";

function isCancelled(order) {
  return String(order.status || "").toLocaleLowerCase("az-AZ").includes("ləğv") || String(order.status || "").toLowerCase() === "cancelled";
}

function monthStart(date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

/** `sales` are the rows revenue is summed from: the loaded orders, or the full recent history when those are not all of them. */
export function buildRealtimeDashboard(orders = [], customers = [], now = new Date(), currency = "AZN", sales = orders) {
  const currentStart = monthStart(now);
  const nextStart = monthStart(now, 1);
  const previousStart = monthStart(now, -1);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const validOrders = orders.filter((order) => !isCancelled(order));
  const revenueFor = (from, to) => sales.filter((order) => !isCancelled(order)).reduce((sum, order) => {
    const date = orderDate(order);
    return date && date >= from && date < to && orderCurrency(order) === currency ? sum + orderAmount(order) : sum;
  }, 0);
  const revenue = revenueFor(currentStart, nextStart);
  const previousRevenue = revenueFor(previousStart, currentStart);
  const revenueChange = previousRevenue > 0 ? ((revenue - previousRevenue) / previousRevenue) * 100 : revenue > 0 ? 100 : 0;
  const newCustomers = customers.filter((customer) => {
    const value = customer.created_at || customer.createdAt;
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime()) && date >= currentStart && date < nextStart;
  }).length;
  const openOrders = orders.filter((order) => !closedOrderStatuses.has(String(order.status || "").toLocaleLowerCase("az-AZ"))).length;
  const weeklyOrders = validOrders.filter((order) => {
    const date = orderDate(order);
    return date && date >= weekStart && date <= now;
  }).length;
  // The same stretch of last week (Monday up to this weekday), so the comparison is like for like.
  const previousWeekStart = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() - 7);
  const previousWeekNow = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7, 23, 59, 59);
  const previousWeeklyOrders = validOrders.filter((order) => {
    const date = orderDate(order);
    return date && date >= previousWeekStart && date <= previousWeekNow;
  }).length;
  // "Aktiv müştəri" = customers with a (not cancelled) sale this month, as Hesabatlar counts active customers for
  // a period; it was the size of the whole customer list.
  const buyersBetween = (from, to) => new Set(validOrders.filter((order) => {
    const date = orderDate(order);
    return date && date >= from && date < to;
  }).map((order) => order.customerId || order.customer).filter(Boolean)).size;
  const activeCustomers = buyersBetween(currentStart, nextStart);
  const previousActiveCustomers = buyersBetween(previousStart, currentStart);
  return {
    revenue, previousRevenue, revenueChange, activeCustomers, previousActiveCustomers, totalCustomers: customers.length,
    newCustomers, openOrders, weeklyOrders, previousWeeklyOrders,
  };
}

/**
 * What needs doing today, from data the app already holds: credit instalments due today and overdue (the
 * next instalment of each credit, as on the credit page), expenses waiting for approval and the cash balance.
 * cashBalance is null until the server ledger has loaded; only AZN accounts are summed.
 */
export function buildTodayActions({ credits = [], expenses = [], cashAccounts = [], ledgerAccounts = null } = {}) {
  const dueToday = { count: 0, amount: 0 };
  const overdue = { count: 0, amount: 0 };
  for (const credit of credits) {
    const state = getCreditPaymentState(credit, getCreditDisplayPlan(credit));
    // Overdue: everything already late on the credit (same total as Kreditlər); due today: today's instalment.
    if (state.isOverdue) { overdue.count += 1; overdue.amount += Number(state.overdueAmount || 0); }
    else if (state.isDueToday) { dueToday.count += 1; dueToday.amount += Number(state.nextInstallment?.amount || 0); }
  }
  const waiting = expenses.filter((expense) => ["pending", "draft"].includes(expense.status));
  const currencyOf = new Map(cashAccounts.map((account) => [account.id, String(account.currency || "AZN").toUpperCase()]));
  const pendingExpenses = { count: waiting.length, totals: sumByCurrency(waiting.map((expense) => ({
    amount: expense.amount, currency: expense.currency || currencyOf.get(expense.cash_account_id),
  }))) };
  const azn = ledgerAccounts ? ledgerAccounts.filter((account) => (currencyOf.get(account.id) || "AZN") === "AZN") : null;
  return {
    dueToday,
    overdue,
    pendingExpenses,
    cashBalance: azn ? azn.reduce((sum, account) => sum + Number(account.balance || 0), 0) : null,
    otherCurrencyAccounts: ledgerAccounts ? ledgerAccounts.length - azn.length : 0,
  };
}

/**
 * The revenue card's comparison line. Early in a month with no sales yet, or after a month without sales, a
 * percentage says nothing ("-100%", "+100%"), so the card says what happened in words; a fall is red.
 * @param {{ revenue: number, previousRevenue: number, revenueChange: number }} dashboard
 * @returns {{ trend: string, trendTone: "up" | "down" | "neutral" }}
 */
export function revenueTrend({ revenue, previousRevenue, revenueChange }) {
  if (!revenue) return { trend: "Bu ay hələ satış yoxdur", trendTone: "neutral" };
  if (!previousRevenue) return { trend: "Keçən ay satış yox idi", trendTone: "neutral" };
  return revenueChange >= 0
    ? { trend: `+${percent(revenueChange)} keçən aya`, trendTone: "up" }
    : { trend: `${percent(revenueChange)} keçən aya`, trendTone: "down" };
}

/**
 * A count card's comparison line, in words: "+3 keçən aya", "2 az keçən həftəyə", "Keçən ayla eyni".
 * More is green, fewer is red, no change is grey.
 * @param {number} current
 * @param {number} previous
 * @param {"ay" | "həftə"} period
 * @returns {{ trend: string, trendTone: "up" | "down" | "neutral" }}
 */
export function countTrend(current, previous, period) {
  const against = period === "həftə" ? "keçən həftəyə" : "keçən aya";
  const difference = current - previous;
  if (!difference) return { trend: period === "həftə" ? "Keçən həftə ilə eyni" : "Keçən ayla eyni", trendTone: "neutral" };
  return difference > 0
    ? { trend: `+${difference} ${against}`, trendTone: "up" }
    : { trend: `${Math.abs(difference)} az ${against}`, trendTone: "down" };
}

export default function DashboardPage({
  orders,
  customers,
  onOpenPendingExpenses,
  ordersLoaded = true,
  hasMoreOrders = false,
  credits = [],
}) {
  const navigate = useNavigate();
  const { activeMembership } = useAuth();
  // Roles without the cash module (a seller) see no cash balance or expenses here.
  const showsCash = usePermissions().canView("finance");
  const cashbook = useCashbook(showsCash ? activeMembership?.tenant_id : null);
  const [preferredCurrency, setPreferredCurrency] = useState("AZN");
  const validOrders = orders.filter((order) => !isCancelled(order));
  const currencies = [...new Set(validOrders.map(orderCurrency))].sort();
  const currency = currencies.includes(preferredCurrency) ? preferredCurrency
    : currencies.includes("AZN") ? "AZN" : currencies[0] || "AZN";
  // Only the newest sales are in memory; with more in the database the chart's months are read on their own.
  const history = useSalesHistory(activeMembership?.tenant_id, ordersLoaded && hasMoreOrders,
    `${orders.length}:${orders[0]?.id || ""}:${orders.reduce((sum, order) => sum + orderAmount(order), 0)}`);
  const sales = hasMoreOrders ? history.rows : orders;
  const chart = sales ? buildMonthlySales(sales, new Date(), currency) : null;
  const dashboard = buildRealtimeDashboard(orders, customers, new Date(), currency, sales || orders);
  const today = buildTodayActions({ credits, expenses: cashbook.expenses, cashAccounts: cashbook.accounts,
    ledgerAccounts: cashbook.ledgerReady ? cashbook.summary?.accounts || [] : null });
  const activeOrders = validOrders.filter((order) => orderCurrency(order) === currency);
  const sellerPerformance = [...activeOrders.reduce((map, order) => {
    const sellers = getOrderSellerBonuses(order).filter((row) => row.seller);
    const primarySeller = sellers[0];
    if (!primarySeller) return map;
    const current = map.get(primarySeller.seller) || {
      name: primarySeller.seller,
      orders: new Set(),
      sales: 0,
    };
    current.orders.add(order.id || `${primarySeller.seller}-primary`);
    current.sales += orderAmount(order);
    map.set(primarySeller.seller, current);
    return map;
  }, new Map()).values()]
    .map((row) => ({ ...row, orderCount: row.orders.size }))
    .sort((a, b) => b.sales - a.sales);
  const maxSellerSales = Math.max(1, ...sellerPerformance.map((row) => row.sales));
  const productPerformance = [...activeOrders.reduce((map, order) => {
    const lines = normalizeOrderProductLines(order.productLines || order.items || []);
    lines.forEach((line) => {
      const current = map.get(line.product) || { name: line.product, quantity: 0, sales: 0, orders: new Set() };
      current.quantity += Number(line.qty || 0);
      current.sales += Number(line.qty || 0) * Number(line.price ?? line.unit_price ?? 0);
      current.orders.add(order.id);
      map.set(line.product, current);
    });
    return map;
  }, new Map()).values()]
    .map((row) => ({ ...row, orderCount: row.orders.size }))
    .sort((a, b) => b.quantity - a.quantity || b.sales - a.sales);
  const maxProductQuantity = Math.max(1, ...productPerformance.map((row) => row.quantity));

  return (
    <div className="stack dashboard-page density-comfortable">
      <section className="mobile-operations" aria-label="Sürətli əməliyyatlar">
        <Button onClick={() => navigate('/satis/sifarisler')}><Plus size={18} /><span>Satış</span></Button>
        <Button variant="ghost" onClick={() => navigate('/maliyye/kassa')}><BadgeDollarSign size={18} /><span>Ödəniş</span></Button>
        <Button variant="ghost" onClick={() => navigate('/anbar/qaliqlar')}><PackageSearch size={18} /><span>Stok</span></Button>
        <Button variant="ghost" onClick={() => navigate('/sistem/barisdirma')}><CircleAlert size={18} /><span>Nəzarət</span></Button>
      </section>
      {/* Pending expenses are counted once, in "Bu gün" below; the top row keeps sales and customers. */}
      {currencies.length > 1 && <div className="ui-table-actions">
        <label className="ui-field">
          <span>Satış valyutası</span>
          <Select value={currency} onChange={(event) => setPreferredCurrency(event.target.value)}>
            {currencies.map((code) => <option key={code}>{code}</option>)}
          </Select>
        </label>
      </div>}
      <section className="metric-grid three">
        <MetricCard
          label="Aylıq gəlir"
          value={cashAmount(dashboard.revenue, currency)}
          {...revenueTrend(dashboard)}
          icon={Wallet}
          tone="success"
        />
        <MetricCard
          label="Bu ay alış edən"
          value={dashboard.activeCustomers}
          {...countTrend(dashboard.activeCustomers, dashboard.previousActiveCustomers, "ay")}
          title={`${dashboard.totalCustomers} müştəridən · bu ay +${dashboard.newCustomers} yeni`}
          icon={Users}
          tone="primary"
        />
        <MetricCard
          label="Açıq sifariş"
          value={dashboard.openOrders}
          trend={`${dashboard.weeklyOrders} yeni bu həftə · ${countTrend(dashboard.weeklyOrders, dashboard.previousWeeklyOrders, "həftə").trend.toLocaleLowerCase("az-AZ")}`}
          trendTone={countTrend(dashboard.weeklyOrders, dashboard.previousWeeklyOrders, "həftə").trendTone}
          icon={ShoppingCart}
          tone="info"
        />
      </section>

      <Panel className="today-panel" aria-label="Bu gün görüləcək işlər">
        <PanelHeader title="Bu gün" subtitle={`Bu gün ödənişi olan və gecikmiş kreditlər${showsCash ? ", təsdiq gözləyən xərclər və kassa qalığı" : ""}`} icon={CalendarClock} />
        <div className="today-actions">
          <button type="button" className="today-action" data-testid="today-due" onClick={() => navigate(`${pathForModule("credits")}?filter=${encodeURIComponent("Bugünkü")}`)}>
            <span>Bu gün ödəniş</span>
            <strong>{ordersLoaded ? today.dueToday.count : "…"}</strong>
            <small>{ordersLoaded ? money(today.dueToday.amount) : "Yüklənir"}</small>
          </button>
          <button type="button" className={`today-action ${today.overdue.count ? "danger" : ""}`} data-testid="today-overdue" onClick={() => navigate(`${pathForModule("credits")}?filter=${encodeURIComponent("Gecikmiş")}`)}>
            <span>Gecikmiş ödəniş</span>
            <strong>{ordersLoaded ? today.overdue.count : "…"}</strong>
            <small>{ordersLoaded ? money(today.overdue.amount) : "Yüklənir"}</small>
          </button>
          {showsCash && <button type="button" className={`today-action ${today.pendingExpenses.count ? "warning" : ""}`} data-testid="today-expenses" onClick={onOpenPendingExpenses}>
            <span>Təsdiq gözləyən xərc</span>
            <strong>{today.pendingExpenses.count}</strong>
            <small>{formatCurrencyTotals(today.pendingExpenses.totals)}</small>
          </button>}
          {showsCash && <button type="button" className="today-action" data-testid="today-cash" onClick={() => navigate(pathForModule("cashbook"))}>
            <span>Kassa qalığı</span>
            <strong>{today.cashBalance === null ? "…" : money(today.cashBalance)}</strong>
            <small>{today.cashBalance === null ? "Yüklənir" : today.otherCurrencyAccounts ? `AZN · ${today.otherCurrencyAccounts} başqa valyutada hesab` : "Bütün AZN hesabları"}</small>
          </button>}
        </div>
      </Panel>

      <section className="dashboard-grid">
        <Panel className="ui-grid-full">
          <PanelHeader title="Aylıq satış" subtitle={`Son 12 ay · ${currency}`} icon={TrendingUp} />
          {ordersLoaded && history.failed && hasMoreOrders ? (
            <div className="seller-performance-empty" role="alert" data-testid="sales-chart-error">
              <CircleAlert size={24} />
              <strong>Aylıq satışlar yüklənmədi</strong>
              <span>Səhifəni yeniləyin.</span>
            </div>
          ) : !ordersLoaded || !chart ? (
            <div data-testid="sales-chart-loading"><Skeleton label="Satış məlumatları yüklənir…" rows={5} /></div>
          ) : chart.every((item) => !(item.amount > 0)) ? (
            <div className="seller-performance-empty" data-testid="sales-chart-empty">
              <TrendingUp size={24} />
              <strong>Son 12 ayda satış yoxdur</strong>
              <span>Ləğv edilməmiş satış sifarişləri burada aylar üzrə görünəcək.</span>
            </div>
          ) : <>
            <MonthlySalesChart months={chart} currency={currency} />
            <TrendValues columns={["Satış məbləği", "Sifariş"]}
              rows={chart.map((item) => ({ month: item.title, values: [cashAmount(item.amount, currency), String(item.orders)] }))} />
          </>}
        </Panel>

      </section>

      <section className="dashboard-grid">
        <div className="dashboard-sales-performance ui-grid-full">
          <Panel className="performance-card">
            <PanelHeader title="Əsas satıcılar üzrə satış performansı" subtitle="Sifarişdə birinci seçilən satıcıya aid tam satış məbləği" icon={Users} />
            {sellerPerformance.length ? <div className="performance-list">{sellerPerformance.slice(0, 8).map((seller, index) => (
              <div className="performance-row" key={seller.name}>
                <span className="seller-performance-rank">{index + 1}</span>
                <div className="performance-name"><strong>{seller.name}</strong><small>{seller.orderCount} sifariş</small><progress className="ui-performance-progress" value={seller.sales} max={maxSellerSales} aria-label={seller.name} /></div>
                <strong>{cashAmount(seller.sales, currency)}</strong>
              </div>
            ))}</div> : <div className="seller-performance-empty"><Users size={24} /><strong>Satıcı satış məlumatı yoxdur</strong><span>Sifarişə satıcı təyin edildikdə burada görünəcək.</span></div>}
          </Panel>

          <Panel className="performance-card">
            <PanelHeader title="Məhsullar üzrə satışlar" subtitle="Satılan miqdara görə ən çox satılan məhsullar" icon={Award} />
            {productPerformance.length ? <div className="performance-list">{productPerformance.slice(0, 8).map((product, index) => (
              <div className="performance-row" key={product.name}>
                <span className="seller-performance-rank product-rank">{index + 1}</span>
                <div className="performance-name"><strong>{product.name}</strong><small>{product.orderCount} sifariş · {product.quantity} ədəd</small><progress className="ui-performance-progress" value={product.quantity} max={maxProductQuantity} aria-label={product.name} /></div>
                <strong>{cashAmount(product.sales, currency)}</strong>
              </div>
            ))}</div> : <div className="seller-performance-empty"><ShoppingCart size={24} /><strong>Məhsul satış məlumatı yoxdur</strong><span>Satış sifarişi yaradıldıqda məhsullar burada sıralanacaq.</span></div>}
          </Panel>
        </div>
      </section>
    </div>
  );
}
