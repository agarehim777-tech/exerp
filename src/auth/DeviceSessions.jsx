import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MonitorSmartphone, X } from "lucide-react";
import { supabase } from "../integrations/supabase/client";
import { useAuth } from "./AuthProvider.jsx";
import { formatDateTime } from "../services/date.js";
import "./session-security.css";

async function result(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}


export function SessionMonitor({ children }) {
  const { session, signOut } = useAuth();
  const [revoked, setRevoked] = useState(false);
  useEffect(() => {
    let disposed = false;
    let busy = false;
    const validate = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const { error } = await supabase.rpc("erp_pre_request");
        if (!disposed && error?.message === "SESSION_REVOKED") {
          setRevoked(true);
          await signOut();
        }
      } catch {
        // Connection failures are retried on the next check.
      } finally {
        busy = false;
      }
    };
    validate();
    const timer = window.setInterval(validate, 30000);
    window.addEventListener("focus", validate);
    document.addEventListener("visibilitychange", validate);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", validate);
      document.removeEventListener("visibilitychange", validate);
    };
  }, [signOut, session.access_token]);

  if (revoked) return <main className="session-gate"><section className="session-panel">
    <p role="alert">Bu sessiya başqa cihazdan bağlanıb. Yenidən daxil olun.</p>
    <button className="primary-btn" onClick={() => signOut().catch(() => window.location.reload())}>Girişə qayıt</button>
  </section></main>;
  return children;
}

function deviceName(agent = "") {
  const browser = /Edg/.test(agent) ? "Edge" : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "Digər brauzer";
  const platform = agent?.match(/Android|iPhone|iPad|Windows|Mac OS|Linux/i)?.[0];
  return [browser, platform].filter(Boolean).join(" · ");
}

function SecurityDialog({ close }) {
  const dialog = useRef(null);
  const [devices, setDevices] = useState([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    setDevices(await result(supabase.rpc("list_my_sessions")));
  }, []);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    load().catch(() => setNotice("Cihazlar yüklənmədi. Paneli yenidən açın."));
    return () => node.close();
  }, [load]);

  async function apply() {
    setBusy(true);
    setNotice("");
    try {
      const removed = await result(supabase.rpc("revoke_my_session", { _session_id: confirm }));
      await load();
      setNotice(removed ? "Sessiya bağlandı." : "Sessiya artıq aktiv deyil.");
    } catch {
      setNotice("Əməliyyat təsdiqlənmədi. Paneli yenidən açıb yoxlayın.");
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  }

  return createPortal(<dialog ref={dialog} className="session-panel" aria-labelledby="security-heading" onCancel={close}>
    <header><h2 id="security-heading">Cihazlar və sessiyalar</h2>
      <button className="icon-btn" aria-label="Bağla" onClick={close}><X size={18} /></button></header>
    <h3>Aktiv cihazlar ({devices.length})</h3>
    {devices.map(d => <section key={d.id}>
      <strong>{deviceName(d.device)}{d.is_current && " · Bu cihaz"}</strong>
      <p>Giriş: {formatDateTime(d.signed_in)}</p>
      <p>Son yenilənmə: {formatDateTime(d.refreshed)}</p>
      {!d.is_current && <button disabled={!!confirm} className="secondary-btn" onClick={() => setConfirm(d.id)}>Sessiyanı bağla</button>}
    </section>)}
    {confirm && <footer>
      <p>{deviceName(devices.find(d => d.id === confirm)?.device) + " sessiyası bağlansın?"}</p>
      <button className="secondary-btn" disabled={busy} onClick={() => setConfirm(null)}>Ləğv et</button>
      <button className="primary-btn" disabled={busy} onClick={apply}>Təsdiqlə</button>
    </footer>}
    {notice && <p role="status">{notice}</p>}
  </dialog>, document.body);
}

export function SecurityButton() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="nav-item device-sessions-trigger" onClick={() => setOpen(true)}><MonitorSmartphone size={16} /><span>Aktiv cihazlar</span></button>
    {open && <SecurityDialog close={() => setOpen(false)} />}
  </>;
}
