import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("../auth/AuthProvider.jsx", () => ({ useAuth: () => ({ activeTenantId: "t1" }) }));
vi.mock("../shared/hooks/useSalesDashboard.js", () => ({ useSalesDashboard: () => ({ loading: false, data: {
  revenue: 1234.5, orders_count: 3, open_orders: 1, avg_ticket: 411.5,
  daily: [{ day: "2026-12-01", amount: 1234.5 }], status_breakdown: { delivered: 2, pending: 1 },
  top_customers: [{ name: "Aysel Məmmədova", orders_count: 2, amount: 1000 }], top_products: [],
} }) }));
vi.mock("../modules/sales/SalesDashboardCharts.jsx", () => ({
  DailySalesChart: () => <div>daily-chart</div>,
  StatusDonutChart: () => <div>status-chart</div>,
}));
import SalesDashboardPage from "../modules/sales/SalesDashboardPage.jsx";

afterEach(cleanup);

// recharts (~400 KB) made the Satış paneli chunk 437 KB; the figures now render without waiting for it.
it("keeps recharts out of the page chunk", () => {
  expect(readFileSync("src/modules/sales/SalesDashboardPage.jsx", "utf8")).not.toMatch(/from ['"]recharts['"]/);
  expect(readFileSync("src/modules/sales/SalesDashboardCharts.jsx", "utf8")).toMatch(/from ['"]recharts['"]/);
});

it("shows the figures at once and the charts once their chunk loads", async () => {
  render(<SalesDashboardPage />);
  expect(screen.getByText("1.234,50 ₼")).toBeTruthy();
  expect(screen.getByText("Aysel Məmmədova")).toBeTruthy();
  expect(await screen.findByText("daily-chart")).toBeTruthy();
  expect(await screen.findByText("status-chart")).toBeTruthy();
});
