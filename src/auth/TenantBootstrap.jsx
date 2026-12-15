import React, { useState } from "react";
import { supabase } from "../integrations/supabase/client";
import { useAuth } from "./AuthProvider.jsx";
import { logger } from "../lib/logger";

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

export default function TenantBootstrap() {
  const { user, memberships, isPlatformAdmin, refresh, setActiveTenant, signOut } = useAuth();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const base = (slug || slugify(name) || `sirket`).slice(0, 40);
    let finalSlug = base;
    let lastError = null;
    for (let i = 0; i < 4; i++) {
      const { error } = await supabase.rpc("create_tenant", { _name: name.trim(), _slug: finalSlug });
      if (!error) {
        setBusy(false);
        await refresh();
        return;
      }
      lastError = error;
      const isDup = error.code === "23505" || /duplicate key|tenants_slug_key/i.test(error.message);
      if (!isDup) break;
      finalSlug = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    }
    setBusy(false);
    logger.error("create_tenant failed", { message: lastError?.message });
    const msg = lastError?.message || "";
    if (/forbidden/i.test(msg)) {
      setError("İcazə yoxdur: yalnız platform administratoru yeni şirkət yarada bilər.");
    } else {
      setError(msg || "Xəta baş verdi");
    }
  }

  async function selectCompany(tenantId) {
    setError(null);
    setBusy(true);
    try {
      await setActiveTenant(tenantId);
    } catch (error) {
      logger.error("Company selection failed", { message: error?.message });
      setError("Şirkəti seçmək mümkün olmadı. Yenidən cəhd edin.");
    } finally {
      setBusy(false);
    }
  }

  if (memberships.length) {
    return (
      <main className="tenant-bootstrap-wrap">
        <div className="tenant-bootstrap-card">
          <h1 className="u-font-family-Sora_sans_serif u-margin-0 u-font-size-22px u-color-text_primary">
            Şirkəti seçin
          </h1>
          <div className="u-display-grid u-gap-10px u-margin-top-16px">
            {memberships.map((membership, index) => (
              <button
                key={membership.tenant_id}
                type="button"
                disabled={busy}
                className="tenant-bootstrap-btn"
                onClick={() => selectCompany(membership.tenant_id)}
              >
                {membership.tenants?.name || membership.tenants?.slug || `Şirkət ${index + 1}`}
              </button>
            ))}
          </div>
          {error && <p role="alert" className="u-color-b23a3a u-margin-top-12px u-font-size-13px">{error}</p>}
          <button onClick={signOut} className="tenant-bootstrap-link">Çıxış</button>
        </div>
      </main>
    );
  }

  // Regular users (company admins/members without a tenant assignment yet)
  // are NOT allowed to create tenants — only platform administrators can.
  if (!isPlatformAdmin) {
    return (
      <main className="tenant-bootstrap-wrap">
        <div className="tenant-bootstrap-card">
          <h1 className="u-font-family-Sora_sans_serif u-margin-0 u-font-size-22px u-color-text_primary">
            Şirkət təyinatı gözlənilir
          </h1>
          <p className="u-color-5f7a70 u-margin-top-10px u-font-size-14px u-line-height-1_55">
            Salam, <strong>{user?.email}</strong>. Sizin hesabınız hələ heç bir şirkətə təyin edilməyib.
          </p>
          <p className="u-color-5f7a70 u-margin-top-8px u-font-size-14px u-line-height-1_55">
            Sistemə daxil ola bilmək üçün zəhmət olmasa <strong>ExERP platform administratoru</strong> ilə əlaqə saxlayın — o, sizin şirkətinizi yaradıb hesabınızı əlaqələndirəcək.
          </p>
          <button onClick={signOut} className="tenant-bootstrap-btn sx-4a909ea">Çıxış</button>
        </div>
      </main>
    );
  }

  return (
    <main className="tenant-bootstrap-wrap">
      <div className="tenant-bootstrap-card">
        <h1 className="u-font-family-Sora_sans_serif u-margin-0 u-font-size-22px u-color-text_primary">
          İlk şirkətinizi yaradın
        </h1>
        <p className="u-color-5f7a70 u-margin-top-6px u-font-size-14px">
          Salam, {user?.email}. Platform administratoru kimi ilk şirkətinizi yaradın — sonra əlavə şirkətləri "Şirkətlər" bölməsindən idarə edə bilərsiniz.
        </p>
        <form onSubmit={submit} className="u-display-grid u-gap-10px u-margin-top-16px">
          <input
            required
            placeholder="Şirkət adı"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!slug) setSlug(slugify(e.target.value));
            }}
 className="tenant-bootstrap-input"
 />
          <input
            placeholder="URL adı (slug)"
            value={slug}
            onChange={(e) => setSlug(slugify(e.target.value))}
 className="tenant-bootstrap-input"
 />
          <button disabled={busy || !name.trim()} type="submit" className="tenant-bootstrap-btn">
            {busy ? "Yaradılır…" : "Yarat və davam et"}
          </button>
        </form>
        {error && <p className="u-color-b23a3a u-margin-top-12px u-font-size-13px">{error}</p>}
        <button onClick={signOut} className="tenant-bootstrap-link">Çıxış</button>
      </div>
    </main>
  );
}


