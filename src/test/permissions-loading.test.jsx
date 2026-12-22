import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: {}, pending: [] }));
vi.mock("../auth/AuthProvider.jsx", () => ({ useAuth: () => mocks.auth }));
vi.mock("../integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => new Promise((resolve) => mocks.pending.push(resolve)) }) }),
  },
}));
import { PERMISSION_RETRY_DELAYS_MS, usePermissions } from "../shared/hooks/usePermissions.js";

beforeEach(() => {
  mocks.auth = { activeMembership: null, isPlatformAdmin: false, loading: false };
  mocks.pending = [];
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("the same role cannot carry grants to another company or keep a revoked grant", async () => {
  mocks.auth.activeMembership = { tenant_id: "A", role: "admin" };
  mocks.auth.user = { id: "user" };
  const { result, rerender } = renderHook(() => usePermissions());
  const respond = async (view) => act(async () => mocks.pending.shift()({
    data: [{ module: "assistant", can_view: view, can_edit: false }], error: null,
  }));
  await respond(true);
  expect(result.current.can("assistant")).toBe(true);
  mocks.auth.activeMembership = { tenant_id: "B", role: "admin" };
  rerender();
  expect(result.current.can("assistant")).toBe(false);
  await respond(true);
  mocks.auth.accessRevision = 1;
  rerender();
  expect(result.current.loading).toBe(false);
  await respond(false);
  expect(result.current.can("assistant")).toBe(false);
});

test("a failed permission read stays closed and retries instead of hiding navigation for good", async () => {
  vi.useFakeTimers();
  mocks.auth.activeMembership = { role: "admin" };
  const { result } = renderHook(() => usePermissions());
  await act(async () => mocks.pending.shift()({ data: null, error: { message: "fetch failed" } }));
  expect(result.current.loading).toBe(true);
  expect(result.current.can("stock")).toBe(false);
  expect(mocks.pending).toHaveLength(0);

  await act(async () => { vi.advanceTimersByTime(PERMISSION_RETRY_DELAYS_MS[0]); });
  expect(mocks.pending).toHaveLength(1);
  await act(async () => mocks.pending.shift()({ data: [{ module: "stock", can_view: true, can_edit: false }], error: null }));
  expect(result.current.loading).toBe(false);
  expect(result.current.can("stock")).toBe(true);
});

test("permissions fail closed once every retry is spent", async () => {
  vi.useFakeTimers();
  mocks.auth.activeMembership = { role: "admin" };
  const { result } = renderHook(() => usePermissions());
  for (const delay of [...PERMISSION_RETRY_DELAYS_MS, null]) {
    await act(async () => mocks.pending.shift()({ data: null, error: { message: "timeout" } }));
    if (delay !== null) await act(async () => { vi.advanceTimersByTime(delay); });
  }
  expect(mocks.pending).toHaveLength(0);
  expect(result.current.loading).toBe(false);
  expect(result.current.can("stock")).toBe(false);
});

test("a role change cancels a pending retry of the previous role", async () => {
  vi.useFakeTimers();
  mocks.auth.activeMembership = { role: "admin" };
  const { rerender } = renderHook(() => usePermissions());
  await act(async () => mocks.pending.shift()({ data: null, error: { message: "fetch failed" } }));
  mocks.auth.activeMembership = { role: "viewer" };
  rerender();
  expect(mocks.pending).toHaveLength(1);
  await act(async () => { vi.advanceTimersByTime(PERMISSION_RETRY_DELAYS_MS.at(-1)); });
  expect(mocks.pending).toHaveLength(1);
});

test("a newly available role stays loading on every render until its matrix arrives", async () => {
  const renders = [];
  const { result, rerender } = renderHook(() => {
    const permissions = usePermissions();
    renders.push({ role: permissions.role, loading: permissions.loading, allowed: permissions.can("cashbook") });
    return permissions;
  });
  expect(result.current.loading).toBe(false);
  mocks.auth.activeMembership = { role: "admin" };
  rerender();
  expect(renders.filter((row) => row.role === "admin").every((row) => row.loading && !row.allowed)).toBe(true);
  await act(async () => mocks.pending.shift()({ data: [{ module: "cashbook", can_view: true, can_edit: true }], error: null }));
  expect(result.current.loading).toBe(false);
  expect(result.current.can("cashbook")).toBe(true);
});

test("changing roles never reuses the previous role's permissions", async () => {
  mocks.auth.activeMembership = { role: "admin" };
  const renders = [];
  const { result, rerender } = renderHook(() => {
    const permissions = usePermissions();
    renders.push({ role: permissions.role, loading: permissions.loading, allowed: permissions.can("cashbook", "edit") });
    return permissions;
  });
  await act(async () => mocks.pending.shift()({ data: [{ module: "cashbook", can_view: true, can_edit: true }], error: null }));
  expect(result.current.can("cashbook", "edit")).toBe(true);
  mocks.auth.activeMembership = { role: "viewer" };
  rerender();
  expect(renders.filter((row) => row.role === "viewer").every((row) => row.loading && !row.allowed)).toBe(true);
  await act(async () => mocks.pending.shift()({ data: [{ module: "cashbook", can_view: true, can_edit: false }], error: null }));
  expect(result.current.loading).toBe(false);
  expect(result.current.can("cashbook", "edit")).toBe(false);
});
