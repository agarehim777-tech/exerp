import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), canEdit: vi.fn(() => true) }));
vi.mock("../integrations/supabase/client", () => ({ supabase: {
  rpc: mocks.rpc,
  from: () => { const q = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: [{ id: "c1", name: "Kassa", currency: "AZN" }, { id: "c2", name: "USD", currency: "USD" }], error: null }) }; return q; },
} }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: mocks.canEdit }) }));
vi.mock("../services/date.js", async (importOriginal) => ({ ...(await importOriginal()), toLocalIsoDate: () => "2026-12-14" }));
import { FixedAssetsPanel } from "../modules/accounting/FixedAssetsPanel.jsx";

const ROWS = [
  { id: "a1", asset_no: "ƏV-0001", name: "Server", category: "computer", acquired_on: "2026-06-15", cost: 1200, salvage_value: 0, useful_life_months: 12, funding: "cash", status: "active", accumulated: 300, book_value: 900, monthly_amount: 100, last_period: "2026-09-01", depreciation_count: 3 },
  { id: "a2", asset_no: "ƏV-0002", name: "Masa", category: "furniture", acquired_on: "2026-12-01", cost: 500, salvage_value: 0, useful_life_months: 10, funding: "cash", status: "active", accumulated: 0, book_value: 500, monthly_amount: 50, last_period: null, depreciation_count: 0 },
  { id: "a3", asset_no: "ƏV-0003", name: "Stul", category: "furniture", acquired_on: "2026-01-01", cost: 100, salvage_value: 0, useful_life_months: 10, funding: "cash", status: "disposed", disposal_amount: 40, accumulated: 100, book_value: 0, monthly_amount: 10, last_period: null, depreciation_count: 10 },
];

beforeEach(() => {
  mocks.canEdit.mockReturnValue(true);
  mocks.rpc.mockReset();
  mocks.rpc.mockImplementation((name) => {
    if (name === "fixed_asset_register") return Promise.resolve({ data: ROWS, error: null });
    if (name === "run_fixed_asset_depreciation") return Promise.resolve({ data: { period: "2026-11", assets: 2, amount: 150 }, error: null });
    if (name === "register_fixed_asset") return Promise.resolve({ data: { asset_no: "ƏV-0004" }, error: null });
    if (name === "dispose_fixed_asset") return Promise.resolve({ data: { result: -120 }, error: null });
    return Promise.resolve({ data: null, error: null });
  });
});
afterEach(() => cleanup());

describe("FixedAssetsPanel", () => {
  it("lists the register with book values and totals of assets in use", async () => {
    render(<FixedAssetsPanel tenantId="t1" />);
    expect(await screen.findByText("ƏV-0001")).toBeTruthy();
    expect(screen.getByText("Əsas vəsaitlər (2)")).toBeTruthy();
    expect(screen.getByText(/Satılıb/)).toBeTruthy();
    // The asset with depreciation cannot be cancelled, only disposed.
    expect(screen.getAllByText("Qeydiyyatı ləğv et")).toHaveLength(1);
  });

  it("runs depreciation for last month", async () => {
    render(<FixedAssetsPanel tenantId="t1" />);
    await screen.findByText("ƏV-0001");
    expect(/** @type {HTMLInputElement} */ (screen.getByLabelText("Amortizasiya dövrü")).value).toBe("2026-11");
    fireEvent.click(screen.getByText("Amortizasiyanı hesabla"));
    expect(await screen.findByText(/Amortizasiya hesablandı/)).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith("run_fixed_asset_depreciation", { _tenant_id: "t1", _period: "2026-11" });
  });

  it("registers an asset bought from an AZN cash account", async () => {
    render(<FixedAssetsPanel tenantId="t1" />);
    await screen.findByText("ƏV-0001");
    fireEvent.click(screen.getByText("+ Əsas vəsait"));
    const form = screen.getByLabelText("Yeni əsas vəsait");
    fireEvent.change(form.querySelector("input:not([type])") || form.querySelector("input"), { target: { value: "Noutbuk" } });
    fireEvent.change(form.querySelector('input[type="number"]'), { target: { value: "1500" } });
    const kassa = await waitFor(() => { const select = [...form.querySelectorAll("select")].find((s) => s.textContent.includes("Kassa seçin")); if (!select || select.options.length < 2) throw new Error("no accounts"); return select; });
    expect([...kassa.options].map((o) => o.textContent)).toEqual(["Kassa seçin", "Kassa"]);
    fireEvent.change(kassa, { target: { value: "c1" } });
    fireEvent.submit(form);
    await screen.findByText(/ƏV-0004/);
    expect(mocks.rpc).toHaveBeenCalledWith("register_fixed_asset", expect.objectContaining({ _name: "Noutbuk", _cost: 1500, _account_id: "c1", _opening_accumulated: 0, _useful_life_months: 60 }));
  });

  it("writes an asset off and reports the loss", async () => {
    render(<FixedAssetsPanel tenantId="t1" />);
    await screen.findByText("ƏV-0001");
    fireEvent.click(screen.getAllByText("Sil / sat")[0]);
    fireEvent.submit(screen.getByLabelText("Əsas vəsaitin silinməsi"));
    expect(await screen.findByText(/Zərər/)).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith("dispose_fixed_asset", { _tenant_id: "t1", _asset_id: "a1", _disposed_on: "2026-12-14", _sale_amount: 0, _account_id: null });
  });

  it("is read-only without accounting edit rights", async () => {
    mocks.canEdit.mockReturnValue(false);
    render(<FixedAssetsPanel tenantId="t1" />);
    await screen.findByText("ƏV-0001");
    expect(screen.queryByText("+ Əsas vəsait")).toBeNull();
    expect(screen.queryByText("Amortizasiyanı hesabla")).toBeNull();
    expect(screen.queryByText("Sil / sat")).toBeNull();
  });
});
