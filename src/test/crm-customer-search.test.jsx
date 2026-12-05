import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

// CRM 10: "Ümumi", search and the duplicate list looked only at the newest 500 loaded customers.
const m = vi.hoisted(() => ({ customers: null, rpc: [] }));
vi.mock("../auth/AuthProvider.jsx", () => ({ useAuth: () => ({ activeTenantId: "T" }) }));
vi.mock("../shared/hooks/useCustomers.js", async (original) => ({ ...(await original()), useCustomers: () => m.customers }));
vi.mock("../integrations/supabase/client", () => ({ supabase: {
  rpc: (name, args) => { m.rpc.push([name, args]); return Promise.resolve({ data: [{ id: "old", name: "Köhnə Aysel" }], error: null }); },
  from: () => { const q = { select: () => q, eq: () => q, neq: () => q, not: () => q, gte: () => q, in: () => q, order: () => q, range: () => Promise.resolve({ data: [], error: null }) }; return q; },
} }));
import CrmCustomersPage from "../modules/crm/CrmCustomersPage.jsx";

afterEach(() => { cleanup(); m.rpc = []; });
const loaded = Array.from({ length: 3 }, (_, index) => ({ id: `c${index}`, name: `Yeni ${index}`, created_at: "2026-12-01T10:00:00Z" }));
const hook = (over) => ({ customers: loaded, loaded: true, levels: {}, create: vi.fn(), update: vi.fn(), remove: vi.fn(), saveLevels: vi.fn(),
  hasMore: true, loadMore: vi.fn(), loading: false, total: 1234, duplicatePairs: [], search: vi.fn(async () => ({ rows: [], truncated: false })), ...over });

it("counts every customer and finds older ones in the database", async () => {
  const search = vi.fn(async () => ({ rows: [{ id: "old", name: "Köhnə Aysel", created_at: "2020-01-01T00:00:00Z" }], truncated: false }));
  m.customers = hook({ search });
  render(<CrmCustomersPage onOpenSalesOrder={vi.fn()} onOpenCredit={vi.fn()} />);
  expect(screen.getByText("1234")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Müştəri axtar"), { target: { value: "Aysel" } });
  await waitFor(() => expect(screen.getAllByText("Köhnə Aysel").length).toBeGreaterThan(0));
  expect(search).toHaveBeenLastCalledWith("Aysel");
  expect(screen.queryByText("Yeni 0")).toBeNull();
});

it("searches only the loaded list when every customer is loaded", async () => {
  const search = vi.fn();
  m.customers = hook({ hasMore: false, total: 3, search });
  render(<CrmCustomersPage onOpenSalesOrder={vi.fn()} onOpenCredit={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Müştəri axtar"), { target: { value: "Yeni 1" } });
  expect(screen.getAllByText("Yeni 1").length).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(search).not.toHaveBeenCalled();
});

it("shows the duplicate pairs the database found", () => {
  m.customers = hook({ duplicatePairs: [{ left_id: "a", left_name: "Əli Həsənov", right_id: "b", right_name: "Əli H." }] });
  render(<CrmCustomersPage onOpenSalesOrder={vi.fn()} onOpenCredit={vi.fn()} />);
  expect(screen.getByText("Dublikat ola bilən müştərilər")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Əli Həsənov.*Əli H\./ })).toBeTruthy();
});
