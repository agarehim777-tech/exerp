import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createAppGuards } from "../shared/state/appGuards.ts";
import { useFilteredRows } from "../shared/selectors/filteredRows.ts";

type Row = Record<string, any>;

function guards(overrides: Row = {}) {
  let state: Row = { settings: { currentRole: "Admin", roles: [], users: [] }, auditLog: [] };
  const deps = {
    activeRoleInfo: { name: "Satış" },
    collectionSync: { ready: true },
    dbCan: vi.fn(() => true),
    dbRole: "member",
    isPlatformAdmin: false,
    notify: vi.fn(),
    setActive: vi.fn(),
    setMobileNav: vi.fn(),
    setState: (update: (current: Row) => Row) => { state = update(state); },
    state,
    visibleNavItems: [{ id: "dashboard" }, { id: "sales" }],
    ...overrides,
  };
  return { deps, getState: () => state, ...createAppGuards(deps) };
}

describe("app guards", () => {
  it("lets platform admins and permission-free actions through", () => {
    expect(guards({ isPlatformAdmin: true, dbCan: () => false }).can("sales.manage")).toBe(true);
    expect(guards({ dbCan: () => false }).can(null)).toBe(true);
  });

  it("owners and admins follow the database role only", () => {
    expect(guards({ dbRole: "owner", dbCan: () => true }).can("sales.manage")).toBe(true);
    expect(guards({ dbRole: "admin", dbCan: () => false }).can("sales.manage")).toBe(false);
  });

  it("lets a member do what the database role edits, whatever the legacy snapshot role says", () => {
    // The legacy role in the shared settings snapshot has no support permission; the database role decides.
    const legacyWithout = { settings: { currentRole: "Satış Meneceri", sessionUserId: "u1",
      roles: [{ name: "Satış Meneceri", permissions: ["sales.create"] }], users: [{ id: "u1", role: "Satış Meneceri", status: "Aktiv" }] }, auditLog: [] };
    const dbCan = vi.fn((module: string, level: string) => module === "support" && level === "edit");
    const g = guards({ state: legacyWithout, dbRole: "member", dbCan });
    expect(g.can("support.manage")).toBe(true);
    expect(dbCan).toHaveBeenCalledWith("support", "edit");
    // ...and the database role also takes away what the legacy role would allow.
    expect(guards({ state: legacyWithout, dbRole: "member", dbCan: () => false }).can("sales.create")).toBe(false);
  });

  it("uses the legacy settings only without a database role (demo / self-hosted mode)", () => {
    const legacy = { settings: { currentRole: "Satış Meneceri", sessionUserId: "u1",
      roles: [{ name: "Satış Meneceri", permissions: ["sales.create"] }], users: [{ id: "u1", role: "Satış Meneceri", status: "Aktiv", moduleAccess: ["sales"] }] }, auditLog: [] };
    const dbCan = vi.fn(() => true);
    expect(guards({ state: legacy, dbRole: null, dbCan }).can("support.manage")).toBe(false);
    expect(dbCan).not.toHaveBeenCalled();
  });

  it("maps every app permission to a database module, so none is silently denied", async () => {
    const { permissionCatalog } = await import("../services/permissions.js");
    const { getModuleForPermission } = await import("../shared/lib/appDomainPlatform.jsx");
    const unmapped = permissionCatalog.map((item: { key: string }) => item.key).filter((key: string) => !getModuleForPermission(key));
    expect(unmapped).toEqual([]);
  });

  it("names the database role for the UI and the audit log", async () => {
    const { dbRoleInfo } = await import("../shared/lib/dbRole.ts");
    expect(["owner", "admin", "member", "viewer"].map((role) => dbRoleInfo(role)?.name)).toEqual(["Sahib", "Admin", "Üzv", "Baxış"]);
    expect(dbRoleInfo(null)).toBeNull();
    const g = guards({ activeRoleInfo: { name: "Üzv" }, state: { settings: { currentRole: "Super Admin", roles: [], users: [] }, auditLog: [] } });
    g.auditOperation({ module: "Test", action: "Yoxlama" });
    expect(g.getState().auditLog[0]).toMatchObject({ role: "Üzv" });
  });

  it("blocks HR commands until HR data has loaded", () => {
    const g = guards({ collectionSync: { ready: false } });
    expect(g.requirePermission("hr.manage", "əməkdaş yaratmaq")).toBe(false);
    expect(g.deps.notify).toHaveBeenCalledWith(expect.stringContaining("HR məlumatları"), "warning");
  });

  it("records a blocked action in the audit log with the acting role", () => {
    const g = guards({ dbRole: "admin", dbCan: () => false });
    expect(g.requirePermission("sales.manage", "satış yaratmaq")).toBe(false);
    expect(g.deps.notify).toHaveBeenCalledWith("Satış: satış yaratmaq üçün icazə yoxdur.", "warning");
    expect(g.getState().auditLog[0]).toMatchObject({ module: "Permission", action: "Əməliyyat bloklandı", role: "Satış" });
  });

  it("opens only modules the user can see", () => {
    const g = guards();
    expect(g.choosePage("sales")).toBe(true);
    expect(g.deps.setActive).toHaveBeenCalledWith("sales");
    expect(g.deps.setMobileNav).toHaveBeenCalledWith(false);
    expect(g.choosePage("settings")).toBe(false);
    expect(g.deps.setActive).toHaveBeenCalledTimes(1);
  });
});

describe("topbar search", () => {
  it("filters page lists by the query", () => {
    const empty: Row[] = [];
    const { result } = renderHook(() => useFilteredRows({
      accountingData: { journalRows: empty, chartRows: empty }, apiWebhookRows: empty, creditRecords: empty,
      currencyExposureRows: empty, invoiceRows: empty, messageConversations: empty, productionRows: empty,
      projectRoiRows: empty, query: "aysel", receivableRows: empty, taxCalendarRows: empty,
      state: { customers: [{ name: "Aysel" }, { name: "Murad" }], orders: [], stock: [], warehouses: [], expenses: [], vendors: [], employees: [], contracts: [], notifications: [] },
    }));
    expect(result.current.customers).toEqual([{ name: "Aysel" }]);
  });
});
