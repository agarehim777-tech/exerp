import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { getPriceMargin, isLossPrice, lossPriceNote } from "../shared/lib/priceMargin.ts";
import { filterWarehouseBalanceRows, warehouseBalanceFilterDefaults } from "../shared/lib/warehouseDomain.ts";
import { buildSalesProductOptions } from "../modules/sales/services/salesOrderForm.ts";
import { WarehouseBalanceTable } from "../modules/warehouse/components/WarehouseBalances.tsx";

// Live check: some products had a cost price above the sale price and nothing warned about selling at a loss.
afterEach(cleanup);

describe("price margin", () => {
  it("flags a price below a known cost, never a missing cost", () => {
    expect(getPriceMargin(1000, 1041.72)).toEqual({ price: 1000, cost: 1041.72, margin: -41.72, marginPct: -4.2, isLoss: true });
    expect(getPriceMargin(1200, 1000)).toMatchObject({ margin: 200, marginPct: 16.7, isLoss: false });
    expect(isLossPrice(1000, 1000)).toBe(false);
    expect(isLossPrice(50, 0)).toBe(false);
    expect(isLossPrice(0, 10)).toBe(true);
    expect(isLossPrice("abc", "")).toBe(false);
  });

  it("explains the loss per unit in Azerbaijani with the cost", () => {
    expect(lossPriceNote(1000, 1041.72)).toBe("Zərərə satış: maya 1.041,72 ₼, hər ədəd −41,72 ₼");
    expect(lossPriceNote(1200, 1000)).toBe("");
  });
});

describe("product list", () => {
  const rows = [
    { key: "a", product: "Divan", sku: "D", category: "", warehouseName: "", salePrice: 900, costPrice: 1000, status: "Normal" },
    { key: "b", product: "Masa", sku: "M", category: "", warehouseName: "", salePrice: 500, costPrice: 300, status: "Normal" },
  ];

  it("filters products priced below cost", () => {
    expect(warehouseBalanceFilterDefaults.priceStatus).toBe("all");
    expect(filterWarehouseBalanceRows(rows, { ...warehouseBalanceFilterDefaults, priceStatus: "loss" }).map((row) => row.product)).toEqual(["Divan"]);
    expect(filterWarehouseBalanceRows(rows, warehouseBalanceFilterDefaults)).toHaveLength(2);
  });

  it("marks the sale price cell of a loss-making product", () => {
    render(<WarehouseBalanceTable rows={rows.map((row) => ({ ...row, total: 1, available: 1, reserved: 0, problem: 0, shortage: 0, orderedQty: 0, recommendedQty: 0, unit: "ədəd", stockValue: row.costPrice }))}
      view="warehouse" onEditProduct={() => {}} onOpenProduct={() => {}} onCreateProduct={() => {}} />);
    expect(screen.getAllByText(/Zərər: −/)).toHaveLength(1);
    expect(screen.getByText(/Zərər: −100,00 ₼/)).toBeTruthy();
  });
});

describe("sale form", () => {
  it("carries the stock's average cost (catalog cost when there is no stock) into product options", () => {
    const options = buildSalesProductOptions(
      [{ product: "Divan", productId: "p1", total: 2, price: 900, costPrice: 1000 }],
      [{ id: "p1", name: "Divan", salePrice: 900, costPrice: 950 }, { id: "p2", name: "Masa", salePrice: 500, costPrice: 300 }],
    );
    expect(options.map((row) => [row.product, row.costPrice])).toEqual([["Divan", 1000], ["Masa", 300]]);
  });

  it("warns on each below-cost line and in the product form, without blocking", () => {
    const modal = readFileSync("src/modules/sales/components/SalesOrderModal.jsx", "utf8");
    expect(modal).toMatch(/lineLossNote\(row\) && <p className="loss-price-note" role="status">/);
    expect(modal).not.toMatch(/lineLossNote[^\n]*disabled/);
    expect(readFileSync("src/modules/warehouse/components/WarehouseProductModals.jsx", "utf8")).toMatch(/lossPriceNote\(values\.salePrice, values\.costPrice\)/);
    expect(readFileSync("src/modules/warehouse/ProductBalancesPage.jsx", "utf8")).toMatch(/data-testid="product-360-margin"/);
  });
});
