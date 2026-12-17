import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const dashboard = vi.hoisted(() => ({ data: null }));
vi.mock("../auth/AuthProvider.jsx", () => ({ useAuth: () => ({ activeTenantId: "t1" }) }));
vi.mock("../shared/hooks/useSalesDashboard.js", () => ({ useSalesDashboard: () => ({ loading: false, data: dashboard.data }) }));
vi.mock("../modules/sales/SalesDashboardCharts.jsx", () => ({
  DailySalesChart: () => <div>daily-chart</div>,
  StatusDonutChart: () => <div>status-chart</div>,
}));
import SalesDashboardPage from "../modules/sales/SalesDashboardPage.jsx";
import StatusBadge from "../modules/sales/StatusBadge.jsx";
import { isDuplicateNumberError } from "../shared/state/recordCreationActions.js";
import { formatCurrencyTotals } from "../shared/lib/currencyTotals.ts";

afterEach(cleanup);
const source = (path) => readFileSync(path, "utf8");

it("shows other currencies beside the AZN revenue and the cancelled count under the order count", () => {
  dashboard.data = {
    revenue: 1000, orders_count: 3, cancelled_count: 2, open_orders: 1, avg_ticket: 500,
    revenue_by_currency: [{ currency: "AZN", amount: 1000, count: 2 }, { currency: "USD", amount: 250, count: 1 }],
    daily: [], status_breakdown: {}, top_customers: [], top_products: [],
  };
  render(<SalesDashboardPage />);
  expect(screen.getByText("1.000,00 ₼")).toBeTruthy();
  // The revenue hint names the period first, then any other currencies: "Son 30 gün üzrə sifarişlər · + 250,00 $".
  expect(screen.getByText(/^Son 30 gün üzrə sifarişlər · \+ .*250/)).toBeTruthy();
  expect(screen.getByText("2 ləğv edilib")).toBeTruthy();
  expect(screen.getByText("AZN satışlar üzrə")).toBeTruthy();
});

it("names only the period when every sale is in AZN and none was cancelled", () => {
  dashboard.data = {
    revenue: 1000, orders_count: 3, cancelled_count: 0, open_orders: 1, avg_ticket: 500,
    revenue_by_currency: [{ currency: "AZN", amount: 1000, count: 3 }],
    daily: [], status_breakdown: {}, top_customers: [], top_products: [],
  };
  const { container } = render(<SalesDashboardPage />);
  const hints = [...container.querySelectorAll(".sales-analytics-kpi-hint")].map((hint) => hint.textContent);
  expect(hints).toEqual(["Son 30 gün üzrə sifarişlər"]);
});

it("gives a status code and its label the same badge", () => {
  render(<><StatusBadge status="cancelled" /><StatusBadge status="Ləğv edilib" /><StatusBadge status="delivered" /></>);
  expect(screen.getAllByText("Ləğv edilib")).toHaveLength(2);
  expect(screen.getByText("Təhvil verilib")).toBeTruthy();
  const [code, label] = screen.getAllByText("Ləğv edilib");
  expect(code.getAttribute("style")).toBe(label.getAttribute("style"));
});

it("sums Kanban columns per currency", () => {
  expect(formatCurrencyTotals([{ amount: 100, currency: "AZN" }, { amount: 50, currency: "USD" }, { amount: 20, currency: "AZN" }]))
    .toMatch(/^120,00\s₼ · 50,00\sUS\$$/u);
});

it("recognises a sale number another sale took a moment earlier", () => {
  expect(isDuplicateNumberError({ code: "23505" })).toBe(true);
  expect(isDuplicateNumberError({ message: 'duplicate key value violates unique constraint "orders_tenant_orderno_uniq"' })).toBe(true);
  expect(isDuplicateNumberError({ message: "insufficient stock" })).toBe(false);
  const actions = source("src/shared/state/recordCreationActions.js");
  expect(actions).toMatch(/rpc\("next_sales_numbers"/);
  expect(actions).toMatch(/if \(!isDuplicateNumberError\(err\)\) throw err;\s*return createDbOrder\(buildOrder\(await readNumbers\(\)\)\)/);
});

it("lets the sales list show cancelled sales and export Azerbaijani labels", () => {
  const page = source("src/modules/sales/SalesOrdersPage.jsx");
  expect(page).toMatch(/\['cancelled', 'Ləğv edilmiş'\]/);
  expect(page).toMatch(/view === 'kanban' \? 'all' : statusFilter/);
  expect(page).toMatch(/title: 'Satış reyestri'/);
  expect(page).toMatch(/STATUS_LABELS\[o\.status\] \|\| o\.status, PAYMENT_STATUS_LABELS\[o\.payment_status\]/);
  expect(page).toMatch(/<StatusBadge status=\{order\.status\} \/>/);
  expect(page).not.toMatch(/order\.status !== 'cancelled' && \(String\(order\.id\)/);
});

it("shows sale amounts in the sale's own currency", () => {
  const drawer = source("src/modules/sales/OrderDrawer.jsx");
  expect(drawer).not.toMatch(/formatAmount/);
  expect(drawer).toMatch(/Qalıq: <b className="u-color-danger">\{cashAmount\(/);
  expect(source("src/shared/hooks/useOrders.js")).toMatch(/qalıq borcdan \(\$\{cashAmount\(outstanding, order\.currency \|\| 'AZN'\)\}\)/);
});
