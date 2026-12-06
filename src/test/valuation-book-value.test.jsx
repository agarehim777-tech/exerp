import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ValuationPanel from "../modules/warehouse/ValuationPanel.jsx";

afterEach(cleanup);

// 10 in at 2, 4 out: the history says 6 left worth 12 under either method.
const movements = [
  { id: "m1", product_id: "P1", move_type: "in", qty: 10, unit_cost: 2, moved_at: "2026-12-01T08:00:00Z" },
  { id: "m2", product_id: "P1", move_type: "out", qty: 4, moved_at: "2026-12-02T08:00:00Z" },
];
const products = [{ id: "P1", name: "Məhsul", sku: "SKU-1" }];
const panel = (book, balances = [{ product_id: "P1", on_hand: 6, avg_cost: 2 }]) => render(
  <ValuationPanel
    loadMovements={vi.fn().mockResolvedValue(movements)}
    loadBookValuation={book instanceof Error ? vi.fn().mockRejectedValue(book) : vi.fn().mockResolvedValue(book)}
    products={products}
    balances={balances}
  />,
);

describe("valuation shows the book value the server keeps for the tenant's method", () => {
  it("FIFO tenant: book value from the open cost layers, no warning when the history agrees", async () => {
    panel({ method: "fifo", layers: [{ id: "L1", product_id: "P1", remaining_qty: 6, unit_cost: 2 }] });
    await waitFor(() => expect(screen.getByTestId("valuation-book-value").textContent).toMatch(/FIFO maya qatları.*12/));
    expect(screen.getByRole("columnheader", { name: "Uçot dəyəri" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("FIFO tenant: warns when the history differs from the layers", async () => {
    panel({ method: "fifo", layers: [{ id: "L1", product_id: "P1", remaining_qty: 6, unit_cost: 3 }] });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/uçot dəyərindən/);
    expect(alert.textContent).toMatch(/18/);
  });

  it("weighted-average tenant: book value is balance × avg_cost, and the layers are not used", async () => {
    // Under weighted average the delivery does not consume layers, so 10 × 2 = 20 would be wrong here.
    panel({ method: "average", layers: null }, [{ product_id: "P1", on_hand: 6, avg_cost: 2 }]);
    await waitFor(() => expect(screen.getByTestId("valuation-book-value").textContent).toMatch(/çəkili orta maya.*12/));
    expect(/** @type {HTMLSelectElement} */ (screen.getByRole("combobox")).value).toBe("average");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/yalnız müqayisə üçündür/)).toBeNull();
  });

  it("marks the method the books do not use as a comparison only", async () => {
    panel({ method: "average", layers: null }, [{ product_id: "P1", on_hand: 6, avg_cost: 3 }]);
    await screen.findByRole("alert");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "fifo" } });
    expect(screen.getByText(/yalnız müqayisə üçündür/).textContent).toMatch(/çəkili orta maya/);
    // The mismatch warning only compares like with like.
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the report when the book value fails to load", async () => {
    panel(new Error("timeout"));
    await waitFor(() => expect(screen.getByTestId("valuation-book-value").textContent).toMatch(/Yüklənmədi/));
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.queryByRole("columnheader", { name: "Uçot dəyəri" })).toBeNull();
  });
});
