import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  deals: [], move: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), canEdit: true, confirm: vi.fn(),
}));
vi.mock("../auth/AuthProvider.jsx", () => ({ useAuth: () => ({ activeTenantId: "T" }) }));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ canEdit: () => state.canEdit }) }));
vi.mock("../shared/ui/dialogService.js", () => ({ appConfirm: state.confirm, appAlert: vi.fn() }));
vi.mock("../shared/hooks/useCustomers.js", () => ({ useCustomers: () => ({ customers: [{ id: "c1", name: "Məhəmməd" }] }) }));
vi.mock("../shared/hooks/usePipelines.js", () => ({ usePipelines: () => ({
  activePipeline: { id: "p", name: "Satış" }, seedDefault: vi.fn(),
  stagesFor: () => [{ id: "s1", name: "Yeni", color: "#999" }, { id: "won", name: "Qazanıldı", color: "#0a0", is_won: true }, { id: "lost", name: "İtirildi", color: "#a00", is_lost: true }],
}) }));
vi.mock("../shared/hooks/useDeals.js", () => ({ useDeals: () => ({ deals: state.deals, error: null, move: state.move, create: state.create, update: state.update, remove: state.remove }) }));
import CrmDealsPage from "../modules/crm/CrmDealsPage.jsx";
import { formatCurrencyTotals, sumByCurrency } from "../modules/crm/dealTotals.ts";
import { timeAgo } from "../modules/crm/CrmCustomersPage.jsx";
import { ACTIVITY_TYPE_LABELS } from "../modules/crm/CrmActivitiesPage.jsx";

afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("keeps deal totals per currency", () => {
  const deals = [{ amount: 1000, currency: "AZN" }, { amount: 300, currency: "USD" }, { amount: 200, currency: "AZN" }];
  expect(sumByCurrency(deals)).toEqual([{ currency: "AZN", amount: 1200 }, { currency: "USD", amount: 300 }]);
  expect(formatCurrencyTotals(deals)).toMatch(/^1\.200,00.₼ · 300,00.US\$$/);
  expect(formatCurrencyTotals([])).toMatch(/^0,00.₼$/);
});

it("edits a deal, asks for the lost reason and opens the sale of a won one", async () => {
  state.deals = [{ id: "d1", title: "Divan sifarişi", amount: 800, currency: "AZN", customer_id: "c1", stage_id: "won", status: "won" }];
  const onCreateSale = vi.fn();
  render(<CrmDealsPage onCreateSale={onCreateSale} />);
  fireEvent.click(screen.getByText("Divan sifarişi"));
  fireEvent.click(screen.getByRole("button", { name: "Satış yarat" }));
  expect(onCreateSale).toHaveBeenCalledWith("c1");

  fireEvent.click(screen.getByText("Divan sifarişi"));
  fireEvent.change(screen.getByDisplayValue("Qazanıldı"), { target: { value: "lost" } });
  fireEvent.click(screen.getByRole("button", { name: "Yadda saxla" }));
  expect(await screen.findByText("İtirilmə səbəbini yazın.")).toBeTruthy();
  fireEvent.change(screen.getByPlaceholderText("Məs.: qiymət baha gəldi"), { target: { value: "Qiymət" } });
  state.update.mockResolvedValue({});
  fireEvent.click(screen.getByRole("button", { name: "Yadda saxla" }));
  await waitFor(() => expect(state.update).toHaveBeenCalledWith("d1", expect.objectContaining({ stage_id: "lost", status: "lost", lost_reason: "Qiymət" })));
});

it("deletes a deal only after confirmation and shows a refused create", async () => {
  state.deals = [{ id: "d1", title: "Masa", amount: 100, currency: "AZN", stage_id: "s1", status: "open" }];
  render(<CrmDealsPage />);
  fireEvent.click(screen.getByText("Masa"));
  state.confirm.mockResolvedValueOnce(false);
  fireEvent.click(screen.getByRole("button", { name: "Sil" }));
  await waitFor(() => expect(state.confirm).toHaveBeenCalled());
  expect(state.remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Bağla" }));

  fireEvent.click(screen.getAllByRole("button", { name: "+ Sövdələşmə" })[0]);
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Yeni iş" } });
  state.create.mockRejectedValueOnce(new Error("permission denied"));
  fireEvent.click(screen.getByRole("button", { name: "Yarat" }));
  expect(await screen.findByText("Sövdələşmə yaradılmadı: permission denied")).toBeTruthy();
});

it("names time and activity types in Azerbaijani, and never seeds stages on view", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  expect(timeAgo("2026-12-05T11:59:30Z", now)).toBe("indicə");
  expect(timeAgo("2026-12-05T09:00:00Z", now)).toBe("3 saat əvvəl");
  expect(timeAgo("2026-12-02T12:00:00Z", now)).toBe("3 gün əvvəl");
  expect(Object.values(ACTIVITY_TYPE_LABELS)).toEqual(["Zəng", "Görüş", "E-poçt", "Qeyd", "SMS"]);
  const activities = readFileSync("src/modules/crm/CrmActivitiesPage.jsx", "utf8");
  expect(activities).not.toContain("`${icon[t] || ''} ${t}`");
  expect(activities).toContain("customer_id: customerId || null");
  const tasks = readFileSync("src/modules/crm/CrmTasksPage.jsx", "utf8");
  expect(tasks).toContain("appConfirm(");
  expect(tasks).toContain("{ mineOnly }");
  expect(readFileSync("src/modules/crm/CrmDealsPage.jsx", "utf8")).not.toMatch(/useEffect\(\(\) => \{\s*if \(activeTenantId && pipelines\.length === 0\)/);
  expect(readFileSync("src/modules/crm/CrmCustomersPage.jsx", "utf8")).toContain("tradingIds.has(c.id)");
});
