import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, X } from "lucide-react";
import { supabase } from "../integrations/supabase/client";
import { useAuth } from "./AuthProvider.jsx";
import "./session-security.css";

const Security = createContext(null);

async function result(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export function SessionGate({ children }) {
  const { session, signOut } = useAuth();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const revision = useRef(null);
  const check = useCallback(async () => {
    const id = Symbol();
    revision.current = id;
    try {
      const data = await result(supabase.rpc("my_session_security"));
      if (id !== revision.current) return;
      if (typeof data?.blocked !== "boolean") throw new Error();
      setStatus(data);
      setError("");
    } catch (err) {
      if (id !== revision.current) return;
      setStatus(null);
      if (err?.message === "SESSION_REVOKED") {
        setError("Bu sessiya bağlanıb. Yenidən daxil olun.");
        await signOut().catch(() => {});
      } else {
        setError("Sessiya yoxlanmadı. Bağlantını yoxlayıb yenidən cəhd edin.");
      }
    }
  }, [signOut]);

  useEffect(() => {
    check();
    const validate = () => { if (!document.hidden) check(); };
    const timer = window.setInterval(validate, 30000);
    window.addEventListener("focus", validate);
    document.addEventListener("visibilitychange", validate);
    return () => {
      revision.current = null;
      window.clearInterval(timer);
      window.removeEventListener("focus", validate);
      document.removeEventListener("visibilitychange", validate);
    };
  }, [check, session.access_token]);

  if (status?.blocked === false) return <Security.Provider value={{ status, check }}>{children}</Security.Provider>;
  return <main className="session-gate"><section className="session-panel">
    <h2>Girişin təsdiqi</h2>
    {error ? <><p role="alert">{error}</p><button className="primary-btn" onClick={check}>Yenidən yoxla</button></>
      : status ? <Factor enrolled={status.enrolled} done={check} /> : <p>Sessiya yoxlanılır…</p>}
    <button className="secondary-btn" onClick={() => signOut().catch(() => setError("Çıxış alınmadı. Yenidən cəhd edin."))}>Hesabdan çıx</button>
  </section></main>;
}

function Factor({ enrolled, done }) {
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(null);
  useEffect(() => () => {
    if (pending.current) supabase.auth.mfa.unenroll({ factorId: pending.current }).catch(() => {});
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const mfa = supabase.auth.mfa;
      if (!enrolled && !setup) {
        const data = await result(mfa.enroll({ factorType: "totp", issuer: "Expert ERP", friendlyName: "ERP " + Date.now() }));
        pending.current = data.id;
        setSetup({ id: data.id, qr: data.totp.qr_code });
        return;
      }
      const factorId = setup?.id ?? (await result(mfa.listFactors())).totp[0]?.id;
      if (!factorId) throw new Error();
      await result(mfa.challengeAndVerify({ factorId, code }));
      pending.current = null;
      await done();
    } catch {
      setError(enrolled || setup ? "Kod təsdiqlənmədi. Tətbiqdəki son 6 rəqəmli kodu yenidən daxil edin." : "QR kod yaradılmadı. Yenidən cəhd edin.");
    } finally {
      setCode("");
      setBusy(false);
    }
  }
  return <form onSubmit={submit}>
    {!enrolled && <p>Authenticator tətbiqində QR kodu skan edib girişi təsdiqləyin. Cihazı itirməmək üçün tətbiqin ehtiyat nüsxəsini qoruyun.</p>}
    {setup && <img width="200" height="200" alt="Authenticator üçün QR kod" src={setup.qr} />}
    {(enrolled || setup) && <label>Authenticator kodu
      <input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code}
        onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ""))} />
    </label>}
    {error && <p role="alert">{error}</p>}
    <button className="primary-btn" disabled={busy}>{busy ? "Gözləyin…" : enrolled || setup ? "Təsdiqlə" : "QR kod yarat"}</button>
  </form>;
}

function deviceName(agent = "") {
  const browser = /Edg/.test(agent) ? "Edge" : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "Digər brauzer";
  const platform = agent?.match(/Android|iPhone|iPad|Windows|Mac OS|Linux/i)?.[0];
  return [browser, platform].filter(Boolean).join(" · ");
}

function SecurityDialog({ close }) {
  const { status, check } = useContext(Security);
  const { activeTenantId, memberships } = useAuth();
  const policy = status.policies?.[activeTenantId];
  const company = memberships.find(m => m.tenant_id === activeTenantId)?.tenants?.name;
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
      if (confirm === "policy") {
        await result(supabase.rpc("set_admin_mfa", { _tenant_id: activeTenantId, _required: !policy }));
        await check();
        setNotice("Şirkətin giriş qaydası yeniləndi.");
      } else {
        await result(supabase.rpc("revoke_my_session", { _session_id: confirm }));
        await load();
        setNotice("Sessiya bağlandı.");
      }
    } catch {
      setNotice("Əməliyyat təsdiqlənmədi. Paneli yenidən açıb yoxlayın.");
    } finally {
      setConfirm(null);
      setBusy(false);
    }
  }

  return createPortal(<dialog ref={dialog} className="session-panel" aria-labelledby="security-heading" onCancel={close}>
    <header><h2 id="security-heading">Hesab təhlükəsizliyi</h2>
      <button className="icon-btn" aria-label="Bağla" onClick={close}><X size={18} /></button></header>
    <h3>İki mərhələli giriş</h3>
    {status.enrolled ? <p>Authenticator aktivdir.</p> : <Factor enrolled={false} done={check} />}
    {typeof policy === "boolean" && <section>
      <strong>{company} · Sahib və administratorlar</strong>
      <p>{policy ? "İki mərhələli giriş məcburidir." : "İki mərhələli giriş könüllüdür."}</p>
      {status.elevated && status.enrolled ?
        <button disabled={!!confirm} className="secondary-btn" onClick={() => setConfirm("policy")}>{policy ? "Könüllü et" : "Məcburi et"}</button>
        : <p>Qaydanı dəyişmək üçün əvvəl öz hesabınızda iki mərhələli girişi aktivləşdirin.</p>}
    </section>}
    <h3>Aktiv cihazlar ({devices.length})</h3>
    {devices.map(d => <section key={d.id}>
      <strong>{deviceName(d.device)}{d.is_current && " · Bu cihaz"}</strong>
      <p>Giriş: {new Date(d.signed_in).toLocaleString("az-AZ")}</p>
      <p>Son yenilənmə: {new Date(d.refreshed).toLocaleString("az-AZ")}</p>
      {!d.is_current && <button disabled={!!confirm} className="secondary-btn" onClick={() => setConfirm(d.id)}>Sessiyanı bağla</button>}
    </section>)}
    {confirm && <footer>
      <p>{confirm === "policy" ? company + ": sahib və administratorlar üçün iki mərhələli girişi " + (policy ? "könüllü edirsiniz?" : "məcburi edirsiniz?") :
        deviceName(devices.find(d => d.id === confirm)?.device) + " sessiyası bağlansın?"}</p>
      <button className="secondary-btn" disabled={busy} onClick={() => setConfirm(null)}>Ləğv et</button>
      <button className="primary-btn" disabled={busy} onClick={apply}>Təsdiqlə</button>
    </footer>}
    {notice && <p role="status">{notice}</p>}
  </dialog>, document.body);
}

export function SecurityButton() {
  const context = useContext(Security);
  const [open, setOpen] = useState(false);
  if (!context) return null;
  return <>
    <button type="button" className="sidebar-logout" onClick={() => setOpen(true)}><ShieldCheck size={16} /><span>Hesab təhlükəsizliyi</span></button>
    {open && <SecurityDialog close={() => setOpen(false)} />}
  </>;
}
