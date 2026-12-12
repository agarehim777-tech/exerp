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
      { id: "A", date: "2026-11-10", amount: 1000, paid: 1000, status: "Təhvil verildi", postedCost: 600, productLines: [{ product: "Masa", qty: 1, price: 1000 }] },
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

it("keeps posted delivery cost fixed when catalog or stock estimates change", () => {
  const orders = [
    { id: "done", amount: 1000, status: "delivered", postedCost: 425.12, productLines: [{ product: "Masa", qty: 1 }] },
    { id: "free", amount: 100, status: "delivered", postedCost: 0, productLines: [{ product: "Masa", qty: 1 }] },
    { id: "plan", amount: 500, status: "confirmed", productLines: [{ product: "Masa", qty: 1 }] },
    { id: "cancelled", amount: 700, status: "delivered", reversed: true, postedCost: 100 },
  ];
  const atCost = (costPrice: number) => buildProjectRoiRows({ orders, expenses: [], products: [{ name: "Masa", costPrice }] })[0];
  expect(atCost(100)).toMatchObject({ postedProductCost: 425.12, estimatedProductCost: 100, estimatedCostOrders: 1, missingCostLines: 0, orders: 3 });
  expect(atCost(300)).toMatchObject({ postedProductCost: 425.12, estimatedProductCost: 300 });
});

it("flags missing delivery postings and leaves out transactions in other currencies", () => {
  const [row] = buildProjectRoiRows({
    orders: [
      { id: "done", amount: 1000, status: "Təhvil verilib", productLines: [{ product: "Masa", qty: 1 }] },
      { id: "foreign", amount: 1000, currency: "USD", status: "delivered", postedCost: 650 },
    ],
    expenses: [{ id: "foreign-expense", currency: "EUR", status: "paid", amount: 500 }],
    products: [{ name: "Masa", costPrice: 400 }],
  });
  expect(row).toMatchObject({ revenue: 1000, approvedExpenseCost: 0, productCost: 0, missingCostLines: 1, status: "Maya natamamdır" });
});

it("averages stock cost across warehouses by quantity", () => {
  const lookup = buildStockCostLookup({ W1: [{ product: "X", total: 1, costPrice: 10 }], W2: [{ product: "x", total: 3, costPrice: 20 }] });
  expect(lookup.get("x")).toBe(17.5);
});

it("counts explicitly assigned operations once and does not guess overlapping or partial matches", () => {
  const [a, b] = buildProjectRoiRows({
    projects: [
      { id: "A", name: "A", linkedProducts: ["Masa", "Stul"], expenseCategories: ["Daşıma"] },
      { id: "B", name: "B", linkedProducts: ["Masa"], expenseCategories: ["Daşıma"] },
    ],
    orders: [
      { id: "explicit", projectId: "B", amount: 100, productLines: [{ product: "Masa", qty: 1 }] },
      { id: "overlap", amount: 200, productLines: [{ product: "Masa", qty: 1 }] },
      { id: "partial", amount: 300, productLines: [{ product: "Stul", qty: 1 }, { product: "Digər", qty: 1 }] },
      { id: "unique", amount: 400, productLines: [{ product: "Stul", qty: 1 }] },
    ],
    expenses: [
      { id: "explicit-expense", project_id: "A", category: "Daşıma", status: "paid", amount: 10 },
      { id: "ambiguous-expense", category: "Daşıma", status: "paid", amount: 20 },
    ],
  });
  expect(a).toMatchObject({ revenue: 400, orderIds: ["unique"], approvedExpenseCost: 10, unallocated: 3 });
  expect(b).toMatchObject({ revenue: 100, orderIds: ["explicit"], approvedExpenseCost: 0, unallocated: 2 });
});

it("uses only persisted links in the project report, regardless of date or matching names", () => {
  const [row] = buildProjectRoiRows({
    strictLinks: true,
    projects: [{ id: "P", name: "Project", end: "2026-11-30", linkedProducts: ["Masa"], expenseCategories: ["Daşıma"] }],
    orders: [
      { id: "linked", projectId: "P", date: "2026-12-01", amount: 500, postedCost: 200, productLines: [] },
      { id: "unlinked", date: "2026-11-15", amount: 2000, postedCost: 100, productLines: [{ product: "Masa", qty: 1 }] },
    ],
    expenses: [
      { id: "linked-exp", projectId: "P", date: "2026-12-01", amount: 60, status: "paid" },
      { id: "unlinked-exp", date: "2026-11-15", amount: 500, status: "paid", category: "Daşıma" },
    ],
  });
  expect(row).toMatchObject({ orderIds: ["linked"], approvedExpenseCost: 60, profit: 240 });
});
