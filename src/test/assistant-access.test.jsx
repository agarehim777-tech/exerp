import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useAssistantAccess } from "../modules/assistant/useAssistantAccess";
import { assistantErrorMessage } from "../modules/assistant/assistantError";

const eq = vi.hoisted(() => vi.fn());
vi.mock("../integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ eq }) }) },
}));

it("keeps the assistant closed without a role grant and while switching companies", async () => {
  eq.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ module: "crm" }] })
    .mockResolvedValueOnce({ data: [{ module: "assistant" }] }).mockRejectedValueOnce(new Error("offline"));
  const { result, rerender } = renderHook(({ tenant, view }) => useAssistantAccess(tenant, "user", "member", view),
    { initialProps: { tenant: "a", view: false } });
  expect(result.current.allowed).toBe(false);
  expect(eq).not.toHaveBeenCalled();
  rerender({ tenant: "a", view: true });
  expect(result.current).toMatchObject({ pending: true, allowed: false });
  await waitFor(() => expect(result.current.allowed).toBe(true));
  rerender({ tenant: "b", view: true });
  expect(result.current.allowed).toBe(false);
  expect(eq).toHaveBeenLastCalledWith("tenant_id", "b");
  await waitFor(() => expect(result.current.pending).toBe(false));
  expect(result.current.allowed).toBe(false);
  rerender({ tenant: "c", view: true });
  await waitFor(() => expect(result.current.allowed).toBe(true));
  rerender({ tenant: "c", view: false });
  expect(result.current.allowed).toBe(false);
  rerender({ tenant: "d", view: true });
  await waitFor(() => expect(result.current.pending).toBe(false));
  expect(result.current.allowed).toBe(false);
});

it("closes the assistant on a tenant module change without a role change", async () => {
  eq.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ data: [{ module: "crm" }] });
  const { result, rerender } = renderHook(revision => useAssistantAccess("a", "u", "admin", true, revision),
    { initialProps: 0 });
  await waitFor(() => expect(result.current.allowed).toBe(true));
  rerender(1);
  await waitFor(() => expect(result.current.allowed).toBe(false));
});

it.each([
  ['{"error":"internal","code":"REPORT_FORBIDDEN"}', "Bu hesabata baxmaq icazəniz yoxdur."],
  ['{"code":"TENANT_FORBIDDEN"}', "Bu şirkətə giriş"],
  ['{"error":"Sessiya bitib. Yenidən daxil olun."}', "Sessiyanız bitib"],
  ["Failed to fetch", "İnternet bağlantınızı"],
  ['{"error":"internal","code":"UNKNOWN"}', "Sorğunu tamamlamaq mümkün olmadı"],
  ["<html>internal</html>", "Sorğunu tamamlamaq mümkün olmadı"],
])("localizes %s without exposing server details", (message, expected) => {
  const text = assistantErrorMessage(new Error(message));
  expect(text).toContain(expected);
  expect(text).not.toMatch(/internal|[{}<>]/);
});
