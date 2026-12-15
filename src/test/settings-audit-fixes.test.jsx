import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ confirm: vi.fn(), update: vi.fn(), updateEq: vi.fn() }));
vi.mock("../shared/ui/dialogService.js", () => ({ appConfirm: mocks.confirm, appAlert: vi.fn(), appPrompt: vi.fn() }));
vi.mock("../auth/AuthProvider.jsx", () => ({
  useAuth: () => ({ activeMembership: { tenant_id: "tenant-a", user_id: "me", tenants: { name: "QA" } } }),
}));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ isAdmin: true, role: "owner" }) }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name) => ({
      data: name === "list_tenant_members"
        ? [{ id: "m-1", user_id: "u-1", role: "member", email: "aysel@example.test", full_name: "Aysel Maliyyə" }]
        : [],
      error: null,
    }),
    from: () => {
      const chain = {
        select: () => chain, eq: () => chain, is: () => chain, order: () => chain,
        update: (values) => {
          mocks.update(values);
          // update().eq("tenant_id").eq("id").select("id").maybeSingle()
          const write = { eq: (...args) => { mocks.updateEq(...args); return write; }, select: () => write,
            maybeSingle: async () => ({ data: { id: "m-1" }, error: null }) };
          return write;
        },
        then: (resolve) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return chain;
    },
  },
}));

import { appendAudit } from "../services/persistence.js";
import { createSettingsActions } from "../shared/state/settingsActions.js";
import RolesPermissionsPage from "../modules/settings/RolesPermissionsPage.jsx";

function setup(initial) {
  let state = initial;
  const setState = vi.fn((next) => { state = typeof next === "function" ? next(state) : next; });
  const notify = vi.fn();
  const actions = createSettingsActions({
    activeRoleInfo: { name: "Admin" }, apiSecretRows: [], apiWebhookRows: [], auditServerSyncedAt: null,
    auditCurrentState: (next, audit) => appendAudit(next, audit), auditOperation: vi.fn(), creditRecords: [],
    currentUser: { email: "owner@example.test" }, getActionStamp: () => "stamp", goLiveReport: {}, integrityReport: {},
    notificationProviderRows: [], notify, requirePermission: () => true, requireSystemBackup: () => true, saveTenantSettings: vi.fn(), setState, state,
  });
  return { actions, setState, notify, get state() { return state; } };
}

beforeEach(() => { mocks.confirm.mockReset(); mocks.update.mockReset(); mocks.updateEq.mockReset(); });
afterEach(cleanup);

describe("company fields", () => {
  it("audits one edit of a field once, not once per keystroke", () => {
    const view = setup({ settings: { company: "" }, auditLog: [] });
    ["I", "IN", "INE", "INEX"].forEach((value) => view.actions.updateCompany("company", value));
    expect(view.state.settings.company).toBe("INEX");
    expect(view.state.auditLog).toHaveLength(1);
    expect(view.state.auditLog[0]).toMatchObject({ module: "Ayarlar", action: "Şirkət məlumatı dəyişdi", detail: "Şirkət adı" });
    view.actions.updateCompany("voen", "1");
    view.actions.updateCompany("voen", "12");
    view.actions.updateCompany("company", "INEX MMC");
    expect(view.state.auditLog.map((entry) => entry.detail)).toEqual(["Şirkət adı", "VÖEN", "Şirkət adı"]);
  });
});

describe("backup import", () => {
  // Restoring a browser JSON file would replace the whole state and let the sync delete server records made after
  // it, so it is switched off: a database restore is done on the server (restore drill / Supabase backup).
  it("is disabled: it warns and leaves the data untouched", () => {
    const view = setup({ settings: { company: "Live" }, auditLog: [] });
    view.actions.importBackup();
    expect(view.notify).toHaveBeenCalledWith(expect.stringMatching(/deaktivdir.*serverdə/), "warning");
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(view.setState).not.toHaveBeenCalled();
  });
});

describe("RolesPermissionsPage member role", () => {
  it("changes a member role only after confirmation", async () => {
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const noop = undefined;
    render(<RolesPermissionsPage appUsers={[]} appRoles={[]} canManageUsers onApplyDefaultPermissions={noop} onChangeAppUserRole={noop}
      onCreateAppUser={noop} onToggleAppUserModule={noop} onUpdateAppUser={noop} onUpdateAppUserStatus={noop} />);
    const row = (await screen.findByText("Aysel Maliyyə")).closest("tr");
    const select = row.querySelector("select");
    fireEvent.change(select, { target: { value: "owner" } });
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledOnce());
    expect(mocks.confirm.mock.calls[0][0]).toMatch(/«Üzv» → «Sahib».*bütün icazələri/);
    expect(mocks.confirm.mock.calls[0][1]).toEqual({ danger: true });
    expect(mocks.update).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "admin" } });
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith({ role: "admin" }));
    expect(mocks.updateEq).toHaveBeenCalledWith("tenant_id", "tenant-a");
    expect(mocks.updateEq).toHaveBeenCalledWith("id", "m-1");
  });
});
