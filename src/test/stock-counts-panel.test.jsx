import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  canEdit: vi.fn((/** @type {string} */ _module) => true),
  confirm: vi.fn(async () => true),
  tables: /** @type {Record<string, any[]>} */ ({}),
}));
vi.mock("../integrations/supabase/client", () => ({ supabase: {
  rpc: mocks.rpc,
  from: (/** @type {string} */ table) => {
    const q = {
      select: () => q, eq: () => q, order: () => q,
      then: (/** @type {any} */ resolve) => Promise.resolve({ data: mocks.tables[table] || [], error: null }).then(resolve),
    };
    return q;
  },
} }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: mocks.canEdit }) }));
vi.mock("../shared/ui/dialogService.js", () => ({ appConfirm: mocks.confirm }));
import StockCountsPanel from "../modules/warehouse/StockCountsPanel.jsx";

const WAREHOUSES = [{ id: "w1", code: "W1", name: "Əsas anbar", is_active: true }];
const PRODUCTS = [{ id: "p1", name: "Stul", sku: "C-1" }, { id: "p2", name: "Masa", sku: "T-1" }];

beforeEach(() => {
  mocks.tables = {
    stock_counts: [{ id: "c1", count_no: "SAY-0001", status: "draft", note: null, warehouse_id: "w1", created_at: "2026-12-12T08:00:00Z", posted_at: null }],
    stock_count_lines: [
      { id: "l1", product_id: "p1", system_qty: 10, counted_qty: null, book_qty: null, difference: null, unit_cost: null },
      { id: "l2", product_id: "p2", system_qty: 4, counted_qty: 4, book_qty: null, difference: null, unit_cost: null },
    ],
  };
  mocks.rpc.mockImplementation(async (/** @type {string} */ name) => (name === "post_stock_count"
    ? { data: { counted: 2, changed: 1, surplus_value: 10, shortage_value: 0 }, error: null }
    : { data: null, error: null }));
  mocks.canEdit.mockImplementation(() => true);
  mocks.confirm.mockImplementation(async () => true);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const open = async () => {
  render(<StockCountsPanel tenantId="t1" warehouses={WAREHOUSES} products={PRODUCTS} />);
  fireEvent.click(await screen.findByRole("button", { name: "SAY-0001" }));
  return screen.findByLabelText("Stul faktiki say");
};

describe("StockCountsPanel", () => {
  it("saves a counted quantity and shows the difference against the book quantity", async () => {
    const input = await open();
    fireEvent.change(input, { target: { value: "12" } });
    expect(screen.getByText("+2")).toBeTruthy();
    fireEvent.blur(input, { target: { value: "12" } });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("save_stock_count_line",
      { _tenant_id: "t1", _count_id: "c1", _product_id: "p1", _counted_qty: 12 }));
  });

  it("posts the count after confirmation", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Təsdiqlə" }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("post_stock_count", { _tenant_id: "t1", _count_id: "c1" }));
    expect(mocks.confirm).toHaveBeenCalled();
    expect(await screen.findByText(/SAY-0001 təsdiqləndi: 1 məhsulun qalığı dəyişdi/)).toBeTruthy();
  });

  it("does nothing when the confirmation is declined", async () => {
    mocks.confirm.mockImplementation(async () => false);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Təsdiqlə" }));
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalled());
    expect(mocks.rpc).not.toHaveBeenCalledWith("post_stock_count", expect.anything());
  });

  it("shows a readable message when a warehouse already has an open count", async () => {
    mocks.rpc.mockImplementation(async () => ({ data: null, error: { message: "stock_count_open" } }));
    render(<StockCountsPanel tenantId="t1" warehouses={WAREHOUSES} products={PRODUCTS} />);
    fireEvent.change(await screen.findByLabelText("Sayım anbarı"), { target: { value: "w1" } });
    fireEvent.click(screen.getByRole("button", { name: "Yeni sayım" }));
    expect(await screen.findByText(/Bu anbarda artıq açıq sayım var/)).toBeTruthy();
  });

  it("is read-only without warehouse edit rights", async () => {
    mocks.canEdit.mockImplementation(() => false);
    render(<StockCountsPanel tenantId="t1" warehouses={WAREHOUSES} products={PRODUCTS} />);
    fireEvent.click(await screen.findByRole("button", { name: "SAY-0001" }));
    expect(await screen.findByText("Sayılmayıb")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Yeni sayım" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Təsdiqlə" })).toBeNull();
    expect(screen.queryByLabelText("Stul faktiki say")).toBeNull();
  });
});
