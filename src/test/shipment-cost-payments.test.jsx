import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), canEdit: vi.fn((/** @type {string} */ _module) => true) }));
vi.mock("../integrations/supabase/client", () => ({ supabase: {
  rpc: mocks.rpc,
  from: () => { const q = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: [{ id: "c1", name: "Kassa", currency: "AZN" }], error: null }) }; return q; },
} }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: mocks.canEdit }) }));
import ShipmentCostPayments from "../modules/procurement/ShipmentCostPayments.jsx";

const SHIPMENT = { id: "s1", status: "costed", costing_approved_at: "2026-12-10T10:00:00Z", costs: [] };
let payables;

beforeEach(() => {
  payables = [
    { cost_id: "f1", kind: "international_freight", document_no: "CMR-7", amount: 170, paid: false },
    { cost_id: null, kind: "customs_duty_rate", amount: 150, paid: true },
  ];
  mocks.canEdit.mockImplementation(() => true);
  mocks.rpc.mockImplementation(async (name) => {
    if (name === "shipment_cost_payables") return { data: payables, error: null };
    if (name === "pay_shipment_cost") { payables = payables.map((row) => ({ ...row, paid: true })); return { data: { amount: 170 }, error: null }; }
    return { data: null, error: null };
  });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("ShipmentCostPayments", () => {
  it("lists the costs and pays one from the chosen cash account", async () => {
    render(<ShipmentCostPayments tenantId="t1" shipment={SHIPMENT} />);
    expect(await screen.findByText("Beynəlxalq nəqliyyat · CMR-7")).toBeTruthy();
    expect(screen.getByText("Gömrük rüsumu (dərəcə üzrə)")).toBeTruthy();
    expect(screen.getByText("Ödənilib")).toBeTruthy();
    const button = /** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: "Ödə" }));
    expect(button.disabled).toBe(true);
    await waitFor(() => expect(screen.getByRole("option", { name: "Kassa" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Yükləmə xərci kassası"), { target: { value: "c1" } });
    fireEvent.click(screen.getByRole("button", { name: "Ödə" }));
    expect(await screen.findByText(/Beynəlxalq nəqliyyat ödənildi/)).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith("pay_shipment_cost", { _tenant_id: "t1", _shipment_id: "s1", _cost_id: "f1", _account_id: "c1" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Ödə" })).toBeNull());
  });

  it("explains a refused payment", async () => {
    mocks.rpc.mockImplementation(async (name) => name === "pay_shipment_cost"
      ? { data: null, error: { message: "insufficient_funds" } }
      : { data: payables, error: null });
    render(<ShipmentCostPayments tenantId="t1" shipment={SHIPMENT} />);
    await waitFor(() => expect(screen.getByRole("option", { name: "Kassa" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Yükləmə xərci kassası"), { target: { value: "c1" } });
    fireEvent.click(screen.getByRole("button", { name: "Ödə" }));
    expect(await screen.findByText("Kassada kifayət qədər vəsait yoxdur.")).toBeTruthy();
  });

  it("shows status only without finance and procurement edit rights", async () => {
    mocks.canEdit.mockImplementation((module) => module !== "finance");
    render(<ShipmentCostPayments tenantId="t1" shipment={SHIPMENT} />);
    expect(await screen.findByText("Ödənilməyib")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ödə" })).toBeNull();
    expect(screen.queryByLabelText("Yükləmə xərci kassası")).toBeNull();
  });

  it("stays hidden until the costing is approved", () => {
    const { container } = render(<ShipmentCostPayments tenantId="t1" shipment={{ ...SHIPMENT, status: "costing", costing_approved_at: null }} />);
    expect(container.innerHTML).toBe("");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
