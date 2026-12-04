import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ read: vi.fn(), rpc: vi.fn() }));
vi.mock("../integrations/supabase/client", () => ({ supabase: {
  from: () => { const q = { select: () => q, eq: () => q, order: () => q, limit: () => mocks.read() }; return q; },
  rpc: mocks.rpc,
} }));
import { LedgerReconciliationPanel } from "../modules/accounting/LedgerReconciliationPanel.jsx";

afterEach(cleanup);
const run = (results) => ({ id: "r1", checked_at: "2026-12-04T20:15:00Z", source: "daily", mismatch_count: results.filter((r) => !r.ok).length, results });

it("shows the latest run and marks differences", async () => {
  mocks.read.mockResolvedValue({ data: [run([
    { key: "cash", label: "Kassa ↔ pul vəsaitləri hesabları (1000/1010/1090)", register: 170, ledger: 170, difference: 0, ok: true },
    { key: "inventory", label: "Anbar dəyəri ↔ 2050 Mal ehtiyatları", register: 25391.8, ledger: 0, difference: 25391.8, ok: false },
    { key: "entries", label: "Balanssız jurnal yazılışları (say)", register: 0, ledger: 0, difference: 0, ok: true },
  ])], error: null });
  render(<LedgerReconciliationPanel tenantId="t1" />);
  expect(await screen.findByText(/1 yoxlamada fərq var · Gündəlik yoxlama/)).toBeTruthy();
  expect(screen.getAllByText("25.391,80 ₼")).toHaveLength(2);
  expect(screen.getAllByText(/Tutuşur/)).toHaveLength(2);
  expect(screen.getByText(/Fərq var/)).toBeTruthy();
});

it("runs a check on demand", async () => {
  mocks.read.mockResolvedValue({ data: [], error: null });
  mocks.rpc.mockResolvedValue({ data: { ...run([{ key: "cash", label: "Kassa", register: 1, ledger: 1, difference: 0, ok: true }]), source: "manual" }, error: null });
  render(<LedgerReconciliationPanel tenantId="t1" />);
  expect(await screen.findByText(/Hələ yoxlama aparılmayıb/)).toBeTruthy();
  fireEvent.click(screen.getByText("İndi yoxla"));
  await waitFor(() => expect(screen.getByText(/Hamısı tutuşur · Əl ilə yoxlama/)).toBeTruthy());
  expect(mocks.rpc).toHaveBeenCalledWith("run_ledger_reconciliation", { _tenant_id: "t1" });
});
