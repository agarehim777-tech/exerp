import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SecurityButton, SessionMonitor } from "../auth/DeviceSessions.jsx";

const { rpc, signOut } = vi.hoisted(() => ({rpc: vi.fn(), signOut: vi.fn()}));
vi.mock("../integrations/supabase/client", () => ({supabase: { rpc }}));
vi.mock("../auth/AuthProvider.jsx", () => ({useAuth: () => ({session:{access_token:"local"}, signOut})}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

it("does not sign out on connection issues but blocks the screen after a confirmed revocation", async () => {
  rpc.mockResolvedValueOnce({error:{message:"Network error"}}).mockResolvedValueOnce({error:{message:"SESSION_REVOKED"}});
  render(<SessionMonitor><p>ERP content</p></SessionMonitor>);
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  expect(signOut).not.toHaveBeenCalled();
  fireEvent.focus(window);
  await screen.findByRole("alert");
  expect(screen.queryByText("ERP content")).toBeNull();
  expect(signOut).toHaveBeenCalledTimes(1);
});

it("only offers revocation for another device and waits for confirmation", async () => {
  const current = {id:"mine",device:"Chrome Windows",is_current:true};
  const remote = {id:"other",device:"Firefox Android",is_current:false};
  rpc.mockResolvedValueOnce({data:[current,remote]}).mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:[current]});
  const proto = HTMLDialogElement.prototype;
  const show = proto.showModal;
  const close = proto.close;
  proto.showModal = function () { this.open = true; };
  proto.close = function () { this.open = false; };
  try {
    render(<SecurityButton />);
    fireEvent.click(screen.getByText("Aktiv cihazlar"));
    fireEvent.click(await screen.findByText("Sessiyanı bağla"));
    expect(rpc).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Təsdiqlə"));
    await screen.findByText("Sessiya bağlandı.");
    expect(rpc).toHaveBeenNthCalledWith(2,"revoke_my_session",{_session_id:"other"});
    expect(screen.queryByText("Sessiyanı bağla")).toBeNull();
    expect(screen.getByText(/Bu cihaz/)).toBeTruthy();
  } finally {
    cleanup();
    proto.showModal = show;
    proto.close = close;
  }
});
