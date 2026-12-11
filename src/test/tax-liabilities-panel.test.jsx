import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("../integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("../services/date.js", async (importOriginal) => ({ ...(await importOriginal()), toLocalIsoDate: () => "2026-12-11" }));
import { TaxLiabilitiesPanel } from "../modules/accounting/TaxLiabilitiesPanel.jsx";
import { buildTaxLiabilityRows, previousTaxPeriod, taxPeriodDates } from "../modules/accounting/taxLedger.js";

const tb = (rows) => rows.map(([code, debit, credit]) => ({ code, debit, credit, balance: debit - credit }));
const PAYROLL = [
  { code: "2410", name: "Ödəniləcək gəlir vergisi", accrued: 24, paid: 24, outstanding: 0 },
  { code: "2420", name: "Ödəniləcək DSMF ayırmaları", accrued: 250, paid: 0, outstanding: 250 },
];

describe("taxLedger", () => {
  it("gives month bounds and the 20th of the next month as the due date", () => {
    expect(taxPeriodDates("2026-11")).toEqual({ from: "2026-11-01", to: "2026-11-30", due: "2026-12-20" });
    expect(taxPeriodDates("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31", due: "2027-01-20" });
    expect(taxPeriodDates("2028-02").to).toBe("2028-02-29");
    expect(previousTaxPeriod("2026-12-11")).toBe("2026-11");
    expect(previousTaxPeriod("2027-01-05")).toBe("2026-12");
  });

  it("nets output and input VAT and reads payroll liabilities per month", () => {
    const rows = buildTaxLiabilityRows({
      period: "2026-11",
      today: "2026-12-15",
      periodBalance: tb([["2100", 0, 180], ["1400", 54, 0]]),
      cumulativeBalance: tb([["2100", 100, 400], ["1400", 90, 0]]),
      payrollTaxes: PAYROLL,
    });
    expect(rows.map((r) => [r.key, r.accrued, r.outstanding, r.status])).toEqual([
      ["vat", 126, 210, "Yaxınlaşır"],
      ["2410", 24, 0, "Ödənilib"],
      ["2420", 250, 250, "Yaxınlaşır"],
    ]);
    expect(rows[0].due).toBe("2026-12-20");
  });

  it("marks overdue liabilities and carries surplus input VAT forward", () => {
    const rows = buildTaxLiabilityRows({
      period: "2026-10",
      today: "2026-12-11",
      periodBalance: tb([["1400", 40, 0]]),
      cumulativeBalance: tb([["2100", 0, 10], ["1400", 40, 0]]),
      payrollTaxes: [{ ...PAYROLL[1] }, { code: "2430", name: "İşsizlik", accrued: 0, paid: 0, outstanding: 0 }],
    });
    expect(rows[0]).toMatchObject({ accrued: -40, outstanding: 0, carryForward: 30, status: "Öhdəlik yoxdur" });
    expect(rows[1].status).toBe("Gecikib");
    expect(rows[2].status).toBe("Öhdəlik yoxdur");
  });
});

describe("TaxLiabilitiesPanel", () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.rpc.mockImplementation((name, args) => {
      if (name === "payroll_tax_balance") return Promise.resolve({ data: PAYROLL, error: null });
      if (args._from === "1900-01-01") return Promise.resolve({ data: tb([["2100", 0, 180], ["1400", 54, 0]]), error: null });
      return Promise.resolve({ data: tb([["2100", 0, 180], ["1400", 54, 0]]), error: null });
    });
  });
  afterEach(cleanup);

  it("loads last month from the ledger and shows what is still to pay", async () => {
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    expect(await screen.findByText(/Ödəniləcək cəmi: 376,00 ₼/)).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith("trial_balance", { _tenant: "t1", _from: "2026-11-01", _to: "2026-11-30" });
    expect(mocks.rpc).toHaveBeenCalledWith("trial_balance", { _tenant: "t1", _from: "1900-01-01", _to: "2026-12-11" });
    expect(mocks.rpc).toHaveBeenCalledWith("payroll_tax_balance", { _tenant_id: "t1", _period: "2026-11" });
    expect(screen.getByText("ƏDV")).toBeTruthy();
    expect(screen.getByText("Ödənilib")).toBeTruthy();
    expect(screen.getAllByText("20.12.2026").length).toBeGreaterThan(0);
  });

  it("reloads for another month", async () => {
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    await screen.findByText(/Ödəniləcək cəmi/);
    fireEvent.change(screen.getByLabelText("Vergi dövrü"), { target: { value: "2026-10" } });
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("payroll_tax_balance", { _tenant_id: "t1", _period: "2026-10" }));
  });

  it("still shows VAT when payroll taxes cannot be read", async () => {
    mocks.rpc.mockImplementation((name) => name === "payroll_tax_balance"
      ? Promise.resolve({ data: null, error: { message: "permission_denied" } })
      : Promise.resolve({ data: tb([["2100", 0, 50]]), error: null }));
    render(<TaxLiabilitiesPanel tenantId="t1" />);
    expect(await screen.findByText(/Əmək haqqı vergiləri göstərilmir: permission_denied/)).toBeTruthy();
    expect(screen.getByText(/Ödəniləcək cəmi: 50,00 ₼/)).toBeTruthy();
  });
});
