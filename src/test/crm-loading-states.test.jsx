import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ pipelines: null, customers: { customers: [], loaded: true } }));
vi.mock("../auth/AuthProvider.jsx", () => ({ useAuth: () => ({ activeTenantId: "T" }) }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: () => true }) }));
vi.mock("../shared/hooks/usePipelines.js", () => ({ usePipelines: () => m.pipelines }));
vi.mock("../shared/hooks/useDeals.js", () => ({ useDeals: () => ({ deals: [], error: null, move: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }) }));
vi.mock("../shared/hooks/useCustomers.js", async (original) => ({ ...(await original()), useCustomers: () => m.customers }));
vi.mock("../integrations/supabase/client", () => ({ supabase: { from: () => { const q = { select: () => q, eq: () => q, neq: () => q, not: () => q, gte: () => q, order: () => q, range: () => Promise.resolve({ data: [], error: null }) }; return q; } } }));
import CrmDealsPage from "../modules/crm/CrmDealsPage.jsx";
import CrmCustomersPage from "../modules/crm/CrmCustomersPage.jsx";

afterEach(cleanup);
const customersHook = (over) => ({ customers: [], loaded: true, levels: {}, create: vi.fn(), update: vi.fn(), remove: vi.fn(), saveLevels: vi.fn(), hasMore: false, loadMore: vi.fn(), loading: false, ...over });

// Live: both pages showed their "nothing yet" state for a moment on every visit; on Sövdələşmələr that came with a
// button that creates the stages again.
it("shows loading, not the create-stages button, until the pipelines are read", () => {
  m.pipelines = { activePipeline: null, stagesFor: () => [], seedDefault: vi.fn(), loaded: false, error: null };
  render(<CrmDealsPage />);
  expect(screen.getByText("Yüklənir…")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Standart satış mərhələlərini yarat" })).toBeNull();
  cleanup();
  m.pipelines = { ...m.pipelines, loaded: true, error: new Error("timeout") };
  render(<CrmDealsPage />);
  expect(screen.getByText("Satış mərhələləri yüklənmədi: timeout")).toBeTruthy();
  cleanup();
  m.pipelines = { ...m.pipelines, error: null };
  render(<CrmDealsPage />);
  expect(screen.getByRole("button", { name: "Standart satış mərhələlərini yarat" })).toBeTruthy();
});

it("shows loading, an empty list or a no-match message for customers", () => {
  m.customers = customersHook({ loaded: false });
  render(<CrmCustomersPage onOpenSalesOrder={vi.fn()} onOpenCredit={vi.fn()} />);
  expect(screen.getByText("Yüklənir…")).toBeTruthy();
  expect(screen.queryByText("Hələ müştəri yoxdur")).toBeNull();
  cleanup();
  m.customers = customersHook();
  render(<CrmCustomersPage onOpenSalesOrder={vi.fn()} onOpenCredit={vi.fn()} />);
  expect(screen.getByText("Hələ müştəri yoxdur")).toBeTruthy();
});
