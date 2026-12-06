import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ValuationPanel from "../modules/warehouse/ValuationPanel.jsx";

afterEach(cleanup);

// 10 in at 2, 4 out: the history says 6 left worth 12.
const movements = [
  { id: "m1", product_id: "P1", move_type: "in", qty: 10, unit_cost: 2, moved_at: "2026-12-01T08:00:00Z" },
  { id: "m2", product_id: "P1", move_type: "out", qty: 4, moved_at: "2026-12-02T08:00:00Z" },
];
const products = [{ id: "P1", name: "Məhsul", sku: "SKU-1" }];
const balances = [{ product_id: "P1", qty: 6 }];
const panel = (layers) => render(
  <ValuationPanel
    loadMovements={vi.fn().mockResolvedValue(movements)}
    loadCostLayers={layers instanceof Error ? vi.fn().mockRejectedValue(layers) : vi.fn().mockResolvedValue(layers)}
    products={products}
    balances={balances}
  />,
);

describe("valuation shows the book value from the server cost layers", () => {
  it("shows the book value next to the history figure and no warning when they agree", async () => {
    panel([{ id: "L1", product_id: "P1", remaining_qty: 6, unit_cost: 2 }]);
    await waitFor(() => expect(screen.getByTestId("valuation-book-value").textContent).toMatch(/12/));
    expect(screen.getByRole("columnheader", { name: "Uçot dəyəri" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("warns when the history FIFO figure differs from the books", async () => {
    panel([{ id: "L1", product_id: "P1", remaining_qty: 6, unit_cost: 3 }]);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/uçotdakı maya qatlarından/);
    expect(alert.textContent).toMatch(/18/);
  });

  it("marks the weighted average as a comparison only", async () => {
    panel([{ id: "L1", product_id: "P1", remaining_qty: 6, unit_cost: 3 }]);
    await screen.findByRole("table");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "average" } });
    expect(screen.getByText(/yalnız müqayisə üçündür/)).toBeTruthy();
    // The FIFO mismatch warning does not apply to the comparison method.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the report when the cost layers fail to load", async () => {
    panel(new Error("timeout"));
    await waitFor(() => expect(screen.getByTestId("valuation-book-value").textContent).toMatch(/Yüklənmədi/));
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Uçot dəyəri" })).toBeNull();
  });
});
