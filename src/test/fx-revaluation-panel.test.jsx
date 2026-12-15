import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), canEdit: vi.fn(() => true), currencies: ["AZN", "USD"] }));
vi.mock("../integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: mocks.canEdit }) }));
vi.mock("../shared/hooks/useCashCurrencies.js", () => ({ useCashCurrencies: () => mocks.currencies }));
vi.mock("../services/date.js", async (importOriginal) => ({ ...(await importOriginal()), toLocalIsoDate: () => "2026-12-14" }));
import { FxRevaluationPanel } from "../modules/accounting/FxRevaluationPanel.jsx";

const PENDING = [{ cash_account_id: "u1", account_name: "Dollar kassası", currency: "USD", foreign_balance: 150, rate: 1.75,
  book_value: 255, revalued_value: 262.5, difference: 7.5, done: false, later_done: false, rate_missing: false }];

beforeEach(() => {
  mocks.currencies = ["AZN", "USD"];
  mocks.canEdit.mockReturnValue(true);
  mocks.rpc.mockReset();
  mocks.rpc.mockImplementation((name) => {
    if (name === "fx_revaluation_preview") return Promise.resolve({ data: PENDING, error: null });
    if (name === "run_fx_revaluation") return Promise.resolve({ data: { period: "2026-11", accounts: 1, gain: 7.5, loss: 0 }, error: null });
    return Promise.resolve({ data: null, error: null });
  });
});
afterEach(() => cleanup());

describe("FxRevaluationPanel", () => {
  it("shows nothing when every cash account is in AZN", () => {
    mocks.currencies = ["AZN"];
    const { container } = render(<FxRevaluationPanel tenantId="t1" />);
    expect(container.textContent).toBe("");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("previews last month and posts the difference", async () => {
    render(<FxRevaluationPanel tenantId="t1" />);
    expect(await screen.findByText("Dollar kassası")).toBeTruthy();
    expect(mocks.rpc).toHaveBeenCalledWith("fx_revaluation_preview", { _tenant_id: "t1", _period: "2026-11" });
    expect(screen.getByText(/150,00 USD/)).toBeTruthy();
    expect(screen.getByText("Gözləyir")).toBeTruthy();
    fireEvent.click(screen.getByText("Məzənnə fərqini hesabla"));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("run_fx_revaluation", { _tenant_id: "t1", _period: "2026-11" }));
    expect(await screen.findByText(/Məzənnə fərqi yazıldı/)).toBeTruthy();
  });

  it("explains a refused month in Azerbaijani and hides the button without edit access", async () => {
    mocks.rpc.mockImplementation((name) => name === "run_fx_revaluation"
      ? Promise.resolve({ data: null, error: { message: "fx_revaluation_out_of_order" } })
      : Promise.resolve({ data: PENDING, error: null }));
    render(<FxRevaluationPanel tenantId="t1" />);
    fireEvent.click(await screen.findByText("Məzənnə fərqini hesabla"));
    expect(await screen.findByText(/sonrakı ay artıq hesablanıb/)).toBeTruthy();
    cleanup();
    mocks.canEdit.mockReturnValue(false);
    render(<FxRevaluationPanel tenantId="t1" />);
    expect(await screen.findByText("Dollar kassası")).toBeTruthy();
    expect(screen.queryByText("Məzənnə fərqini hesabla")).toBeNull();
  });
});
