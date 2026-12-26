import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

// role_permissions is shared by every company and signed-in users cannot write it, so the matrix is read-only
// for a company admin and a platform admin changes it through set_role_permission.
const mocks = vi.hoisted(() => ({ platform: false, rpc: [], permissions: null }));
vi.mock("../auth/AuthProvider.jsx", () => ({
  useAuth: () => ({ activeMembership: { tenant_id: "tenant-a", user_id: "me", tenants: { name: "QA" } }, isPlatformAdmin: mocks.platform }),
}));
vi.mock("../shared/hooks/usePermissions.js", () => ({ usePermissions: () => ({ isAdmin: true, role: "admin" }) }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    rpc: (name, args) => {
      mocks.rpc.push([name, args]);
      return Promise.resolve({ data: [], error: null });
    },
    from: (table) => {
      const chain = {
        select: () => chain, eq: () => chain, is: () => chain, order: () => chain,
        upsert: () => { throw new Error(`direct write to ${table}`); },
        then: (resolve) => Promise.resolve(table === "role_permissions"
          ? { data: mocks.permissions || [{ role: "admin", module: "stock", can_view: true, can_edit: false }], error: null }
          : { data: [], error: null }).then(resolve),
      };
      return chain;
    },
  },
}));
import RolesPermissionsPage from "../modules/settings/RolesPermissionsPage.jsx";

beforeEach(() => { mocks.rpc = []; mocks.platform = false; mocks.permissions = null; });
afterEach(cleanup);

// The page's callbacks are not used by the matrix.
const pageProps = /** @type {any} */ ({});
const editableBoxes = () => screen.getAllByRole("checkbox").filter((box) => !(/** @type {HTMLInputElement} */ (box)).disabled);

test("shows the matrix read-only to a company admin", async () => {
  render(<RolesPermissionsPage {...pageProps} />);
  await screen.findByText(/yalnız platforma administratoru tərəfindən dəyişdirilir/);
  await waitFor(() => expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0));
  expect(editableBoxes()).toEqual([]);
});

test("lets a platform admin change a permission through the server command", async () => {
  mocks.platform = true;
  render(<RolesPermissionsPage {...pageProps} />);
  await waitFor(() => expect(editableBoxes().length).toBeGreaterThan(0));
  expect(screen.queryByText(/yalnız platforma administratoru/)).toBeNull();
  fireEvent.click(editableBoxes()[0]);
  await waitFor(() => expect(mocks.rpc.some(([name]) => name === "set_role_permission")).toBe(true));
  const [, args] = mocks.rpc.find(([name]) => name === "set_role_permission");
  expect(args).toEqual(expect.objectContaining({ _role: expect.any(String), _module: expect.any(String) }));
});

test("shows a screen's access from its shared module and changes that module", async () => {
  mocks.platform = true;
  mocks.permissions = [{ role: "admin", module: "finance", can_view: true, can_edit: true }];
  render(<RolesPermissionsPage {...pageProps} />);
  const box = /** @type {HTMLInputElement} */ (await screen.findByLabelText("Admin, Kassa & Xərclər, redaktə"));
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  await waitFor(() => expect(mocks.rpc.find(([name]) => name === "set_role_permission")?.[1])
    .toEqual({ _role: "admin", _module: "finance", _can_view: true, _can_edit: false }));
});
