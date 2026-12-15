import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

// CRM 11: deal cards moved only by mouse drag and there was no list view.
const state = vi.hoisted(() => ({ deals: [], move: vi.fn(async () => {}), canEdit: true }));
vi.mock("../auth/AuthProvider.jsx", () => ({ useAuth: () => ({ activeTenantId: "T" }) }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: () => state.canEdit }) }));
vi.mock("../shared/ui/dialogService.js", () => ({ appConfirm: vi.fn(), appAlert: vi.fn() }));
vi.mock("../shared/hooks/useCustomers.js", () => ({ useCustomers: () => ({ customers: [] }) }));
vi.mock("../shared/hooks/usePipelines.js", () => ({ usePipelines: () => ({
  activePipeline: { id: "p", name: "Satış" }, seedDefault: vi.fn(),
  stagesFor: () => [{ id: "s1", name: "Yeni", color: "#999" }, { id: "s2", name: "Təklif", color: "#09f" }, { id: "won", name: "Qazanıldı", color: "#0a0", is_won: true }],
}) }));
vi.mock("../shared/hooks/useDeals.js", () => ({ useDeals: () => ({ deals: state.deals, error: null, move: state.move, create: vi.fn(), update: vi.fn(), remove: vi.fn() }) }));
import CrmDealsPage from "../modules/crm/CrmDealsPage.jsx";

afterEach(() => { cleanup(); vi.clearAllMocks(); window.history.replaceState(null, "", "/"); });
const deal = { id: "d1", title: "Divan", amount: 500, currency: "AZN", stage_id: "s1", status: "open", customer: { name: "Aysel" } };

it("moves a focused card one stage with the arrow keys", async () => {
  state.deals = [deal];
  state.canEdit = true;
  render(<CrmDealsPage />);
  const card = screen.getByText("Divan").closest("[aria-keyshortcuts]");
  fireEvent.keyDown(card, { key: "ArrowRight" });
  await waitFor(() => expect(state.move).toHaveBeenCalledWith("d1", "s2", "open"));
  fireEvent.keyDown(card, { key: "ArrowLeft" });
  // Already in the first stage: nothing to the left.
  expect(state.move).toHaveBeenCalledTimes(1);
});

it("does not move cards for a user who may not edit CRM", () => {
  state.deals = [deal];
  state.canEdit = false;
  render(<CrmDealsPage />);
  fireEvent.keyDown(screen.getByText("Divan").closest("[aria-keyshortcuts]"), { key: "ArrowRight" });
  expect(state.move).not.toHaveBeenCalled();
});

it("lists deals in a table with stage and status", () => {
  state.deals = [deal, { ...deal, id: "d2", title: "Masa", stage_id: "won", status: "won", customer: null }];
  state.canEdit = true;
  render(<CrmDealsPage />);
  fireEvent.click(screen.getByRole("tab", { name: "Siyahı" }));
  const rows = screen.getAllByRole("row");
  expect(rows).toHaveLength(3);
  expect(rows[1].textContent).toContain("Yeni");
  expect(rows[2].textContent).toContain("Qazanıldı");
  expect(rows[2].textContent).toContain("Qazanılıb");
  fireEvent.keyDown(rows[1], { key: "Enter" });
  expect(screen.getByDisplayValue("Divan")).toBeTruthy();
});
