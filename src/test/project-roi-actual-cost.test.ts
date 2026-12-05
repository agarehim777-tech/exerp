import { expect, it } from "vitest";
import { buildProjectRoiRows, buildStockCostLookup } from "../shared/lib/projectHelpers.ts";

// Live: Layihə gəlirliliyi showed cost 544 ₼ (68% of the 800 ₼ sale) and a 32% profit, while the stock's average
// cost was 1.041,72 ₼, i.e. the sale was made at a loss.
const warehouseStock = { W1: [{ product: "Sonia G5", total: 10, costPrice: 1041.72 }], W2: [{ product: "Sonia G5", total: 4, costPrice: 1041.72 }] };

it("prices sold products at the stock's average cost and keeps the loss visible", () => {
  const [row] = buildProjectRoiRows({
    projects: [],
    orders: [{ id: "SF-1006", date: "2026-11-23", amount: 800, paid: 176, status: "Təsdiqləndi", productLines: [{ product: "Sonia G5", qty: 1, price: 800 }] }],
    expenses: [],
    products: [{ name: "Sonia G5", costPrice: 500 }],
    warehouseStock,
  });
  expect(row).toMatchObject({ productCost: 1041.72, missingCostLines: 0, profit: -241.72, status: "Risk" });
});

it("leaves out cancelled sales and dropped expenses, and counts paid expenses as cost", () => {
  const [row] = buildProjectRoiRows({
    projects: [{ id: "P", name: "Kampaniya", start: "2026-11-01", end: "2026-11-30", budget: 2000 }],
    orders: [
      { id: "A", date: "2026-11-10", amount: 1000, paid: 1000, status: "Təhvil verildi", productLines: [{ product: "Masa", qty: 1, price: 1000 }] },
      { id: "B", date: "2026-11-11", amount: 900, paid: 0, status: "Ləğv edildi", productLines: [{ product: "Masa", qty: 1, price: 900 }] },
      { id: "C", date: "2026-11-12", amount: 300, paid: 0, status: "Təsdiqləndi", productLines: [{ product: "Naməlum", qty: 2, price: 150 }] },
    ],
    expenses: [
      { id: "E1", date: "2026-11-05", amount: 100, status: "Qəbul edildi" },
      { id: "E2", date: "2026-11-06", amount: 40, status: "Təsdiq gözləyir" },
      { id: "E3", date: "2026-11-07", amount: 70, status: "Ləğv edildi" },
      { id: "E4", date: "2026-11-08", amount: 30, status: "İmtina edildi" },
    ],
    products: [{ name: "Masa", costPrice: 600 }],
  });
  expect(row).toMatchObject({
    orders: 2, revenue: 1300, productCost: 600, missingCostLines: 1,
    approvedExpenseCost: 100, pendingExpenseCost: 40, totalCost: 700, committedCost: 740, profit: 600,
  });
});

it("averages stock cost across warehouses by quantity", () => {
  const lookup = buildStockCostLookup({ W1: [{ product: "X", total: 1, costPrice: 10 }], W2: [{ product: "x", total: 3, costPrice: 20 }] });
  expect(lookup.get("x")).toBe(17.5);
});
