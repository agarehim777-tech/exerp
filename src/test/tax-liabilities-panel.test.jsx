import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), canEdit: vi.fn(() => true) }));
vi.mock("../integrations/supabase/client", () => ({ supabase: {
  rpc: mocks.rpc,
  from: () => { const q = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: [{ id: "c1", name: "Kassa", currency: "AZN" }], error: null }) }; return q; },
} }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: mocks.canEdit }) }));
vi.mock("../services/date.js", async (importOriginal) => ({ ...(await importOriginal()), toLocalIsoDate: () => "2026-12-11" }));
import { TaxLiabilitiesPanel } from "../modules/accounting/TaxLiabilitiesPanel.jsx";
import { buildTaxLiabilityRows, previousTaxPeriod, taxPeriodDates } from "../modules/accounting/taxLedger.js";

const tb = (rows) => rows.map(([code, debit, credit]) => ({ code, debit, credit, balance: debit - credit }));
const PAYROLL = [
  { code: "2410", name: "Ödəniləcək gəlir vergisi", accrued: 24, paid: 24, outstanding: 0 },
  { code: "2420", name: "Ödəniləcək DSMF ayırmaları", accrued: 250, paid: 0, outstanding: 250 },
];
const MONTH = tb([["2100", 0, 180], ["1400", 54, 0]]);

describe("taxLedger", () => {
  it("gives month bounds and the 20th of the next month as the due date", () => {
    expect(taxPeriodDates("2026-11")).toEqual({ from: "2026-11-01", to: "2026-11-30", due: "2026-12-20" });
    expect(taxPeriodDates("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31", due: "2027-01-20" });
    expect(taxPeriodDates("2028-02").to).toBe("2028-02-29");
    expect(previousTaxPeriod("2026-12-11")).toBe("2026-11");
    expect(previousTaxPeriod("2027-01-05")).toBe("2026-12");
  });

  it("shows the month's VAT, what the server says is owed, and payroll liabilities", () => {
    const rows = buildTaxLiabilityRows({
      period: "2026-11",
      today: "2026-12-15",
      periodBalance: MONTH,
      vatBalance: { offset: 54, payable: 126, carry_forward: 0 },
      payrollTaxes: PAYROLL,
    });
    expect(rows.map((r) => [r.key, r.accrued, r.outstanding, r.status])).toEqual([
      ["vat", 126, 126, "Yaxınlaşır"],
      ["2410", 24, 0, "Ödənilib"],
      ["2420", 250, 250, "Yaxınlaşır"],
    ]);
    expect(rows[0].detail).toMatch(/əvəzləşdiriləcək 54.00/);
  });

  it("marks overdue liabilities, unsettled offsets and carried input VAT", () => {
    const rows = buildTaxLiabilityRows({
      period: "2026-10",
      today: "2026-12-11",
      periodBalance: tb([["1400", 40, 0], ["2100", 0, 10]]),
      vatBalance: { offset: 10, payable: 0, carry_forward: 30 },
      payrollTaxes: [{ ...PAYROLL[1] }, { code: "2430", name: "İşsizlik", accrued: 0, paid: 0, outstanding: 0 }],
    });
    expect(rows[0]).toMatchObject({ accrued: -30, outstanding: 0, carryForward: 30, status: "Əvəzləşdirilməyib" });
    expect(rows[1].status).toBe("Gecikib");
    expect(rows[2].status).toBe("Öhdəlik yoxdur");
  });

  it("leaves VAT out when its balance could not be read", () => {
    const rows = buildTaxLiabilityRows({ period: "2026-11", today: "2026-12-11", periodBalance: MONTH, vatBalance: null, payrollTaxes: PAYROLL });
    expect(rows.map((r) => r.key)).toEqual(["2410", "2420"]);
  });
});

describe("TaxLiabilitiesPanel", () => {
  beforeEach(() => {
    mocks.canEdit.mockReturnValue(true);
    mocks.rpc.mockReset();
    mocks.rpc.mockImplementation((name) => {
      if (name === "payroll_tax_balance") return Promise.resolve({ data: PAYROLL, error: null });
      if (name === "vat_balance") return Promise.resolve({ data: { offset: 54, payable: 126, carry_forward: 0 }, error: null });
      if (name === "pay_vat") return Promise.resolve({ data: { period: "2026-11", offset: 54, amount: 126 }, error: null });
      return Promise.resolve({ data: MONTH, error: null });
    });
  });
  afterEach(cleanup);

  it("loads last month from the ledger and shows what is still to pay", async () => {
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    expect(await screen.findByText(/Ödəniləcək cəmi: 376,00 ₼/)).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith("trial_balance", { _tenant: "t1", _from: "2026-11-01", _to: "2026-11-30" });
    expect(mocks.rpc).toHaveBeenCalledWith("vat_balance", { _tenant_id: "t1", _period: "2026-11" });
    expect(mocks.rpc).toHaveBeenCalledWith("payroll_tax_balance", { _tenant_id: "t1", _period: "2026-11" });
    expect(screen.getByText("ƏDV")).toBeTruthy();
    expect(screen.getByText("Ödənilib")).toBeTruthy();
    expect(screen.getAllByText("20.12.2026").length).toBeGreaterThan(0);
  });

  it("pays VAT from the chosen cash account and reloads", async () => {
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    const button = await screen.findByText("ƏDV-ni ödə (126,00 ₼)");
    expect(button.closest("button").disabled).toBe(true);
    await screen.findByText("Kassa (AZN)");
    fireEvent.change(screen.getByLabelText("ƏDV ödəniləcək kassa"), { target: { value: "c1" } });
    fireEvent.click(button);
    expect(await screen.findByText("ƏDV ödənildi: 126,00 ₼ · əvəzləşdirildi: 54,00 ₼")).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith("pay_vat", { _tenant_id: "t1", _period: "2026-11", _account_id: "c1" });
    await waitFor(() => expect(mocks.rpc.mock.calls.filter(([name]) => name === "vat_balance")).toHaveLength(2));
  });

  it("explains a failed payment and hides the button without finance edit rights", async () => {
    mocks.rpc.mockImplementation((name) => name === "pay_vat"
      ? Promise.resolve({ data: null, error: { message: "insufficient_funds" } })
      : name === "vat_balance" ? Promise.resolve({ data: { offset: 0, payable: 126, carry_forward: 0 }, error: null })
        : Promise.resolve({ data: name === "payroll_tax_balance" ? [] : MONTH, error: null }));
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    await screen.findByText("Kassa (AZN)");
    fireEvent.change(screen.getByLabelText("ƏDV ödəniləcək kassa"), { target: { value: "c1" } });
    fireEvent.click(screen.getByText("ƏDV-ni ödə (126,00 ₼)"));
    expect(await screen.findByText("Seçilmiş kassada kifayət qədər vəsait yoxdur.")).toBeTruthy();
    cleanup();
    mocks.canEdit.mockReturnValue(false);
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    await screen.findByText(/Ödəniləcək cəmi/);
    expect(screen.queryByText(/ƏDV-ni ödə/)).toBeNull();
  });

  it("does not offer to pay a month that has not ended", async () => {
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    await screen.findByText(/Ödəniləcək cəmi/);
    fireEvent.change(screen.getByLabelText("Vergi dövrü"), { target: { value: "2026-12" } });
    expect(await screen.findByText("ƏDV ay bitəndən sonra ödənilir.")).toBeTruthy();
    expect(screen.queryByText(/ƏDV-ni ödə/)).toBeNull();
  });

  it("still shows payroll taxes when VAT cannot be read", async () => {
    mocks.rpc.mockImplementation((name) => name === "vat_balance"
      ? Promise.resolve({ data: null, error: { message: "permission_denied" } })
      : Promise.resolve({ data: name === "payroll_tax_balance" ? PAYROLL : MONTH, error: null }));
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    expect(await screen.findByText(/ƏDV göstərilmir: permission_denied/)).toBeTruthy();
    expect(screen.getByText(/Ödəniləcək cəmi: 250,00 ₼/)).toBeTruthy();
    expect(screen.queryByText("ƏDV")).toBeNull();
  });
});
